"""Uncertainty window rules from brief section 5.14."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta

import pytest

from hd_core.models import ChartInputError, TimeAccuracy
from hd_core.range import range_analysis, sample_window

ANCHOR = datetime(1990, 5, 17, tzinfo=UTC)

RATES = {
    "sun": 0.9856,
    "moon": 13.176,
    "mercury": 4.09,
    "venus": 1.6,
    "mars": 0.524,
    "jupiter": 0.083,
    "saturn": 0.0335,
    "uranus": 0.0117,
    "neptune": 0.006,
    "pluto": 0.004,
    "north_node": -0.0529,
}


class LinearEphemeris:
    """Synthetic provider anchored at 1990-05-17 with linear motion.

    The Moon starts at 236° (Scorpio) and crosses into Sagittarius within the
    test day; the Sun stays in Taurus for the whole window.
    """

    def __init__(self) -> None:
        self.base = {
            "sun": 55.0,
            "moon": 236.0,
            "mercury": 300.0,
            "venus": 20.0,
            "mars": 45.0,
            "jupiter": 90.0,
            "saturn": 150.0,
            "uranus": 200.0,
            "neptune": 260.0,
            "pluto": 300.0,
            "north_node": 10.0,
        }

    def longitude(self, instant: datetime, body: str) -> float:
        return self.longitudes(instant)[body]

    def longitudes(self, instant: datetime) -> dict[str, float]:
        days = (instant - ANCHOR).total_seconds() / 86_400
        return {name: (value + RATES[name] * days) % 360.0 for name, value in self.base.items()}


def test_exact_time_yields_one_sample() -> None:
    instants, window = sample_window(
        date(1990, 5, 17),
        birth_time=time(13, 0),
        tz_id="Europe/Riga",
        time_accuracy=TimeAccuracy.EXACT,
    )
    assert len(instants) == 1
    assert window["kind"] == "exact"
    assert window["samples"] == 1


def test_approximate_time_window_is_two_hours_by_default() -> None:
    instants, window = sample_window(
        date(1990, 5, 17),
        birth_time=time(13, 0),
        tz_id="Europe/Riga",
        time_accuracy=TimeAccuracy.APPROXIMATE,
    )
    assert window["kind"] == "approximate_time"
    assert (instants[-1] - instants[0]) == timedelta(hours=2)
    assert len(instants) == 9  # every 15 minutes, inclusive


def test_unknown_time_with_place_covers_the_local_day() -> None:
    instants, window = sample_window(
        date(1990, 5, 17),
        birth_time=None,
        tz_id="Europe/Riga",
        time_accuracy=TimeAccuracy.UNKNOWN,
    )
    assert window["kind"] == "unknown_time"
    assert len(instants) == 97
    assert instants[0].isoformat() == "1990-05-16T21:00:00+00:00"


def test_unknown_time_without_place_covers_fifty_hours() -> None:
    instants, window = sample_window(
        date(1990, 5, 17),
        birth_time=None,
        tz_id=None,
        time_accuracy=TimeAccuracy.UNKNOWN,
    )
    assert (instants[-1] - instants[0]) == timedelta(hours=50)
    assert len(instants) == 201


def test_unknown_time_rejects_a_given_time() -> None:
    with pytest.raises(ChartInputError):
        sample_window(
            date(1990, 5, 17),
            birth_time=time(13, 0),
            tz_id="Europe/Riga",
            time_accuracy=TimeAccuracy.UNKNOWN,
        )


def test_window_rejects_too_many_samples() -> None:
    with pytest.raises(ChartInputError):
        sample_window(
            date(1990, 5, 17),
            birth_time=None,
            tz_id=None,
            time_accuracy=TimeAccuracy.UNKNOWN,
            step_minutes=1,
        )


def test_range_marks_time_dependent_elements_unstable() -> None:
    result = range_analysis(
        date(1990, 5, 17),
        LinearEphemeris(),
        time_accuracy=TimeAccuracy.UNKNOWN,
        tz_id="Europe/Riga",
        latitude=56.9496,
        longitude=24.1052,
    )
    assert result["kind"] == "unknown_time"
    assert result["level"] == "basic"
    assert result["missing"] == ["birth_time"]
    assert result["window"]["samples"] == 97
    assert result["stable"]["sun_sign"] == "taurus"
    assert "moon_sign" in result["unstable"]
    assert "activation:personality:moon" in result["unstable"]
    # Every derived element is either reported as stable or listed as unstable.
    known = set(result["stable"]) | set(result["unstable"])
    assert {"type", "authority", "profile", "centers", "channels"} <= known


def test_range_keeps_stable_activations_for_slow_bodies() -> None:
    result = range_analysis(
        date(1990, 5, 17),
        LinearEphemeris(),
        time_accuracy=TimeAccuracy.UNKNOWN,
        tz_id="Europe/Riga",
    )
    stable = result["stable"]["activations"]
    assert "personality:moon" not in stable
    # Saturn and Jupiter move far less than one line (0.9375°) in 24 hours.
    assert stable["personality:saturn"]["gate"] == 29
    assert "personality:jupiter" in stable
    # The Sun covers about 0.99° per day, so its line is legitimately unstable.
    assert "personality:sun" not in stable
    # Ворота и линия держатся, а цвет/тон/основа у быстрых тел плывут.
    mars = stable.get("personality:mars") or stable.get("design:mars") or {}
    assert mars.get("detail_stable") is False or mars == {}


def test_exact_time_reports_extended_level_with_place() -> None:
    result = range_analysis(
        date(1990, 5, 17),
        LinearEphemeris(),
        birth_time=time(13, 0),
        tz_id="Europe/Riga",
        time_accuracy=TimeAccuracy.EXACT,
        latitude=56.9496,
        longitude=24.1052,
    )
    assert result["kind"] == "exact"
    assert result["level"] == "extended"
    assert result["missing"] == []
    assert result["unstable"] == []
    assert result["window"]["step_minutes"] is None


def test_exact_time_without_place_is_basic_level() -> None:
    result = range_analysis(
        date(1990, 5, 17),
        LinearEphemeris(),
        birth_time=time(13, 0),
        tz_id="Europe/Riga",
        time_accuracy=TimeAccuracy.EXACT,
    )
    assert result["level"] == "basic"
    assert result["missing"] == ["birth_place"]
    assert result["window"]["samples"] == 1
