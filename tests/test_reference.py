"""Reference checks against a real JPL ephemeris and astronomy, not the synthetic provider.

Everything here is skipped when no local DE440/DE440s file is available, so the
fast suite keeps working on a machine without ephemeris data. Set
``HD_EPHEMERIS`` to point at another ``.bsp`` file.

These tests answer a different question from ``test_chart.py`` and
``test_derivations.py``: those pin the *structure* of the calculation with a
deterministic synthetic provider, while these verify the astronomy — the Design
moment is exactly 88 degrees of solar arc, the true node behaves like an
osculating lunar node, and the gate wheel maps 302 deg (2 deg Aquarius) onward
in 64 equal sectors.
"""

from __future__ import annotations

import os
import unittest
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

from hd_core import (
    BirthData,
    SkyfieldEphemeris,
    TimeAccuracy,
    activation_from_longitude,
    calculate_chart,
    find_design_time,
)
from hd_core.chart import CENTER_GATES, CHANNELS, PLANET_ORDER
from hd_core.gates import (
    BASE_WIDTH_DEGREES,
    COLOR_WIDTH_DEGREES,
    GATE_SEQUENCE,
    GATE_WIDTH_DEGREES,
    LINE_WIDTH_DEGREES,
    TONE_WIDTH_DEGREES,
    WHEEL_START_DEGREES,
)

EPHEMERIS_PATH = Path(
    os.environ.get(
        "HD_EPHEMERIS",
        Path(__file__).resolve().parent.parent / "ephemeris" / "de440s.bsp",
    )
)
requires_ephemeris = unittest.skipUnless(
    EPHEMERIS_PATH.is_file(),
    f"local JPL ephemeris not found at {EPHEMERIS_PATH} (set HD_EPHEMERIS to override)",
)

_EPHEMERIS: SkyfieldEphemeris | None = None


def shared_ephemeris() -> SkyfieldEphemeris:
    """Load DE440 once for the whole module; loading it dominates runtime."""
    global _EPHEMERIS
    if _EPHEMERIS is None:
        _EPHEMERIS = SkyfieldEphemeris(EPHEMERIS_PATH)
    return _EPHEMERIS


def signed_delta(a: float, b: float) -> float:
    return (a - b + 180.0) % 360.0 - 180.0


def mean_lunar_node(instant: datetime) -> float:
    """Meeus, Astronomical Algorithms, eq. 47.7 — independent of Skyfield."""
    jd = 2_451_545.0 + (instant - datetime(2000, 1, 1, 12, tzinfo=UTC)).total_seconds() / 86_400
    t = (jd - 2_451_545.0) / 36_525.0
    return (
        125.0445479 - 1934.1362891 * t + 0.0020754 * t * t + t**3 / 467_441.0 - t**4 / 60_616_000.0
    ) % 360.0


def utc_from_chart(chart: dict[str, object], key: str) -> datetime:
    return datetime.fromisoformat(str(chart[key]).replace("Z", "+00:00"))


class TestWheelGeometry(unittest.TestCase):
    """The 64-gate wheel and its nested subdivisions, without any ephemeris."""

    def test_gate_boundaries_are_uniform_and_complete(self) -> None:
        seen = []
        for index in range(64):
            start = (WHEEL_START_DEGREES + index * GATE_WIDTH_DEGREES) % 360.0
            activation = activation_from_longitude(start)
            seen.append(activation.gate)
            self.assertEqual(activation.line, 1, f"gate {activation.gate} should start at line 1")
            if index:
                previous = activation_from_longitude(start - 1e-7)
                self.assertNotEqual(previous.gate, activation.gate)
                self.assertEqual(previous.line, 6)
        self.assertEqual(sorted(seen), list(range(1, 65)))
        self.assertEqual(seen, list(GATE_SEQUENCE))

    def test_wheel_starts_with_gate_41_at_two_degrees_aquarius(self) -> None:
        self.assertAlmostEqual(WHEEL_START_DEGREES, 302.0)
        self.assertEqual(activation_from_longitude(302.0).gate, 41)
        # 302 deg is 2 deg of Aquarius, i.e. 58 deg past 0 deg Aries.
        self.assertAlmostEqual((302.0 - 0.0) % 360.0, 302.0)

    def test_nested_subdivisions_tile_a_gate(self) -> None:
        self.assertAlmostEqual(LINE_WIDTH_DEGREES * 6.0, GATE_WIDTH_DEGREES)
        self.assertAlmostEqual(COLOR_WIDTH_DEGREES * 6.0, LINE_WIDTH_DEGREES)
        self.assertAlmostEqual(TONE_WIDTH_DEGREES * 6.0, COLOR_WIDTH_DEGREES)
        self.assertAlmostEqual(BASE_WIDTH_DEGREES * 5.0, TONE_WIDTH_DEGREES)
        first = activation_from_longitude(WHEEL_START_DEGREES)
        self.assertEqual((first.line, first.color, first.tone, first.base), (1, 1, 1, 1))
        last = activation_from_longitude(WHEEL_START_DEGREES + GATE_WIDTH_DEGREES - 1e-9)
        self.assertEqual((last.line, last.color, last.tone, last.base), (6, 6, 6, 5))

    def test_boundary_warning_marks_only_gate_and_line_edges(self) -> None:
        exact_boundary = activation_from_longitude(302.0)
        self.assertTrue(exact_boundary.boundary_warning)
        middle = activation_from_longitude(302.0 + 0.5 * LINE_WIDTH_DEGREES)
        self.assertFalse(middle.boundary_warning)


