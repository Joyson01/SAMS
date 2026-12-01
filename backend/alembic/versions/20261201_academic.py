"""Add academic events, marks, teacher operations and private student profiles."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "20261201_academic"
down_revision = "20261126_chat_files"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "academic_events",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("category", sa.String(length=40), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("start_time", sa.Time(), nullable=True),
        sa.Column("end_time", sa.Time(), nullable=True),
        sa.Column("location", sa.String(length=160), nullable=False),
        sa.Column(
            "class_ids",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=False,
        ),
        sa.Column("division", sa.String(length=16), nullable=False),
        sa.Column(
            "roles",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=False,
        ),
        sa.Column("priority", sa.String(length=12), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_academic_events_end_date"),
        "academic_events",
        ["end_date"],
        unique=False,
    )
    op.create_index(
        op.f("ix_academic_events_start_date"),
        "academic_events",
        ["start_date"],
        unique=False,
    )
    op.create_index(
        op.f("ix_academic_events_status"), "academic_events", ["status"], unique=False
    )
    op.create_table(
        "academic_assessments",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("class_id", sa.String(36), nullable=False),
        sa.Column("subject_id", sa.String(36), nullable=False),
        sa.Column("owner_id", sa.String(36), nullable=False),
        sa.Column("academic_year", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=128), nullable=False),
        sa.Column("kind", sa.String(length=40), nullable=False),
        sa.Column("maximum", sa.Numeric(precision=9, scale=2), nullable=False),
        sa.Column("weight", sa.Numeric(precision=9, scale=2), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("maximum > 0 AND weight > 0", name="valid_assessment_scale"),
        sa.ForeignKeyConstraint(
            ["class_id"],
            ["classes.id"],
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["users.id"],
        ),
        sa.ForeignKeyConstraint(
            ["subject_id"],
            ["subjects.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "class_id",
            "subject_id",
            "academic_year",
            "kind",
            "title",
            name="uq_assessment_offering",
        ),
    )
    op.create_index(
        op.f("ix_academic_assessments_class_id"),
        "academic_assessments",
        ["class_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_academic_assessments_status"),
        "academic_assessments",
        ["status"],
        unique=False,
    )
    op.create_index(
        op.f("ix_academic_assessments_subject_id"),
        "academic_assessments",
        ["subject_id"],
        unique=False,
    )
    op.create_table(
        "academic_marks",
        sa.Column("assessment_id", sa.String(36), nullable=False),
        sa.Column("student_id", sa.String(36), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("score", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("grade", sa.String(length=20), nullable=False),
        sa.Column("remarks", sa.String(length=500), nullable=False),
        sa.CheckConstraint(
            "(status = 'SCORED' AND score IS NOT NULL AND score >= 0) OR (status IN ('ABSENT', 'EXEMPT', 'UNENTERED') AND score IS NULL)",
            name="valid_academic_mark",
        ),
        sa.ForeignKeyConstraint(
            ["assessment_id"],
            ["academic_assessments.id"],
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
        ),
        sa.PrimaryKeyConstraint("assessment_id", "student_id"),
    )
    op.create_index(
        op.f("ix_academic_marks_student_id"),
        "academic_marks",
        ["student_id"],
        unique=False,
    )
    op.create_table(
        "academic_mark_history",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("assessment_id", sa.String(36), nullable=False),
        sa.Column("student_id", sa.String(36), nullable=True),
        sa.Column("actor_id", sa.String(36), nullable=False),
        sa.Column("action", sa.String(length=32), nullable=False),
        sa.Column(
            "before",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=True,
        ),
        sa.Column(
            "after",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["actor_id"],
            ["users.id"],
        ),
        sa.ForeignKeyConstraint(
            ["assessment_id"],
            ["academic_assessments.id"],
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_academic_mark_history_assessment_id"),
        "academic_mark_history",
        ["assessment_id"],
        unique=False,
    )
    op.create_table(
        "student_profile_extensions",
        sa.Column("student_id", sa.String(36), nullable=False),
        sa.Column("profile_picture", sa.LargeBinary(), nullable=True),
        sa.Column("alternate_email", sa.String(length=255), nullable=True),
        sa.Column("gender", sa.String(length=64), nullable=True),
        sa.Column("birth_date", sa.Date(), nullable=True),
        sa.Column("residence_address", sa.String(length=500), nullable=True),
        sa.Column("admission_number", sa.String(length=64), nullable=True),
        sa.Column("joined_on", sa.Date(), nullable=True),
        sa.Column("biometric_consent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("biometric_consent_by", sa.String(36), nullable=True),
        sa.ForeignKeyConstraint(
            ["biometric_consent_by"], ["users.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["student_id"], ["students.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("student_id"),
    )
    op.create_table(
        "teaching_slot_owners",
        sa.Column("slot_id", sa.String(36), nullable=False),
        sa.Column("teacher_id", sa.String(36), nullable=False),
        sa.ForeignKeyConstraint(
            ["slot_id"], ["timetable_entries.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["teacher_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("slot_id"),
    )
    op.create_index(
        op.f("ix_teaching_slot_owners_teacher_id"),
        "teaching_slot_owners",
        ["teacher_id"],
        unique=False,
    )
    op.create_table(
        "teaching_exceptions",
        sa.Column("slot_id", sa.String(36), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("teacher_id", sa.String(36), nullable=True),
        sa.Column("reason", sa.String(length=300), nullable=False),
        sa.ForeignKeyConstraint(
            ["slot_id"], ["timetable_entries.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["teacher_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("slot_id", "day"),
    )
    op.create_table(
        "teaching_logbook",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("slot_id", sa.String(36), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("teacher_id", sa.String(36), nullable=False),
        sa.Column("class_name", sa.String(length=64), nullable=False),
        sa.Column("division", sa.String(length=16), nullable=False),
        sa.Column("subject", sa.String(length=128), nullable=False),
        sa.Column("period", sa.Integer(), nullable=False),
        sa.Column("chapter", sa.String(length=200), nullable=False),
        sa.Column("topic", sa.Text(), nullable=False),
        sa.Column("objectives", sa.Text(), nullable=False),
        sa.Column("method", sa.Text(), nullable=False),
        sa.Column("homework", sa.Text(), nullable=False),
        sa.Column("remarks", sa.Text(), nullable=False),
        sa.Column("completed", sa.Boolean(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("review_note", sa.String(length=1000), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["slot_id"], ["timetable_entries.id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(["teacher_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slot_id", "day", name="uq_teaching_lecture_log"),
    )
    op.create_index(
        op.f("ix_teaching_logbook_day"), "teaching_logbook", ["day"], unique=False
    )
    op.create_index(
        op.f("ix_teaching_logbook_slot_id"),
        "teaching_logbook",
        ["slot_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_teaching_logbook_status"), "teaching_logbook", ["status"], unique=False
    )
    op.create_index(
        op.f("ix_teaching_logbook_teacher_id"),
        "teaching_logbook",
        ["teacher_id"],
        unique=False,
    )


def downgrade():
    op.drop_table("teaching_logbook")
    op.drop_table("teaching_exceptions")
    op.drop_table("teaching_slot_owners")
    op.drop_table("student_profile_extensions")
    op.drop_table("academic_mark_history")
    op.drop_table("academic_marks")
    op.drop_table("academic_assessments")
    op.drop_table("academic_events")
