from __future__ import annotations

import unittest
from datetime import UTC, date, datetime

from hd_core.chart import (
    CALC_VERSION,
    CENTER_GATES,
    CHANNELS,
    _derive_definition,
    _derive_structure,
    _derive_type_authority,
    calculate_chart,
    find_design_time,
)
from hd_core.ephemeris import BODY_NAMES, EphemerisError
from hd_core.gates import GATE_SEQUENCE, GATE_WIDTH_DEGREES, WHEEL_START_DEGREES
from hd_core.models import BirthData, ChartInputError, TimeAccuracy


class LinearEphemeris:
    """Deterministic stand-in for ephemeris tests (not astronomical data)."""

    def __init__(self, reference: datetime, sun_longitude: float):
        self.reference = reference
        self.sun_longitude = sun_longitude % 360
        self.longitude_calls: dict[str, int] = {}

    def longitude(self, instant: datetime, body: str) -> float:
        self.longitude_calls[body] = self.longitude_calls.get(body, 0) + 1
        if body == "sun":
            elapsed_days = (instant - self.reference).total_seconds() / 86_400
            return (self.sun_longitude + elapsed_days * 0.98564736) % 360
        return self.longitudes(instant)[body]

    def longitudes(self, instant: datetime) -> dict[str, float]:
        elapsed_days = (instant - self.reference).total_seconds() / 86_400
        values = {
            name: self._longitude_for_gate(34) for name in BODY_NAMES if name not in ("sun", "moon")
        }
        values["sun"] = (self.sun_longitude + elapsed_days * 0.98564736) % 360
        values["moon"] = self._longitude_for_gate(20)
        return values

    @staticmethod
    def _longitude_for_gate(gate: int) -> float:
        return (WHEEL_START_DEGREES + GATE_SEQUENCE.index(gate) * GATE_WIDTH_DEGREES + 1.2) % 360


class ChartCalculationTests(unittest.TestCase):
    def test_design_time_finds_88_degree_solar_arc(self) -> None:
        birth = datetime(1990, 5, 17, 10, tzinfo=UTC)
        eph = LinearEphemeris(birth, 123.0)
        design = find_design_time(birth, eph)
        arc = (eph.longitudes(birth)["sun"] - eph.longitudes(design)["sun"]) % 360
        self.assertLess(abs(arc - 88.0), 0.00001)
        self.assertGreater(eph.longitude_calls["sun"], 1)
        self.assertGreaterEqual((birth - design).days, 85)
        self.assertLessEqual((birth - design).days, 92)

    def test_design_time_rejects_unbracketed_ephemeris(self) -> None:
        class StillSun:
            def longitudes(self, instant: datetime) -> dict[str, float]:
                del instant
                return {"sun": 120.0}

        with self.assertRaisesRegex(EphemerisError, "bracket"):
            find_design_time(datetime(1990, 5, 17, tzinfo=UTC), StillSun())

    def test_chart_has_expected_activation_and_result_shapes(self) -> None:
        birth_utc = datetime(1990, 5, 17, 10, tzinfo=UTC)
        eph = LinearEphemeris(birth_utc, LinearEphemeris._longitude_for_gate(34))
        birth = BirthData(
            birth_date=date(1990, 5, 17),
            birth_time=datetime(1990, 5, 17, 10).time(),
            tz_id="UTC",
            time_accuracy=TimeAccuracy.EXACT,
        )

        chart = calculate_chart(birth, eph)

        self.assertEqual(chart["calc_version"], CALC_VERSION)
        self.assertEqual(len(chart["activations"]), 26)
        self.assertEqual(len(chart["channels"]), len(set(chart["channels"])))
        self.assertEqual(len(chart["centers"]), 9)
        self.assertEqual(chart["type"], "manifesting_generator")
        self.assertTrue(chart["utc_birth"].endswith("Z"))
        self.assertTrue(chart["utc_design"].endswith("Z"))
        self.assertEqual(chart["input"]["time_accuracy"], "exact")

    def test_unknown_time_does_not_fabricate_point_chart(self) -> None:
        birth = BirthData(
            birth_date=date(1990, 5, 17),
            birth_time=None,
            tz_id="UTC",
            time_accuracy=TimeAccuracy.UNKNOWN,
        )
        with self.assertRaisesRegex(ChartInputError, "time is unknown"):
            calculate_chart(birth, LinearEphemeris(datetime.now(UTC), 123))

    def test_sacral_chart_with_channel_to_throat_is_manifesting_generator(self) -> None:
        centers = {
            name: "open"
            for name in (
                "head",
                "ajna",
                "throat",
                "g",
                "heart",
                "sacral",
                "solar_plexus",
                "spleen",
                "root",
            )
        }
        adjacency = {name: set() for name in centers}
        centers["sacral"] = "defined"
        centers["throat"] = "defined"
        adjacency["sacral"].add("throat")
        adjacency["throat"].add("sacral")
        self.assertEqual(
            _derive_type_authority(centers, adjacency),
            ("manifesting_generator", "sacral"),
        )

    def test_channel_graph_uses_only_completed_channels(self) -> None:
        active = {34, 20}
        rows, centers, adjacency = _derive_structure(active)
        self.assertEqual([row["gates"] for row in rows], ["20-34"])
        self.assertEqual(centers["sacral"], "defined")
        self.assertEqual(centers["throat"], "defined")
        self.assertEqual(centers["g"], "open")
        self.assertEqual(_derive_definition(adjacency, centers), "single")

    def test_channels_are_unique_and_center_gate_assignments_are_complete(self) -> None:
        self.assertEqual(len(CHANNELS), 36)
        self.assertEqual(len(set(CHANNELS)), 36)
        gates = [gate for values in CENTER_GATES.values() for gate in values]
        self.assertEqual(len(gates), 64)
        self.assertEqual(len(set(gates)), 64)
        self.assertEqual(set(gates), set(range(1, 65)))


if __name__ == "__main__":
    unittest.main()
