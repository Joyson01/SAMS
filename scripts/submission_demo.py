"""Run the submission preview on localhost with disposable fictional records."""

import argparse
import asyncio
import os
from pathlib import Path
from secrets import token_urlsafe
from tempfile import TemporaryDirectory


async def seed_demo() -> None:
    from sqlalchemy import select

    import backend.app.models  # noqa: F401
    from backend.app.core.security import hash_password
    from backend.app.database.session import AsyncSessionLocal, get_engine, init_db_schema
    from backend.app.models.academic_records import AcademicMark, Assessment
    from backend.app.models.entities import ClassSection, Student, Subject, TeacherClassAssignment, User, UserStudentLink, utc_now
    from backend.app.models.semester_result import SemesterResult
    from scripts.seed_demo_data import seed_records

    await init_db_schema()
    async with AsyncSessionLocal() as db:
        await seed_records(db)
        subject = await db.scalar(select(Subject).where(Subject.code == "DEMO-CS"))
        demo_class = await db.scalar(select(ClassSection).where(ClassSection.name == "DEMO-A"))
        teacher = User(
            username="demo3001", email="demo-teacher@example.com", full_name="Demo Teacher",
            role="FACULTY", department=demo_class.department, password_hash=hash_password("3001"),
        )
        db.add(teacher)
        await db.flush()
        db.add(TeacherClassAssignment(teacher_id=teacher.id, class_id=demo_class.id))
        assessment = Assessment(
            class_id=demo_class.id, subject_id=subject.id, owner_id=teacher.id,
            academic_year=subject.academic_year, title="Demo assessment", kind="Internal Assessment",
            maximum=100, weight=100, status="PUBLISHED", published_at=utc_now(),
        )
        db.add(assessment)
        await db.flush()

        for code, username, marks in (("DEMO-001", "demo2002", 84), ("DEMO-002", "demo2003", 91)):
            student = await db.scalar(select(Student).where(Student.student_code == code))
            user = User(
                username=username, email=student.email, full_name=f"{student.first_name} {student.last_name}",
                role="STUDENT", department=student.department, password_hash=hash_password(username[-4:]),
            )
            db.add(user)
            await db.flush()
            db.add(UserStudentLink(user_id=user.id, student_id=student.id))
            db.add(SemesterResult(
                student_id=student.id, subject_id=subject.id, academic_year=subject.academic_year,
                semester=subject.semester, marks=marks, maximum=100,
            ))
            db.add(AcademicMark(assessment_id=assessment.id, student_id=student.id, status="SCORED", score=marks))
        third_student = await db.scalar(select(Student).where(Student.student_code == "DEMO-003"))
        db.add(AcademicMark(assessment_id=assessment.id, student_id=third_student.id, status="SCORED", score=76))
        await db.commit()
    await get_engine().dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8021)
    args = parser.parse_args()
    frontend = Path(__file__).resolve().parents[1] / "frontend" / "dist" / "index.html"
    if not frontend.is_file():
        parser.error("Build the frontend with npm --prefix frontend run build first.")

    with TemporaryDirectory(prefix="sams-submission-") as directory:
        database_url = f"sqlite+aiosqlite:///{Path(directory) / 'demo.db'}"
        os.environ.update({
            "ENVIRONMENT": "demo", "DEBUG": "false", "AUTH_BYPASS": "false",
            "DATABASE_URL": database_url, "SQLITE_FALLBACK_URL": database_url,
            "DATABASE_SYNC_URL": "", "DATABASE_FALLBACK_SQLITE": "false",
            "SECRET_KEY": token_urlsafe(32), "BIOMETRIC_KEY": "", "BOOTSTRAP_TOKEN": "",
            "PYTHON_DOTENV_DISABLED": "1", "ENROLLMENT_IMAGE_DIR": str(Path(directory) / "enrollment"),
            "MODEL_STORAGE_DIR": str(Path(directory) / "models"),
            "BIOMETRIC_LOCAL_KEY_FILE": str(Path(directory) / "biometric.key"),
        })
        os.chdir(directory)
        asyncio.run(seed_demo())

        import uvicorn

        # The preview covers sign-in and academic data without downloading recognition models.
        uvicorn.run("backend.app.main:app", host="127.0.0.1", port=args.port, lifespan="off")


if __name__ == "__main__":
    main()
