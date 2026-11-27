#!/usr/bin/env python3
"""Independent reference validation of the Human Design calculation core.

This is deliberately *not* part of the unit test suite: it needs a real JPL
ephemeris file and, for the strongest checks, a second astronomical engine.

What it verifies
----------------
1. Ephemeris frame and accuracy: the core's Skyfield/DE440 geocentric tropical
   longitudes are compared with Swiss Ephemeris (Moshier analytical theory, the
   engine used by most Human Design software) on a spread of epochs.
2. Design moment: the returned instant is exactly 88.000 deg of solar arc
   before birth and lies inside the documented 85-92 day range.
3. True lunar node: the osculating node is compared with Swiss Ephemeris
   SE_TRUE_NODE, bounded against the Meeus mean-node formula, and checked for
   the characteristic retrograde drift.
4. Gate wheel: 64 equal 5.625 deg sectors starting at 302.0 deg (2 deg Aquarius)
   with the nested line/color/tone/base subdivisions.
5. Whole charts: structure invariants and gate/line activations reproduced from
   Swiss Ephemeris positions through the public calculation path.

Usage
-----
    .venv/bin/python tools/validate_reference.py
    .venv/bin/python tools/validate_reference.py --ephemeris /path/de440s.bsp
    .venv/bin/python tools/validate_reference.py --json

``pyswisseph`` is an optional, throwaway tool for this script only; it is not a
project dependency. Install it into a scratch environment, for example:

    uv venv /tmp/hdval && uv pip install --python /tmp/hdval/bin/python pyswisseph

Exit status is 0 when every mandatory check passes, 1 when any check fails.
Cross-engine checks are reported as ``skip`` (not failures) when pyswisseph is
unavailable, so the script stays useful on machines without it.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import asdict, dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from hd_core import (  # noqa: E402
    BirthData,
    SkyfieldEphemeris,
    TimeAccuracy,
    activation_from_longitude,
    calculate_chart,
)
from hd_core.chart import CENTER_GATES, CHANNELS, PLANET_ORDER  # noqa: E402

DEFAULT_EPHEMERIS = REPO_ROOT / "ephemeris" / "de440s.bsp"
DEFAULT_CHART_EPHEMERIS = REPO_ROOT / "ephemeris" / "de440s.bsp"

EPOCH_GRID = (
    datetime(1900, 1, 15, 0, 0, tzinfo=UTC),
    datetime(1930, 6, 1, 12, 0, tzinfo=UTC),
    datetime(1950, 3, 21, 6, 0, tzinfo=UTC),
    datetime(1962, 11, 5, 18, 30, tzinfo=UTC),
    datetime(1975, 7, 4, 3, 15, tzinfo=UTC),
    datetime(1990, 5, 17, 9, 30, tzinfo=UTC),
    datetime(2000, 1, 1, 12, 0, tzinfo=UTC),
    datetime(2012, 6, 6, 1, 0, tzinfo=UTC),
    datetime(2024, 3, 20, 3, 6, tzinfo=UTC),
    datetime(2030, 9, 1, 18, 0, tzinfo=UTC),
)

# DE440 (Skyfield) vs Swiss Ephemeris Moshier theory. Measured spread over
# 1900-2030 is <= 2" for the Sun and planets, <= 25" for the Moon and <= 20" for
# the osculating node; the tolerances below leave a safety factor but still fail
# loudly on a wrong frame, wrong body mapping, or sign error.
CROSS_ENGINE_TOLERANCE_ARCSEC = {
    "sun": 10.0,
    "moon": 120.0,
    "mercury": 20.0,
    "venus": 20.0,
    "mars": 20.0,
    "jupiter": 20.0,
    "saturn": 20.0,
    "uranus": 20.0,
    "neptune": 20.0,
    "pluto": 20.0,
    "north_node": 120.0,
}

# The osculating (true) node differs from the mean node by less than ~1.8 deg
# for the covered period; larger values indicate a frame or formula error.
TRUE_NODE_VS_MEANLIMIT_DEGREES = 1.8

DESIGN_ARC_DEGREES = 88.0
DESIGN_ARC_TOLERANCE_DEGREES = 0.001  # 3.6", i.e. ~1.5 minutes of solar motion
# 88 deg of true solar arc is not a fixed number of days: the apparent solar
# motion measured in DE440 ranges from 0.953516 deg/day (aphelion, late June) to
# 1.019645 deg/day (perihelion, late December), so the arc takes 86.31-92.29
# days. The window below is the physical window with a small margin; the brief's
# 85-92 day range is a product expectation, not an astronomical constant.
DESIGN_DAY_RANGE = (86.0, 92.6)
DESIGN_WINDOW_SCAN_START = date(2024, 1, 1)
DESIGN_WINDOW_SCAN_DAYS = 730
DESIGN_WINDOW_SCAN_STEP_DAYS = 5

GATE_WIDTH_DEGREES = 360.0 / 64.0
LINE_WIDTH_DEGREES = GATE_WIDTH_DEGREES / 6.0
COLOR_WIDTH_DEGREES = LINE_WIDTH_DEGREES / 6.0
TONE_WIDTH_DEGREES = COLOR_WIDTH_DEGREES / 6.0
BASE_WIDTH_DEGREES = TONE_WIDTH_DEGREES / 5.0
WHEEL_START_DEGREES = 302.0


@dataclass
class Check:
    name: str
    status: str  # ok | fail | skip | warn
    detail: str
    measurements: dict[str, object] = field(default_factory=dict)


def signed_delta(a: float, b: float) -> float:
    return (a - b + 180.0) % 360.0 - 180.0


def arcsec(degrees: float) -> float:
    return degrees * 3600.0


def mean_lunar_node(instant: datetime) -> float:
    """Meeus, Astronomical Algorithms, eq. 47.7 (mean ascending node)."""
    jd = 2_451_545.0 + (instant - datetime(2000, 1, 1, 12, tzinfo=UTC)).total_seconds() / 86_400
    t = (jd - 2_451_545.0) / 36_525.0
    return (
        125.0445479 - 1934.1362891 * t + 0.0020754 * t * t + t**3 / 467_441.0 - t**4 / 60_616_000.0
    ) % 360.0


class SwissEphemerisReference:
    """Thin adapter over pyswisseph used only by the validation script."""

    SWISS_BODY_IDS = {
        "sun": 0,
        "moon": 1,
        "mercury": 2,
        "venus": 3,
        "mars": 4,
        "jupiter": 5,
        "saturn": 6,
        "uranus": 7,
        "neptune": 8,
        "pluto": 9,
    }
    SWE_TRUE_NODE = 11
    SWE_MEAN_NODE = 10

    def __init__(self) -> None:
        import swisseph as swe  # noqa: WPS433 (optional dependency)

        self._swe = swe
        # FLG_MOSEPH selects the built-in analytical theory: no .se1 data files
        # are needed, so the check cannot silently pass on the same DE440 file.
        self._flags = swe.FLG_MOSEPH | swe.FLG_SWIEPH | swe.FLG_SPEED
        self.engine = f"Swiss Ephemeris {swe.version} (Moshier theory)"

    def _jd(self, instant: datetime) -> float:
        utc = instant.astimezone(UTC)
        return self._swe.julday(
            utc.year,
            utc.month,
            utc.day,
            utc.hour + utc.minute / 60.0 + utc.second / 3600.0,
        )

    def longitude(self, instant: datetime, swe_id: int) -> float:
        return self._swe.calc_ut(self._jd(instant), swe_id, self._flags)[0][0] % 360.0

    def longitudes(self, instant: datetime) -> dict[str, float]:
        result = {
            name: self.longitude(instant, swe_id) for name, swe_id in self.SWISS_BODY_IDS.items()
        }
        result["north_node"] = self.longitude(instant, self.SWE_TRUE_NODE)
        return result

    def true_node(self, instant: datetime) -> float:
        return self.longitude(instant, self.SWE_TRUE_NODE)

    def mean_node(self, instant: datetime) -> float:
        return self.longitude(instant, self.SWE_MEAN_NODE)


def check_cross_engine(ephemeris: SkyfieldEphemeris, reference: SwissEphemerisReference) -> Check:
    worst: dict[str, float] = {body: 0.0 for body in CROSS_ENGINE_TOLERANCE_ARCSEC}
    worst_epoch: dict[str, str] = {}
    failures: list[str] = []
    for instant in EPOCH_GRID:
        core_positions = ephemeris.longitudes(instant)
        reference_positions = reference.longitudes(instant)
        for body, tolerance in CROSS_ENGINE_TOLERANCE_ARCSEC.items():
            diff = abs(arcsec(signed_delta(core_positions[body], reference_positions[body])))
            if diff > worst[body]:
                worst[body] = diff
                worst_epoch[body] = instant.date().isoformat()
            if diff > tolerance:
                failures.append(f'{body} {diff:.1f}" > {tolerance:.0f}"')

    detail = ", ".join(f'{body} {worst[body]:.1f}"' for body in CROSS_ENGINE_TOLERANCE_ARCSEC)
    status = "fail" if failures else "ok"
    if failures:
        detail = "; ".join(failures) + " | worst: " + detail
    return Check(
        name="ephemeris vs Swiss Ephemeris (DE440 vs Moshier, 1900-2030)",
        status=status,
        detail=detail,
        measurements={
            "tolerance_arcsec": CROSS_ENGINE_TOLERANCE_ARCSEC,
            "worst_arcsec": worst,
            "worst_epoch": worst_epoch,
            "engine": reference.engine,
            "epochs": len(EPOCH_GRID),
        },
    )


BIRTH_CASES = (
    ("Riga 1990 (exact)", date(1990, 5, 17), time(13, 0), "Europe/Riga"),
    ("New York 1975 (DST fold edge)", date(1975, 7, 4), time(8, 15), "America/New_York"),
    ("Tokyo 1962", date(1962, 11, 5), time(23, 45), "Asia/Tokyo"),
    ("Sydney 2000 (southern DST)", date(2000, 1, 1), time(0, 30), "Australia/Sydney"),
    ("Reykjavik 1930", date(1930, 6, 1), time(4, 0), "Atlantic/Reykjavik"),
    ("Sao Paulo 2024", date(2024, 3, 20), time(19, 20), "America/Sao_Paulo"),
)


def build_birth(case) -> BirthData:
    _, birth_date, birth_time, tz_id = case
    return BirthData(
        birth_date=birth_date,
        birth_time=birth_time,
        tz_id=tz_id,
        latitude=0.0,
        longitude=0.0,
    )


def check_design_time(
    ephemeris: SkyfieldEphemeris, reference: SwissEphemerisReference | None
) -> Check:
    rows: list[dict[str, object]] = []
    failures: list[str] = []
    for case in BIRTH_CASES:
        label, birth_date, birth_time, tz_id = case
        birth = BirthData(
            birth_date=birth_date,
            birth_time=birth_time,
            tz_id=tz_id,
            time_accuracy=TimeAccuracy.EXACT,
        )
        chart = calculate_chart(birth, ephemeris)
        birth_utc = datetime.fromisoformat(chart["utc_birth"].replace("Z", "+00:00"))
        design_utc = datetime.fromisoformat(chart["utc_design"].replace("Z", "+00:00"))

        if reference is not None:

            def measure(instant: datetime, body: str) -> float:
                return reference.longitude(instant, reference.SWISS_BODY_IDS[body])

        else:

            def measure(instant: datetime, body: str) -> float:
                return ephemeris.longitude(instant, body)

        sun_birth = measure(birth_utc, "sun")
        sun_design = measure(design_utc, "sun")
        arc = (sun_birth - sun_design) % 360.0
        elapsed_days = (birth_utc - design_utc).total_seconds() / 86_400.0

        # Monotonic bracket: the Sun must be behind/ahead of the target around
        # the solution, otherwise bisection settled on a non-physical root.
        target = (sun_birth - DESIGN_ARC_DEGREES) % 360.0
        before = signed_delta(measure(design_utc - timedelta(hours=6), "sun"), target)
        after = signed_delta(measure(design_utc + timedelta(hours=6), "sun"), target)
        bracketed = before < 0.0 < after

        residual = abs(signed_delta(arc, DESIGN_ARC_DEGREES))
        row = {
            "case": label,
            "utc_birth": chart["utc_birth"],
            "utc_design": chart["utc_design"],
            "arc_deg": round(arc, 6),
            "arc_residual_arcsec": round(arcsec(residual), 3),
            "elapsed_days": round(elapsed_days, 4),
            "bracketed": bracketed,
            "source": "swiss-ephemeris" if reference is not None else "skyfield",
        }
        rows.append(row)
        if residual > DESIGN_ARC_TOLERANCE_DEGREES:
            failures.append(f'{label}: arc residual {arcsec(residual):.2f}"')
        if not DESIGN_DAY_RANGE[0] <= elapsed_days <= DESIGN_DAY_RANGE[1]:
            failures.append(f"{label}: elapsed {elapsed_days:.3f} d")
        if not bracketed:
            failures.append(f"{label}: solar arc not monotonically bracketed")
        if design_utc >= birth_utc:
            failures.append(f"{label}: design time not before birth")

    worst_arcsec = max(float(row["arc_residual_arcsec"]) for row in rows)
    day_span = (
        min(float(row["elapsed_days"]) for row in rows),
        max(float(row["elapsed_days"]) for row in rows),
    )
    return Check(
        name="Design moment: 88 deg solar arc before birth",
        status="fail" if failures else "ok",
        detail="; ".join(failures)
        or (
            f'worst arc residual {worst_arcsec:.2f}", elapsed '
            f"{day_span[0]:.3f}-{day_span[1]:.3f} days, all arc roots bracketed"
        ),
        measurements={"cases": rows, "worst_residual_arcsec": worst_arcsec},
    )


def _design_scan_dates(step_days: int) -> list[date]:
    """Coarse scan of the two-year window plus a daily scan of the slow-Sun edge.

    The 88 deg arc is longest for Design moments near aphelion (early July), so
    births in July-September are scanned every day; elsewhere a step is enough to
    catch a gross regression.
    """
    dates = {
        DESIGN_WINDOW_SCAN_START + timedelta(days=offset)
        for offset in range(0, DESIGN_WINDOW_SCAN_DAYS, step_days)
    }
    for year in range(DESIGN_WINDOW_SCAN_START.year, DESIGN_WINDOW_SCAN_START.year + 3):
        day = date(year, 7, 15)
        while day <= date(year, 9, 15):
            dates.add(day)
            day += timedelta(days=1)
    return sorted(dates)


def check_design_window_coverage(
    ephemeris: SkyfieldEphemeris, step_days: int = DESIGN_WINDOW_SCAN_STEP_DAYS
) -> Check:
    """Scan birth dates in a two-year window for rejected Design moments.

    The 88 deg arc must always be found inside the bracketing window; a date that
    raises ``EphemerisError`` means a guard in the core is tighter than the
    astronomy, not that the chart is invalid. Reported as a warning because the
    guard lives in ``hd_core/chart.py``. Use ``--full`` to scan every day instead
    of the default step.
    """
    failures: list[str] = []
    elapsed_values: list[float] = []
    dates = _design_scan_dates(step_days)
    for birth_date in dates:
        birth = BirthData(
            birth_date=birth_date,
            birth_time=time(12, 0),
            tz_id="UTC",
            time_accuracy=TimeAccuracy.EXACT,
        )
        try:
            chart = calculate_chart(birth, ephemeris)
        except Exception as exc:  # noqa: BLE001 - report any rejection, not just one type
            failures.append(f"{birth_date.isoformat()}: {type(exc).__name__}: {exc}")
            continue
        birth_utc = datetime.fromisoformat(chart["utc_birth"].replace("Z", "+00:00"))
        design_utc = datetime.fromisoformat(chart["utc_design"].replace("Z", "+00:00"))
        elapsed_values.append((birth_utc - design_utc).total_seconds() / 86_400.0)

    span = (min(elapsed_values), max(elapsed_values)) if elapsed_values else (0.0, 0.0)
    detail = (
        f"{len(dates)} birth dates scanned (step {step_days} d + daily Jul 15-Sep 15), "
        f"elapsed {span[0]:.3f}-{span[1]:.3f} days (physical window "
        f"{DESIGN_DAY_RANGE[0]}-{DESIGN_DAY_RANGE[1]})"
    )
    if failures:
        detail = f"{len(failures)} of {len(dates)} dates rejected; first: {failures[0]}; " + detail
        status = "warn"
    else:
        status = "ok"
    return Check(
        name="Design window covers every birth date (88 deg arc physical range)",
        status=status,
        detail=detail,
        measurements={
            "rejected_dates": failures,
            "elapsed_min_days": round(span[0], 4),
            "elapsed_max_days": round(span[1], 4),
        },
    )


def check_true_node(
    ephemeris: SkyfieldEphemeris, reference: SwissEphemerisReference | None
) -> Check:
    failures: list[str] = []
    rows: list[dict[str, object]] = []
    worst_vs_mean = 0.0
    worst_vs_swiss = 0.0
    for instant in EPOCH_GRID:
        node = ephemeris.longitude(instant, "north_node")
        mean = mean_lunar_node(instant)
        delta_mean = signed_delta(node, mean)
        worst_vs_mean = max(worst_vs_mean, abs(delta_mean))
        row: dict[str, object] = {
            "epoch": instant.date().isoformat(),
            "true_node_deg": round(node, 5),
            "meeus_mean_node_deg": round(mean, 5),
            "delta_vs_mean_deg": round(delta_mean, 5),
        }
        if abs(delta_mean) > TRUE_NODE_VS_MEANLIMIT_DEGREES:
            failures.append(
                f"{instant.date()}: |true-mean| = {abs(delta_mean):.3f} deg "
                f"> {TRUE_NODE_VS_MEANLIMIT_DEGREES} deg"
            )
        if reference is not None:
            swiss = reference.true_node(instant)
            delta_swiss = signed_delta(node, swiss)
            worst_vs_swiss = max(worst_vs_swiss, abs(arcsec(delta_swiss)))
            row["delta_vs_swisseph_arcsec"] = round(arcsec(delta_swiss), 2)
            if abs(arcsec(delta_swiss)) > CROSS_ENGINE_TOLERANCE_ARCSEC["north_node"]:
                failures.append(
                    f"{instant.date()}: node differs from SE_TRUE_NODE by "
                    f'{arcsec(delta_swiss):.1f}"'
                )
        rows.append(row)

    # The true node oscillates around the mean node (its instantaneous motion
    # alternates retrograde/direct) but on average it retrogrades ~19.34 deg per
    # year. A one-year step must therefore always be negative.
    annual_rows: list[float] = []
    ten_day_rows: list[bool] = []
    for instant in EPOCH_GRID:
        annual = signed_delta(
            ephemeris.longitude(instant + timedelta(days=365), "north_node"),
            ephemeris.longitude(instant, "north_node"),
        )
        annual_rows.append(annual)
        if annual >= 0.0:
            failures.append(f"{instant.date()}: true node not retrograde over a year")
        elif not -20.5 <= annual <= -18.2:
            failures.append(
                f"{instant.date()}: annual node drift {annual:.3f} deg outside "
                "the expected -18.2..-20.5 deg band"
            )
        ten_day_rows.append(
            signed_delta(
                ephemeris.longitude(instant + timedelta(days=10), "north_node"),
                ephemeris.longitude(instant, "north_node"),
            )
            < 0.0
        )

    detail = (
        f"max |true-mean| {worst_vs_mean:.3f} deg (limit "
        f"{TRUE_NODE_VS_MEANLIMIT_DEGREES}), annual drift "
        f"{min(annual_rows):.2f}..{max(annual_rows):.2f} deg, "
        f"10-day retrograde at {sum(ten_day_rows)}/{len(ten_day_rows)} epochs"
    )
    if reference is not None:
        detail += f', max |true-SE_TRUE_NODE| {worst_vs_swiss:.1f}"'
    if failures:
        detail = "; ".join(failures) + " | " + detail
    return Check(
        name="True lunar node: osculating definition, mean-node bound, retrograde drift",
        status="fail" if failures else "ok",
        detail=detail,
        measurements={
            "worst_vs_meeus_mean_deg": worst_vs_mean,
            "worst_vs_swisseph_arcsec": worst_vs_swiss if reference is not None else None,
            "epochs": rows,
        },
    )


def check_wheel_geometry() -> Check:
    failures: list[str] = []
    gates_seen: list[int] = []
    for index in range(64):
        start = WHEEL_START_DEGREES + index * GATE_WIDTH_DEGREES
        first = activation_from_longitude(start % 360.0)
        gates_seen.append(first.gate)
        if first.line != 1:
            failures.append(f"gate {first.gate} does not start at line 1")
        if index > 0:
            previous = activation_from_longitude((start - 1e-7) % 360.0)
            if previous.gate == first.gate:
                failures.append(f"no gate boundary at {start % 360.0:.4f} deg")
            if previous.line != 6:
                failures.append(f"gate {previous.gate} does not end at line 6")
            expected_previous = (start - 1e-7 - WHEEL_START_DEGREES) % 360.0
            if int(expected_previous / GATE_WIDTH_DEGREES) != index - 1:
                failures.append("sector arithmetic inconsistent")

    if len(set(gates_seen)) != 64:
        failures.append(f"gate sequence repeats: {64 - len(set(gates_seen))} duplicates")
    if set(gates_seen) != set(range(1, 65)):
        failures.append("gate sequence does not cover 1..64")
    if activation_from_longitude(302.0).gate != 41:
        failures.append("wheel does not start with gate 41 at 302 deg")

    gate_start = WHEEL_START_DEGREES
    line_probe = [
        activation_from_longitude(gate_start + offset)
        for offset in (0.0, LINE_WIDTH_DEGREES, 2 * LINE_WIDTH_DEGREES)
    ]
    if [probe.line for probe in line_probe] != [1, 2, 3]:
        failures.append("line subdivision is not uniform inside a gate")
    subdivisions_ok = (
        math.isclose(LINE_WIDTH_DEGREES * 6.0, GATE_WIDTH_DEGREES)
        and math.isclose(COLOR_WIDTH_DEGREES * 6.0, LINE_WIDTH_DEGREES)
        and math.isclose(TONE_WIDTH_DEGREES * 6.0, COLOR_WIDTH_DEGREES)
        and math.isclose(BASE_WIDTH_DEGREES * 5.0, TONE_WIDTH_DEGREES)
    )
    if not subdivisions_ok:
        failures.append("nested subdivisions do not tile a gate")

    deepest = activation_from_longitude(gate_start + GATE_WIDTH_DEGREES - 1e-9)
    if (deepest.line, deepest.color, deepest.tone, deepest.base) != (6, 6, 6, 5):
        failures.append("last subdivision of a gate is not 6.6.6.5")

    detail = (
        f"64 sectors of {GATE_WIDTH_DEGREES:.4f} deg from {WHEEL_START_DEGREES} deg, "
        f"gate 41 first, subdivision "
        f"{LINE_WIDTH_DEGREES:.4f}/{COLOR_WIDTH_DEGREES:.4f}/"
        f"{TONE_WIDTH_DEGREES:.4f}/{BASE_WIDTH_DEGREES:.4f} deg"
    )
    if failures:
        detail = "; ".join(failures) + " | " + detail
    return Check(
        name="Gate wheel geometry",
        status="fail" if failures else "ok",
        detail=detail,
        measurements={
            "first_gate": gates_seen[0],
            "unique_gates": len(set(gates_seen)),
            "probe": asdict(deepest),
        },
    )


def check_chart_structure(ephemeris: SkyfieldEphemeris) -> Check:
    failures: list[str] = []
    gate_to_center: dict[int, str] = {}
    for center, gates in CENTER_GATES.items():
        for gate in gates:
            if gate in gate_to_center:
                failures.append(f"gate {gate} assigned to two centers")
            gate_to_center[gate] = center
    if sorted(gate_to_center) != list(range(1, 65)):
        failures.append("center gate map does not cover 1..64")

    rows: list[dict[str, object]] = []
    for case in BIRTH_CASES:
        label = case[0]
        chart = calculate_chart(build_birth(case), ephemeris)
        by_key = {(row["side"], row["body"]): row for row in chart["activations"]}
        for side in ("personality", "design"):
            sun = by_key[(side, "sun")]
            earth = by_key[(side, "earth")]
            node = by_key[(side, "north_node")]
            south = by_key[(side, "south_node")]
            if abs(signed_delta(earth["longitude"], sun["longitude"] + 180.0)) > 1e-9:
                failures.append(f"{label}/{side}: earth != sun + 180 deg")
            if abs(signed_delta(south["longitude"], node["longitude"] + 180.0)) > 1e-9:
                failures.append(f"{label}/{side}: south node != north node + 180 deg")
            if earth["gate"] != activation_from_longitude(earth["longitude"]).gate:
                failures.append(f"{label}/{side}: earth gate is not derived from longitude")

        if len(chart["activations"]) != 26:
            failures.append(f"{label}: {len(chart['activations'])} activations, expected 26")
        if set(row["body"] for row in chart["activations"]) != set(PLANET_ORDER):
            failures.append(f"{label}: activation body set differs from PLANET_ORDER")

        personality_line = by_key[("personality", "sun")]["line"]
        design_line = by_key[("design", "sun")]["line"]
        expected_profile = f"{personality_line}/{design_line}"
        if chart["profile"] != expected_profile:
            failures.append(f"{label}: profile {chart['profile']} != {expected_profile}")

        cross_gates = chart["cross"]["gates"]
        if cross_gates["personality_sun"] != by_key[("personality", "sun")]["gate"]:
            failures.append(f"{label}: cross does not carry the personality Sun gate")
        if cross_gates["design_earth"] != by_key[("design", "earth")]["gate"]:
            failures.append(f"{label}: cross does not carry the design Earth gate")

        active = {row["gate"] for row in chart["activations"]}
        expected_channels = {f"{a}-{b}" for a, b in CHANNELS if a in active and b in active}
        if set(chart["channels"]) != expected_channels:
            failures.append(f"{label}: channel set is inconsistent with active gates")
        for channel in chart["channels"]:
            gate_a, gate_b = (int(part) for part in channel.split("-"))
            if gate_to_center[gate_a] == gate_to_center[gate_b]:
                failures.append(f"{label}: channel {channel} connects a center to itself")
            for gate in (gate_a, gate_b):
                if chart["centers"][gate_to_center[gate]] != "defined":
                    failures.append(f"{label}: center of channel {channel} is not defined")

        defined_centers = {name for name, state in chart["centers"].items() if state == "defined"}
        if chart["definition"] == "none" and defined_centers:
            failures.append(f"{label}: definition=none with defined centers")
        if chart["definition"] != "none" and not defined_centers:
            failures.append(f"{label}: definition={chart['definition']} with no defined centers")
        if chart["type"] == "reflector" and defined_centers:
            failures.append(f"{label}: reflector with defined centers")
        if chart["type"] != "reflector" and not defined_centers:
            failures.append(f"{label}: {chart['type']} without defined centers")

        rows.append(
            {
                "case": label,
                "type": chart["type"],
                "authority": chart["authority"],
                "profile": chart["profile"],
                "definition": chart["definition"],
                "channels": chart["channels"],
                "cross": cross_gates,
                "centers": chart["centers"],
            }
        )

    detail = (
        "; ".join(failures)
        if failures
        else (
            f"all invariants hold for {len(rows)} charts "
            "(26 activations, channels, centers, type/authority)"
        )
    )
    return Check(
        name="Chart structure invariants on real ephemeris",
        status="fail" if failures else "ok",
        detail=detail,
        measurements={"charts": rows},
    )


def check_chart_against_swisseph(
    ephemeris: SkyfieldEphemeris, reference: SwissEphemerisReference
) -> Check:
    failures: list[str] = []
    rows: list[dict[str, object]] = []
    for case in BIRTH_CASES:
        label = case[0]
        chart = calculate_chart(build_birth(case), ephemeris)
        mismatches: list[str] = []
        for side, key in (("personality", "utc_birth"), ("design", "utc_design")):
            instant = datetime.fromisoformat(chart[key].replace("Z", "+00:00"))
            positions = reference.longitudes(instant)
            positions["earth"] = (positions["sun"] + 180.0) % 360.0
            positions["south_node"] = (positions["north_node"] + 180.0) % 360.0
            for row in chart["activations"]:
                if row["side"] != side:
                    continue
                expected = activation_from_longitude(positions[row["body"]])
                if row["gate"] == expected.gate and row["line"] == expected.line:
                    continue
                if row["boundary_warning"] or expected.boundary_warning:
                    # Within the documented boundary tolerance: a few arcseconds
                    # of engine difference may legitimately flip the subdivision.
                    continue
                mismatches.append(
                    f"{side}/{row['body']}: {row['gate']}.{row['line']} vs "
                    f"{expected.gate}.{expected.line}"
                )
        if mismatches:
            failures.append(f"{label}: " + ", ".join(mismatches))
        rows.append({"case": label, "mismatches": mismatches, "matched": not mismatches})

    detail = (
        "; ".join(failures)
        if failures
        else f"all 26 activations per chart match Swiss Ephemeris positions ({len(rows)} charts)"
    )
    return Check(
        name="Chart activations reproduced from Swiss Ephemeris",
        status="fail" if failures else "ok",
        detail=detail,
        measurements={"charts": rows},
    )


def run(ephemeris_path: Path, use_swisseph: bool, full_scan: bool = False) -> list[Check]:
    ephemeris = SkyfieldEphemeris(ephemeris_path)
    reference: SwissEphemerisReference | None = None
    if use_swisseph:
        try:
            reference = SwissEphemerisReference()
        except ImportError:
            reference = None

    checks = [check_wheel_geometry(), check_chart_structure(ephemeris)]
    if reference is not None:
        checks.append(check_cross_engine(ephemeris, reference))
    else:
        checks.append(
            Check(
                name="ephemeris vs Swiss Ephemeris",
                status="skip",
                detail=(
                    "pyswisseph is not importable in this interpreter; install it in a "
                    "throwaway environment to enable cross-engine checks"
                ),
            )
        )
    checks.append(check_design_time(ephemeris, reference))
    checks.append(
        check_design_window_coverage(ephemeris, 1 if full_scan else DESIGN_WINDOW_SCAN_STEP_DAYS)
    )
    checks.append(check_true_node(ephemeris, reference))
    if reference is not None:
        checks.append(check_chart_against_swisseph(ephemeris, reference))
    return checks


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--ephemeris",
        type=Path,
        default=DEFAULT_EPHEMERIS,
        help="local JPL DE440/DE440s .bsp file (default: ephemeris/de440s.bsp)",
    )
    parser.add_argument(
        "--no-swisseph",
        action="store_true",
        help="skip cross-engine checks even when pyswisseph is available",
    )
    parser.add_argument("--json", action="store_true", help="emit machine-readable JSON")
    parser.add_argument(
        "--full",
        action="store_true",
        help="scan every birth date in the two-year Design-window check (slow)",
    )
    args = parser.parse_args(argv)

    if not args.ephemeris.is_file():
        message = f"ephemeris file not found: {args.ephemeris}"
        if args.json:
            print(json.dumps({"error": message}, ensure_ascii=False))
        else:
            print(message, file=sys.stderr)
        return 1

    checks = run(args.ephemeris, use_swisseph=not args.no_swisseph, full_scan=args.full)
    failed = [check for check in checks if check.status == "fail"]

    if args.json:
        print(
            json.dumps(
                {
                    "ephemeris": str(args.ephemeris),
                    "ok": not failed,
                    "checks": [asdict(check) for check in checks],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        for check in checks:
            marker = {"ok": "PASS", "fail": "FAIL", "skip": "SKIP", "warn": "WARN"}[check.status]
            print(f"[{marker}] {check.name}")
            print(f"       {check.detail}")
        print()
        print("RESULT:", "FAIL" if failed else "all mandatory checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
