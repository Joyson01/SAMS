"""Store private attachments for both WhatsCat group types."""
from alembic import op
import sqlalchemy as sa

revision = "20261205_group_files"
down_revision = "20261205_chat_groups"
branch_labels = depends_on = None


def upgrade():
    for table, parent in (
        ("chat_group_attachments", "chat_group_messages"),
        ("class_group_attachments", "classroom_posts"),
    ):
        op.create_table(
            table,
            sa.Column("message_id", sa.String(36), sa.ForeignKey(f"{parent}.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("filename", sa.String(255), nullable=False),
            sa.Column("content", sa.LargeBinary(), nullable=False),
        )


def downgrade():
    op.drop_table("class_group_attachments")
    op.drop_table("chat_group_attachments")
