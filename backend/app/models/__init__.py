from backend.app.models.classroom import ClassmateMessage, ClassroomPost
from backend.app.models.semester_result import SemesterResult
from backend.app.models.entities import (
    User,
    Student,
    FaceProfile,
    AttendanceSession,
    AttendanceRecord,
    Camera,
    RecognitionEvent,
    AuditLog,
    SyncQueue,
)

__all__ = [
    "ClassroomPost",
    "ClassmateMessage",
    "SemesterResult",
    "User",
    "Student",
    "FaceProfile",
    "AttendanceSession",
    "AttendanceRecord",
    "Camera",
    "RecognitionEvent",
    "AuditLog",
    "SyncQueue",
]


from backend.app.models import academic_records, chat_group, student_profile, teaching  # noqa: F401
