from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.api.v1.student_portal import linked_student
from backend.app.core.security import require_roles
from backend.app.core.teacher_access import assigned_classes
from backend.app.database.session import get_db
from backend.app.models.academic_records import AcademicMark, Assessment, MarkHistory
from backend.app.models.entities import (
    ClassSection,
    ClassSubject,
    Student,
    Subject,
    User,
    utc_now,
)

router = APIRouter(prefix="/assessments", tags=["Assessments"])
staff = require_roles("ADMIN", "FACULTY")
student_role = require_roles("STUDENT")
Kind = Literal[
    "Class Test 1",
    "Class Test 2",
    "Unit Test",
    "Internal Assessment",
    "Practical Examination",
    "Mid-Term Examination",
    "Final Examination",
    "Assignment",
]


class AssessmentInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    class_id: str
    subject_id: str
    title: str = Field(min_length=1, max_length=128)
    kind: Kind
    academic_year: str = Field(min_length=1, max_length=32)
    maximum: Decimal = Field(gt=0, max_digits=9, decimal_places=2)
    weight: Decimal | None = Field(default=None, gt=0, max_digits=9, decimal_places=2)


class MarkInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    student_id: str
    status: Literal["SCORED", "ABSENT", "EXEMPT", "UNENTERED"]
    score: Decimal | None = Field(default=None, ge=0, max_digits=9, decimal_places=2)
    grade: str = Field(default="", max_length=20)
    remarks: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def validate_score(self):
        if (self.status == "SCORED") != (self.score is not None):
            raise ValueError("Only scored rows must include a numeric mark.")
        if self.status != "SCORED" and self.grade:
            raise ValueError("Only scored rows may include a grade.")
        return self


class SaveInput(BaseModel):
    version: int = Field(ge=1)
    rows: list[MarkInput] = Field(default_factory=list, max_length=5000)
    action: Literal["save", "submit", "publish", "return"] = "save"


def editable_classes(user):
    query = select(ClassSection).where(ClassSection.status == "ACTIVE")
    return (
        query.where(ClassSection.id.in_(assigned_classes(user.id)))
        if user.role == "FACULTY"
        else query
    )


def visible_assessments(user):
    query = select(Assessment)
    if user.role == "FACULTY":
        query = query.where(
            Assessment.owner_id == user.id,
            Assessment.class_id.in_(assigned_classes(user.id)),
        )
    return query


def mark_data(mark):
    return {
        "student_id": mark.student_id,
        "status": mark.status,
        "score": float(mark.score) if mark.score is not None else None,
        "grade": mark.grade,
        "remarks": mark.remarks,
    }


def assessment_data(assessment, section, subject):
    return {
        "id": assessment.id,
        "title": assessment.title,
        "kind": assessment.kind,
        "academic_year": assessment.academic_year,
        "maximum": float(assessment.maximum),
        "weight": float(assessment.weight),
        "status": assessment.status,
        "version": assessment.version,
        "published_at": assessment.published_at,
        "class_name": section.name,
        "division": section.section,
        "subject": subject.name,
        "subject_id": subject.id,
        "class_id": section.id,
    }


async def get_assessment(db, user, aid):
    row = await db.scalar(visible_assessments(user).where(Assessment.id == aid))
    if not row:
        raise HTTPException(404, "Assessment unavailable.")
    return row


@router.get("/options")
async def options(db: AsyncSession = Depends(get_db), user: User = Depends(staff)):
    sections = (
        await db.scalars(editable_classes(user).order_by(ClassSection.name))
    ).all()
    subjects = (
        await db.execute(
            select(ClassSubject.class_id, Subject.id, Subject.name)
            .join(Subject, Subject.id == ClassSubject.subject_id)
            .where(
                ClassSubject.class_id.in_([s.id for s in sections]),
                Subject.status == "ACTIVE",
            )
            .order_by(Subject.name)
        )
    ).all()
    return [
        {
            "id": s.id,
            "name": s.name,
            "division": s.section,
            "academic_year": s.academic_year,
            "subjects": [
                {"id": sid, "name": name} for cid, sid, name in subjects if cid == s.id
            ],
        }
        for s in sections
    ]


