"""Human Design gate wheel and its nested activation subdivisions."""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass

WHEEL_START_DEGREES = 302.0
GATE_WIDTH_DEGREES = 360.0 / 64.0
LINE_WIDTH_DEGREES = GATE_WIDTH_DEGREES / 6.0
COLOR_WIDTH_DEGREES = LINE_WIDTH_DEGREES / 6.0
TONE_WIDTH_DEGREES = COLOR_WIDTH_DEGREES / 6.0
BASE_WIDTH_DEGREES = TONE_WIDTH_DEGREES / 5.0
BOUNDARY_WARNING_DEGREES = 0.005

# Clockwise sequence starting at 2 degrees Aquarius, as specified in the brief.
GATE_SEQUENCE = (
    41,
    19,
    13,
    49,
    30,
    55,
    37,
    63,
    22,
    36,
    25,
    17,
    21,
    51,
    42,
    3,
    27,
    24,
    2,
    23,
    8,
    20,
    16,
    35,
    45,
    12,
    15,
    52,
    39,
    53,
    62,
    56,
    31,
    33,
    7,
    4,
    29,
    59,
    40,
    64,
    47,
    6,
    46,
    18,
    48,
    57,
    32,
    50,
    28,
    44,
    1,
    43,
    14,
    34,
    9,
    5,
    26,
    11,
    10,
    58,
    38,
    54,
    61,
    60,
)


@dataclass(frozen=True)
class Activation:
    """A body's position in the 64-gate wheel."""

    gate: int
    line: int
    color: int
    tone: int
    base: int
    boundary_warning: bool = False

    def to_dict(self) -> dict[str, int | bool]:
        return asdict(self)


def activation_from_longitude(
    longitude: float, *, boundary_warning_degrees: float = BOUNDARY_WARNING_DEGREES
) -> Activation:
    """Map a tropical ecliptic longitude in degrees to gate/line/color/tone/base.

    Boundaries belong to the next subdivision, as specified by floor(). A
    warning marks positions within the configured angular tolerance of a gate
    or line boundary. Color boundaries are not part of the product warning rule.
    """
    if not math.isfinite(longitude):
        raise ValueError("longitude must be a finite number")
    if not math.isfinite(boundary_warning_degrees) or boundary_warning_degrees < 0:
        raise ValueError("boundary_warning_degrees must be finite and non-negative")

    offset = (longitude - WHEEL_START_DEGREES) % 360.0
    gate_index = min(int(offset / GATE_WIDTH_DEGREES), 63)
    within_gate = offset - gate_index * GATE_WIDTH_DEGREES

    line_index = min(int(within_gate / LINE_WIDTH_DEGREES), 5)
    within_line = within_gate - line_index * LINE_WIDTH_DEGREES

    color_index = min(int(within_line / COLOR_WIDTH_DEGREES), 5)
    within_color = within_line - color_index * COLOR_WIDTH_DEGREES

    tone_index = min(int(within_color / TONE_WIDTH_DEGREES), 5)
    within_tone = within_color - tone_index * TONE_WIDTH_DEGREES

    base_index = min(int(within_tone / BASE_WIDTH_DEGREES), 4)

    distances = [
        within_gate,
        GATE_WIDTH_DEGREES - within_gate,
        within_gate % LINE_WIDTH_DEGREES,
        LINE_WIDTH_DEGREES - (within_gate % LINE_WIDTH_DEGREES),
    ]
    return Activation(
        gate=GATE_SEQUENCE[gate_index],
        line=line_index + 1,
        color=color_index + 1,
        tone=tone_index + 1,
        base=base_index + 1,
        boundary_warning=min(distances) < boundary_warning_degrees,
    )
