import asyncio
from io import BytesIO
from PIL import Image, ImageOps
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, File, UploadFile, Response, Form
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.api.v1.student_portal import linked_student
from backend.app.core.security import require_roles
from backend.app.database.session import get_db
from backend.app.models.entities import Student, StudentPortalDetails, User
from backend.app.models.student_profile import StudentProfileExtension
from backend.app.services.audit_service import record_activity
from backend.app.services.enrollment_service import remove_face_data

def private_response(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(prefix="/student-profiles", tags=["Student profiles"], dependencies=[Depends(private_response)])
student_only = require_roles("STUDENT")
admin_only = require_roles("ADMIN")
AvatarChoice = Literal["/assets/student-avatars/cat.webp", "/assets/student-avatars/otter.webp"]


class PersonalChanges(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    alternate_email: EmailStr | None = None
    gender: str | None = Field(None, max_length=64)
    residence_address: str | None = Field(None, max_length=500)
    mobile_number: str | None = Field(None, pattern=r"^\+?[0-9]{7,15}$")
    avatar_url: AvatarChoice | None = None


class AdministrativeChanges(PersonalChanges):
    birth_date: date | None = None
    joined_on: date | None = None
    admission_number: str | None = Field(None, max_length=64)
    admission_academic_year: int | None = Field(None, ge=1900, le=2200)

    @field_validator("birth_date", "joined_on")
    @classmethod
    def historical_date(cls, value):
        if value and value > date.today():
            raise ValueError("Choose today's date or an earlier date.")
        return value


class Consent(BaseModel):
    accepted: Literal[True]


async def records(db, sid, *, lock=False):
    query = select(Student).where(Student.id == sid)
    student = await db.scalar(query.with_for_update() if lock else query)
    if not student:
        raise HTTPException(404, "Student record not found.")
    ext = await db.get(StudentProfileExtension, sid) or StudentProfileExtension(student_id=sid)
    details = await db.get(StudentPortalDetails, sid) or StudentPortalDetails(student_id=sid)
    return student, ext, details


def view(student, ext, details):
    return dict(full_name=f"{student.first_name} {student.last_name}".strip(), avatar_url=student.avatar_url,
                has_picture=bool(ext.profile_picture), student_id=student.student_code, primary_email=details.college_email or student.email,
                alternate_email=ext.alternate_email, gender=ext.gender, birth_date=ext.birth_date,
                mobile_number=details.mobile_number, residence_address=ext.residence_address,
                class_name=student.class_name, division=student.section, roll_number=student.roll_number,
                department=student.department, branch=details.branch, semester=details.current_semester, discipline=details.discipline,
                admission_number=ext.admission_number, admission_academic_year=details.admission_academic_year,
                joined_on=ext.joined_on, status=student.status, biometric_consent_at=ext.biometric_consent_at)


async def change(db, sid, actor, payload, picture_data=None):
    student, ext, details = await records(db, sid, lock=True)
    changes = payload.model_dump(exclude_unset=True)
    for key, value in changes.items():
        target = student if key == "avatar_url" else details if key in {"mobile_number", "admission_academic_year"} else ext
        setattr(target, key, value)
    if ext.birth_date and ext.joined_on and ext.joined_on < ext.birth_date:
        raise HTTPException(422, "Date of joining must be on or after the birth date.")
    if "avatar_url" in changes:
        ext.profile_picture = None
    if picture_data is not None:
        ext.profile_picture = picture_data
        record_activity(db, actor, "UPDATE_PROFILE_PICTURE", "Student", sid)
    if "birth_date" in changes:
        ext.biometric_consent_at = ext.biometric_consent_by = None
    db.add_all([ext, details])
    record_activity(db, actor, "EDIT_STUDENT_PROFILE", "Student", sid, metadata={"fields": ",".join(sorted(changes))})
    await db.commit()
    return view(student, ext, details)


@router.get("/me")
async def own(db: AsyncSession = Depends(get_db), actor: User = Depends(student_only)):
    return view(*await records(db, await linked_student(db, actor)))


@router.patch("/me")
async def update_own(payload: PersonalChanges, db: AsyncSession = Depends(get_db), actor: User = Depends(student_only)):
    return await change(db, await linked_student(db, actor), actor, payload)


@router.delete("/me/biometric")
async def withdraw(db: AsyncSession = Depends(get_db), actor: User = Depends(student_only)):
    return await remove_face_data(db, await linked_student(db, actor), actor.id)


@router.get("/{sid}")
async def administrative(sid: str, db: AsyncSession = Depends(get_db), actor: User = Depends(admin_only)):
    return view(*await records(db, sid))


@router.patch("/{sid}")
async def update_administrative(sid: str, payload: AdministrativeChanges, db: AsyncSession = Depends(get_db),
                                actor: User = Depends(admin_only)):
    return await change(db, sid, actor, payload)


@router.post("/{sid}/consent")
async def consent(sid: str, payload: Consent, db: AsyncSession = Depends(get_db),
                  actor: User = Depends(require_roles("ADMIN", "STUDENT"))):
    if actor.role == "STUDENT":
        if sid != "me":
            raise HTTPException(403, "You can only consent for your own profile.")
        sid = await linked_student(db, actor)
    student, ext, details = await records(db, sid, lock=True)
    today = date.today()
    dob = ext.birth_date
    adult = dob and today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day)) >= 18
    if actor.role == "STUDENT" and not adult and not ext.biometric_consent_at:
        raise HTTPException(403, "Ask the college office to verify the required guardian authorization before enrollment.")
    if not ext.biometric_consent_at:
        ext.biometric_consent_at = datetime.now(timezone.utc)
        ext.biometric_consent_by = actor.id
        db.add(ext)
        record_activity(db, actor, "VERIFY_BIOMETRIC_AUTHORIZATION" if actor.role == "ADMIN" else "CONSENT_TO_BIOMETRICS", "Student", sid)
        await db.commit()
    return view(student, ext, details)


