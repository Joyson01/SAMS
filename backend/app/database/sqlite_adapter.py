"""
SQLite Direct Database Adapter for JOJIPA-SAMS.
Provides thread-safe direct SQLite operations for low-latency frame-by-frame lookups,
presence verification, and attendance marking with structured logging.
"""

import json
import logging
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

logger = logging.getLogger("jojipa_sams.sqlite_adapter")

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent.parent


def _resolve_db_path() -> Path:
    """Use the same SQLite file as the SQLAlchemy engine (settings.DATABASE_URL).

    For a non-SQLite database the adapter is disabled: it returns a path that never
    exists, so every helper below reports "not initialized" instead of writing
    attendance into an unrelated local file.
    """
    from sqlalchemy.engine import make_url
    from backend.app.core.config import settings

    url = make_url(settings.DATABASE_URL)
    if not url.drivername.startswith("sqlite") or not url.database or url.database == ":memory:":
        logger.warning("Direct SQLite adapter disabled: DATABASE_URL is not a SQLite file.")
        return PROJECT_ROOT / "data" / ".sqlite-adapter-disabled"
    return Path(url.database).expanduser().resolve()


DB_PATH = _resolve_db_path()


def get_db_path() -> Path:
    return DB_PATH


import threading

_thread_local = threading.local()


def _get_connection() -> sqlite3.Connection:
    """Returns a thread-local cached SQLite connection with WAL mode for better concurrency."""
    conn = getattr(_thread_local, 'connection', None)
    if conn is not None:
        try:
            conn.execute("SELECT 1")
            return conn
        except Exception:
            conn = None

    conn = sqlite3.connect(str(DB_PATH), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=5000")
    _thread_local.connection = conn
    return conn


def get_all_students() -> Dict[str, str]:
    """
    Returns a mapping of student identifier (ID or student_code) -> Full Name.
    Keyed by both student UUID and student_code for maximum compatibility.
    """
    mapping: Dict[str, str] = {}
    if not DB_PATH.is_file():
        return mapping

    try:
        conn = _get_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT id, student_code, first_name, last_name FROM students WHERE status = 'ACTIVE' OR status IS NULL")
        for row in cursor.fetchall():
            s_id = str(row["id"])
            s_code = str(row["student_code"]) if row["student_code"] else ""
            full_name = f"{row['first_name']} {row['last_name']}".strip()
            mapping[s_id] = full_name
            if s_code:
                mapping[s_code] = full_name
    except Exception as e:
        logger.warning("Could not query the SQLite student list (%s)", type(e).__name__)

    return mapping


def get_student_details(identifier: str) -> Optional[Dict[str, Any]]:
    """Fetches student record by ID or student_code."""
    if not DB_PATH.is_file():
        return None

    try:
        conn = _get_connection()
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, student_code, roll_number, first_name, last_name, class_name FROM students WHERE id = ? OR student_code = ?",
            (identifier, identifier),
        )
        row = cursor.fetchone()
        if row:
            return {
                "id": str(row["id"]),
                "student_code": str(row["student_code"]),
                "roll_number": str(row["roll_number"]),
                "name": f"{row['first_name']} {row['last_name']}".strip(),
                "class_name": str(row["class_name"]),
            }
    except Exception as e:
        logger.warning("Could not fetch student details from SQLite (%s)", type(e).__name__)

    return None


def is_marked_present(student_id: str, session_id: str) -> bool:
    """Checks whether a student is already marked present or late for this session."""
    if not DB_PATH.is_file() or not session_id:
        return False

    try:
        conn = _get_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT id FROM students WHERE id = ? OR student_code = ?", (student_id, student_id))
        st_row = cursor.fetchone()
        resolved_st_id = str(st_row["id"]) if st_row else student_id

        cursor.execute(
            "SELECT id, status FROM attendance_records WHERE session_id = ? AND student_id = ?",
            (session_id, resolved_st_id),
        )
        row = cursor.fetchone()
        
        if not row:
            return False
            
        return str(row["status"]).upper() in [
            "PRESENT", "MANUAL_PRESENT", "LATE", "MANUAL_LATE", "EXCUSED", "MANUAL_EXCUSED", "REVIEW_REQUIRED"
        ]
    except Exception as e:
        logger.warning("Could not check attendance from SQLite (%s)", type(e).__name__)
        return False


