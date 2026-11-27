"""Pure Human Design chart derivation from birth input and ephemeris data."""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from .ephemeris import BODY_NAMES, Ephemeris, EphemerisError, longitudes_many, sun_longitudes
from .gates import activation_from_longitude
from .models import BirthData, ChartInputError, TimeAccuracy
from .timezone import resolve_birth_datetime

CALC_VERSION = "1.0.0"
DESIGN_ARC_DEGREES = 88.0
DESIGN_SEARCH_MIN_DAYS = 80.0
DESIGN_SEARCH_MAX_DAYS = 100.0
DESIGN_VALIDATION_MIN_DAYS = 85.0
# Earth's orbital eccentricity allows a 88-degree solar arc to take up to ~92.3 days.
DESIGN_VALIDATION_MAX_DAYS = 92.6

PLANET_ORDER = (
    "sun",
    "earth",
    "moon",
    "north_node",
    "south_node",
    "mercury",
    "venus",
    "mars",
    "jupiter",
    "saturn",
    "uranus",
    "neptune",
    "pluto",
)
CHANNELS = (
    (1, 8),
    (2, 14),
    (3, 60),
    (4, 63),
    (5, 15),
    (6, 59),
    (7, 31),
    (9, 52),
    (10, 20),
    (10, 34),
    (10, 57),
    (11, 56),
    (12, 22),
    (13, 33),
    (16, 48),
    (17, 62),
    (18, 58),
    (19, 49),
    (20, 34),
    (20, 57),
    (21, 45),
    (23, 43),
    (24, 61),
    (25, 51),
    (26, 44),
    (27, 50),
    (28, 38),
    (29, 46),
    (30, 41),
    (32, 54),
    (34, 57),
    (35, 36),
    (37, 40),
    (39, 55),
    (42, 53),
    (47, 64),
)
CENTER_GATES = {
    "head": (64, 61, 63),
    "ajna": (47, 24, 4, 17, 43, 11),
    "throat": (62, 23, 56, 35, 12, 45, 33, 8, 31, 20, 16),
    "g": (1, 13, 25, 46, 2, 15, 10, 7),
    "heart": (21, 40, 26, 51),
    "sacral": (5, 14, 29, 59, 9, 3, 42, 27, 34),
    "solar_plexus": (6, 37, 22, 36, 30, 55, 49),
    "spleen": (48, 57, 44, 50, 32, 28, 18),
    "root": (53, 60, 52, 19, 39, 41, 58, 38, 54),
}
CENTER_ORDER = tuple(CENTER_GATES)
MOTOR_CENTERS = frozenset(("heart", "solar_plexus", "sacral", "root"))
MENTAL_PROJECTOR_CENTERS = frozenset(("head", "ajna", "throat"))
RIGHT_ANGLE_PROFILES = frozenset(("1/3", "1/4", "2/4", "2/5"))
LEFT_ANGLE_PROFILES = frozenset(("3/5", "3/6", "4/6", "5/1", "5/2", "6/2", "6/3"))
JUXTAPOSITION_PROFILES = frozenset(("4/1",))

_AUTHORITY_NAMES = {
    "emotional": "Эмоциональный",
    "sacral": "Сакральный",
    "splenic": "Селезёночный",
    "ego": "Эго",
    "self_projected": "Самопроецируемый",
    "mental": "Ментальный (средовой)",
    "lunar": "Лунный",
}


def _iso_utc(instant: datetime) -> str:
    return instant.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _signed_angle_difference(angle: float, target: float) -> float:
    return (angle - target + 180.0) % 360.0 - 180.0


def _longitude_for(ephemeris: Ephemeris, instant: datetime, body: str) -> float:
    """Use an efficient single-body API, falling back to protocol dictionaries."""
    longitude = getattr(ephemeris, "longitude", None)
    if callable(longitude):
        value = longitude(instant, body)
    else:
        positions = ephemeris.longitudes(instant)
        if body not in positions:
            raise EphemerisError(f"Ephemeris provider did not return {body!r} longitude")
        value = positions[body]
    if not math.isfinite(value):
        raise EphemerisError(f"Ephemeris provider returned a non-finite {body!r} longitude")
    return value


