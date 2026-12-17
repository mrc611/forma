"""Place search that works with or without a commercial geocoder key.

The primary path is a small local index for common cities, then Open-Meteo's
keyless geocoding API. Geoapify remains an optional first-choice provider when
`HD_GEOAPIFY_API_KEY` is configured, but a missing or failing key never disables
city search.
"""

# ruff: noqa: E501 — the offline city table is easier to audit one entry per line.
from __future__ import annotations

import json
import os
import threading
from collections import OrderedDict
from dataclasses import dataclass
from functools import lru_cache
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


class GeocodingUnavailable(RuntimeError):
    """Raised when every place-search provider is unavailable."""


@dataclass(frozen=True)
class PlaceResult:
    label: str
    lat: float
    lon: float
    tz_id: str
    place_id: str
    kind: str = "городе"


def _normalize(value: str) -> str:
    return " ".join(value.replace("ё", "е").replace("Ё", "Е").split()).casefold()


def settlement_kind(feature_code: object, population: object, name: str = "") -> str:
    code = str(feature_code or "").upper()
    if code in {"PPLC", "PPLA", "PPLA2", "PPLA3", "PPLA4", "PPLG"}:
        return "городе"
    try:
        pop = float(population) if population is not None else 0.0
    except (TypeError, ValueError):
        pop = 0.0
    if pop >= 50000:
        return "городе"
    if pop >= 5000:
        return "посёлке"
    if code == "PPL":
        return "населённом пункте"
    return "городе"


@dataclass(frozen=True)
class _LocalSeed:
    label: str
    lat: float
    lon: float
    tz_id: str
    aliases: tuple[str, ...]


# Enough coverage for the most common searches, including offline use.
# Coordinates are city-centre points; time zones are IANA identifiers.
_LOCAL_SEEDS: tuple[_LocalSeed, ...] = (
    _LocalSeed("Рига, Латвия", 56.9496, 24.1052, "Europe/Riga", ("riga", "rīga", "рига")),
    _LocalSeed("Москва, Россия", 55.7558, 37.6173, "Europe/Moscow", ("moscow", "москва")),
    _LocalSeed(
        "Санкт-Петербург, Россия",
        59.9343,
        30.3351,
        "Europe/Moscow",
        ("saint petersburg", "st petersburg", "санкт-петербург", "питер"),
    ),
    _LocalSeed(
        "Таллин, Эстония", 59.4370, 24.7536, "Europe/Tallinn", ("tallinn", "таллин", "таллинн")
    ),
    _LocalSeed("Вильнюс, Литва", 54.6872, 25.2797, "Europe/Vilnius", ("vilnius", "вильнюс")),
    _LocalSeed("Киев, Украина", 50.4501, 30.5234, "Europe/Kyiv", ("kyiv", "kiev", "киев", "київ")),
    _LocalSeed("Минск, Беларусь", 53.9006, 27.5590, "Europe/Minsk", ("minsk", "минск")),
    _LocalSeed(
        "Варшава, Польша", 52.2297, 21.0122, "Europe/Warsaw", ("warsaw", "warszawa", "варшава")
    ),
    _LocalSeed("Берлин, Германия", 52.5200, 13.4050, "Europe/Berlin", ("berlin", "берлин")),
    _LocalSeed("Лондон, Великобритания", 51.5072, -0.1276, "Europe/London", ("london", "лондон")),
    _LocalSeed("Париж, Франция", 48.8566, 2.3522, "Europe/Paris", ("paris", "париж")),
    _LocalSeed(
        "Амстердам, Нидерланды", 52.3676, 4.9041, "Europe/Amsterdam", ("amsterdam", "амстердам")
    ),
    _LocalSeed("Прага, Чехия", 50.0755, 14.4378, "Europe/Prague", ("prague", "praha", "прага")),
    _LocalSeed("Вена, Австрия", 48.2082, 16.3738, "Europe/Vienna", ("vienna", "wien", "вена")),
    _LocalSeed(
        "Стокгольм, Швеция", 59.3293, 18.0686, "Europe/Stockholm", ("stockholm", "стокгольм")
    ),
    _LocalSeed(
        "Хельсинки, Финляндия", 60.1699, 24.9384, "Europe/Helsinki", ("helsinki", "хельсинки")
    ),
    _LocalSeed("Осло, Норвегия", 59.9139, 10.7522, "Europe/Oslo", ("oslo", "осло")),
    _LocalSeed(
        "Копенгаген, Дания",
        55.6761,
        12.5683,
        "Europe/Copenhagen",
        ("copenhagen", "københavn", "копенгаген"),
    ),
    _LocalSeed("Стамбул, Турция", 41.0082, 28.9784, "Europe/Istanbul", ("istanbul", "стамбул")),
    _LocalSeed("Тбилиси, Грузия", 41.7151, 44.8271, "Asia/Tbilisi", ("tbilisi", "тбилиси")),
    _LocalSeed("Ереван, Армения", 40.1792, 44.4991, "Asia/Yerevan", ("yerevan", "ереван")),
    _LocalSeed("Баку, Азербайджан", 40.4093, 49.8671, "Asia/Baku", ("baku", "баку")),
    _LocalSeed("Алматы, Казахстан", 43.2220, 76.8512, "Asia/Almaty", ("almaty", "алматы")),
    _LocalSeed("Ташкент, Узбекистан", 41.2995, 69.2401, "Asia/Tashkent", ("tashkent", "ташкент")),
    _LocalSeed("Дубай, ОАЭ", 25.2048, 55.2708, "Asia/Dubai", ("dubai", "дубай")),
    _LocalSeed(
        "Нью-Йорк, США", 40.7128, -74.0060, "America/New_York", ("new york", "nyc", "нью-йорк")
    ),
    _LocalSeed(
        "Лос-Анджелес, США",
        34.0522,
        -118.2437,
        "America/Los_Angeles",
        ("los angeles", "la", "лос-анджелес"),
    ),
    _LocalSeed("Торонто, Канада", 43.6532, -79.3832, "America/Toronto", ("toronto", "торонто")),
    _LocalSeed("Токио, Япония", 35.6762, 139.6503, "Asia/Tokyo", ("tokyo", "токио")),
    _LocalSeed("Сеул, Южная Корея", 37.5665, 126.9780, "Asia/Seoul", ("seoul", "сеул")),
    _LocalSeed("Сингапур", 1.3521, 103.8198, "Asia/Singapore", ("singapore", "сингапур")),
    _LocalSeed("Сидней, Австралия", -33.8688, 151.2093, "Australia/Sydney", ("sydney", "сидней")),
)

