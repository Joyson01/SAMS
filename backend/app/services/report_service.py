import csv
import io
from collections import defaultdict
from datetime import date, timedelta
from typing import Any, Dict, List, Optional
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.app.core.teacher_access import assigned_classes
from backend.app.models.entities import AttendanceRecord, AttendanceSession, ClassSection, Student
from backend.app.schemas.reports import (
    ClassAttendanceSummary,
    DailyAttendanceTrend,
    DefaulterStudentSummary,
    InstitutionAnalyticsResponse,
)


def spreadsheet_cell(value: str) -> str:
    """Keep user-entered strings literal when a spreadsheet opens the CSV."""
    if value.startswith(("\t", "\r", "\n")) or value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


ATTENDANCE_COLUMNS = (
    "Record ID",
    "Session Code",
    "Subject",
    "Class",
    "Room",
    "Date",
    "Student Code",
    "Roll Number",
    "Student Name",
    "Department",
    "Status",
    "Confidence (%)",
    "First Seen",
    "Last Seen",
    "Remarks",
)


class ReportService:
    """Service generating institutional attendance analytics, trend charts, defaulter lists, and CSV exports."""

    @classmethod
    async def get_institution_analytics(
        cls,
        db: AsyncSession,
        start_date: Optional[date] = None,
        end_date: Optional[date] = None,
        department: Optional[str] = None,
        class_name: Optional[str] = None,
        teacher_id: str | None = None,
        subject: str | None = None,
    ) -> InstitutionAnalyticsResponse:
        """Computes comprehensive analytics across sessions, classes, and individual student histories."""
        if not end_date:
            end_date = date.today()
        if not start_date:
            start_date = end_date - timedelta(days=30)

        # 1. Query Total Enrolled Active Students
        student_query = select(
            Student.id, Student.first_name, Student.last_name, Student.student_code,
            Student.roll_number, Student.department, Student.class_name,
        ).where(Student.status == "ACTIVE")
        if teacher_id is not None:
            student_query = student_query.where(Student.class_name.in_(
                select(ClassSection.name).where(ClassSection.id.in_(assigned_classes(teacher_id)))
            ))
        if department:
            student_query = student_query.where(Student.department == department)
        if class_name:
            student_query = student_query.where(Student.class_name == class_name)

        student_res = await db.execute(student_query)
        all_students = student_res.all()
        total_students_enrolled = len(all_students)

        # 2. Query Sessions in date window
        session_query = select(AttendanceSession.id, AttendanceSession.class_name, AttendanceSession.scheduled_date).where(
            and_(
                AttendanceSession.status.in_(("ACTIVE", "PAUSED", "COMPLETED")),
                AttendanceSession.scheduled_date >= start_date,
                AttendanceSession.scheduled_date <= end_date,
            )
        )
        if teacher_id is not None:
            session_query = session_query.where(AttendanceSession.class_id.in_(assigned_classes(teacher_id)))
        if department:
            session_query = session_query.where(AttendanceSession.class_id.in_(
                select(ClassSection.id).where(ClassSection.department == department)
            ))
        if class_name:
            session_query = session_query.where(AttendanceSession.class_name == class_name)

        if subject:
            session_query = session_query.where(func.lower(AttendanceSession.subject) == subject.lower())

        session_res = await db.execute(session_query)
        sessions = session_res.all()
        total_sessions_conducted = len(sessions)

        # Aggregate marks before transferring them. Each group retains the dimensions
        # used by class, student and daily summaries, including historical class names.
        mark_dimensions = (
            AttendanceRecord.student_id, AttendanceSession.class_name,
            AttendanceSession.scheduled_date, AttendanceRecord.status,
        )
        records_query = (
            select(*mark_dimensions, func.count().label("count_marks"))
            .join_from(AttendanceRecord, AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
            .where(AttendanceSession.scheduled_date.between(start_date, end_date))
            .group_by(*mark_dimensions)
        )
        if teacher_id is not None:
            records_query = records_query.where(AttendanceSession.class_id.in_(assigned_classes(teacher_id)))
        if department:
            records_query = records_query.join(Student, AttendanceRecord.student_id == Student.id).where(
                Student.department == department
            )
        if class_name:
            records_query = records_query.where(AttendanceSession.class_name == class_name)
        if subject:
            records_query = records_query.where(func.lower(AttendanceSession.subject) == subject.lower())
        records = (await db.execute(records_query)).all()

        # 4. Aggregations
        present_count = 0
        late_count = 0

        # Class breakdown: class_name -> {present, late, absent, sessions: set(), students: set()}
        class_stats: Dict[str, Dict[str, Any]] = defaultdict(
            lambda: {"present": 0, "late": 0, "absent": 0, "total_marks": 0, "sessions": set(), "students": set(), "dept": ""}
        )

        # Daily trends: date -> {present, late, absent, sessions: set()}
        daily_stats: Dict[date, Dict[str, Any]] = defaultdict(
            lambda: {"present": 0, "late": 0, "absent": 0, "total_marks": 0, "sessions": set()}
        )

        # Student attendance counter: student_id -> {present, late, absent, total_sessions}
        student_counters: Dict[str, Dict[str, Any]] = defaultdict(
            lambda: {"present": 0, "late": 0, "absent": 0, "total": 0, "obj": None}
        )

        for st in all_students:
            student_counters[st.id]["obj"] = st
            class_stats[st.class_name]["students"].add(st.id)
            class_stats[st.class_name]["dept"] = st.department

        for s in sessions:
            daily_stats[s.scheduled_date]["sessions"].add(s.id)
            class_stats[s.class_name]["sessions"].add(s.id)

        total_records_count = 0
        for student_id, recorded_class, recorded_day, status, count in records:
            class_row = class_stats[recorded_class]
            day_row = daily_stats[recorded_day]
            student_row = student_counters[student_id]
            status = status.upper()
            if status in ("PRESENT", "MANUAL_PRESENT"):
                category = "present"
                present_count += count
            elif status == "LATE":
                category = "late"
                late_count += count
            elif status in ("ABSENT", "MANUAL_ABSENT"):
                category = "absent"
            else:
                # Excused marks remain in the existing attendance-rate denominator.
                # They must never be displayed as absences.
                category = None
            if category is not None:
                class_row[category] += count
                day_row[category] += count
                student_row[category] += count
            class_row["total_marks"] += count
            day_row["total_marks"] += count
            student_row["total"] += count
            total_records_count += count

        overall_rate = (
            round((present_count + late_count) / total_records_count * 100.0, 1)
            if total_records_count > 0
            else 0.0
        )

        # Build Class Summaries
        class_summaries: List[ClassAttendanceSummary] = []
        for c_name, c_data in sorted(class_stats.items()):
            c_present = c_data["present"]
            c_late = c_data["late"]
            c_absent = c_data["absent"]
            c_total = c_data["total_marks"]
            c_rate = round((c_present + c_late) / c_total * 100.0, 1) if c_total > 0 else 0.0

            class_summaries.append(
                ClassAttendanceSummary(
                    class_name=c_name,
                    department=c_data["dept"] or "General",
                    total_sessions=len(c_data["sessions"]),
                    total_students_enrolled=len(c_data["students"]),
                    present_count=c_present,
                    late_count=c_late,
                    absent_count=c_absent,
                    avg_attendance_pct=c_rate,
                )
            )

        # Build Daily Trends
        daily_trends: List[DailyAttendanceTrend] = []
        for d_date in sorted(daily_stats.keys()):
            d_data = daily_stats[d_date]
            d_p = d_data["present"]
            d_l = d_data["late"]
            d_a = d_data["absent"]
            d_total = d_data["total_marks"]
            d_rate = round((d_p + d_l) / d_total * 100.0, 1) if d_total > 0 else 0.0

            daily_trends.append(
                DailyAttendanceTrend(
                    record_date=d_date,
                    total_sessions=len(d_data["sessions"]),
                    present_count=d_p,
                    late_count=d_l,
                    absent_count=d_a,
                    attendance_pct=d_rate,
                )
            )

        # Build Defaulters and Perfect Attendees
        defaulters: List[DefaulterStudentSummary] = []
        perfect_attendance_count = 0

        for s_id, s_data in student_counters.items():
            st_obj = s_data["obj"]
            if not st_obj:
                continue

            s_tot = s_data["total"]
            s_att = s_data["present"] + s_data["late"]

            if s_tot == 0:
                continue

            s_rate = round(s_att / s_tot * 100.0, 1)

            if s_rate >= 100.0:
                perfect_attendance_count += 1
            elif s_rate < 75.0:
                defaulters.append(
                    DefaulterStudentSummary(
                        student_id=s_id,
                        student_name=f"{st_obj.first_name} {st_obj.last_name}",
                        student_code=st_obj.student_code,
                        roll_number=st_obj.roll_number,
                        department=st_obj.department,
                        class_name=st_obj.class_name,
                        total_sessions=s_tot,
                        attended_sessions=s_att,
                        attendance_pct=s_rate,
                        is_critical=s_rate < 65.0,
                    )
                )

        # Sort defaulters ascending by attendance percentage (worst first)
        defaulters.sort(key=lambda item: item.attendance_pct)

        return InstitutionAnalyticsResponse(
            overall_attendance_rate_pct=overall_rate,
            total_sessions_conducted=total_sessions_conducted,
            total_students_enrolled=total_students_enrolled,
            defaulter_students_count=len(defaulters),
            perfect_attendance_count=perfect_attendance_count,
            class_breakdowns=class_summaries,
            daily_trends=daily_trends,
            defaulters=defaulters,
        )

    @classmethod
    async def get_attendance_export_rows(
        cls,
        db: AsyncSession,
        session_id: Optional[str] = None,
        class_name: Optional[str] = None,
        start_date: Optional[date] = None,
        end_date: Optional[date] = None,
        teacher_id: str | None = None,
        subject: str | None = None,
    ) -> list[list[str]]:
        query = (
            select(AttendanceRecord)
            .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
            .join(Student, AttendanceRecord.student_id == Student.id)
            .options(selectinload(AttendanceRecord.session), selectinload(AttendanceRecord.student))
        )
        filters = []
        if teacher_id is not None:
            filters.append(AttendanceSession.class_id.in_(assigned_classes(teacher_id)))
        if session_id:
            filters.append(AttendanceRecord.session_id == session_id)
        if class_name:
            filters.append(AttendanceSession.class_name == class_name)
        if start_date:
            filters.append(AttendanceSession.scheduled_date >= start_date)
        if end_date:
            filters.append(AttendanceSession.scheduled_date <= end_date)

        if subject:
            filters.append(func.lower(AttendanceSession.subject) == subject.lower())

        query = query.where(*filters)

        query = query.order_by(AttendanceSession.scheduled_date.desc(), Student.roll_number.asc())
        records = (await db.execute(query)).scalars().all()

        rows = []
        for r in records:
            st = r.student
            sess = r.session
            row = [
                r.id,
                sess.session_code if sess else "N/A",
                sess.subject if sess else "N/A",
                sess.class_name if sess else "N/A",
                sess.room if sess else "N/A",
                sess.scheduled_date.isoformat() if sess else "N/A",
                st.student_code if st else "N/A",
                st.roll_number if st else "N/A",
                f"{st.first_name} {st.last_name}" if st else "N/A",
                st.department if st else "N/A",
                r.status,
                f"{r.confidence * 100:.1f}" if r.confidence > 0 else "0.0",
                r.first_seen.strftime("%H:%M:%S") if r.first_seen else "N/A",
                r.last_seen.strftime("%H:%M:%S") if r.last_seen else "N/A",
                r.remarks or "",
            ]
            rows.append(row)
        return rows

    @classmethod
    async def export_attendance_csv(
        cls,
        db: AsyncSession,
        session_id: str | None = None,
        class_name: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        teacher_id: str | None = None,
        subject: str | None = None,
    ) -> str:
        rows = await cls.get_attendance_export_rows(
            db,
            session_id=session_id,
            class_name=class_name,
            start_date=start_date,
            end_date=end_date,
            teacher_id=teacher_id,
            subject=subject,
        )
        return attendance_csv(rows)


def attendance_csv(rows: list[list[str]]) -> str:
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(ATTENDANCE_COLUMNS)
    writer.writerows([spreadsheet_cell(value) for value in row] for row in rows)
    return output.getvalue()


def attendance_xlsx(rows: list[list[str]]) -> bytes:
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell
    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

    workbook = Workbook(write_only=True)
    sheet = workbook.create_sheet("Attendance")
    sheet.freeze_panes = "A2"
    sheet.append(ATTENDANCE_COLUMNS)
    confidence_index = ATTENDANCE_COLUMNS.index("Confidence (%)")
    for row in rows:
        cells = []
        for index, value in enumerate(row):
            if index == confidence_index:
                cells.append(float(value))
                continue
            cell = WriteOnlyCell(sheet, value=ILLEGAL_CHARACTERS_RE.sub("", value))
            cell.data_type = "s"
            cells.append(cell)
        sheet.append(cells)
    output = io.BytesIO()
    workbook.save(output)
    return output.getvalue()


def attendance_pdf(rows: list[list[str]]) -> bytes:
    from html import escape

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, TableStyle

    output = io.BytesIO()
    document = SimpleDocTemplate(
        output, pagesize=landscape(A4), leftMargin=30, rightMargin=30, title="Attendance Report"
    )
    styles = getSampleStyleSheet()
    styles["BodyText"].fontSize = 8
    styles["BodyText"].leading = 10
    story = [Paragraph("Attendance Report", styles["Title"])]
    columns = ("Date", "Class", "Subject", "Roll Number", "Student Name", "Status")
    column_indexes = [ATTENDANCE_COLUMNS.index(column) for column in columns]
    if not rows:
        story.append(Paragraph("No attendance records match these filters.", styles["Normal"]))
    else:
        table_rows = [columns]
        table_rows.extend(
            [Paragraph(escape(row[index]), styles["BodyText"]) for index in column_indexes]
            for row in rows
        )
        table = LongTable(table_rows, colWidths=[75, 95, 175, 90, 205, 125], repeatRows=1)
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E2E8F0")),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ]))
        story.append(table)
    document.build(story)
    return output.getvalue()