def find_design_time(
    birth_utc: datetime,
    ephemeris: Ephemeris,
    *,
    tolerance_seconds: float = 0.5,
    max_iterations: int = 80,
) -> datetime:
    """Find the instant 88° of solar arc before birth using bisection.

    Time is bracketed to 80–100 days before birth and the returned instant is
    accurate to ``tolerance_seconds`` in the time domain. The specification's
    85–92 day sanity range is extended to 92.6 days because Earth's orbital
    eccentricity makes the 88° solar arc take up to about 92.3 days.
    """
    if birth_utc.tzinfo is None or birth_utc.utcoffset() is None:
        raise ChartInputError("birth_utc must be timezone-aware")
    if not math.isfinite(tolerance_seconds) or tolerance_seconds <= 0:
        raise ValueError("tolerance_seconds must be positive and finite")

    birth_utc = birth_utc.astimezone(UTC)
    sun_at_birth = _longitude_for(ephemeris, birth_utc, "sun") % 360.0
    target = (sun_at_birth - DESIGN_ARC_DEGREES) % 360.0

    lower = birth_utc - timedelta(days=DESIGN_SEARCH_MAX_DAYS)
    upper = birth_utc - timedelta(days=DESIGN_SEARCH_MIN_DAYS)

    def error_at(instant: datetime) -> float:
        sun = _longitude_for(ephemeris, instant, "sun")
        return _signed_angle_difference(sun % 360.0, target)

    lower_error = error_at(lower)
    upper_error = error_at(upper)
    if lower_error == 0:
        result = lower
    elif upper_error == 0:
        result = upper
    elif lower_error * upper_error > 0:
        raise EphemerisError(
            f"Could not bracket the {DESIGN_ARC_DEGREES:g}-degree solar arc within "
            f"{DESIGN_SEARCH_MIN_DAYS:g}–{DESIGN_SEARCH_MAX_DAYS:g} days; "
            "check ephemeris coverage and accuracy"
        )
    else:
        result = lower
        for _ in range(max_iterations):
            midpoint = lower + (upper - lower) / 2
            midpoint_error = error_at(midpoint)
            result = midpoint
            if abs((upper - lower).total_seconds()) <= tolerance_seconds:
                break
            if lower_error * midpoint_error <= 0:
                upper, upper_error = midpoint, midpoint_error
            else:
                lower, lower_error = midpoint, midpoint_error
        else:
            raise EphemerisError("Solar-arc bisection did not converge")

    elapsed_days = (birth_utc - result).total_seconds() / 86_400
    if not DESIGN_VALIDATION_MIN_DAYS <= elapsed_days <= DESIGN_VALIDATION_MAX_DAYS:
        raise EphemerisError(
            f"The calculated Design time is {elapsed_days:.3f} days before birth, "
            f"outside the expected {DESIGN_VALIDATION_MIN_DAYS:g}–"
            f"{DESIGN_VALIDATION_MAX_DAYS:g} day range"
        )
    return result.astimezone(UTC)


def _activation_rows(
    side: str, instant: datetime, longitudes: dict[str, float]
) -> list[dict[str, object]]:
    if not set(BODY_NAMES).issubset(longitudes):
        missing = sorted(set(BODY_NAMES).difference(longitudes))
        raise EphemerisError(f"Ephemeris provider is missing positions: {', '.join(missing)}")
    if any(not math.isfinite(longitudes[name]) for name in BODY_NAMES):
        raise EphemerisError("Ephemeris provider returned a non-finite longitude")

    positions = {name: longitudes[name] % 360.0 for name in BODY_NAMES}
    positions["earth"] = (positions["sun"] + 180.0) % 360.0
    positions["south_node"] = (positions["north_node"] + 180.0) % 360.0
    return [
        {
            "side": side,
            "body": body,
            "longitude": positions[body],
            **activation_from_longitude(positions[body]).to_dict(),
        }
        for body in PLANET_ORDER
    ]


def _centers_for_channel(gate_a: int, gate_b: int) -> tuple[str, str]:
    gate_to_center = {gate: center for center, gates in CENTER_GATES.items() for gate in gates}
    return gate_to_center[gate_a], gate_to_center[gate_b]


