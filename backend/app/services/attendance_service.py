from datetime import date, datetime, timedelta, timezone
import os
from typing import List, Optional, Tuple
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.app.core.clock import session_datetime
from backend.app.core.exceptions import (
    RecordNotFoundError,
    SAMSException,
    SessionAlreadyExistsError,
    SessionConflictError,
    SessionNotActiveError,
    SessionNotFoundError,
    StudentNotFoundError,
)
from backend.app.core.logging import logger
from backend.app.core.teacher_access import assigned_classes
from backend.app.models.entities import AttendanceRecord, AttendanceSession, AuditLog, Batch, ClassSection, Student, Subject, TimetableEntry
from backend.app.schemas.attendance import (
    AttendanceMarkPayload,
    AttendanceOverridePayload,
    AttendanceRecordResponse,
    ClassRosterStudentItem,
    SessionCreate,
    SessionResponse,
    SessionRosterResponse,
    StudentAttendanceSummary,
)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class AttendanceService:
    """Service layer managing academic attendance sessions, subjects, deduplication, and audit trails."""

    @classmethod
    async def create_session(cls, db: AsyncSession, session_in: SessionCreate, creator_user_id: Optional[str] = None) -> AttendanceSession:
        """Creates a new scheduled attendance session with subject/class resolution and conflict checks."""
        subject_name = session_in.subject
        subject_code = None

        # Resolve subject if subject_id provided
        if session_in.subject_id:
            subj = await db.get(Subject, session_in.subject_id)
            if subj:
                subject_name = subj.name
                subject_code = subj.code

        # Resolve class if class_id provided
        class_name = session_in.class_name
        if session_in.class_id:
            cls_obj = await db.get(ClassSection, session_in.class_id)
            if cls_obj:
                class_name = cls_obj.name

        # Auto-generate session code if not provided
        session_code = session_in.session_code
        if not session_code:
            sched_date_str = (session_in.scheduled_date or date.today()).strftime("%Y%m%d")
            clean_cls = class_name.replace(" ", "-")
            session_code = f"SESS-{clean_cls}-{sched_date_str}-{os.urandom(2).hex()}"
        else:
            code_q = select(AttendanceSession).where(AttendanceSession.session_code == session_code)
            existing_code = (await db.execute(code_q)).scalars().first()
            if existing_code:
                raise SessionAlreadyExistsError(session_code)

        # Conflict check: Overlapping session for same class on same date
        existing_conflict_q = select(AttendanceSession).where(
            and_(
                AttendanceSession.class_name == class_name,
                AttendanceSession.scheduled_date == (session_in.scheduled_date or date.today()),
                AttendanceSession.status.in_(["SCHEDULED", "ACTIVE"]),
                or_(
                    and_(
                        AttendanceSession.start_time <= session_in.start_time,
                        AttendanceSession.end_time > session_in.start_time,
                    ),
                    and_(
                        AttendanceSession.start_time < session_in.end_time,
                        AttendanceSession.end_time >= session_in.end_time,
                    ),
                    and_(
                        AttendanceSession.start_time >= session_in.start_time,
                        AttendanceSession.end_time <= session_in.end_time,
                    ),
                ),
            )
        )
        conflicts = (await db.execute(existing_conflict_q)).scalars().all()
        if conflicts:
            logger.warning(f"Session conflict detected for class {class_name} with existing session {conflicts[0].session_code}")
            raise SessionConflictError(
                f"An attendance session already exists for {class_name} at this time slot on {session_in.scheduled_date or date.today()}.",
                existing_session_id=conflicts[0].id,
            )

        session = AttendanceSession(
            session_code=session_code,
            timetable_entry_id=session_in.timetable_entry_id,
            subject_id=session_in.subject_id,
            class_id=session_in.class_id,
            class_name=class_name,
            subject=subject_name,
            room=session_in.room,
            scheduled_date=session_in.scheduled_date or date.today(),
            start_time=session_in.start_time,
            end_time=session_in.end_time,
            late_threshold_minutes=session_in.late_threshold_minutes,
            attendance_mode=session_in.attendance_mode,
            camera_id=session_in.camera_id,
            camera_ids=session_in.camera_ids or ([session_in.camera_id] if session_in.camera_id else []),
            status="SCHEDULED",
            created_by_user_id=creator_user_id,
        )
        from backend.app.services.photo_attendance_service import snapshot_photo_scope

        await snapshot_photo_scope(db, session)
        db.add(session)
        await db.commit()
        await db.refresh(session)
        logger.info(f"Created attendance session: {session.session_code} for {session.class_name} ({session.subject})")
        return session

    @classmethod
    async def get_session_by_id(cls, db: AsyncSession, session_id: str) -> SessionResponse:
        """Retrieves single session with aggregated attendance counts."""
        session = await db.get(AttendanceSession, session_id)
        if not session:
            raise SessionNotFoundError(session_id)

        from backend.app.services.photo_attendance_service import (
            eligible_photo_students,
        )

        eligible_ids = [s.id for s in await eligible_photo_students(db, session)]
        # Compute attendance stats
        stats_q = (
            select(
                AttendanceRecord.status,
                func.count(AttendanceRecord.id),
            )
            .where(
                AttendanceRecord.session_id == session_id,
                AttendanceRecord.student_id.in_(eligible_ids),
            )
            .group_by(AttendanceRecord.status)
        )
        stats_res = await db.execute(stats_q)
        counts = {status_name: cnt for status_name, cnt in stats_res.all()}

        present_cnt = counts.get("PRESENT", 0) + counts.get("MANUAL_PRESENT", 0)
        late_cnt = counts.get("LATE", 0)
        absent_cnt = counts.get("ABSENT", 0) + counts.get("MANUAL_ABSENT", 0)
        excused_cnt = counts.get("EXCUSED", 0) + counts.get("MANUAL_EXCUSED", 0)
        total_cnt = sum(counts.values())

        subject_code = None
        if session.subject_id:
            subj = await db.get(Subject, session.subject_id)
            if subj:
                subject_code = subj.code

        return SessionResponse(
            id=session.id,
            session_code=session.session_code,
            timetable_entry_id=session.timetable_entry_id,
            subject_id=session.subject_id,
            class_id=session.class_id,
            class_name=session.class_name,
            subject=session.subject,
            subject_code=subject_code,
            room=session.room,
            scheduled_date=session.scheduled_date,
            start_time=session.start_time,
            end_time=session.end_time,
            late_threshold_minutes=session.late_threshold_minutes,
            attendance_mode=session.attendance_mode,
            status=session.status,
            camera_id=session.camera_id,
            camera_ids=session.camera_ids or [],
            total_records=total_cnt,
            present_count=present_cnt,
            late_count=late_cnt,
            absent_count=absent_cnt,
            excused_count=excused_cnt,
            created_at=session.created_at,
            updated_at=session.updated_at,
        )

    @classmethod
    async def list_sessions(
        cls,
        db: AsyncSession,
        class_name: Optional[str] = None,
        subject: Optional[str] = None,
        subject_id: Optional[str] = None,
        status: Optional[str] = None,
        scheduled_date: Optional[date] = None,
        page: int = 1,
        page_size: int = 20,
        teacher_id: str | None = None,
    ) -> Tuple[List[SessionResponse], int]:
        """Lists attendance sessions with filtering and pagination."""
        query = select(AttendanceSession)
        filters = []
        if teacher_id is not None:
            filters.append(AttendanceSession.class_id.in_(assigned_classes(teacher_id)))

        if class_name:
            filters.append(AttendanceSession.class_name == class_name)
        if subject:
            filters.append(AttendanceSession.subject.ilike(f"%{subject}%"))
        if subject_id:
            filters.append(AttendanceSession.subject_id == subject_id)
        if status:
            filters.append(AttendanceSession.status == status.upper())
        if scheduled_date:
            filters.append(AttendanceSession.scheduled_date == scheduled_date)

        if filters:
            query = query.where(and_(*filters))

        count_query = select(func.count(AttendanceSession.id))
        if filters:
            count_query = count_query.where(and_(*filters))
        total_count = (await db.execute(count_query)).scalar_one()

        query = query.order_by(
            AttendanceSession.scheduled_date.desc(), AttendanceSession.start_time.desc(), AttendanceSession.id.desc()
        )
        query = query.offset((page - 1) * page_size).limit(page_size)

        result = await db.execute(query)
        sessions = result.scalars().all()

        if not sessions:
            return [], total_count

        session_ids = [s.id for s in sessions]

        from backend.app.services.photo_attendance_service import resolve_photo_batch

        # Keep the loaded rows alive in the identity map while validating each
        # scope. Older sessions can derive their scope from the timetable slot.
        slot_ids = {
            item.timetable_entry_id for item in sessions
            if item.timetable_entry_id and not item.photo_scope_initialized
        }
        slots = []
        if slot_ids:
            slots = (await db.scalars(select(TimetableEntry).where(TimetableEntry.id.in_(slot_ids)))).all()
        slot_class_ids = {
            slot.class_id for slot in slots if not slot.batch_id and slot.batch and slot.batch.upper() != "ALL"
        }
        named_batches = []
        if slot_class_ids:
            named_batches = (await db.scalars(select(Batch).where(Batch.class_id.in_(slot_class_ids)))).all()
        batch_ids = {item.photo_batch_id for item in sessions if item.photo_batch_id}
        batch_ids.update(slot.batch_id for slot in slots if slot.batch_id)
        batches = []
        if batch_ids:
            batches = (await db.scalars(select(Batch).where(Batch.id.in_(batch_ids)))).all()
        class_ids = {item.class_id for item in sessions if item.class_id}
        class_ids.update(slot.class_id for slot in slots)
        class_ids.update(batch.class_id for batch in batches)
        sections = {}
        if class_ids:
            sections = {
                section.id: section for section in await db.scalars(
                    select(ClassSection).where(ClassSection.id.in_(class_ids))
                )
            }
        named_batch_ids = {(batch.class_id, batch.name): batch.id for batch in named_batches}

        scope_filters = []
        for session_item in sessions:
            batch_id = await resolve_photo_batch(db, session_item, named_batch_ids, sections)
            scope = and_(
                AttendanceRecord.session_id == session_item.id,
                Student.class_name == session_item.class_name,
            )
            if batch_id:
                scope = and_(scope, Student.batch_id == batch_id)
            scope_filters.append(scope)
        stats_q = (
            select(
                AttendanceRecord.session_id,
                AttendanceRecord.status,
                func.count(AttendanceRecord.id).label("cnt"),
            )
            .join(Student, Student.id == AttendanceRecord.student_id)
            .where(Student.status == "ACTIVE", or_(*scope_filters))
            .group_by(AttendanceRecord.session_id, AttendanceRecord.status)
        )
        stats_res = await db.execute(stats_q)

        counts_by_session = {sid: {} for sid in session_ids}
        for sid, status_name, cnt in stats_res.all():
            counts_by_session[sid][status_name] = cnt

        subject_ids = list({s.subject_id for s in sessions if s.subject_id})
        subjects_map = {}
        if subject_ids:
            subj_q = select(Subject.id, Subject.code).where(Subject.id.in_(subject_ids))
            subj_res = await db.execute(subj_q)
            subjects_map = {sid: code for sid, code in subj_res.all()}

        responses = []
        for s in sessions:
            counts = counts_by_session[s.id]
            present_cnt = counts.get("PRESENT", 0) + counts.get("MANUAL_PRESENT", 0)
            late_cnt = counts.get("LATE", 0)
            absent_cnt = counts.get("ABSENT", 0) + counts.get("MANUAL_ABSENT", 0)
            excused_cnt = counts.get("EXCUSED", 0) + counts.get("MANUAL_EXCUSED", 0)
            total_cnt = sum(counts.values())

            subject_code = subjects_map.get(s.subject_id) if s.subject_id else None

            responses.append(SessionResponse(
                id=s.id,
                session_code=s.session_code,
                timetable_entry_id=s.timetable_entry_id,
                subject_id=s.subject_id,
                class_id=s.class_id,
                class_name=s.class_name,
                subject=s.subject,
                subject_code=subject_code,
                room=s.room,
                scheduled_date=s.scheduled_date,
                start_time=s.start_time,
                end_time=s.end_time,
                late_threshold_minutes=s.late_threshold_minutes,
                attendance_mode=s.attendance_mode,
                status=s.status,
                camera_id=s.camera_id,
                camera_ids=s.camera_ids or [],
                total_records=total_cnt,
                present_count=present_cnt,
                late_count=late_cnt,
                absent_count=absent_cnt,
                excused_count=excused_cnt,
                created_at=s.created_at,
                updated_at=s.updated_at,
            ))

        return responses, total_count

    @classmethod
    async def start_session(cls, db: AsyncSession, session_id: str) -> SessionResponse:
        """Starts an attendance session, setting its status to ACTIVE."""
        await cls.lock_session(db, session_id)
        session = await db.get(AttendanceSession, session_id)
        if not session:
            raise SessionNotFoundError(session_id)

        if session.status in {"COMPLETED", "CANCELLED"}:
            raise SessionNotActiveError(session_id, session.status)

        from backend.app.services.photo_attendance_service import snapshot_photo_scope

        await snapshot_photo_scope(db, session)
        session.status = "ACTIVE"
        await db.commit()
        await db.refresh(session)
        logger.info(f"Started attendance session: {session.session_code}")
        return await cls.get_session_by_id(db, session_id)

    @staticmethod
    async def lock_session(db: AsyncSession, session_id: str) -> None:
        # A write lock also works on SQLite, where SELECT FOR UPDATE is ignored.
        await db.execute(
            update(AttendanceSession)
            .where(AttendanceSession.id == session_id)
            .values(status=AttendanceSession.status, updated_at=AttendanceSession.updated_at)
            .execution_options(synchronize_session=False)
        )

    @classmethod
    async def close_session(cls, db: AsyncSession, session_id: str, auto_mark_absent: bool = True) -> SessionResponse:
        """Closes an attendance session (COMPLETED) and auto-marks remaining class students as ABSENT."""
        await cls.lock_session(db, session_id)
        session = await db.get(AttendanceSession, session_id)
        if not session:
            raise SessionNotFoundError(session_id)

        session.status = "COMPLETED"

        if auto_mark_absent:
            from backend.app.services.photo_attendance_service import (
                eligible_photo_students,
            )

            eligible_ids = [st.id for st in await eligible_photo_students(db, session)]
            pending_records = (
                (
                    await db.execute(
                        select(AttendanceRecord).where(
                            AttendanceRecord.session_id == session_id,
                            AttendanceRecord.status == "REVIEW_REQUIRED",
                            AttendanceRecord.student_id.in_(eligible_ids),
                        )
                    )
                )
                .scalars()
                .all()
            )
            for record in pending_records:
                record.status = "ABSENT"
                record.source = "AUTO_ROSTER"
                record.confidence = 0.0
                record.verification_metadata = {
                    **(record.verification_metadata or {}),
                    "resolution": "ABSENT_ON_CLOSE",
                }
                record.remarks = "Absent (Unresolved when session was finalized)"

            # Query all active students enrolled in this class
            students_q = select(Student).where(
                and_(
                    Student.class_name == session.class_name,
                    Student.status == "ACTIVE",
                )
            )
            students_res = await db.execute(students_q)
            class_students = students_res.scalars().all()
            from backend.app.services.photo_attendance_service import (
                eligible_photo_students,
            )

            class_students = await eligible_photo_students(db, session)

            # Query student IDs who already have records
            existing_records_q = select(AttendanceRecord.student_id).where(AttendanceRecord.session_id == session_id)
            existing_res = await db.execute(existing_records_q)
            marked_student_ids = set(existing_res.scalars().all())

            # Auto-mark unrecorded students as ABSENT
            for st in class_students:
                if st.id not in marked_student_ids:
                    absent_record = AttendanceRecord(
                        session_id=session_id,
                        student_id=st.id,
                        status="ABSENT",
                        source="AUTO_ROSTER",
                        confidence=0.0,
                        liveness_score=0.0,
                        verification_metadata={"source": "AUTO_ABSENT_ON_CLOSE"},
                        remarks="Absent (Not detected during session)",
                    )
                    db.add(absent_record)

        await db.commit()
        await db.refresh(session)

        # Cleanup runtime presence tracker
        from backend.app.services.presence_service import presence_manager
        presence_manager.reset_session(session_id)
        from backend.app.services.recognition_service import RecognitionService
        RecognitionService.reset_stream_state(session_id=session_id)

        logger.info(f"Closed attendance session: {session.session_code}")
        return await cls.get_session_by_id(db, session_id)

    @classmethod
    async def confirm_photo_attendance(cls, db, session_id, selections, actor_id, media=None):
        from fastapi import HTTPException
        from backend.app.models.entities import FaceProfile, AuditLog
        from backend.app.services.photo_attendance_service import (
            active_session,
            eligible_photo_students,
            validate_evidence,
        )

        from backend.app.models.entities import AttendanceMedia, User
        from backend.app.services.media_evidence import read_media_ref, require_overrides, store_media

        approvals = validate_evidence(selections, session_id, actor_id)
        # Every photo used must carry its signed capture-time check, with a reason where one is needed.
        media_claims = {}
        for item in media or []:
            claims = read_media_ref(item.media_ref, actor_id, session_id)
            media_claims[claims["image"]] = (claims, item.override_reason)
        used = {claims["image"] for claims in approvals.values()}
        if not used <= set(media_claims):
            raise HTTPException(400, "Photo capture-time check is missing; preview the photos again.")
        actor = await db.get(User, actor_id)
        require_overrides(actor, [media_claims[image] for image in used])
        await cls.lock_session(db, session_id)
        session = await active_session(db, session_id)
        eligible = {s.id for s in await eligible_photo_students(db, session)}
        from backend.app.services.photo_attendance_service import valid_gallery

        profiles = (
            await db.scalars(
                select(FaceProfile).where(FaceProfile.student_id.in_(eligible))
            )
        ).all()
        enrolled = set(valid_gallery(profiles))
        if not set(approvals).issubset(eligible & enrolled):
            raise HTTPException(
                400, "Student is no longer enrolled in this session's roster"
            )
        now = _utc_now()
        start = session_datetime(session.scheduled_date, session.start_time)
        status = (
            "LATE"
            if now > start + timedelta(minutes=session.late_threshold_minutes)
            else "PRESENT"
        )
        marked = 0
        results = []
        for student_id, evidence in approvals.items():
            record = await db.scalar(
                select(AttendanceRecord).where(
                    AttendanceRecord.session_id == session_id,
                    AttendanceRecord.student_id == student_id,
                )
            )
            protected = record is not None and (
                record.source == "MANUAL"
                or record.status.startswith("MANUAL_")
                or record.status in {"EXCUSED", "PRESENT", "LATE"}
            )
            if not protected:
                if record is None:
                    record = AttendanceRecord(
                        session_id=session_id, student_id=student_id
                    )
                    db.add(record)
                record.status = status
                record.source = "PHOTO"
                record.first_seen = now
                record.last_seen = now
                record.confidence = max(0.0, min(1.0, evidence["similarity"]))
                record.marked_by_user_id = actor_id
                record.liveness_score = 0.0
                record.verification_metadata = {
                    "liveness_checked": False,
                    "bucket": evidence["bucket"],
                    "image_digest": evidence["image"],
                    "reviewed_by": actor_id,
                    "face_index": evidence["face"],
                    "detected_student_id": evidence.get("student_id"),
                    "identity_override": evidence.get("student_id") != student_id,
                    "media_verification": media_claims[evidence["image"]][0]["verification"]["status"],
                }
                marked += 1
            results.append({"student_id": student_id, "status": record.status, "attendance_marked": not protected})
        for image in sorted(used):
            claims, reason = media_claims[image]
            already = await db.scalar(select(AttendanceMedia.id).where(
                AttendanceMedia.session_id == session_id, AttendanceMedia.sha256 == claims["sha256"]))
            if already is None:
                store_media(db, session_id=session_id, user=actor, claims=claims, reason=reason)
        db.add(
            AuditLog(
                user_id=actor_id,
                action="PHOTO_CONFIRM",
                entity_type="attendance_sessions",
                entity_id=session_id,
                new_values={
                    "source": "PHOTO",
                    "marked": marked,
                    "approved": len(approvals),
                },
            )
        )
        await db.commit()
        return {
            "marked": marked,
            "unchanged": len(approvals) - marked,
            "records": results,
        }

    @classmethod
    async def mark_attendance(
        cls,
        db: AsyncSession,
        session_id: str,
        payload: AttendanceMarkPayload,
        allow_non_active: bool = False,
    ) -> AttendanceRecordResponse:
        records = await cls.mark_attendance_batch(db, session_id, [payload], allow_non_active)
        return records[0]

    @classmethod
    async def mark_attendance_batch(
        cls,
        db: AsyncSession,
        session_id: str,
        payloads: list[AttendanceMarkPayload],
        allow_non_active: bool = False,
    ) -> list[AttendanceRecordResponse]:
        """Commit all marks before publishing any changes to live presence."""
        from backend.app.services.presence_service import presence_manager

        await cls.lock_session(db, session_id)
        session = await db.get(AttendanceSession, session_id, populate_existing=True)
        if not session:
            raise SessionNotFoundError(session_id)
        if not allow_non_active and session.status != "ACTIVE":
            raise SessionNotActiveError(session_id, session.status)

        student_ids = {item.student_id for item in payloads}
        students = {student.id: student for student in (await db.scalars(
            select(Student).where(Student.id.in_(student_ids))
        )).all()}
        for item in payloads:
            if item.student_id not in students:
                raise StudentNotFoundError(item.student_id)

        records = {record.student_id: record for record in (await db.scalars(
            select(AttendanceRecord).where(
                AttendanceRecord.session_id == session_id, AttendanceRecord.student_id.in_(student_ids)
            ).execution_options(populate_existing=True)
        )).all()}
        scheduled_start = session_datetime(session.scheduled_date, session.start_time)
        late_after = scheduled_start + timedelta(minutes=session.late_threshold_minutes)
        results = []
        for item in payloads:
            now = _utc_now()
            assigned = item.status.upper() if item.status else ("LATE" if now > late_after else "PRESENT")
            record = records.get(item.student_id)
            if record is None:
                record = AttendanceRecord(
                    session_id=session_id, student_id=item.student_id, status=assigned,
                    source=item.source or "AI", first_seen=now, confidence=item.confidence,
                    liveness_score=item.liveness_score, verification_metadata=item.verification_metadata,
                    remarks=item.remarks or f"Marked via {assigned}",
                )
                db.add(record)
                records[item.student_id] = record
            elif record.status in {"ABSENT", "MANUAL_ABSENT", "NOT_DETECTED", "REVIEW_REQUIRED"}:
                original = record.status
                record.status = assigned
                record.first_seen = now
                record.confidence = item.confidence
                record.source = item.source or "AI"
                record.remarks = item.remarks or f"Recovered from {original} to {assigned}"
            elif item.status:
                record.status = assigned
                if item.remarks:
                    record.remarks = item.remarks
                if item.source:
                    record.source = item.source
            else:
                record.confidence = max(record.confidence, item.confidence)
            record.last_seen = now
            if item.track_id is not None:
                record.track_id = item.track_id
            if item.camera_id:
                record.camera_id = item.camera_id
            await db.flush()
            await db.refresh(record)
            results.append(cls._serialize_record(record, students[item.student_id]))

        await db.commit()
        for item, result in zip(payloads, results):
            student = students[item.student_id]
            presence_manager.observe_student(session_id, student, item.confidence, item.camera_id)
            if result.status in {"ABSENT", "MANUAL_ABSENT"}:
                presence_manager.remove_student(session_id, item.student_id)
            else:
                presence_manager.mark_student_present(session_id, student, item.camera_id)
        return results

    @classmethod
    async def override_record(
        cls,
        db: AsyncSession,
        record_id: str,
        override_in: AttendanceOverridePayload,
        user_id: Optional[str] = None,
    ) -> AttendanceRecordResponse:
        """Manually corrects attendance record (PRESENT, ABSENT, LATE, EXCUSED) with audit trail logging."""
        session_id = await db.scalar(
            select(AttendanceRecord.session_id).where(AttendanceRecord.id == record_id)
        )
        if not session_id:
            raise RecordNotFoundError(record_id)
        await cls.lock_session(db, session_id)
        record = await db.get(AttendanceRecord, record_id, populate_existing=True)
        if not record:
            raise RecordNotFoundError(record_id)

        student = await db.get(Student, record.student_id)
        if not student:
            raise SAMSException("Student associated with this record not found.", status_code=404)

        old_status = record.status
        new_status = override_in.status

        # Update record
        record.status = new_status
        record.source = "MANUAL"
        record.remarks = f"Manual override: {override_in.remarks}"
        record.marked_by_user_id = user_id or override_in.modified_by_user_id
        record.updated_at = _utc_now()

        # Create Audit Log Entry
        audit = AuditLog(
            user_id=user_id or override_in.modified_by_user_id,
            action="MANUAL_OVERRIDE",
            entity_type="AttendanceRecord",
            entity_id=record_id,
            old_values={"status": old_status},
            new_values={"status": new_status, "remarks": override_in.remarks},
        )
        db.add(audit)

        await db.commit()
        await db.refresh(record)
        logger.info(f"Manual override for record {record_id}: {old_status} -> {new_status} ({override_in.remarks})")
        return cls._serialize_record(record, student)

    @classmethod
    async def mark_manual_attendance(
        cls,
        db: AsyncSession,
        session_id: str,
        student_id: str,
        status: str,
        remarks: str = "Manual Attendance",
        user_id: Optional[str] = None,
    ) -> AttendanceRecordResponse:
        """Directly marks manual attendance for a student (e.g. excused absence or manual roll-call)."""
        await cls.lock_session(db, session_id)
        session = await db.get(AttendanceSession, session_id)
        if not session:
            raise SessionNotFoundError(session_id)

        student = await db.get(Student, student_id)
        if not student:
            raise StudentNotFoundError(student_id)

        now = _utc_now()
        query = select(AttendanceRecord).where(
            and_(
                AttendanceRecord.session_id == session_id,
                AttendanceRecord.student_id == student_id,
            )
        )
        existing = (await db.execute(query)).scalars().first()

        if existing:
            if user_id:
                db.add(AuditLog(
                    user_id=user_id, action="MANUAL_MARK", entity_type="AttendanceRecord",
                    entity_id=existing.id, old_values={"status": existing.status},
                    new_values={"status": status, "remarks": remarks},
                ))
            existing.status = status
            existing.source = "MANUAL"
            existing.remarks = remarks
            existing.marked_by_user_id = user_id
            existing.updated_at = now
            await db.commit()
            await db.refresh(existing)

            # Synchronize with PresenceManager
            from backend.app.services.presence_service import presence_manager
            if status.upper() in ["ABSENT", "MANUAL_ABSENT"]:
                presence_manager.remove_student(session_id, student_id)
            elif status.upper() in ["PRESENT", "LATE", "MANUAL_PRESENT"]:
                presence_manager.mark_student_present(session_id, student)

            return cls._serialize_record(existing, student)

        new_rec = AttendanceRecord(
            session_id=session_id,
            student_id=student_id,
            status=status,
            source="MANUAL",
            first_seen=now,
            last_seen=now,
            confidence=1.0,
            remarks=remarks,
            marked_by_user_id=user_id,
        )
        db.add(new_rec)
        if user_id:
            await db.flush()
            db.add(AuditLog(
                user_id=user_id, action="MANUAL_MARK", entity_type="AttendanceRecord",
                entity_id=new_rec.id, new_values={"status": status, "remarks": remarks},
            ))
        await db.commit()
        await db.refresh(new_rec)

        # Synchronize with PresenceManager
        from backend.app.services.presence_service import presence_manager
        if status.upper() in ["ABSENT", "MANUAL_ABSENT"]:
            presence_manager.remove_student(session_id, student_id)
        elif status.upper() in ["PRESENT", "LATE", "MANUAL_PRESENT"]:
            presence_manager.mark_student_present(session_id, student)

        return cls._serialize_record(new_rec, student)

    @classmethod
    async def get_session_roster(
        cls,
        db: AsyncSession,
        session_id: str,
    ) -> SessionRosterResponse:
        """Retrieves the complete class roster for a session, merging enrolled students,
        authoritative attendance records, and live runtime presence tracking data.
        """
        from backend.app.services.presence_service import presence_manager

        session = await db.get(AttendanceSession, session_id)
        if not session:
            raise SessionNotFoundError(session_id)

        # 1. Fetch all active students enrolled in this session's class
        students_q = (
            select(Student)
            .where(
                and_(
                    Student.class_name == session.class_name,
                    Student.status == "ACTIVE",
                )
            )
            .order_by(Student.roll_number.asc(), Student.first_name.asc())
        )
        students = (await db.execute(students_q)).scalars().all()
        from backend.app.services.photo_attendance_service import (
            eligible_photo_students,
        )

        students = await eligible_photo_students(db, session)

        # 2. Fetch existing attendance records for this session
        records_q = (
            select(AttendanceRecord)
            .where(AttendanceRecord.session_id == session_id)
        )
        records = (await db.execute(records_q)).scalars().all()
        records_by_student = {r.student_id: r for r in records}

        # 3. Fetch runtime presence states
        presence_items = presence_manager.get_session_presence(session_id)
        presence_by_student = {p.student_id: p for p in presence_items}

        roster_items: List[ClassRosterStudentItem] = []
        present_count = 0
        late_count = 0
        absent_count = 0
        in_frame_count = 0
        away_count = 0

        for st in students:
            rec = records_by_student.get(st.id)
            pres = presence_by_student.get(st.id)

            # Determine attendance status
            if rec:
                att_status = rec.status
                first_seen = rec.first_seen
                last_seen = rec.last_seen
                confidence = rec.confidence
                source = rec.source or "AI"
                record_id = rec.id
            else:
                att_status = "NOT_RECORDED"
                first_seen = pres.first_seen if pres else None
                last_seen = pres.last_seen if pres else None
                confidence = pres.confidence if pres else 0.0
                source = "AUTO_ROSTER"
                record_id = None

            # Determine presence state
            if pres:
                pres_state = pres.presence_state.value
                sec_since = pres.seconds_since_last_seen
            else:
                pres_state = "NOT_SEEN"
                sec_since = None

            if pres_state == "PRESENT_AND_VISIBLE":
                in_frame_count += 1
            elif pres_state in ["TEMPORARILY_NOT_VISIBLE", "NOT_CURRENTLY_VISIBLE", "NOT_SEEN"]:
                away_count += 1

            if att_status in ["PRESENT", "MANUAL_PRESENT"]:
                present_count += 1
            elif att_status in ["LATE", "MANUAL_LATE"]:
                late_count += 1
            else:
                absent_count += 1

            roster_items.append(
                ClassRosterStudentItem(
                    student_id=st.id,
                    student_name=f"{st.first_name} {st.last_name}".strip(),
                    student_code=st.student_code or "N/A",
                    roll_number=st.roll_number or "N/A",
                    attendance_status=att_status,
                    presence_state=pres_state,
                    first_seen=first_seen,
                    last_seen=last_seen,
                    seconds_since_last_seen=sec_since,
                    confidence=confidence,
                    source=source,
                    record_id=record_id,
                )
            )

        total_enrolled = len(students)
        attendance_rate = (
            round((present_count + late_count) / total_enrolled * 100.0, 1)
            if total_enrolled > 0
            else 0.0
        )

        return SessionRosterResponse(
            session_id=session.id,
            class_name=session.class_name,
            subject=session.subject,
            total_enrolled=total_enrolled,
            present_count=present_count,
            late_count=late_count,
            absent_count=absent_count,
            in_frame_count=in_frame_count,
            away_count=away_count,
            attendance_rate_pct=attendance_rate,
            roster=roster_items,
        )

    @classmethod
    async def get_session_records(
        cls,
        db: AsyncSession,
        session_id: str,
        status: Optional[str] = None,
    ) -> List[AttendanceRecordResponse]:
        """Retrieves all attendance records for a session."""
        session = await db.get(AttendanceSession, session_id)
        if not session:
            raise SessionNotFoundError(session_id)

        query = (
            select(AttendanceRecord)
            .where(AttendanceRecord.session_id == session_id)
            .options(selectinload(AttendanceRecord.student))
        )
        if status:
            query = query.where(AttendanceRecord.status == status.upper())

        query = query.order_by(AttendanceRecord.first_seen.asc())
        records = (await db.execute(query)).scalars().all()

        return [cls._serialize_record(r, r.student) for r in records]

    @classmethod
    async def get_student_attendance_history(
        cls,
        db: AsyncSession,
        student_id: str,
        teacher_id: str | None = None,
    ) -> StudentAttendanceSummary:
        """Retrieves historical attendance analytics for a student."""
        student = await db.get(Student, student_id)
        if not student:
            raise SAMSException(f"Student with ID '{student_id}' does not exist.", status_code=404)

        query = (
            select(AttendanceRecord)
            .where(AttendanceRecord.student_id == student_id)
            .order_by(AttendanceRecord.first_seen.desc())
        )
        if teacher_id is not None:
            query = query.join(AttendanceSession).where(
                AttendanceSession.class_id.in_(assigned_classes(teacher_id))
            )
        records = (await db.execute(query)).scalars().all()

        total = len(records)
        present = sum(1 for r in records if r.status in ["PRESENT", "MANUAL_PRESENT"])
        late = sum(1 for r in records if r.status == "LATE")
        absent = sum(1 for r in records if r.status in ["ABSENT", "MANUAL_ABSENT"])
        excused = sum(1 for r in records if r.status in ["EXCUSED", "MANUAL_EXCUSED"])
        rate = round((present + late) / total * 100.0, 1) if total > 0 else 0.0

        record_responses = [cls._serialize_record(r, student) for r in records]

        return StudentAttendanceSummary(
            student_id=student_id,
            total_sessions=total,
            present_sessions=present,
            late_sessions=late,
            absent_sessions=absent,
            excused_sessions=excused,
            attendance_rate_pct=rate,
            records=record_responses,
        )

    @staticmethod
    def _serialize_record(record: AttendanceRecord, student: Student) -> AttendanceRecordResponse:
        return AttendanceRecordResponse(
            id=record.id,
            session_id=record.session_id,
            student_id=record.student_id,
            student_name=f"{student.first_name} {student.last_name}" if student else "Unknown",
            student_code=student.student_code if student else "N/A",
            roll_number=student.roll_number if student else "N/A",
            status=record.status,
            source=record.source or "AI",
            confidence=record.confidence,
            first_seen=record.first_seen,
            last_seen=record.last_seen,
            track_id=record.track_id,
            liveness_score=record.liveness_score,
            remarks=record.remarks,
            created_at=record.created_at,
            updated_at=record.updated_at,
        )
