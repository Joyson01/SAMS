"""Build the academic foundations and attendance anomaly schema.

Revision ID: 39ffa3306d5f
Revises: f59139c4500e
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "39ffa3306d5f"
down_revision = "f59139c4500e"
branch_labels = None
depends_on = None

JSON_TYPE = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
NAMING = {"uq": "%(table_name)s_%(column_0_name)s_key"}


def _create_foundation_tables() -> None:
    op.create_table(
        'classes',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('name', sa.String(length=64), nullable=False),
        sa.Column('department', sa.String(length=64), nullable=False),
        sa.Column('effective_from', sa.String(length=32), nullable=True),
        sa.Column('year', sa.Integer(), nullable=False),
        sa.Column('semester', sa.Integer(), nullable=False),
        sa.Column('section', sa.String(length=16), nullable=False),
        sa.Column('academic_year', sa.String(length=32), nullable=False),
        sa.Column('status', sa.String(length=32), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_classes_department', 'classes', ['department'], unique=False)
    op.create_index('ix_classes_name', 'classes', ['name'], unique=True)
    op.create_index('ix_classes_status', 'classes', ['status'], unique=False)

    op.create_table(
        'subjects',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('code', sa.String(length=32), nullable=False),
        sa.Column('name', sa.String(length=128), nullable=False),
        sa.Column('short_name', sa.String(length=32), nullable=True),
        sa.Column('vertical', sa.String(length=32), nullable=True),
        sa.Column('department', sa.String(length=64), nullable=False),
        sa.Column('theory_hours', sa.Integer(), nullable=False),
        sa.Column('tutorial_hours', sa.Integer(), nullable=False),
        sa.Column('practical_hours', sa.Integer(), nullable=False),
        sa.Column('theory_credits', sa.Integer(), nullable=False),
        sa.Column('tutorial_credits', sa.Integer(), nullable=False),
        sa.Column('practical_credits', sa.Integer(), nullable=False),
        sa.Column('credits', sa.Integer(), nullable=False),
        sa.Column('semester', sa.Integer(), nullable=False),
        sa.Column('academic_year', sa.String(length=32), nullable=False),
        sa.Column('status', sa.String(length=32), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_subjects_code', 'subjects', ['code'], unique=True)
    op.create_index('ix_subjects_department', 'subjects', ['department'], unique=False)
    op.create_index('ix_subjects_status', 'subjects', ['status'], unique=False)
    op.create_index('ix_subjects_vertical', 'subjects', ['vertical'], unique=False)

    op.create_table(
        'auth_sessions',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('user_id', sa.String(36), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('revoked_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_auth_sessions_user_id', 'auth_sessions', ['user_id'], unique=False)

    op.create_table(
        'batches',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('class_id', sa.String(36), nullable=False),
        sa.Column('name', sa.String(length=32), nullable=False),
        sa.Column('description', sa.String(length=128), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['class_id'], ['classes.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('class_id', 'name', name='uq_class_batch_name'),
    )
    op.create_index('ix_batches_class_id', 'batches', ['class_id'], unique=False)
    op.create_index('ix_batches_name', 'batches', ['name'], unique=False)

    op.create_table(
        'class_subjects',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('class_id', sa.String(36), nullable=False),
        sa.Column('subject_id', sa.String(36), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['class_id'], ['classes.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['subject_id'], ['subjects.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('class_id', 'subject_id', name='uq_class_subject'),
    )
    op.create_index('ix_class_subjects_class_id', 'class_subjects', ['class_id'], unique=False)
    op.create_index('ix_class_subjects_subject_id', 'class_subjects', ['subject_id'], unique=False)

    op.create_table(
        'mobile_pairing_sessions',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('camera_id', sa.String(36), nullable=False),
        sa.Column('token', sa.String(length=64), nullable=False),
        sa.Column('status', sa.String(length=32), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('connected_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('disconnected_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['camera_id'], ['cameras.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_mobile_pairing_sessions_camera_id', 'mobile_pairing_sessions', ['camera_id'], unique=False)
    op.create_index('ix_mobile_pairing_sessions_status', 'mobile_pairing_sessions', ['status'], unique=False)
    op.create_index('ix_mobile_pairing_sessions_token', 'mobile_pairing_sessions', ['token'], unique=True)

    op.create_table(
        'timetable_entries',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('class_id', sa.String(36), nullable=False),
        sa.Column('subject_id', sa.String(36), nullable=True),
        sa.Column('batch_id', sa.String(36), nullable=True),
        sa.Column('day_of_week', sa.String(length=16), nullable=False),
        sa.Column('start_time', sa.String(length=16), nullable=False),
        sa.Column('end_time', sa.String(length=16), nullable=False),
        sa.Column('entry_type', sa.String(length=32), nullable=False),
        sa.Column('label', sa.String(length=128), nullable=False),
        sa.Column('batch', sa.String(length=32), nullable=True),
        sa.Column('room', sa.String(length=64), nullable=True),
        sa.Column('effective_from', sa.String(length=32), nullable=True),
        sa.Column('status', sa.String(length=32), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['batch_id'], ['batches.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['class_id'], ['classes.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['subject_id'], ['subjects.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_timetable_entries_class_id', 'timetable_entries', ['class_id'], unique=False)
    op.create_index('ix_timetable_entries_day_of_week', 'timetable_entries', ['day_of_week'], unique=False)
    op.create_index('ix_timetable_entries_entry_type', 'timetable_entries', ['entry_type'], unique=False)
    op.create_index('ix_timetable_entries_subject_id', 'timetable_entries', ['subject_id'], unique=False)

    op.create_table(
        'student_portal_details',
        sa.Column('student_id', sa.String(36), nullable=False),
        sa.Column('roster_name', sa.String(length=255), nullable=True),
        sa.Column('branch', sa.String(length=64), nullable=True),
        sa.Column('admission_academic_year', sa.Integer(), nullable=True),
        sa.Column('current_semester', sa.Integer(), nullable=True),
        sa.Column('college_email', sa.String(length=255), nullable=True),
        sa.Column('mobile_number', sa.String(length=32), nullable=True),
        sa.Column('discipline', sa.String(length=128), nullable=True),
        sa.ForeignKeyConstraint(['student_id'], ['students.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('student_id'),
    )
    op.create_table(
        'user_student_links',
        sa.Column('user_id', sa.String(36), nullable=False),
        sa.Column('student_id', sa.String(36), nullable=False),
        sa.ForeignKeyConstraint(['student_id'], ['students.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id'),
        sa.UniqueConstraint('student_id'),
    )
    op.create_table(
        'attendance_anomalies',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('session_id', sa.String(36), nullable=True),
        sa.Column('student_id', sa.String(36), nullable=True),
        sa.Column('anomaly_type', sa.String(length=64), nullable=False),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('severity', sa.String(length=32), nullable=False),
        sa.Column('is_resolved', sa.Boolean(), nullable=False),
        sa.Column('resolved_by_user_id', sa.String(36), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['resolved_by_user_id'], ['users.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['session_id'], ['attendance_sessions.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['student_id'], ['students.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_attendance_anomalies_anomaly_type', 'attendance_anomalies', ['anomaly_type'], unique=False)
    op.create_index('ix_attendance_anomalies_session_id', 'attendance_anomalies', ['session_id'], unique=False)
    op.create_index('ix_attendance_anomalies_student_id', 'attendance_anomalies', ['student_id'], unique=False)

    op.create_table(
        'media_processing_jobs',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('session_id', sa.String(36), nullable=False),
        sa.Column('media_type', sa.String(length=16), nullable=False),
        sa.Column('filename', sa.String(length=256), nullable=False),
        sa.Column('file_path', sa.String(length=512), nullable=False),
        sa.Column('file_size_bytes', sa.Integer(), nullable=True),
        sa.Column('duration_sec', sa.Float(), nullable=True),
        sa.Column('resolution', sa.String(length=32), nullable=True),
        sa.Column('status', sa.String(length=32), nullable=False),
        sa.Column('progress_pct', sa.Float(), nullable=False),
        sa.Column('frames_total', sa.Integer(), nullable=False),
        sa.Column('frames_processed', sa.Integer(), nullable=False),
        sa.Column('faces_detected_total', sa.Integer(), nullable=False),
        sa.Column('recognized_count', sa.Integer(), nullable=False),
        sa.Column('unknown_count', sa.Integer(), nullable=False),
        sa.Column('uncertain_count', sa.Integer(), nullable=False),
        sa.Column('attendance_marked_count', sa.Integer(), nullable=False),
        sa.Column('summary_json', JSON_TYPE, nullable=True),
        sa.Column('error_message', sa.Text(), nullable=True),
        sa.Column('created_by', sa.String(length=64), nullable=True),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['session_id'], ['attendance_sessions.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_media_processing_jobs_session_id', 'media_processing_jobs', ['session_id'], unique=False)
    op.create_index('ix_media_processing_jobs_status', 'media_processing_jobs', ['status'], unique=False)

    op.create_table(
        'presence_events',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('session_id', sa.String(36), nullable=False),
        sa.Column('student_id', sa.String(36), nullable=False),
        sa.Column('event_type', sa.String(length=32), nullable=False),
        sa.Column('timestamp', sa.DateTime(timezone=True), nullable=False),
        sa.Column('camera_id', sa.String(36), nullable=True),
        sa.Column('confidence', sa.Float(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['session_id'], ['attendance_sessions.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['student_id'], ['students.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_presence_events_event_type', 'presence_events', ['event_type'], unique=False)
    op.create_index('ix_presence_events_session_id', 'presence_events', ['session_id'], unique=False)
    op.create_index('ix_presence_events_student_id', 'presence_events', ['student_id'], unique=False)
    op.create_index('ix_presence_events_timestamp', 'presence_events', ['timestamp'], unique=False)

    op.create_table(
        'student_portal_requests',
        sa.Column('id', sa.String(36), nullable=False),
        sa.Column('student_id', sa.String(36), nullable=False),
        sa.Column('requested_by', sa.String(36), nullable=False),
        sa.Column('kind', sa.String(length=20), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('pending_key', sa.String(length=100), nullable=True),
        sa.Column('record_id', sa.String(36), nullable=True),
        sa.Column('requested_status', sa.String(length=32), nullable=True),
        sa.Column('reason', sa.String(length=1000), nullable=True),
        sa.Column('pose', sa.String(length=24), nullable=True),
        sa.Column('photo', sa.LargeBinary(), nullable=True),
        sa.Column('reviewed_by', sa.String(36), nullable=True),
        sa.Column('review_note', sa.String(length=1000), nullable=True),
        sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['record_id'], ['attendance_records.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['requested_by'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['reviewed_by'], ['users.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['student_id'], ['students.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('pending_key'),
    )
    op.create_index('ix_student_portal_requests_status', 'student_portal_requests', ['status'], unique=False)
    op.create_index('ix_student_portal_requests_student_id', 'student_portal_requests', ['student_id'], unique=False)



def _change_indexes(table, drop, indexes) -> None:
    for name in drop:
        op.drop_index(name, table_name=table)
    for name, columns, unique in indexes:
        op.create_index(name, table, columns, unique=unique)


ATTENDANCE_RECORD_INDEXES = (
    ("ix_attendance_records_session_id", ["session_id"], False),
    ("ix_attendance_records_status", ["status"], False),
    ("ix_attendance_records_student_id", ["student_id"], False),
)
ATTENDANCE_SESSION_INDEXES = (
    ("ix_attendance_sessions_class_id", ["class_id"], False),
    ("ix_attendance_sessions_class_name", ["class_name"], False),
    ("ix_attendance_sessions_scheduled_date", ["scheduled_date"], False),
    ("ix_attendance_sessions_session_code", ["session_code"], True),
    ("ix_attendance_sessions_status", ["status"], False),
    ("ix_attendance_sessions_subject_id", ["subject_id"], False),
    ("ix_session_class_date_status", ["class_name", "scheduled_date", "status"], False),
)
AUDIT_LOG_INDEXES = (
    ("ix_audit_logs_created_at", ["created_at"], False),
    ("ix_audit_logs_entity_id", ["entity_id"], False),
    ("ix_audit_logs_entity_type", ["entity_type"], False),
    ("ix_audit_logs_user_id", ["user_id"], False),
)
RECOGNITION_INDEXES = (
    ("ix_recognition_events_decision", ["decision"], False),
    ("ix_recognition_events_event_timestamp", ["event_timestamp"], False),
)
STUDENT_INDEXES = (
    ("ix_students_roll_number", ["roll_number"], True),
    ("ix_students_email", ["email"], True),
    ("ix_students_enrollment_status", ["enrollment_status"], False),
    ("ix_students_status", ["status"], False),
    ("ix_students_student_code", ["student_code"], True),
)
USER_INDEXES = (
    ("ix_users_email", ["email"], True),
    ("ix_users_username", ["username"], True),
)
JSON_COLUMNS = {
    "attendance_records": {"verification_metadata": False},
    "attendance_sessions": {"camera_ids": False},
    "audit_logs": {"old_values": True, "new_values": True},
    "face_profiles": {"embedding_data": False},
    "recognition_events": {"bbox_coordinates": False},
    "sync_queue": {"payload": False},
}


def _change_postgres_json_types(target, existing) -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    for table, columns in JSON_COLUMNS.items():
        for name, nullable in columns.items():
            op.alter_column(table, name, type_=target, existing_type=existing, existing_nullable=nullable)


def upgrade() -> None:
    _create_foundation_tables()

    op.add_column("attendance_records", sa.Column("source", sa.String(32), nullable=False, server_default="AI"))
    _change_indexes("attendance_records",
                    ("ix_attendance_records_session", "ix_attendance_records_student"),
                    ATTENDANCE_RECORD_INDEXES)

    with op.batch_alter_table("attendance_sessions", naming_convention=NAMING) as batch:
        batch.add_column(sa.Column("timetable_entry_id", sa.String(36)))
        batch.add_column(sa.Column("subject_id", sa.String(36)))
        batch.add_column(sa.Column("class_id", sa.String(36)))
        batch.add_column(sa.Column("late_threshold_minutes", sa.Integer(), nullable=False, server_default="10"))
        batch.add_column(sa.Column("attendance_mode", sa.String(32), nullable=False,
                                    server_default="AI_FACE_RECOGNITION"))
        batch.add_column(sa.Column("camera_id", sa.String(36)))
        batch.alter_column("subject", existing_type=sa.String(64), type_=sa.String(128), existing_nullable=False)
        batch.drop_constraint("attendance_sessions_session_code_key", type_="unique")
        batch.create_foreign_key("fk_attendance_sessions_class", "classes", ["class_id"], ["id"], ondelete="SET NULL")
        batch.create_foreign_key("fk_attendance_sessions_subject", "subjects", ["subject_id"], ["id"], ondelete="SET NULL")
        batch.create_foreign_key("fk_attendance_sessions_timetable", "timetable_entries",
                                 ["timetable_entry_id"], ["id"], ondelete="SET NULL")
    _change_indexes("attendance_sessions",
                    ("ix_attendance_sessions_class", "ix_attendance_sessions_date"),
                    ATTENDANCE_SESSION_INDEXES)

    _change_indexes("audit_logs", ("ix_audit_logs_entity",), AUDIT_LOG_INDEXES)
    _change_indexes("recognition_events", ("ix_recognition_events_time",), RECOGNITION_INDEXES)
    op.add_column("cameras", sa.Column("device_id", sa.String(256)))
    op.add_column("cameras", sa.Column("status", sa.String(32), nullable=False, server_default="OFFLINE"))
    op.add_column("cameras", sa.Column("assigned_class", sa.String(64)))
    op.add_column("cameras", sa.Column("detection_zone", JSON_TYPE))
    op.add_column("cameras", sa.Column("last_frame_at", sa.DateTime(timezone=True)))

    with op.batch_alter_table("students", naming_convention=NAMING) as batch:
        for name in ("email", "roll_number", "student_code"):
            batch.drop_constraint(f"students_{name}_key", type_="unique")
    _change_indexes("students", ("ix_students_roll_number",), STUDENT_INDEXES)
    with op.batch_alter_table("users", naming_convention=NAMING) as batch:
        for name in ("email", "username"):
            batch.drop_constraint(f"users_{name}_key", type_="unique")
    _change_indexes("users", tuple(name for name, _, _ in USER_INDEXES), USER_INDEXES)
    with op.batch_alter_table("sync_queue", naming_convention=NAMING) as batch:
        batch.drop_constraint("sync_queue_event_uuid_key", type_="unique")
    op.create_index("ix_sync_queue_event_uuid", "sync_queue", ["event_uuid"], unique=True)
    _change_postgres_json_types(postgresql.JSONB(), postgresql.JSON())


def downgrade() -> None:
    _change_postgres_json_types(postgresql.JSON(), postgresql.JSONB())
    for table in ("student_portal_requests", "presence_events", "media_processing_jobs", "attendance_anomalies",
                  "user_student_links", "student_portal_details", "mobile_pairing_sessions", "class_subjects",
                  "auth_sessions"):
        op.drop_table(table)

    _change_indexes("attendance_records", tuple(name for name, _, _ in ATTENDANCE_RECORD_INDEXES), (
        ("ix_attendance_records_session", ["session_id"], False),
        ("ix_attendance_records_student", ["student_id"], False),
    ))
    op.drop_column("attendance_records", "source")

    _change_indexes("attendance_sessions", tuple(name for name, _, _ in ATTENDANCE_SESSION_INDEXES), (
        ("ix_attendance_sessions_class", ["class_name"], False),
        ("ix_attendance_sessions_date", ["scheduled_date"], False),
    ))
    with op.batch_alter_table("attendance_sessions") as batch:
        for name in ("class", "subject", "timetable"):
            batch.drop_constraint(f"fk_attendance_sessions_{name}", type_="foreignkey")
        for name in ("timetable_entry_id", "subject_id", "class_id", "late_threshold_minutes",
                     "attendance_mode", "camera_id"):
            batch.drop_column(name)
        batch.alter_column("subject", existing_type=sa.String(128), type_=sa.String(64), existing_nullable=False)
        batch.create_unique_constraint("attendance_sessions_session_code_key", ["session_code"])
    for table in ("timetable_entries", "batches", "subjects", "classes"):
        op.drop_table(table)

    _change_indexes("audit_logs", tuple(name for name, _, _ in AUDIT_LOG_INDEXES), (
        ("ix_audit_logs_entity", ["entity_type", "entity_id"], False),
    ))
    _change_indexes("recognition_events", tuple(name for name, _, _ in RECOGNITION_INDEXES), (
        ("ix_recognition_events_time", ["event_timestamp"], False),
    ))
    with op.batch_alter_table("cameras") as batch:
        for name in ("device_id", "status", "assigned_class", "detection_zone", "last_frame_at"):
            batch.drop_column(name)

    legacy_indexes = (
        ("ix_students_roll_number", ["roll_number"], False),
    )
    _change_indexes("students", tuple(name for name, _, _ in STUDENT_INDEXES), legacy_indexes)
    with op.batch_alter_table("students") as batch:
        for name in ("email", "roll_number", "student_code"):
            batch.create_unique_constraint(f"students_{name}_key", [name])
    _change_indexes("users", tuple(name for name, _, _ in USER_INDEXES), (
        ("ix_users_email", ["email"], False),
        ("ix_users_username", ["username"], False),
    ))
    with op.batch_alter_table("users") as batch:
        for name in ("email", "username"):
            batch.create_unique_constraint(f"users_{name}_key", [name])
    op.drop_index("ix_sync_queue_event_uuid", table_name="sync_queue")
    with op.batch_alter_table("sync_queue") as batch:
        batch.create_unique_constraint("sync_queue_event_uuid_key", ["event_uuid"])