def _derive_structure(
    active_gates: set[int],
) -> tuple[list[dict[str, object]], dict[str, str], dict[str, set[str]]]:
    channels = [pair for pair in CHANNELS if pair[0] in active_gates and pair[1] in active_gates]
    adjacency = {center: set() for center in CENTER_ORDER}
    for gate_a, gate_b in channels:
        center_a, center_b = _centers_for_channel(gate_a, gate_b)
        adjacency[center_a].add(center_b)
        adjacency[center_b].add(center_a)

    defined = {center for center, neighbors in adjacency.items() if neighbors}
    centers = {center: "defined" if center in defined else "open" for center in CENTER_ORDER}
    channel_rows = [
        {"gates": f"{gate_a}-{gate_b}", "centers": list(_centers_for_channel(gate_a, gate_b))}
        for gate_a, gate_b in channels
    ]
    return channel_rows, centers, adjacency


def _connected_to_throat(adjacency: dict[str, set[str]], start: str) -> bool:
    pending = [start]
    visited: set[str] = set()
    while pending:
        current = pending.pop()
        if current == "throat":
            return True
        if current in visited:
            continue
        visited.add(current)
        pending.extend(adjacency[current] - visited)
    return False


def _derive_type_authority(
    centers: dict[str, str], adjacency: dict[str, set[str]]
) -> tuple[str, str]:
    defined = {name for name, state in centers.items() if state == "defined"}
    if not defined:
        chart_type = "reflector"
        authority = "lunar"
    elif centers["sacral"] == "defined":
        chart_type = (
            "manifesting_generator" if _connected_to_throat(adjacency, "sacral") else "generator"
        )
        if centers["solar_plexus"] == "defined":
            authority = "emotional"
        elif centers["spleen"] == "defined":
            authority = "splenic"
        elif centers["heart"] == "defined":
            authority = "ego"
        else:
            authority = "sacral"
    elif any(
        centers[motor] == "defined" and _connected_to_throat(adjacency, motor)
        for motor in MOTOR_CENTERS
    ):
        chart_type = "manifestor"
        if centers["solar_plexus"] == "defined":
            authority = "emotional"
        elif centers["spleen"] == "defined":
            authority = "splenic"
        else:
            authority = "ego"
    else:
        chart_type = "projector"
        if centers["solar_plexus"] == "defined":
            authority = "emotional"
        elif centers["spleen"] == "defined":
            authority = "splenic"
        elif centers["heart"] == "defined":
            authority = "ego"
        elif centers["g"] == "defined" and _connected_to_throat(adjacency, "g"):
            authority = "self_projected"
        elif defined <= MENTAL_PROJECTOR_CENTERS:
            authority = "mental"
        else:
            # No authority is indicated by the specification for this case;
            # do not invent one or mislabel it as emotional/mental.
            raise ChartInputError(
                "Could not derive a Projector authority from the specified hierarchy"
            )
    return chart_type, authority


def _derive_definition(adjacency: dict[str, set[str]], centers: dict[str, str]) -> str:
    defined = {name for name, state in centers.items() if state == "defined"}
    if not defined:
        return "none"
    components = 0
    visited: set[str] = set()
    for center in CENTER_ORDER:
        if center not in defined or center in visited:
            continue
        components += 1
        pending = [center]
        while pending:
            current = pending.pop()
            if current in visited:
                continue
            visited.add(current)
            pending.extend((adjacency[current] & defined) - visited)
    return {
        1: "single",
        2: "split",
        3: "triple_split",
        4: "quadruple_split",
    }.get(components, "quadruple_split")


def _derive_cross(activations: list[dict[str, object]], profile: str) -> dict[str, object]:
    by_key = {(row["side"], row["body"]): row for row in activations}
    gates = {
        "personality_sun": by_key[("personality", "sun")]["gate"],
        "personality_earth": by_key[("personality", "earth")]["gate"],
        "design_sun": by_key[("design", "sun")]["gate"],
        "design_earth": by_key[("design", "earth")]["gate"],
    }
    if profile in RIGHT_ANGLE_PROFILES:
        angle = "right"
    elif profile in LEFT_ANGLE_PROFILES:
        angle = "left"
    elif profile in JUXTAPOSITION_PROFILES:
        angle = "juxtaposition"
    else:
        raise ChartInputError(f"Profile {profile!r} is not a valid Human Design profile")
    return {"angle": angle, "gates": gates}