_LOCAL_PLACES: tuple[tuple[PlaceResult, tuple[str, ...]], ...] = tuple(
    (
        PlaceResult(
            label=seed.label,
            lat=seed.lat,
            lon=seed.lon,
            tz_id=seed.tz_id,
            place_id="local-" + _normalize(seed.aliases[0]).replace(" ", "-"),
        ),
        tuple(_normalize(alias) for alias in seed.aliases) + (_normalize(seed.label),),
    )
    for seed in _LOCAL_SEEDS
)


class LocalGeocoder:
    """Offline index for common cities, checked before any network call."""

    def search(self, query: str) -> list[PlaceResult]:
        normalized = _normalize(query)
        if len(normalized) < 3:
            return []
        matches: list[PlaceResult] = []
        for place, aliases in _LOCAL_PLACES:
            if any(normalized in alias or alias.startswith(normalized) for alias in aliases):
                matches.append(place)
        return matches[:6]


class GeoapifyClient:
    def __init__(self, api_key: str, *, cache_size: int = 256, timeout: float = 4.0) -> None:
        self.api_key = api_key
        self.cache_size = cache_size
        self.timeout = timeout
        self._cache: OrderedDict[str, list[PlaceResult]] = OrderedDict()
        self._lock = threading.Lock()

    def search(self, query: str) -> list[PlaceResult]:
        normalized = _normalize(query)
        if len(normalized) < 3:
            return []
        if len(query.encode("utf-8")) > 512:
            return []
        with self._lock:
            cached = self._cache.get(normalized)
            if cached is not None:
                self._cache.move_to_end(normalized)
                return cached

        params = urlencode(
            {"text": query.strip(), "format": "json", "limit": "6", "apiKey": self.api_key}
        )
        request = Request(
            f"https://api.geoapify.com/v1/geocode/autocomplete?{params}",
            headers={
                "Accept": "application/json",
                "User-Agent": "HumanDesignChart/0.1 (+privacy-first chart calculation)",
            },
        )
        try:
            with urlopen(request, timeout=self.timeout) as response:
                if response.status != 200:
                    raise GeocodingUnavailable("Модуль поиска мест временно недоступен.")
                raw_payload = response.read(512_001)
                if len(raw_payload) > 512_000:
                    raise GeocodingUnavailable("Модуль поиска мест временно недоступен.")
                payload = json.loads(raw_payload)
        except GeocodingUnavailable:
            raise
        except Exception as exc:
            raise GeocodingUnavailable("Модуль поиска мест временно недоступен.") from exc
        results: list[PlaceResult] = []
        rows = payload.get("features") or payload.get("results") or []
        for feature in rows:
            properties = feature.get("properties") or feature
            coordinates = (feature.get("geometry") or {}).get("coordinates") or []
            timezone = properties.get("timezone") or {}
            tz_id = timezone.get("name") if isinstance(timezone, dict) else None
            if not tz_id:
                continue
            try:
                ZoneInfo(tz_id)
                lon, lat = (
                    (float(coordinates[0]), float(coordinates[1]))
                    if len(coordinates) >= 2
                    else (float(properties["lon"]), float(properties["lat"]))
                )
                if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    continue
            except (ValueError, TypeError, ZoneInfoNotFoundError):
                continue
            label = (properties.get("formatted") or properties.get("name") or "").strip()
            if not label:
                continue
            results.append(
                PlaceResult(
                    label=label[:256],
                    lat=lat,
                    lon=lon,
                    tz_id=tz_id,
                    place_id=str(properties.get("place_id") or f"{lat:.6f},{lon:.6f}"),
                )
            )
        with self._lock:
            self._cache[normalized] = results
            self._cache.move_to_end(normalized)
            while len(self._cache) > self.cache_size:
                self._cache.popitem(last=False)
        return results


