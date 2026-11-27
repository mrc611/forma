"""Натальная карта: тропические знаки, углы, дома и аспекты (раздел 5.13 ТЗ).

Модуль чистый: получает готовый UTC-момент и провайдер эфемерид, ничего не
скачивает и не хранит. Асцендент и дома считаются только при известных
координатах места; без них карта остаётся набором положений и аспектов.
"""

from __future__ import annotations

import math
from datetime import UTC, datetime
from typing import Any

from .ephemeris import Ephemeris
from .models import ChartInputError

NATAL_VERSION = "1.0.0"

SIGN_KEYS = (
    "aries",
    "taurus",
    "gemini",
    "cancer",
    "leo",
    "virgo",
    "libra",
    "scorpio",
    "sagittarius",
    "capricorn",
    "aquarius",
    "pisces",
)

SIGN_NAMES_RU = {
    "aries": "Овен",
    "taurus": "Телец",
    "gemini": "Близнецы",
    "cancer": "Рак",
    "leo": "Лев",
    "virgo": "Дева",
    "libra": "Весы",
    "scorpio": "Скорпион",
    "sagittarius": "Стрелец",
    "capricorn": "Козерог",
    "aquarius": "Водолей",
    "pisces": "Рыбы",
}

SIGN_ELEMENTS = {
    "aries": "fire",
    "leo": "fire",
    "sagittarius": "fire",
    "taurus": "earth",
    "virgo": "earth",
    "capricorn": "earth",
    "gemini": "air",
    "libra": "air",
    "aquarius": "air",
    "cancer": "water",
    "scorpio": "water",
    "pisces": "water",
}

# Тела, которые ТЗ требует для MVP: семь классических.
NATAL_BODIES = ("sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn")

ASPECTS = (
    ("conjunction", 0.0),
    ("sextile", 60.0),
    ("square", 90.0),
    ("trine", 120.0),
    ("opposition", 180.0),
)

ASPECT_NAMES_RU = {
    "conjunction": "Соединение",
    "sextile": "Секстиль",
    "square": "Квадрат",
    "trine": "Трин",
    "opposition": "Оппозиция",
}

WIDE_ORB_BODIES = frozenset({"sun", "moon"})
WIDE_ORB_DEGREES = 8.0
NARROW_ORB_DEGREES = 6.0

PLACIDUS_MAX_LATITUDE = 66.0
HOUSE_SYSTEMS = ("whole_sign", "placidus")


def _julian_day(instant: datetime) -> float:
    """Юлианская дата по алгоритму Meeus 7.1 (UTC)."""
    if instant.tzinfo is None or instant.utcoffset() is None:
        raise ChartInputError("Для натальной карты нужен момент с часовым поясом")
    instant = instant.astimezone(UTC)
    year, month = instant.year, instant.month
    day = (
        instant.day
        + (instant.hour + (instant.minute + (instant.second + instant.microsecond / 1e6) / 60) / 60)
        / 24
    )
    if month <= 2:
        year -= 1
        month += 12
    century = year // 100
    correction = 2 - century + century // 4
    return (
        math.floor(365.25 * (year + 4716))
        + math.floor(30.6001 * (month + 1))
        + day
        + correction
        - 1524.5
    )


def gmst_degrees(instant: datetime) -> float:
    """Среднее звёздное время по Гринвичу в градусах."""
    jd = _julian_day(instant)
    centuries = (jd - 2451545.0) / 36525.0
    gmst = (
        280.46061837
        + 360.98564736629 * (jd - 2451545.0)
        + 0.000387933 * centuries**2
        - centuries**3 / 38710000.0
    )
    return gmst % 360.0


def local_sidereal_degrees(instant: datetime, longitude: float) -> float:
    """Местное звёздное время (RAMC): восточная долгота положительна."""
    return (gmst_degrees(instant) + longitude) % 360.0


def mean_obliquity_degrees(instant: datetime) -> float:
    """Средний наклон эклиптики по Meeus 22.2."""
    centuries = (_julian_day(instant) - 2451545.0) / 36525.0
    seconds = 21.448 - centuries * (46.8150 + centuries * (0.00059 - centuries * 0.001813))
    return 23.0 + (26.0 + seconds / 60.0) / 60.0


def _ascendant_from_ramc(ramc: float, latitude: float, obliquity: float) -> float:
    theta = math.radians(ramc)
    epsilon = math.radians(obliquity)
    phi = math.radians(latitude)
    y = math.cos(theta)
    x = -(math.sin(theta) * math.cos(epsilon) + math.tan(phi) * math.sin(epsilon))
    return math.degrees(math.atan2(y, x)) % 360.0


