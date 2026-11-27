"""Geocentric tropical ecliptic longitudes for the chart calculation core.

The core accepts an ephemeris provider through a small protocol so it remains
pure and easy to test. Skyfield + the official JPL DE440 file is the reference
implementation; the file must be installed locally and is never fetched
implicitly at calculation time.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol

BODY_NAMES = (
    "sun",
    "moon",
    "mercury",
    "venus",
    "mars",
    "jupiter",
    "saturn",
    "uranus",
    "neptune",
    "pluto",
    "north_node",
)

BODY_SEGMENTS = {
    "sun": "sun",
    "moon": "moon",
    "mercury": "mercury",
    "venus": "venus",
    "mars": "mars barycenter",
    "jupiter": "jupiter barycenter",
    "saturn": "saturn barycenter",
    "uranus": "uranus barycenter",
    "neptune": "neptune barycenter",
    "pluto": "pluto barycenter",
}


class EphemerisError(RuntimeError):
    """Raised when reliable ephemeris positions are unavailable."""


class Ephemeris(Protocol):
    """Provider interface consumed by the deterministic chart calculator."""

    def longitude(self, instant: datetime, body: str) -> float:
        """Return one body's geocentric tropical ecliptic longitude in degrees."""

    def longitudes(self, instant: datetime) -> dict[str, float]:
        """Return geocentric tropical ecliptic longitudes in degrees."""


