import re
from datetime import date, timedelta
from zoneinfo import ZoneInfo, available_timezones

from django.utils import timezone

from ..models import MenuItem


def visible_items(restaurant):
    return MenuItem.objects.filter(
        section__restaurant=restaurant, section__is_visible=True, is_visible=True
    ).order_by("section__sort_order", "section_id", "sort_order", "id")


def _valid_window(window):
    if window is None:
        return True
    if not isinstance(window, dict) or set(window) != {"start", "end"}:
        return False
    for value in window.values():
        if not isinstance(value, str) or not re.fullmatch(
            r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", value
        ):
            return False
    return window["start"] != window["end"] or window["start"] == "00:00"


def valid_hours(zone, weekly, exceptions):
    if not isinstance(zone, str) or len(zone) > 100 or zone not in available_timezones():
        return False
    if not isinstance(weekly, list) or len(weekly) != 7 or not all(map(_valid_window, weekly)):
        return False
    if not isinstance(exceptions, dict):
        return False
    for day, window in exceptions.items():
        try:
            if day != date.fromisoformat(day).isoformat() or not _valid_window(window):
                return False
        except ValueError:
            return False
    return True


def is_open(restaurant):
    hours = getattr(restaurant, "servicehours", None)
    if hours is None:
        return True
    local = timezone.now().astimezone(ZoneInfo(hours.timezone))
    day = local.date()
    clock = local.strftime("%H:%M")

    def window(date):
        return hours.exceptions.get(date.isoformat(), hours.weekly[date.weekday()])

    today = window(day)
    if today:
        start, end = today["start"], today["end"]
        if start <= clock and (clock < end or end <= start):
            return True
    # A date exception replaces the whole date, including yesterday's carry-over.
    if day.isoformat() in hours.exceptions:
        return False
    previous = window(day - timedelta(days=1))
    return previous is not None and clock < previous["end"] < previous["start"]


def availability(restaurant):
    held = visible_items(restaurant).filter(soldout__isnull=False)
    return {
        "open": is_open(restaurant),
        "paused": hasattr(restaurant, "orderingpause"),
        "sold_out": [str(pk) for pk in held.values_list("pk", flat=True)],
    }
