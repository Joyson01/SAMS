"""Classify attendance by the recorded room and linked timetable slot."""

import re
from typing import Literal

AttendanceSessionKind = Literal["theory", "practical", "activity"]

_LAB_ROOM = re.compile(r"l[ -]*\d+[a-z]?|[^\n]*\b(?:lab(?:oratory)?|practical|tutorial)\b[^\n]*", re.I)


def attendance_session_kind(
    room: str | None, timetable_room: str | None, timetable_type: str | None
) -> AttendanceSessionKind:
    entry_type = (timetable_type or "").upper()
    if entry_type in {"PRACTICAL", "LAB", "TUTORIAL"}:
        return "practical"
    if entry_type == "ACTIVITY":
        return "activity"
    if any(value and _LAB_ROOM.fullmatch(value.strip()) for value in (room, timetable_room)):
        return "practical"
    return "theory"