def calculate_chart(birth: BirthData, ephemeris: Ephemeris) -> dict[str, object]:
    """Calculate a JSON-compatible Human Design chart using a local ephemeris.

    This function makes no network, storage, or web calls. The caller supplies
    both validated birth data and a preloaded ephemeris.
    """
    if birth.time_accuracy is TimeAccuracy.UNKNOWN:
        raise ChartInputError(
            "Birth time is unknown; a point-in-time chart cannot be calculated. "
            "Provide a time or implement an explicit time-range uncertainty chart."
        )

    utc_birth = resolve_birth_datetime(birth)
    birth_positions = ephemeris.longitudes(utc_birth)
    if "sun" not in birth_positions:
        raise EphemerisError("Ephemeris provider did not return the Sun longitude")
    utc_design = find_design_time(utc_birth, ephemeris)
    design_positions = ephemeris.longitudes(utc_design)

    chart = _assemble_chart(
        utc_birth,
        birth_positions,
        utc_design,
        design_positions,
        time_accuracy=birth.time_accuracy,
    )
    chart["input"] = {
        "birth_date": birth.birth_date.isoformat(),
        "birth_time": birth.birth_time.isoformat() if birth.birth_time else None,
        "tz_id": birth.tz_id,
        "latitude": birth.latitude,
        "longitude": birth.longitude,
        "place_label": birth.place_label,
        "time_accuracy": birth.time_accuracy.value,
        "fold": birth.fold,
    }
    return chart


def _assemble_chart(
    utc_birth: datetime,
    birth_positions: dict[str, float],
    utc_design: datetime,
    design_positions: dict[str, float],
    *,
    time_accuracy: TimeAccuracy = TimeAccuracy.EXACT,
) -> dict[str, object]:
    """Build the chart payload from already computed instants and positions."""
    personality = _activation_rows("personality", utc_birth, birth_positions)
    design = _activation_rows("design", utc_design, design_positions)
    activations = personality + design
    active_gates = {int(row["gate"]) for row in activations}
    channels, centers, adjacency = _derive_structure(active_gates)
    chart_type, authority = _derive_type_authority(centers, adjacency)
    personality_sun = next(row for row in personality if row["body"] == "sun")
    design_sun = next(row for row in design if row["body"] == "sun")
    profile = f"{personality_sun['line']}/{design_sun['line']}"

    warnings: list[dict[str, object]] = []
    if time_accuracy is TimeAccuracy.APPROXIMATE:
        warnings.append(
            {
                "code": "approximate_birth_time",
                "body": (
                    "Время рождения указано приблизительно; зависимые от времени элементы "
                    "могут отличаться."
                ),
                "side": None,
            }
        )
    for activation in activations:
        if activation["boundary_warning"]:
            warnings.append(
                {
                    "code": "boundary_warning",
                    "body": (
                        "Положение близко к границе ворот или линии; небольшая погрешность "
                        "времени может изменить активацию."
                    ),
                    "side": activation["side"],
                    "body_name": activation["body"],
                }
            )

    return {
        "calc_version": CALC_VERSION,
        "utc_birth": _iso_utc(utc_birth),
        "utc_design": _iso_utc(utc_design),
        "activations": activations,
        "channels": [channel["gates"] for channel in channels],
        "channel_details": channels,
        "centers": centers,
        "type": chart_type,
        "authority": authority,
        "authority_label_ru": _AUTHORITY_NAMES[authority],
        "profile": profile,
        "definition": _derive_definition(adjacency, centers),
        "cross": _derive_cross(activations, profile),
        "warnings": warnings,
    }