@router.get("/summary")
async def summary(db: AsyncSession = Depends(get_db), user: User = Depends(staff)):
    q = visible_assessments(user).where(
        Assessment.status == ("DRAFT" if user.role == "FACULTY" else "SUBMITTED")
    )
    return {
        "pending_submissions": await db.scalar(
            select(func.count()).select_from(q.subquery())
        )
    }


@router.get("/mine")
async def mine(db: AsyncSession = Depends(get_db), user: User = Depends(student_role)):
    sid = await linked_student(db, user)
    q = (
        select(Assessment, AcademicMark, ClassSection, Subject)
        .join(AcademicMark, AcademicMark.assessment_id == Assessment.id)
        .join(ClassSection, ClassSection.id == Assessment.class_id)
        .join(Subject, Subject.id == Assessment.subject_id)
        .where(
            AcademicMark.student_id == sid,
            Assessment.status == "PUBLISHED",
            AcademicMark.status != "UNENTERED",
        )
        .order_by(Assessment.published_at.desc(), Assessment.title)
    )
    return [
        {**assessment_data(a, c, s), **mark_data(m)}
        for a, m, c, s in (await db.execute(q)).all()
    ]


@router.get("")
async def assessments(db: AsyncSession = Depends(get_db), user: User = Depends(staff)):
    q = (
        visible_assessments(user)
        .add_columns(ClassSection, Subject)
        .join(ClassSection, ClassSection.id == Assessment.class_id)
        .join(Subject, Subject.id == Assessment.subject_id)
    )
    return [
        assessment_data(a, c, s)
        for a, c, s in (
            await db.execute(
                q.order_by(Assessment.academic_year.desc(), Assessment.title)
            )
        ).all()
    ]


@router.post("", status_code=201)
async def create(
    payload: AssessmentInput,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(staff),
):
    section = await db.scalar(
        editable_classes(user).where(ClassSection.id == payload.class_id)
    )
    if section is None:
        raise HTTPException(404, "Class unavailable.")
    subject = await db.scalar(
        select(Subject)
        .join(ClassSubject)
        .where(
            ClassSubject.class_id == section.id,
            Subject.id == payload.subject_id,
            Subject.status == "ACTIVE",
        )
    )
    if subject is None:
        raise HTTPException(422, "Choose an active subject assigned to this class.")
    roster = (
        await db.scalars(
            select(Student.id).where(
                Student.class_name == section.name,
                Student.department == section.department,
                Student.section == section.section,
                Student.status == "ACTIVE",
            )
        )
    ).all()
    if not roster:
        raise HTTPException(
            422, "Add students to the selected class and division first."
        )
    assessment = Assessment(
        **payload.model_dump(exclude={"weight"}),
        weight=payload.weight or payload.maximum,
        owner_id=user.id,
    )
    db.add(assessment)
    try:
        await db.flush()
        db.add_all(
            [
                AcademicMark(
                    assessment_id=assessment.id, student_id=sid, status="UNENTERED"
                )
                for sid in roster
            ]
        )
        db.add(
            MarkHistory(assessment_id=assessment.id, actor_id=user.id, action="CREATE")
        )
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            409, "This assessment already exists for this year, class and subject."
        )
    return assessment_data(assessment, section, subject)


@router.get("/{aid}")
async def detail(
    aid: str, db: AsyncSession = Depends(get_db), user: User = Depends(staff)
):
    a = await get_assessment(db, user, aid)
    q = (
        select(AcademicMark, Student)
        .join(Student, Student.id == AcademicMark.student_id)
        .where(AcademicMark.assessment_id == aid)
        .order_by(Student.roll_number, Student.last_name)
    )
    return {
        "version": a.version,
        "status": a.status,
        "rows": [
            {
                **mark_data(mark),
                "name": f"{st.first_name} {st.last_name}",
                "roll": st.roll_number,
            }
            for mark, st in (await db.execute(q)).all()
        ],
    }