class SkyfieldEphemeris:
    """Calculate apparent geocentric positions with an explicit DE440 file."""

    def __init__(self, ephemeris_path: str | Path) -> None:
        path = Path(ephemeris_path).expanduser().resolve()
        if not path.is_file():
            raise EphemerisError(
                f"JPL ephemeris not found at {path}; install de440s.bsp locally first"
            )
        try:
            from skyfield.api import load, load_file

            self._eph = load_file(str(path))
            self._timescale = load.timescale(builtin=True)
            self._earth = self._eph["earth"]
            self._segments = {name: self._eph[segment] for name, segment in BODY_SEGMENTS.items()}
            self._moon = self._eph["moon"]
        except ImportError as exc:
            raise EphemerisError(
                "Install the optional 'astronomy' dependencies to use Skyfield"
            ) from exc
        except Exception as exc:
            raise EphemerisError(f"Could not load DE440 ephemeris from {path}: {exc}") from exc

    def longitude(self, instant: datetime, body: str) -> float:
        """Compute only one body's longitude, useful during solar-arc bisection."""
        if instant.tzinfo is None or instant.utcoffset() is None:
            raise EphemerisError("Ephemeris instants must be timezone-aware")
        if body == "north_node":
            t = self._timescale.from_datetime(instant.astimezone(UTC))
            return self._true_lunar_node(t)
        if body not in self._segments:
            raise EphemerisError(f"Unsupported ephemeris body: {body!r}")

        from skyfield.framelib import ecliptic_frame

        t = self._timescale.from_datetime(instant.astimezone(UTC))
        apparent = self._earth.at(t).observe(self._segments[body]).apparent()
        position = ecliptic_frame.rotation_at(t) @ apparent.position.au
        return math.degrees(math.atan2(position[1], position[0])) % 360.0

    def longitudes(self, instant: datetime) -> dict[str, float]:
        if instant.tzinfo is None or instant.utcoffset() is None:
            raise EphemerisError("Ephemeris instants must be timezone-aware")
        t = self._timescale.from_datetime(instant.astimezone(UTC))
        observer = self._earth.at(t)
        result: dict[str, float] = {}

        from skyfield.framelib import ecliptic_frame

        ecliptic_rotation = ecliptic_frame.rotation_at(t)
        for body_name, segment in self._segments.items():
            apparent = observer.observe(segment).apparent()
            ecliptic_position = ecliptic_rotation @ apparent.position.au
            result[body_name] = (
                math.degrees(math.atan2(ecliptic_position[1], ecliptic_position[0])) % 360.0
            )

        result["north_node"] = self._true_lunar_node(t)
        return result

    def sun_longitudes_many(self, instants: Sequence[datetime]) -> list[float]:
        """Return Sun longitudes for many instants in one vectorised call."""
        if not instants:
            return []
        try:
            import numpy as np
            from skyfield.framelib import ecliptic_frame
        except ImportError as exc:  # pragma: no cover - optional dependency
            raise EphemerisError("Install the optional 'astronomy' dependencies") from exc
        for instant in instants:
            if instant.tzinfo is None or instant.utcoffset() is None:
                raise EphemerisError("Ephemeris instants must be timezone-aware")
        t = self._timescale.from_datetimes([i.astimezone(UTC) for i in instants])
        apparent = self._earth.at(t).observe(self._segments["sun"]).apparent()
        rotation = ecliptic_frame.rotation_at(t)
        position = np.einsum("ijn,jn->in", rotation, apparent.position.au)
        shifted = np.atleast_1d(np.degrees(np.arctan2(position[1], position[0])) % 360.0)
        return [float(value) for value in shifted]

    def longitudes_many(self, instants: Sequence[datetime]) -> list[dict[str, float]]:
        """Return all body longitudes for many instants in one vectorised call."""
        if not instants:
            return []
        try:
            import numpy as np
            from skyfield.framelib import ecliptic_frame
        except ImportError as exc:  # pragma: no cover - optional dependency
            raise EphemerisError("Install the optional 'astronomy' dependencies") from exc
        for instant in instants:
            if instant.tzinfo is None or instant.utcoffset() is None:
                raise EphemerisError("Ephemeris instants must be timezone-aware")

        t = self._timescale.from_datetimes([i.astimezone(UTC) for i in instants])
        observer = self._earth.at(t)
        rotation = ecliptic_frame.rotation_at(t)
        rows: list[dict[str, float]] = [{} for _ in instants]
        for body_name, segment in self._segments.items():
            apparent = observer.observe(segment).apparent()
            position = np.einsum("ijn,jn->in", rotation, apparent.position.au)
            values = np.atleast_1d(np.degrees(np.arctan2(position[1], position[0])) % 360.0)
            for index, value in enumerate(values):
                rows[index][body_name] = float(value)
        for index, value in enumerate(self._true_lunar_nodes_many(t, rotation)):
            rows[index]["north_node"] = value
        return rows

    def _true_lunar_nodes_many(self, t, rotation) -> list[float]:
        """Vectorised osculating ascending node for a batch of instants."""
        try:
            import numpy as np

            moon = self._moon.at(t)
            earth = self._earth.at(t)
            position = moon.position.au - earth.position.au
            velocity = moon.velocity.au_per_d - earth.velocity.au_per_d
            position_ecliptic = np.einsum("ijn,jn->in", rotation, position)
            velocity_ecliptic = np.einsum("ijn,jn->in", rotation, velocity)
            angular_momentum = np.cross(position_ecliptic.T, velocity_ecliptic.T)
            node = np.stack(
                [-angular_momentum[:, 1], angular_momentum[:, 0], np.zeros(len(angular_momentum))],
                axis=1,
            )
            if not np.all(np.isfinite(node)):
                raise ValueError("the lunar orbital plane is degenerate")
            values = np.degrees(np.arctan2(node[:, 1], node[:, 0])) % 360.0
            return [float(value) for value in np.atleast_1d(values)]
        except Exception as exc:
            raise EphemerisError(f"Could not calculate the true lunar node: {exc}") from exc

    def _true_lunar_node(self, t) -> float:
        """Return the ascending node of the Moon's osculating orbit in longitude."""
        try:
            import numpy as np
            from skyfield.framelib import ecliptic_frame

            moon_state = self._moon.at(t)
            earth_state = self._earth.at(t)
            position_icrf = moon_state.position.au - earth_state.position.au
            velocity_icrf = moon_state.velocity.au_per_d - earth_state.velocity.au_per_d
            rotation = ecliptic_frame.rotation_at(t)
            position_ecliptic = rotation @ position_icrf
            velocity_ecliptic = rotation @ velocity_icrf
            angular_momentum = np.cross(position_ecliptic, velocity_ecliptic)
            # The ascending node is z × h in the ecliptic reference frame.
            node_ecliptic = np.array([-angular_momentum[1], angular_momentum[0], 0.0])
            if not np.all(np.isfinite(node_ecliptic)) or np.linalg.norm(node_ecliptic) == 0:
                raise ValueError("the lunar orbital plane is degenerate")
            return math.degrees(math.atan2(node_ecliptic[1], node_ecliptic[0])) % 360.0
        except Exception as exc:
            raise EphemerisError(f"Could not calculate the true lunar node: {exc}") from exc


def longitudes_many(ephemeris: Ephemeris, instants: Sequence[datetime]) -> list[dict[str, float]]:
    """Return longitudes for many instants, vectorised when the provider supports it."""
    batch = getattr(ephemeris, "longitudes_many", None)
    if callable(batch):
        return batch(instants)
    return [ephemeris.longitudes(instant) for instant in instants]


def sun_longitudes(ephemeris: Ephemeris, instants: Sequence[datetime]) -> list[float]:
    """Return Sun longitudes for many instants, vectorised when possible."""
    batch = getattr(ephemeris, "sun_longitudes_many", None)
    if callable(batch):
        return batch(instants)
    longitude = getattr(ephemeris, "longitude", None)
    if callable(longitude):
        return [longitude(instant, "sun") for instant in instants]
    return [ephemeris.longitudes(instant)["sun"] for instant in instants]
