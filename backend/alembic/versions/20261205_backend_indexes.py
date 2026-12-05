"""Index recent attendance activity and stable session pagination."""
from alembic import op

revision = "20261205_backend_indexes"
down_revision = "20261205_group_files"
branch_labels = depends_on = None

INDEXES = (
    ("ix_attendance_record_last_seen", "attendance_records", ["last_seen"]),
    ("ix_attendance_session_schedule_order", "attendance_sessions", ["scheduled_date", "start_time", "id"]),
    ("ix_student_class_status_batch", "students", ["class_name", "status", "batch_id"]),
)


def upgrade():
    for name, table, columns in INDEXES:
        op.create_index(name, table, columns)


def downgrade():
    for name, table, _ in reversed(INDEXES):
        op.drop_index(name, table_name=table)