def _midheaven_from_ramc(ramc: float, obliquity: float) -> float:
    alpha = math.radians(ramc)
    epsilon = math.radians(obliquity)
    return math.degrees(math.atan2(math.sin(alpha), math.cos(alpha) * math.cos(epsilon))) % 360.0


def ascendant_longitude(instant: datetime, latitude: float, longitude: float) -> float:
    """Тропическая долгота асцендента для момента и координат места."""
    if not -90.0 <= latitude <= 90.0:
        raise ChartInputError("Широта должна быть в диапазоне -90…90")
    if abs(latitude) > 89.5:
        raise ChartInputError("Асцендент не определён на полюсе: укажите другую широту")
    return _ascendant_from_ramc(
        local_sidereal_degrees(instant, longitude), latitude, mean_obliquity_degrees(instant)
    )


def midheaven_longitude(instant: datetime, longitude: float) -> float:
    """Тропическая долгота середины неба (MC)."""
    ramc = local_sidereal_degrees(instant, longitude)
    return _midheaven_from_ramc(ramc, mean_obliquity_degrees(instant))


def _wrap_signed(value: float) -> float:
    return (value + 180.0) % 360.0 - 180.0


def placidus_cusps(ramc: float, latitude: float, obliquity: float) -> list[float]:
    """Дома Плацидуса: трисекция дневных и ночных полудуг (итерационно)."""
    epsilon = math.radians(obliquity)
    phi = math.radians(latitude)
    mc = _midheaven_from_ramc(ramc, obliquity)
    asc = _ascendant_from_ramc(ramc, latitude, obliquity)
    ic = (mc + 180.0) % 360.0

    def semi_arcs(longitude: float) -> tuple[float, float]:
        declination = math.asin(math.sin(epsilon) * math.sin(math.radians(longitude)))
        argument = math.tan(phi) * math.tan(declination)
        if not -1.0 <= argument <= 1.0:
            raise ChartInputError("Широта слишком велика для домов Плацидуса")
        diurnal = 90.0 + math.degrees(math.asin(argument))
        return diurnal, 180.0 - diurnal

    def solve(seed: float, hour_angle) -> float:
        longitude = seed
        for _ in range(100):
            diurnal, nocturnal = semi_arcs(longitude)
            target_alpha = (ramc - hour_angle(diurnal, nocturnal)) % 360.0
            alpha = math.radians(target_alpha)
            updated = math.degrees(math.atan2(math.sin(alpha), math.cos(alpha) * math.cos(epsilon)))
            updated %= 360.0
            if abs(_wrap_signed(updated - longitude)) < 1e-10:
                return updated
            longitude = updated
        raise ChartInputError("Дома Плацидуса не сошлись; используйте Whole Sign")

    cusps = [0.0] * 12
    cusps[0] = asc
    cusps[3] = ic
    cusps[6] = (asc + 180.0) % 360.0
    cusps[9] = mc

    # Часовая дуга отрицательна к востоку от меридиана: H = RAMC - alpha.
    def one_third_of_day(day: float, night: float) -> float:
        return -day / 3.0

    def two_thirds_of_day(day: float, night: float) -> float:
        return -2.0 * day / 3.0

    def day_and_one_third_of_night(day: float, night: float) -> float:
        return -(day + night / 3.0)

    def day_and_two_thirds_of_night(day: float, night: float) -> float:
        return -(day + 2.0 * night / 3.0)

    cusps[10] = solve((mc + (asc - mc) / 3.0) % 360.0, one_third_of_day)
    cusps[11] = solve((mc + 2.0 * (asc - mc) / 3.0) % 360.0, two_thirds_of_day)
    cusps[1] = solve((asc + (ic - asc) / 3.0) % 360.0, day_and_one_third_of_night)
    cusps[2] = solve((asc + 2.0 * (ic - asc) / 3.0) % 360.0, day_and_two_thirds_of_night)
    cusps[4] = (cusps[10] + 180.0) % 360.0
    cusps[5] = (cusps[11] + 180.0) % 360.0
    cusps[7] = (cusps[1] + 180.0) % 360.0
    cusps[8] = (cusps[2] + 180.0) % 360.0
    return cusps


def whole_sign_cusps(ascendant: float) -> list[float]:
    """Whole Sign: первый дом начинается со знака асцендента."""
    start = math.floor(ascendant / 30.0) * 30.0
    return [(start + 30.0 * index) % 360.0 for index in range(12)]


