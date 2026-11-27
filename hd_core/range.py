"""Диапазонный расчёт при неизвестном или примерном времени (раздел 5.14 ТЗ).

Окно времени делится на отсчёты, карта считается для каждого отсчёта, и в
результат попадает только то, что одинаково во всех отсчётах. Остальное
помечается как зависимое от времени рождения.

Если время известно точно, окно состоит из одного отсчёта и весь результат
остаётся расширенным (при известном месте рождения).
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from .chart import calculate_chart_series
from .ephemeris import Ephemeris
from .models import BirthData, ChartInputError, TimeAccuracy
from .natal import sign_position
from .timezone import resolve_birth_datetime

RANGE_VERSION = "1.0.0"
DEFAULT_STEP_MINUTES = 15
DEFAULT_APPROXIMATE_HOURS = 1.0
MAX_SAMPLES = 2000

# «Без города — 50 часов, все часовые пояса»: от UTC+14 до UTC−12.
_WIDEST_OFFSET = timezone(timedelta(hours=14))
_NARROWEST_OFFSET = timezone(timedelta(hours=-12))


def _accuracy(value: TimeAccuracy | str) -> TimeAccuracy:
    """Принять и строку, и enum, чтобы ядро было удобно вызывать из JSON."""
    try:
        return TimeAccuracy(value)
    except ValueError as exc:
        raise ChartInputError(f"Неизвестный уровень точности времени: {value!r}") from exc


def _steps_between(start: datetime, end: datetime, step_minutes: int) -> list[datetime]:
    if step_minutes <= 0:
        raise ChartInputError("Шаг отсчётов должен быть положительным")
    span = (end - start).total_seconds()
    if span <= 0:
        raise ChartInputError("Окно времени пустое")
    count = int(span // (step_minutes * 60)) + 1
    if count > MAX_SAMPLES:
        raise ChartInputError(
            f"Слишком много отсчётов ({count}); увеличьте шаг или сузьте окно времени"
        )
    return [start + timedelta(minutes=step_minutes * index) for index in range(count)]


def sample_window(
    birth_date: date,
    *,
    birth_time: time | None,
    tz_id: str | None,
    time_accuracy: TimeAccuracy | str,
    step_minutes: int = DEFAULT_STEP_MINUTES,
    approximate_hours: float = DEFAULT_APPROXIMATE_HOURS,
) -> tuple[list[datetime], dict[str, Any]]:
    """Построить отсчёты окна времени и его описание."""
    time_accuracy = _accuracy(time_accuracy)
    if not isinstance(birth_date, date):
        raise ChartInputError("Нужна дата рождения")
    if time_accuracy is TimeAccuracy.UNKNOWN and birth_time is not None:
        raise ChartInputError("Для неизвестного времени не передавайте время рождения")
    if time_accuracy is not TimeAccuracy.UNKNOWN and birth_time is None:
        raise ChartInputError("Для точного или примерного времени нужно время рождения")
    if approximate_hours <= 0:
        raise ChartInputError("Диапазон примерного времени должен быть положительным")

    if time_accuracy is TimeAccuracy.EXACT:
        assert birth_time is not None
        if not tz_id:
            raise ChartInputError("Для точного времени нужен часовой пояс")
        center = resolve_birth_datetime(
            _birth_for_resolution(birth_date, birth_time, tz_id, TimeAccuracy.EXACT)
        )
        return [center], {
            "kind": "exact",
            "start_utc": center,
            "end_utc": center,
            "step_minutes": None,
            "samples": 1,
        }

    if time_accuracy is TimeAccuracy.APPROXIMATE:
        assert birth_time is not None
        if not tz_id:
            raise ChartInputError("Для примерного времени нужен часовой пояс")
        center = resolve_birth_datetime(
            _birth_for_resolution(birth_date, birth_time, tz_id, TimeAccuracy.APPROXIMATE)
        )
        half = timedelta(hours=approximate_hours)
        start = center - half
        end = center + half
        instants = _steps_between(start, end, step_minutes)
        return instants, {
            "kind": "approximate_time",
            "start_utc": start,
            "end_utc": end,
            "step_minutes": step_minutes,
            "samples": len(instants),
        }

    if tz_id:
        zone = ZoneInfo(tz_id)
        start = datetime.combine(birth_date, time.min, tzinfo=zone).astimezone(UTC)
        end = datetime.combine(birth_date + timedelta(days=1), time.min, tzinfo=zone).astimezone(
            UTC
        )
        instants = _steps_between(start, end, step_minutes)
        return instants, {
            "kind": "unknown_time",
            "start_utc": start,
            "end_utc": end,
            "step_minutes": step_minutes,
            "samples": len(instants),
        }

    start = datetime.combine(birth_date, time.min, tzinfo=_WIDEST_OFFSET).astimezone(UTC)
    end = datetime.combine(
        birth_date + timedelta(days=1), time.min, tzinfo=_NARROWEST_OFFSET
    ).astimezone(UTC)
    instants = _steps_between(start, end, step_minutes)
    return instants, {
        "kind": "unknown_time",
        "start_utc": start,
        "end_utc": end,
        "step_minutes": step_minutes,
        "samples": len(instants),
    }


def _birth_for_resolution(
    birth_date: date, birth_time: time, tz_id: str, time_accuracy: TimeAccuracy
) -> BirthData:
    return BirthData(
        birth_date=birth_date,
        birth_time=birth_time,
        tz_id=tz_id,
        time_accuracy=time_accuracy,
    )


def _common(values: list[Any]) -> tuple[bool, Any]:
    first = values[0]
    for value in values[1:]:
        if value != first:
            return False, None
    return True, first


def _chart_fingerprint(chart: dict[str, Any]) -> dict[str, Any]:
    activations = {
        f"{row['side']}:{row['body']}": (
            row["gate"],
            row["line"],
            row["color"],
            row["tone"],
            row["base"],
        )
        for row in chart["activations"]
    }
    personality_sun = next(
        row for row in chart["activations"] if row["side"] == "personality" and row["body"] == "sun"
    )
    personality_moon = next(
        row
        for row in chart["activations"]
        if row["side"] == "personality" and row["body"] == "moon"
    )
    return {
        "type": chart["type"],
        "authority": chart["authority"],
        "profile": chart["profile"],
        "definition": chart["definition"],
        "centers": chart["centers"],
        "channels": tuple(chart["channels"]),
        "cross": chart["cross"],
        "sun_sign": sign_position(personality_sun["longitude"])["sign"],
        "moon_sign": sign_position(personality_moon["longitude"])["sign"],
        "activations": activations,
    }


def _iso(instant: datetime) -> str:
    return instant.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def range_analysis(
    birth_date: date,
    ephemeris: Ephemeris,
    *,
    birth_time: time | None = None,
    tz_id: str | None = None,
    time_accuracy: TimeAccuracy | str = TimeAccuracy.UNKNOWN,
    latitude: float | None = None,
    longitude: float | None = None,
    step_minutes: int = DEFAULT_STEP_MINUTES,
    approximate_hours: float = DEFAULT_APPROXIMATE_HOURS,
) -> dict[str, Any]:
    """Посчитать устойчивые и зависимые от времени элементы карты."""
    time_accuracy = _accuracy(time_accuracy)
    instants, window = sample_window(
        birth_date,
        birth_time=birth_time,
        tz_id=tz_id,
        time_accuracy=time_accuracy,
        step_minutes=step_minutes,
        approximate_hours=approximate_hours,
    )
    charts = calculate_chart_series(instants, ephemeris, time_accuracy=time_accuracy)
    fingerprints = [_chart_fingerprint(chart) for chart in charts]

    stable: dict[str, Any] = {}
    unstable: list[str] = []
    for field in ("type", "authority", "profile", "definition", "centers", "channels", "cross"):
        same, value = _common([item[field] for item in fingerprints])
        if same:
            stable[field] = value
        else:
            unstable.append(field)

    for field in ("sun_sign", "moon_sign"):
        same, value = _common([item[field] for item in fingerprints])
        if same:
            stable[field] = value
        else:
            unstable.append(field)

    activation_keys = fingerprints[0]["activations"].keys()
    stable_activations: dict[str, Any] = {}
    for key in activation_keys:
        positions = [item["activations"][key] for item in fingerprints]
        gate_and_line = {(value[0], value[1]) for value in positions}
        if len(gate_and_line) > 1:
            unstable.append(f"activation:{key}")
            continue
        gate, line = next(iter(gate_and_line))
        details = {value[2:] for value in positions}
        entry: dict[str, Any] = {"gate": gate, "line": line}
        if len(details) == 1:
            color, tone, base = next(iter(details))
            entry.update({"color": color, "tone": tone, "base": base})
        else:
            # Ворота и линия те же, но цвет/тон/основа зависят от минуты рождения.
            entry["detail_stable"] = False
        stable_activations[key] = entry
    stable["activations"] = stable_activations

    has_place = latitude is not None and longitude is not None
    level = "extended" if window["kind"] == "exact" and has_place else "basic"
    missing = []
    if window["kind"] != "exact":
        missing.append("birth_time")
    if not has_place:
        missing.append("birth_place")

    if window["kind"] == "exact":
        hint = "Время и место известны: карта рассчитана для одного момента."
    elif has_place:
        hint = (
            "Время рождения неизвестно или примерное: показаны элементы, одинаковые для всего "
            "окна времени. Уточните время, чтобы увидеть остальные."
        )
    else:
        hint = (
            "Без времени и места рождения показаны только элементы, одинаковые для всех "
            "часовых поясов даты; остальное помечено как зависящее от времени."
        )

    return {
        "calc_version": RANGE_VERSION,
        "kind": window["kind"],
        "level": level,
        "window": {
            "start_utc": _iso(window["start_utc"]),
            "end_utc": _iso(window["end_utc"]),
            "step_minutes": window["step_minutes"],
            "samples": window["samples"],
        },
        "stable": stable,
        "unstable": sorted(unstable),
        "missing": missing,
        "hint": hint,
    }