@requires_ephemeris
class TestDesignMoment(unittest.TestCase):
    """The Design instant is 88 degrees of solar arc before birth."""

    CASES = (
        (date(1990, 5, 17), time(13, 0), "Europe/Riga"),
        (date(1962, 11, 5), time(23, 45), "Asia/Tokyo"),
        (date(2000, 1, 1), time(0, 30), "Australia/Sydney"),
    )

    def test_solar_arc_is_eightyeight_degrees(self) -> None:
        ephemeris = shared_ephemeris()
        for birth_date, birth_time, tz_id in self.CASES:
            with self.subTest(tz_id=tz_id, date=birth_date):
                birth = BirthData(
                    birth_date=birth_date,
                    birth_time=birth_time,
                    tz_id=tz_id,
                    time_accuracy=TimeAccuracy.EXACT,
                )
                chart = calculate_chart(birth, ephemeris)
                birth_utc = utc_from_chart(chart, "utc_birth")
                design_utc = utc_from_chart(chart, "utc_design")

                self.assertLess(design_utc, birth_utc)
                arc = (
                    ephemeris.longitude(birth_utc, "sun") - ephemeris.longitude(design_utc, "sun")
                ) % 360.0
                # 0.002 deg is ~7" of solar motion, i.e. well under a minute of time.
                self.assertLess(abs(signed_delta(arc, 88.0)), 0.002)

                elapsed = (birth_utc - design_utc).total_seconds() / 86_400.0
                self.assertGreaterEqual(elapsed, 85.0)
                # The 88° apparent solar arc spans up to ~92.3 days near aphelion.
                self.assertLessEqual(elapsed, 92.6)

    def test_design_time_is_reproducible(self) -> None:
        ephemeris = shared_ephemeris()
        birth_utc = datetime(1990, 5, 17, 10, 0, tzinfo=UTC)
        first = find_design_time(birth_utc, ephemeris)
        second = find_design_time(birth_utc, ephemeris)
        self.assertEqual(first, second)
        self.assertEqual(first.tzinfo, UTC)

    def test_arc_root_is_bracketed_by_solar_motion(self) -> None:
        ephemeris = shared_ephemeris()
        birth_utc = datetime(1990, 5, 17, 10, 0, tzinfo=UTC)
        design_utc = find_design_time(birth_utc, ephemeris)
        target = (ephemeris.longitude(birth_utc, "sun") - 88.0) % 360.0
        before = signed_delta(ephemeris.longitude(design_utc - timedelta(hours=6), "sun"), target)
        after = signed_delta(ephemeris.longitude(design_utc + timedelta(hours=6), "sun"), target)
        self.assertLess(before, 0.0)
        self.assertGreater(after, 0.0)


