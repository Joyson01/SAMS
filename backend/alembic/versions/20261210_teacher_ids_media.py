"""Teacher IDs and staff profile fields; attendance media verification table.

Additive only: existing users, students, face data and attendance are unchanged.
Existing FACULTY and HOD accounts get Teacher IDs (TCH0001, ...) in creation order.
"""

from alembic import op
import sqlalchemy as sa

from backend.app.models.entities import AttendanceMedia

revision = "20261210_teacher_ids_media"
down_revision = "20261206_student_prn"
branch_labels = depends_on = None


def upgrade():
    op.add_column("users", sa.Column("staff_code", sa.String(16), nullable=True))
    op.add_column("users", sa.Column("phone", sa.String(32), nullable=True))
    op.add_column("users", sa.Column("designation", sa.String(64), nullable=True))
    op.add_column("users", sa.Column("joined_on", sa.Date(), nullable=True))
    op.add_column("users", sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_users_staff_code", "users", ["staff_code"], unique=True)

    bind = op.get_bind()
    users = sa.table("users", sa.column("id"), sa.column("role"), sa.column("created_at"), sa.column("staff_code"))
    rows = bind.execute(
        sa.select(users.c.id).where(users.c.role.in_(["FACULTY", "HOD"])).order_by(users.c.created_at, users.c.id)
    ).all()
    for number, (user_id,) in enumerate(rows, start=1):
        bind.execute(users.update().where(users.c.id == user_id).values(staff_code=f"TCH{number:04d}"))

    AttendanceMedia.__table__.create(bind, checkfirst=True)


def downgrade():
    AttendanceMedia.__table__.drop(op.get_bind())
    op.drop_index("ix_users_staff_code", table_name="users")
    with op.batch_alter_table("users") as batch:
        for column in ("last_login_at", "joined_on", "designation", "phone", "staff_code"):
            batch.drop_column(column)
