"""Convert local civil time to UTC without guessing across DST boundaries."""

from __future__ import annotations

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from .models import BirthData, LocalTimeError


def resolve_local_datetime(local: datetime, tz_id: str, *, fold: int | None = None) -> datetime:
    """Convert a naive wall-clock datetime to UTC, rejecting DST gaps/folds.

    Both PEP 495 fold variants are round-tripped through UTC. If neither maps
    back to the requested wall time it falls in a spring-forward gap. If both
    distinct instants map back, it falls in a fall-back fold.
    """
    if local.tzinfo is not None:
        raise LocalTimeError("Expected a local datetime without tzinfo")

    zone = ZoneInfo(tz_id)
    candidates: dict[datetime, datetime] = {}
    for fold_candidate in (0, 1):
        aware = local.replace(tzinfo=zone, fold=fold_candidate)
        utc_value = aware.astimezone(UTC)
        if utc_value.astimezone(zone).replace(tzinfo=None) == local:
            candidates[utc_value] = utc_value

    if not candidates:
        raise LocalTimeError(
            f"{local.isoformat(sep=' ')} does not exist in {tz_id} due to a clock change"
        )
    if len(candidates) > 1:
        if fold not in (0, 1):
            raise LocalTimeError(
                f"{local.isoformat(sep=' ')} is ambiguous in {tz_id}; "
                "please specify fold=0 or fold=1"
            )
        return local.replace(tzinfo=zone, fold=fold).astimezone(UTC)
    return next(iter(candidates)).replace(tzinfo=UTC)


def resolve_birth_datetime(birth: BirthData) -> datetime:
    """Resolve a known local birth time. Unknown times require user input."""
    if birth.birth_time is None:
        raise LocalTimeError("Birth time is unknown; a point-in-time chart cannot be calculated")
    return resolve_local_datetime(
        datetime.combine(birth.birth_date, birth.birth_time), birth.tz_id, fold=birth.fold
    )