def find_design_times(
    birth_instants: Sequence[datetime],
    ephemeris: Ephemeris,
    *,
    tolerance_seconds: float = 0.5,
    max_iterations: int = 80,
) -> list[datetime]:
    """Find Design instants for many births by running the bisection in lockstep.

    The batch keeps ephemeris calls vectorised, so a 24-hour window sampled every
    15 minutes costs a few hundred milliseconds instead of tens of seconds.
    """
    if not birth_instants:
        return []
    if not math.isfinite(tolerance_seconds) or tolerance_seconds <= 0:
        raise ValueError("tolerance_seconds must be positive and finite")

    births: list[datetime] = []
    for instant in birth_instants:
        if instant.tzinfo is None or instant.utcoffset() is None:
            raise ChartInputError("birth_instants must be timezone-aware")
        births.append(instant.astimezone(UTC))

    targets = [(value - DESIGN_ARC_DEGREES) % 360.0 for value in sun_longitudes(ephemeris, births)]
    lower = [birth - timedelta(days=DESIGN_SEARCH_MAX_DAYS) for birth in births]
    upper = [birth - timedelta(days=DESIGN_SEARCH_MIN_DAYS) for birth in births]

    def error_value(instant: datetime, target: float) -> float:
        sun = sun_longitudes(ephemeris, [instant])[0]
        return _signed_angle_difference(sun % 360.0, target)

    lower_errors = [
        error_value(instant, target) for instant, target in zip(lower, targets, strict=True)
    ]
    upper_errors = [
        error_value(instant, target) for instant, target in zip(upper, targets, strict=True)
    ]

    for index, (low_error, up_error) in enumerate(zip(lower_errors, upper_errors, strict=True)):
        if low_error == 0:
            upper[index] = lower[index]
        elif up_error == 0:
            lower[index] = upper[index]
        elif low_error * up_error > 0:
            raise EphemerisError(
                "Could not bracket the 88-degree solar arc for one of the requested instants; "
                "check ephemeris coverage and accuracy"
            )

    for _ in range(max_iterations):
        active = [
            index
            for index in range(len(births))
            if (upper[index] - lower[index]).total_seconds() > tolerance_seconds
        ]
        if not active:
            break
        midpoints = [lower[index] + (upper[index] - lower[index]) / 2 for index in active]
        mid_values = sun_longitudes(ephemeris, midpoints)
        for position, index in enumerate(active):
            midpoint = midpoints[position]
            mid_error = _signed_angle_difference(mid_values[position] % 360.0, targets[index])
            if lower_errors[index] * mid_error <= 0:
                upper[index] = midpoint
                upper_errors[index] = mid_error
            else:
                lower[index] = midpoint
                lower_errors[index] = mid_error
    else:
        raise EphemerisError("Solar-arc bisection did not converge")

    results: list[datetime] = []
    for birth, instant in zip(births, lower, strict=True):
        elapsed_days = (birth - instant).total_seconds() / 86_400
        if not DESIGN_VALIDATION_MIN_DAYS <= elapsed_days <= DESIGN_VALIDATION_MAX_DAYS:
            raise EphemerisError(
                f"The calculated Design time is {elapsed_days:.3f} days before birth, "
                f"outside the expected {DESIGN_VALIDATION_MIN_DAYS:g}-"
                f"{DESIGN_VALIDATION_MAX_DAYS:g} day range"
            )
        results.append(instant.astimezone(UTC))
    return results


def calculate_chart_series(
    birth_instants: Sequence[datetime],
    ephemeris: Ephemeris,
    *,
    time_accuracy: TimeAccuracy = TimeAccuracy.EXACT,
) -> list[dict[str, object]]:
    """Calculate one chart per instant for a time window (uncertainty analysis)."""
    births = list(birth_instants)
    if not births:
        return []
    for instant in births:
        if instant.tzinfo is None or instant.utcoffset() is None:
            raise ChartInputError("birth_instants must be timezone-aware")
    normalized = [instant.astimezone(UTC) for instant in births]
    personality_positions = longitudes_many(ephemeris, normalized)
    design_instants = find_design_times(normalized, ephemeris)
    design_positions = longitudes_many(ephemeris, design_instants)
    return [
        _assemble_chart(birth, position, design, design_position, time_accuracy=time_accuracy)
        for birth, position, design, design_position in zip(
            normalized, personality_positions, design_instants, design_positions, strict=True
        )
    ]