def mark_attendance(
    student_id: str,
    session_id: str,
    status: str = "PRESENT",
    confidence: float = 1.0,
    source: str = "MEDIA_IMAGE",
    remarks: str = "Marked via InsightFace Recognition",
) -> Dict[str, Any]:
    """Marks attendance record for a student in a session with atomic UPSERT duplicate protection and ABSENT recovery."""
    if not DB_PATH.is_file() or not session_id:
        return {"success": False, "error": "Database not initialized or invalid session"}

    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        conn = _get_connection()
        cursor = conn.cursor()

        # Resolve student ID (still needed for student_code lookups)
        cursor.execute("SELECT id, first_name, last_name, student_code, roll_number FROM students WHERE id = ? OR student_code = ?", (student_id, student_id))
        st_row = cursor.fetchone()
        if not st_row:
            return {"success": False, "error": f"Student '{student_id}' not found"}

        resolved_st_id = str(st_row["id"])
        st_name = f"{st_row['first_name']} {st_row['last_name']}".strip()

        # Check existing record status before UPSERT
        cursor.execute(
            "SELECT id, status FROM attendance_records WHERE session_id = ? AND student_id = ?",
            (session_id, resolved_st_id),
        )
        prev_row = cursor.fetchone()
        prev_status = str(prev_row["status"]).upper() if prev_row else None

        rec_id = str(uuid.uuid4())
        meta_json = json.dumps({
            "source": source,
            "confidence": float(confidence),
            "engine": "insightface_buffalo_l",
            "timestamp": now_iso,
        })

        # Atomic UPSERT: INSERT new record or UPDATE existing one
        # Uses the unique constraint on (session_id, student_id)
        cursor.execute(
            """
            INSERT INTO attendance_records
            (id, session_id, student_id, status, source, first_seen, last_seen, confidence, liveness_score, verification_metadata, remarks, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(session_id, student_id) DO UPDATE SET
                last_seen = excluded.last_seen,
                confidence = MAX(attendance_records.confidence, excluded.confidence),
                updated_at = excluded.updated_at,
                first_seen = CASE
                    WHEN attendance_records.status IN ('ABSENT', 'MANUAL_ABSENT', 'NOT_DETECTED') THEN excluded.first_seen
                    ELSE attendance_records.first_seen
                END,
                status = CASE
                    WHEN attendance_records.status IN ('ABSENT', 'MANUAL_ABSENT', 'NOT_DETECTED') THEN excluded.status
                    WHEN attendance_records.status = 'REVIEW_REQUIRED' AND excluded.status = 'PRESENT' THEN 'PRESENT'
                    ELSE attendance_records.status
                END
            """,
            (
                rec_id,
                session_id,
                resolved_st_id,
                status,
                source,
                now_iso,
                now_iso,
                float(confidence),
                1.0,
                meta_json,
                remarks,
                now_iso,
                now_iso,
            ),
        )

        conn.commit()

        is_recovered = (prev_status in ["ABSENT", "MANUAL_ABSENT", "NOT_DETECTED"]) or (prev_status == "REVIEW_REQUIRED" and status == "PRESENT")
        is_marked = (prev_status is None) or is_recovered

        return {
            "success": True,
            "alreadyPresent": not is_marked,
            "attendanceMarked": is_marked,
            "studentId": resolved_st_id,
            "studentName": st_name,
            "status": status if is_marked else (prev_status or status),
        }
    except Exception as e:
        logger.error("Could not mark attendance in SQLite (%s)", type(e).__name__)
        return {"success": False, "error": str(e)}

