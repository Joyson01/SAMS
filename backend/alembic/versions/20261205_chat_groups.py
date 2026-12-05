"""Add class-scoped WhatsCat groups."""
from alembic import op
from backend.app.models.chat_group import Group, Participant, GroupMessage

revision = "20261205_chat_groups"
down_revision = "20261201_academic"
branch_labels = depends_on = None


def upgrade():
    for model in (Group, Participant, GroupMessage):
        model.__table__.create(op.get_bind(), checkfirst=True)


def downgrade():
    for model in (GroupMessage, Participant, Group):
        model.__table__.drop(op.get_bind())