def sign_position(longitude: float) -> dict[str, Any]:
    """Знак, градус и минута внутри знака для тропической долготы."""
    if not math.isfinite(longitude):
        raise ChartInputError("Долгота должна быть конечным числом")
    normalized = longitude % 360.0
    index = min(int(normalized // 30.0), 11)
    key = SIGN_KEYS[index]
    degree_in_sign = normalized - index * 30.0
    total_minutes = int(round(degree_in_sign * 60.0))
    degree, minute = divmod(total_minutes, 60)
    if degree >= 30:
        degree, minute = 29, 59
    return {
        "longitude": round(normalized, 6),
        "sign": key,
        "sign_name": SIGN_NAMES_RU[key],
        "sign_index": index,
        "element": SIGN_ELEMENTS[key],
        "degree": degree,
        "minute": minute,
        "degree_in_sign": round(degree_in_sign, 6),
        "formatted": f"{degree}°{minute:02d}′ {SIGN_NAMES_RU[key]}",
    }


def _orb_for(body_a: str, body_b: str) -> float:
    if body_a in WIDE_ORB_BODIES or body_b in WIDE_ORB_BODIES:
        return WIDE_ORB_DEGREES
    return NARROW_ORB_DEGREES


def aspect_rows(
    longitudes: dict[str, float], bodies: tuple[str, ...] = NATAL_BODIES
) -> list[dict[str, Any]]:
    """Аспекты между телами с орбисами из ТЗ (8° для Солнца и Луны, 6° иначе)."""
    rows: list[dict[str, Any]] = []
    available = [body for body in bodies if body in longitudes]
    for index, body_a in enumerate(available):
        for body_b in available[index + 1 :]:
            separation = abs(_wrap_signed(longitudes[body_a] - longitudes[body_b]))
            for aspect, angle in ASPECTS:
                deviation = abs(separation - angle)
                if deviation <= _orb_for(body_a, body_b):
                    rows.append(
                        {
                            "a": body_a,
                            "b": body_b,
                            "aspect": aspect,
                            "aspect_name": ASPECT_NAMES_RU[aspect],
                            "angle": angle,
                            "orb": round(deviation, 4),
                            "separation": round(separation, 4),
                            "applying": deviation < 0.001,
                        }
                    )
    rows.sort(key=lambda row: (row["orb"], row["a"], row["b"]))
    return rows


def natal_chart(
    birth_utc: datetime,
    ephemeris: Ephemeris,
    *,
    latitude: float | None = None,
    longitude: float | None = None,
    house_system: str = "whole_sign",
) -> dict[str, Any]:
    """Собрать натальную карту MVP: положения, углы, дома и аспекты."""
    if house_system not in HOUSE_SYSTEMS:
        raise ChartInputError(f"Неизвестная система домов: {house_system!r}")
    positions = ephemeris.longitudes(birth_utc)
    warnings: list[dict[str, str]] = []

    planets = []
    for body in NATAL_BODIES:
        if body not in positions:
            raise ChartInputError(f"Эфемериды не вернули положение тела {body!r}")
        planets.append({"body": body, **sign_position(positions[body])})

    angles: dict[str, Any] | None = None
    houses: dict[str, Any] | None = None
    if latitude is not None and longitude is not None:
        asc = ascendant_longitude(birth_utc, latitude, longitude)
        mc = midheaven_longitude(birth_utc, longitude)
        angles = {"ascendant": sign_position(asc), "midheaven": sign_position(mc)}
        resolved_system = house_system
        if house_system == "placidus" and abs(latitude) > PLACIDUS_MAX_LATITUDE:
            resolved_system = "whole_sign"
            warnings.append(
                {
                    "code": "placidus_fallback",
                    "body": (
                        "Выше 66° широты дома Плацидуса не считаются: использована система "
                        "Whole Sign."
                    ),
                }
            )
        if resolved_system == "placidus":
            try:
                cusps = placidus_cusps(
                    local_sidereal_degrees(birth_utc, longitude),
                    latitude,
                    mean_obliquity_degrees(birth_utc),
                )
            except ChartInputError:
                resolved_system = "whole_sign"
                warnings.append(
                    {
                        "code": "placidus_fallback",
                        "body": (
                            "Дома Плацидуса не сошлись на этой широте: использована Whole Sign."
                        ),
                    }
                )
                cusps = whole_sign_cusps(asc)
        else:
            cusps = whole_sign_cusps(asc)
        houses = {
            "system": resolved_system,
            "cusps": [
                {"house": index + 1, **sign_position(cusp)} for index, cusp in enumerate(cusps)
            ],
        }
    else:
        warnings.append(
            {
                "code": "no_birth_place",
                "body": (
                    "Без места рождения не считаются асцендент и дома; положения планет и аспекты "
                    "от места не зависят."
                ),
            }
        )

    return {
        "calc_version": NATAL_VERSION,
        "system": "astrology",
        "zodiac": "tropical",
        "planets": planets,
        "angles": angles,
        "houses": houses,
        "aspects": aspect_rows(positions),
        "warnings": warnings,
    }