@requires_ephemeris
class TestTrueLunarNode(unittest.TestCase):
    """The node must behave like the Moon's osculating ascending node."""

    EPOCHS = (
        datetime(1950, 3, 21, 6, 0, tzinfo=UTC),
        datetime(1990, 5, 17, 9, 30, tzinfo=UTC),
        datetime(2024, 3, 20, 3, 6, tzinfo=UTC),
    )

    def test_true_node_stays_within_the_mean_node_envelope(self) -> None:
        ephemeris = shared_ephemeris()
        for instant in self.EPOCHS:
            with self.subTest(epoch=instant.date()):
                node = ephemeris.longitude(instant, "north_node")
                self.assertGreaterEqual(node, 0.0)
                self.assertLess(node, 360.0)
                # The osculating node oscillates around the mean node by less
                # than ~1.8 deg; more would indicate a frame or sign error.
                self.assertLess(abs(signed_delta(node, mean_lunar_node(instant))), 1.8)

    def test_true_node_retrogrades_on_average(self) -> None:
        ephemeris = shared_ephemeris()
        for instant in self.EPOCHS:
            with self.subTest(epoch=instant.date()):
                drift = signed_delta(
                    ephemeris.longitude(instant + timedelta(days=365), "north_node"),
                    ephemeris.longitude(instant, "north_node"),
                )
                self.assertGreaterEqual(drift, -20.5)
                self.assertLessEqual(drift, -18.2)

    def test_node_is_true_not_mean(self) -> None:
        ephemeris = shared_ephemeris()
        offsets = [
            abs(signed_delta(ephemeris.longitude(instant, "north_node"), mean_lunar_node(instant)))
            for instant in self.EPOCHS
        ]
        # A mean-node implementation would land within arcminutes of Meeus.
        self.assertGreater(max(offsets), 0.2)


@requires_ephemeris
class TestRealChartShape(unittest.TestCase):
    """Structural invariants that must hold on a real ephemeris too."""

    def test_chart_relations_on_de440(self) -> None:
        ephemeris = shared_ephemeris()
        birth = BirthData(
            birth_date=date(1990, 5, 17),
            birth_time=time(13, 0),
            tz_id="Europe/Riga",
            latitude=56.9496,
            longitude=24.1052,
            place_label="Riga",
            time_accuracy=TimeAccuracy.EXACT,
        )
        chart = calculate_chart(birth, ephemeris)

        self.assertEqual(len(chart["activations"]), 26)
        rows = {(row["side"], row["body"]): row for row in chart["activations"]}
        self.assertEqual({key[1] for key in rows}, set(PLANET_ORDER))

        for side in ("personality", "design"):
            sun = rows[(side, "sun")]
            earth = rows[(side, "earth")]
            node = rows[(side, "north_node")]
            south = rows[(side, "south_node")]
            self.assertAlmostEqual(signed_delta(earth["longitude"], sun["longitude"] + 180.0), 0.0)
            self.assertAlmostEqual(signed_delta(south["longitude"], node["longitude"] + 180.0), 0.0)
            # Earth and south node are derivable, so their gates must be too.
            self.assertEqual(earth["gate"], activation_from_longitude(earth["longitude"]).gate)
            self.assertEqual(south["gate"], activation_from_longitude(south["longitude"]).gate)

        self.assertEqual(
            chart["profile"],
            f"{rows[('personality', 'sun')]['line']}/{rows[('design', 'sun')]['line']}",
        )
        cross = chart["cross"]["gates"]
        self.assertEqual(cross["personality_sun"], rows[("personality", "sun")]["gate"])
        self.assertEqual(cross["personality_earth"], rows[("personality", "earth")]["gate"])
        self.assertEqual(cross["design_sun"], rows[("design", "sun")]["gate"])
        self.assertEqual(cross["design_earth"], rows[("design", "earth")]["gate"])
        self.assertEqual(chart["cross"]["angle"], "right")

        gate_to_center = {gate: center for center, gates in CENTER_GATES.items() for gate in gates}
        active = {row["gate"] for row in chart["activations"]}
        expected = {f"{a}-{b}" for a, b in CHANNELS if a in active and b in active}
        self.assertEqual(set(chart["channels"]), expected)
        for channel in chart["channels"]:
            gate_a, gate_b = (int(part) for part in channel.split("-"))
            center_a, center_b = gate_to_center[gate_a], gate_to_center[gate_b]
            self.assertNotEqual(center_a, center_b)
            self.assertEqual(chart["centers"][center_a], "defined")
            self.assertEqual(chart["centers"][center_b], "defined")

    def test_calculation_is_deterministic(self) -> None:
        ephemeris = shared_ephemeris()
        birth = BirthData(
            birth_date=date(2024, 3, 20),
            birth_time=time(19, 20),
            tz_id="America/Sao_Paulo",
            time_accuracy=TimeAccuracy.EXACT,
        )
        self.assertEqual(calculate_chart(birth, ephemeris), calculate_chart(birth, ephemeris))


if __name__ == "__main__":
    unittest.main()
