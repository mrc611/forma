"""Natal chart formulas checked against Swiss Ephemeris 2.10.03 reference values."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from hd_core.models import ChartInputError
from hd_core.natal import (
    ascendant_longitude,
    aspect_rows,
    local_sidereal_degrees,
    mean_obliquity_degrees,
    midheaven_longitude,
    natal_chart,
    placidus_cusps,
    sign_position,
    whole_sign_cusps,
)

# Reference values from Swiss Ephemeris 2.10.03 (swe.houses with 'P'/'W').
CASES = (
    (datetime(1990, 5, 17, 10, 0, tzinfo=UTC), 56.9496, 24.1052, 153.25751, 51.37764),
    (datetime(1975, 11, 2, 3, 30, tzinfo=UTC), 40.7128, -74.0060, 124.36021, 20.87569),
    (datetime(1962, 6, 10, 20, 15, tzinfo=UTC), 35.6762, 139.6503, 90.21866, 340.60562),
    (datetime(2000, 1, 1, 0, 0, tzinfo=UTC), -0.1807, -78.4678, 109.79869, 23.23169),
)


class FakeEphemeris:
    def __init__(self, positions: dict[str, float]) -> None:
        self.positions = positions

    def longitudes(self, instant: datetime) -> dict[str, float]:
        return dict(self.positions)

    def longitude(self, instant: datetime, body: str) -> float:
        return self.positions[body]


def test_sign_position_splits_degrees_and_minutes() -> None:
    result = sign_position(123.456)
    assert result["sign"] == "leo"
    assert result["sign_name"] == "Лев"
    assert result["degree"] == 3
    assert result["minute"] == 27
    assert result["formatted"] == "3°27′ Лев"
    assert sign_position(0.0)["sign"] == "aries"
    assert sign_position(359.999999)["sign"] == "pisces"


@pytest.mark.parametrize(("instant", "latitude", "longitude", "asc", "mc"), CASES)
def test_ascendant_and_midheaven_match_swiss_ephemeris(
    instant: datetime, latitude: float, longitude: float, asc: float, mc: float
) -> None:
    assert ascendant_longitude(instant, latitude, longitude) == pytest.approx(asc, abs=0.02)
    assert midheaven_longitude(instant, longitude) == pytest.approx(mc, abs=0.02)


@pytest.mark.parametrize(("instant", "latitude", "longitude", "asc", "mc"), CASES)
def test_placidus_cusps_match_swiss_ephemeris(
    instant: datetime, latitude: float, longitude: float, asc: float, mc: float
) -> None:
    ramc = local_sidereal_degrees(instant, longitude)
    cusps = placidus_cusps(ramc, latitude, mean_obliquity_degrees(instant))
    # Swiss Ephemeris returns cusps starting from house 1; ours is 0-indexed.
    assert cusps[0] == pytest.approx(asc, abs=0.05)
    assert cusps[9] == pytest.approx(mc, abs=0.05)
    assert cusps[3] == pytest.approx((mc + 180.0) % 360.0, abs=0.05)
    expected = {
        "1990-05-17": (171.66628, 196.84605, 272.62410, 307.15991),
        "1975-11-02": (144.79469, 169.62634, 237.50960, 273.53806),
        "1962-06-10": (111.45275, 133.77739, 194.65146, 233.87984),
        "2000-01-01": (139.03915, 170.74026, 233.85433, 262.14146),
    }[instant.date().isoformat()]
    assert cusps[1] == pytest.approx(expected[0], abs=0.05)
    assert cusps[2] == pytest.approx(expected[1], abs=0.05)
    assert cusps[4] == pytest.approx(expected[2], abs=0.05)
    assert cusps[5] == pytest.approx(expected[3], abs=0.05)


def test_whole_sign_cusps_start_at_ascendant_sign() -> None:
    assert whole_sign_cusps(153.25751)[0] == pytest.approx(150.0)
    assert whole_sign_cusps(359.9)[0] == pytest.approx(330.0)


def test_placidus_falls_back_above_66_degrees() -> None:
    chart = natal_chart(
        datetime(1990, 5, 17, 10, 0, tzinfo=UTC),
        FakeEphemeris(
            {
                "sun": 56.0,
                "moon": 210.0,
                "mercury": 60.0,
                "venus": 80.0,
                "mars": 100.0,
                "jupiter": 130.0,
                "saturn": 300.0,
            }
        ),
        latitude=70.0,
        longitude=25.0,
        house_system="placidus",
    )
    assert chart["houses"]["system"] == "whole_sign"
    assert any(item["code"] == "placidus_fallback" for item in chart["warnings"])


def test_natal_chart_without_place_has_no_angles() -> None:
    chart = natal_chart(
        datetime(1990, 5, 17, 10, 0, tzinfo=UTC),
        FakeEphemeris(
            {
                "sun": 56.0,
                "moon": 210.0,
                "mercury": 60.0,
                "venus": 80.0,
                "mars": 100.0,
                "jupiter": 130.0,
                "saturn": 300.0,
            }
        ),
    )
    assert chart["angles"] is None
    assert chart["houses"] is None
    assert chart["planets"][0]["sign"] == "taurus"
    assert {item["code"] for item in chart["warnings"]} == {"no_birth_place"}


def test_aspects_use_wider_orb_for_sun_and_moon() -> None:
    rows = aspect_rows({"sun": 0.0, "moon": 90.0, "mars": 100.0, "venus": 283.0})
    pairs = {(row["a"], row["b"], row["aspect"]) for row in rows}
    assert ("sun", "moon", "square") in pairs
    # Mars to Sun is 100° - 90° = 10°, outside the 8° Sun orb.
    assert ("sun", "mars", "square") not in pairs
    # Venus is 77° from the Sun: no aspect within the 8° Sun orb.
    assert not any({row["a"], row["b"]} == {"venus", "sun"} for row in rows)


def test_aspect_orb_defaults_to_six_degrees_for_other_bodies() -> None:
    rows = aspect_rows({"mars": 0.0, "venus": 95.5})
    assert len(rows) == 1
    assert rows[0]["orb"] == pytest.approx(5.5)
    assert aspect_rows({"mars": 0.0, "venus": 96.5}) == []


def test_rejects_unknown_house_system() -> None:
    with pytest.raises(ChartInputError):
        natal_chart(
            datetime(1990, 5, 17, 10, 0, tzinfo=UTC),
            FakeEphemeris({}),
            house_system="koch",
        )
