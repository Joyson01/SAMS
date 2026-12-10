"""Teacher IDs (TCH0001, TCH0002, ...) for FACULTY and HOD accounts.

The Teacher ID is a sign-in name: teachers can log in with it or their email.
"""

import re

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.models.entities import User

PREFIX = "TCH"
STAFF_ROLES = {"FACULTY", "HOD"}
PATTERN = re.compile(rf"^{PREFIX}\d{{4,}}$")


def format_code(number: int) -> str:
    return f"{PREFIX}{number:04d}"


async def next_staff_code(db: AsyncSession) -> str:
    """Next free Teacher ID. The unique index on users.staff_code rejects a concurrent duplicate."""
    codes = (await db.scalars(select(User.staff_code).where(User.staff_code.like(f"{PREFIX}%")))).all()
    numbers = [int(code[len(PREFIX):]) for code in codes if code and PATTERN.match(code)]
    return format_code(max(numbers, default=0) + 1)


def normalize_login(value: str) -> str:
    """Teacher IDs are matched case-insensitively ("tch0001" signs in as TCH0001)."""
    text = value.strip()
    return text.upper() if PATTERN.match(text.upper()) else text


def assign_missing_staff_codes(sync_conn) -> int:
    """Give existing FACULTY/HOD accounts a Teacher ID (development schema sync)."""
    from sqlalchemy import update

    taken = [row[0] for row in sync_conn.execute(select(User.staff_code).where(User.staff_code.is_not(None)))]
    number = max((int(c[len(PREFIX):]) for c in taken if PATTERN.match(c)), default=0)
    missing = sync_conn.execute(
        select(User.id).where(User.role.in_(STAFF_ROLES), User.staff_code.is_(None)).order_by(User.created_at, User.id)
    ).all()
    for (user_id,) in missing:
        number += 1
        sync_conn.execute(update(User).where(User.id == user_id).values(staff_code=format_code(number)))
    return len(missing)