@router.get("/{aid}/history")
async def history(
    aid: str, db: AsyncSession = Depends(get_db), user: User = Depends(staff)
):
    await get_assessment(db, user, aid)
    q = (
        select(MarkHistory, User.username)
        .join(User, User.id == MarkHistory.actor_id)
        .where(MarkHistory.assessment_id == aid)
        .order_by(MarkHistory.created_at.desc(), MarkHistory.id)
    )
    return [
        {
            "id": h.id,
            "student_id": h.student_id,
            "actor": actor,
            "action": h.action,
            "before": h.before,
            "after": h.after,
            "created_at": h.created_at,
        }
        for h, actor in (await db.execute(q)).all()
    ]


@router.put("/{aid}")
async def save(
    aid: str,
    payload: SaveInput,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(staff),
):
    a = await get_assessment(db, user, aid)
    if user.role != "ADMIN" and (
        a.status != "DRAFT" or payload.action not in {"save", "submit"}
    ):
        raise HTTPException(
            403, "Only administrators may review submitted or published marks."
        )
    if payload.action == "return" and a.status != "SUBMITTED":
        raise HTTPException(422, "Only submitted assessments can be returned.")
    if payload.action == "submit" and a.status != "DRAFT":
        raise HTTPException(422, "Only drafts may be submitted.")
    if payload.action == "publish" and a.status not in {"DRAFT", "SUBMITTED"}:
        raise HTTPException(422, "This assessment is already published.")
    if len({r.student_id for r in payload.rows}) != len(payload.rows):
        raise HTTPException(422, "Each student may occur only once.")
    locked = await db.execute(
        update(Assessment)
        .where(Assessment.id == aid, Assessment.version == payload.version)
        .values(version=Assessment.version + 1)
    )
    if locked.rowcount != 1:
        raise HTTPException(
            409, "Another editor changed this assessment. Reopen it before saving."
        )
    try:
        marks = {
            m.student_id: m
            for m in (
                await db.scalars(
                    select(AcademicMark).where(AcademicMark.assessment_id == aid)
                )
            ).all()
        }
        for row in payload.rows:
            mark = marks.get(row.student_id)
            if mark is None or (row.score is not None and row.score > a.maximum):
                raise HTTPException(
                    422,
                    "Choose a roster student and a mark within the assessment maximum.",
                )
            before = mark_data(mark)
            for key, value in row.model_dump(exclude={"student_id"}).items():
                setattr(mark, key, value)
            after = mark_data(mark)
            if before != after:
                db.add(
                    MarkHistory(
                        assessment_id=aid,
                        student_id=row.student_id,
                        actor_id=user.id,
                        action="CORRECT" if a.status == "PUBLISHED" else "EDIT",
                        before=before,
                        after=after,
                    )
                )
        if (payload.action in {"submit", "publish"} or a.status == "PUBLISHED") and any(
            m.status == "UNENTERED" for m in marks.values()
        ):
            raise HTTPException(
                422,
                "Enter a score, absent or exempt for every student before submission or publication.",
            )
        if payload.action != "save":
            next_status = {
                "submit": "SUBMITTED",
                "publish": "PUBLISHED",
                "return": "DRAFT",
            }[payload.action]
            db.add(
                MarkHistory(
                    assessment_id=aid,
                    actor_id=user.id,
                    action=payload.action.upper(),
                    before={"status": a.status},
                    after={"status": next_status},
                )
            )
            a.status = next_status
            if payload.action == "publish":
                a.published_at = utc_now()
        await db.commit()
    except HTTPException:
        await db.rollback()
        raise
    return {"version": a.version, "status": a.status}
