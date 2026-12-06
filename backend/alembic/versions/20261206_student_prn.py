"""Store PRNs separately from student IDs and admission numbers."""

from alembic import op
import sqlalchemy as sa

revision = "20261206_student_prn"
down_revision = "20261205_backend_indexes"
branch_labels = depends_on = None


def upgrade():
    op.add_column("student_profile_extensions", sa.Column("prn", sa.String(64), nullable=True))


def downgrade():
    op.drop_column("student_profile_extensions", "prn")
