"""Validated inputs and common types for the Human Design core."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time
from enum import StrEnum
from math import isfinite
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


class ChartInputError(ValueError):
    """Raised when chart input is missing, malformed, or out of range."""


class LocalTimeError(ChartInputError):
    """Raised when a local birth time is nonexistent or ambiguous."""


class TimeAccuracy(StrEnum):
    EXACT = "exact"
    APPROXIMATE = "approximate"
    UNKNOWN = "unknown"


@dataclass(frozen=True)
class BirthData:
    """A local birth date/time and its IANA timezone."""

    birth_date: date
    birth_time: time | None
    tz_id: str
    latitude: float | None = None
    longitude: float | None = None
    place_label: str | None = None
    time_accuracy: TimeAccuracy = TimeAccuracy.EXACT
    fold: int | None = None

    def __post_init__(self) -> None:
        if not isinstance(self.birth_date, date) or isinstance(self.birth_date, datetime):
            raise ChartInputError("birth_date must be a datetime.date")
        if self.time_accuracy is TimeAccuracy.UNKNOWN:
            if self.birth_time is not None:
                raise ChartInputError("birth_time must be omitted when time_accuracy is unknown")
        elif self.birth_time is None:
            raise ChartInputError("birth_time is required unless time_accuracy is unknown")
        if self.fold not in (None, 0, 1):
            raise ChartInputError("fold must be 0 or 1 when resolving an ambiguous local time")
        if self.birth_time is not None and self.birth_time.tzinfo is not None:
            raise ChartInputError("birth_time must be a local wall-clock time without tzinfo")
        if not self.tz_id:
            raise ChartInputError("tz_id must be an IANA timezone name")
        try:
            ZoneInfo(self.tz_id)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ChartInputError(f"Unknown IANA timezone: {self.tz_id!r}") from exc
        for name, value, low, high in (
            ("latitude", self.latitude, -90.0, 90.0),
            ("longitude", self.longitude, -180.0, 180.0),
        ):
            if value is not None and (not isfinite(value) or not low <= value <= high):
                raise ChartInputError(f"{name} must be between {low} and {high}")

    @classmethod
    def from_local(
        cls,
        birth_date: date,
        birth_time: time | None,
        tz_id: str,
        *,
        latitude: float | None = None,
        longitude: float | None = None,
        place_label: str | None = None,
        time_accuracy: TimeAccuracy = TimeAccuracy.EXACT,
        fold: int | None = None,
    ) -> BirthData:
        """Create input from native Python date/time values."""
        return cls(
            birth_date=birth_date,
            birth_time=birth_time,
            tz_id=tz_id,
            latitude=latitude,
            longitude=longitude,
            place_label=place_label,
            time_accuracy=time_accuracy,
            fold=fold,
        )