class OpenMeteoClient:
    """Keyless geocoder with time zones from the Open-Meteo / GeoNames index."""

    def __init__(self, *, cache_size: int = 256, timeout: float = 4.0) -> None:
        self.cache_size = cache_size
        self.timeout = timeout
        self._cache: OrderedDict[str, list[PlaceResult]] = OrderedDict()
        self._lock = threading.Lock()

    @staticmethod
    def _label(name: str, admin1: str, country: str) -> str:
        parts = [name]
        for value in (admin1, country):
            if value and _normalize(value) not in {_normalize(part) for part in parts}:
                parts.append(value)
        return ", ".join(parts)[:256]

    def search(self, query: str) -> list[PlaceResult]:
        normalized = _normalize(query)
        if len(normalized) < 3:
            return []
        if len(query.encode("utf-8")) > 512:
            return []
        with self._lock:
            cached = self._cache.get(normalized)
            if cached is not None:
                self._cache.move_to_end(normalized)
                return cached

        params = urlencode(
            {"name": query.strip(), "count": "8", "language": "ru", "format": "json"}
        )
        request = Request(
            f"https://geocoding-api.open-meteo.com/v1/search?{params}",
            headers={
                "Accept": "application/json",
                "User-Agent": "HumanDesignChart/0.1 (+privacy-first chart calculation)",
            },
        )
        try:
            with urlopen(request, timeout=self.timeout) as response:
                if response.status != 200:
                    raise GeocodingUnavailable("Поиск мест временно недоступен.")
                raw_payload = response.read(512_001)
                if len(raw_payload) > 512_000:
                    raise GeocodingUnavailable("Поиск мест временно недоступен.")
                payload = json.loads(raw_payload)
        except GeocodingUnavailable:
            raise
        except Exception as exc:
            raise GeocodingUnavailable("Поиск мест временно недоступен.") from exc

        results: list[PlaceResult] = []
        seen: set[tuple[float, float]] = set()
        rows = payload.get("results") or []

        def rank(item: dict[str, object]) -> tuple[int, float]:
            name = _normalize(str(item.get("name") or ""))
            match = 0 if name == normalized else 1 if name.startswith(normalized) else 2
            try:
                population = -float(item.get("population") or 0)
            except (TypeError, ValueError):
                population = 0.0
            return (match, population)

        for item in sorted(rows, key=rank):
            try:
                lat = float(item["latitude"])
                lon = float(item["longitude"])
                tz_id = str(item["timezone"])
                ZoneInfo(tz_id)
                if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    continue
            except (KeyError, TypeError, ValueError, ZoneInfoNotFoundError):
                continue
            key = (round(lat, 4), round(lon, 4))
            if key in seen:
                continue
            seen.add(key)
            label = self._label(
                str(item.get("name") or "").strip(),
                str(item.get("admin1") or "").strip(),
                str(item.get("country") or "").strip(),
            )
            if not label:
                continue
            results.append(
                PlaceResult(
                    label=label,
                    lat=lat,
                    lon=lon,
                    tz_id=tz_id,
                    place_id=f"openmeteo-{item.get('id', key)}",
                    kind=settlement_kind(
                        item.get("feature_code"),
                        item.get("population"),
                        str(item.get("name") or ""),
                    ),
                )
            )
            if len(results) >= 6:
                break
        with self._lock:
            self._cache[normalized] = results
            self._cache.move_to_end(normalized)
            while len(self._cache) > self.cache_size:
                self._cache.popitem(last=False)
        return results


class ResilientGeocoder:
    """Local index first, then remote providers with graceful degradation."""

    def __init__(self, providers: list[object] | None = None) -> None:
        self.local = LocalGeocoder()
        self.providers = providers or []

    def search(self, query: str) -> list[PlaceResult]:
        local = self.local.search(query)
        if local:
            return local
        unavailable = False
        for provider in self.providers:
            try:
                results = provider.search(query)  # type: ignore[attr-defined]
            except GeocodingUnavailable:
                unavailable = True
                continue
            if results:
                return results
        if unavailable:
            raise GeocodingUnavailable("Поиск мест временно недоступен. Попробуйте ещё раз.")
        return []


@lru_cache(maxsize=1)
def get_geocoder() -> ResilientGeocoder:
    providers: list[object] = []
    api_key = os.getenv("HD_GEOAPIFY_API_KEY", "").strip()
    if api_key:
        providers.append(GeoapifyClient(api_key))
    providers.append(OpenMeteoClient())
    return ResilientGeocoder(providers)
