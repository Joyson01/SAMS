"""Institution-local time helpers.

Lecture dates and times (timetable slots, attendance sessions) are wall-clock times
in the institution's timezone, not UTC. Convert them here before comparing with
server timestamps, which are UTC.
"""

from datetime import date, datetime, time
from zoneinfo import ZoneInfo

from backend.app.core.config import settings


def institution_tz() -> ZoneInfo:
    return ZoneInfo(settings.INSTITUTION_TIMEZONE)


def session_datetime(day: date, at: time) -> datetime:
    """Return an aware datetime for a lecture's local wall-clock date and time."""
    return datetime.combine(day, at.replace(tzinfo=None), tzinfo=institution_tz())
