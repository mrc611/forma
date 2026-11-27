"""Реестр блоков контента для единого портрета."""

from __future__ import annotations

from .astrology import ASTROLOGY_BLOCKS
from .base import (
    CONTENT_VERSION,
    SYSTEM_LABELS_RU,
    SYSTEM_ORDER,
    TAG_VOCABULARY,
    ContentBlock,
    System,
)
from .channels import CHANNEL_BLOCKS
from .design import DESIGN_BLOCKS, PROFILE_BLOCKS
from .gates import GATE_BLOCKS
from .numerology import NUMEROLOGY_BLOCKS, NUMEROLOGY_PREFIXES

ALL_BLOCKS: tuple[ContentBlock, ...] = (
    *NUMEROLOGY_BLOCKS,
    *ASTROLOGY_BLOCKS,
    *DESIGN_BLOCKS,
    *GATE_BLOCKS,
    *CHANNEL_BLOCKS,
)

CONTENT: dict[str, ContentBlock] = {}
for _block in ALL_BLOCKS:
    if _block.key in CONTENT:
        raise ValueError(f"Повторяющийся ключ блока контента: {_block.key}")
    CONTENT[_block.key] = _block

# Редакторские ключи приложения А указывают на те же блоки, что и расчётные:
# так текст можно найти по любому из двух имён, не дублируя его в реестре.
_ALIASES: dict[str, str] = {
    "type.mg": "type.manifesting_generator",
    "authority.ego": "authority.ego_manifested",
    "center.solar.defined": "center.solar_plexus.defined",
    "center.solar.open": "center.solar_plexus.open",
}
for _authority in (
    "emotional",
    "sacral",
    "splenic",
    "ego_manifested",
    "ego_projected",
    "self_projected",
    "mental",
    "lunar",
):
    _ALIASES[f"auth.{_authority}"] = f"authority.{_authority}"
for _profile in PROFILE_BLOCKS:
    _number = _profile.key.removeprefix("profile.")
    _ALIASES[f"prof.{_number.replace('/', '_')}"] = _profile.key

for _alias, _target in _ALIASES.items():
    if _target not in CONTENT:
        raise ValueError(f"Псевдоним {_alias} ссылается на отсутствующий блок {_target}")
    CONTENT[_alias] = CONTENT[_target]


def get_block(key: str | None) -> ContentBlock | None:
    """Вернуть блок по ключу или None, если такой системы пока нет."""
    if not key:
        return None
    return CONTENT.get(key)


__all__ = [
    "ALL_BLOCKS",
    "CHANNEL_BLOCKS",
    "CONTENT",
    "CONTENT_VERSION",
    "GATE_BLOCKS",
    "NUMEROLOGY_PREFIXES",
    "SYSTEM_LABELS_RU",
    "SYSTEM_ORDER",
    "TAG_VOCABULARY",
    "ContentBlock",
    "System",
    "get_block",
]