@router.get("/{sid}/picture")
async def picture(sid: str, db: AsyncSession = Depends(get_db),
                  actor: User = Depends(require_roles("ADMIN", "STUDENT"))):
    if actor.role == "STUDENT":
        if sid != "me":
            raise HTTPException(403, "You can only view your own private profile picture.")
        sid = await linked_student(db, actor)
    data = await db.scalar(select(StudentProfileExtension.profile_picture).where(StudentProfileExtension.student_id == sid))
    if not data:
        raise HTTPException(404, "No profile picture on file.")
    return Response(data, media_type="image/jpeg", headers={"Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"})


def thumbnail(data: bytes) -> bytes:
    try:
        with Image.open(BytesIO(data)) as source:
            if source.format not in {"JPEG", "PNG", "WEBP"} or source.width * source.height > 12000000:
                raise ValueError
            source.thumbnail((400,400))
            image = ImageOps.exif_transpose(source).convert("RGB")
            result = BytesIO()
            image.save(result, "JPEG", quality=85)
            return result.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError) as error:
        raise HTTPException(422, "Choose a JPEG, PNG or WebP picture under 12 megapixels.") from error


@router.put("/{sid}/picture")
async def upload_picture(sid: str, file: UploadFile = File(...), changes: str = Form("{}"), db: AsyncSession = Depends(get_db),
                         actor: User = Depends(require_roles("ADMIN", "STUDENT"))):
    if actor.role == "STUDENT":
        if sid != "me":
            raise HTTPException(403, "You can only change your own private profile picture.")
        sid = await linked_student(db, actor)
    data = await file.read(2 * 1024 * 1024 + 1)
    if len(data) > 2 * 1024 * 1024:
        raise HTTPException(413, "Choose a picture under 2 MB.")
    encoded = await asyncio.to_thread(thumbnail, data)
    schema = AdministrativeChanges if actor.role == "ADMIN" else PersonalChanges
    try:
        payload = schema.model_validate_json(changes)
    except ValidationError as error:
        raise HTTPException(422, "Check the profile fields and try again.") from error
    return await change(db, sid, actor, payload, picture_data=encoded)
