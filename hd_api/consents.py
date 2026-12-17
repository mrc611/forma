"""Согласия пользователя: виды, версии текстов, хранение.

Тексты здесь — **черновик**, а не юридический пакет. Версия и хэш текста
записываются в БД в момент согласия, чтобы было видно, на что именно
человек соглашался. Финальные формулировки и проверка по 152-ФЗ — за
юридической стороной проекта.
"""

from __future__ import annotations

import hashlib

# Виды согласий (отдельные, не внутри оферты, не предустановленные).
CONSENT_AGE_18 = "age_18"
CONSENT_PERSONAL_DATA = "personal_data"
CONSENT_MARKETING = "marketing"
CONSENT_THIRD_PARTY = "third_party"

CONSENT_KINDS = (
    CONSENT_AGE_18,
    CONSENT_PERSONAL_DATA,
    CONSENT_MARKETING,
    CONSENT_THIRD_PARTY,
)

# Согласие на рассылки отдельно и по умолчанию выключено.
MARKETING_OPTIONAL = CONSENT_MARKETING

CONSENT_VERSIONS: dict[str, str] = {
    CONSENT_AGE_18: "age-18-v1",
    CONSENT_PERSONAL_DATA: "personal-data-v1",
    CONSENT_MARKETING: "marketing-v1",
    CONSENT_THIRD_PARTY: "third-party-v1",
}

# Черновики текстов согласия. Требуют юридической проверки перед продакшном.
CONSENT_TEXTS: dict[str, str] = {
    CONSENT_AGE_18: ("Я подтверждаю, что мне исполнилось 18 лет."),
    CONSENT_PERSONAL_DATA: (
        "Я даю отдельное согласие на обработку моих персональных данных "
        "(имя, дата рождения, время и город рождения, записи карточек, журнал, "
        "email/телефон) для расчёта портрета и работы сервиса, хранение и "
        "экспорт/удаление моих данных. Согласие можно отозвать; просмотр, "
        "исправление, экспорт и удаление доступны всегда и без платы."
    ),
    CONSENT_MARKETING: (
        "Я отдельно согласен получать рассылки и уведомления (напоминания, "
        "поводы, новости). Можно отключить в любой момент одним действием; "
        "не больше трёх уведомлений в неделю."
    ),
    CONSENT_THIRD_PARTY: (
        "Я подтверждаю, что у человека, о ком создаётся портрет, есть согласие "
        "на обработку его данных; это совершеннолетний человек; данные "
        "используются только для расчёта и будут удалены по запросу."
    ),
}


def consent_text_sha256(kind: str) -> str:
    """Хэш текста согласия для версионирования записи."""
    text = CONSENT_TEXTS.get(kind, "")
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def consent_version(kind: str) -> str:
    return CONSENT_VERSIONS.get(kind, "v1")
