"""Convert validated, timezone-aware report and evidence timestamps to UTC."""

from datetime import UTC, datetime


def as_utc(value: datetime) -> datetime | None:
    try:
        return value.astimezone(UTC)
    except OverflowError:
        return None
