"""Подсказки под записью в рабочем пространстве — не диалог.

Человек пишет одну мысль. Forma отвечает не перепиской, а двумя-тремя
конкретными шагами, которые опираются на сохранённый портрет и на историю
карточек. ИИ здесь не обязателен: без провайдера тот же результат собирается
правилами, поэтому основная работа продукта не зависит от модели.

Формулировка гипотезы фиксирована: «Когда [условие], возможно, [наблюдаемое
поведение]. Проверим через [эксперимент]». Гипотеза описывает проверяемую
связь, а не свойство человека.
"""

from __future__ import annotations

import logging
import re
from typing import Any

from .ai import call_provider_json, provider_config

logger = logging.getLogger(__name__)

MAX_THOUGHT = 600
MAX_SUGGESTIONS = 3
SUGGESTION_TYPES = ("hypothesis", "experiment", "observation", "link")
SITUATION_DIRECTIONS = (
    "self",
    "energy",
    "relationships",
    "career",
    "creativity",
    "habits",
    "emotions",
)

SYSTEM_LABELS = {
    "numerology": "Нумерология",
    "astrology": "Натальная карта",
    "design": "Human Design",
}

DIRECTIONS: dict[str, dict[str, Any]] = {
    "career": {
        "label": "Работа и дела",
        "board": "career",
        "keywords": (
            "работ",
            "проект",
            "задач",
            "карьер",
            "срок",
            "дедлайн",
            "коллег",
            "начальник",
            "офис",
            "бизнес",
            "клиент",
            "собесед",
            "деньг",
        ),
        "tags": ("достижения", "настойчивость", "организация", "структура", "мастерство"),
        "title": "Найти, где останавливается работа",
        "hypothesis": (
            "Когда у задачи нет определённого следующего шага, возможно, "
            "возвращаться к ней труднее."
        ),
        "experiment": (
            "Неделю записывайте один конкретный следующий шаг для каждого активного "
            "проекта и отмечайте, удалось ли к нему вернуться."
        ),
        "small": (
            "Перед началом работы запишите первый шаг на пять минут и отметьте, помогло ли начать."
        ),
    },
    "energy": {
        "label": "Энергия и внимание",
        "board": "energy",
        "keywords": (
            "концентр",
            "вниман",
            "фокус",
            "уста",
            "энерг",
            "сил",
            "сон",
            "спать",
            "выгор",
            "переключ",
            "продуктив",
            "утр",
            "вечер",
            "отдых",
            "бодр",
        ),
        "tags": ("энергия", "интенсивность", "устойчивость", "организация", "структура"),
        "title": "Проверить условия внимания",
        "hypothesis": (
            "Когда задач в работе несколько, возможно, удерживать внимание на одной из них сложнее."
        ),
        "experiment": (
            "Неделю работайте блоками по одной задаче и отмечайте, в какие моменты "
            "внимание удавалось удержать."
        ),
        "small": (
            "Один рабочий блок проведите без переключений и отметьте, изменилась ли усталость."
        ),
    },
    "relationships": {
        "label": "Отношения",
        "board": "relationships",
        "keywords": (
            "отношен",
            "общен",
            "друг",
            "партн",
            "семь",
            "близк",
            "конфликт",
            "границ",
            "отказ",
            "разговор",
            "говор",
            "люди",
            "родител",
            "коллег",
        ),
        "tags": ("общение", "взаимность", "сотрудничество", "забота", "чувствительность"),
        "title": "Проверить разговор о своих приоритетах",
        "hypothesis": (
            "Когда ваши планы расходятся с ожиданиями других, возможно, обозначить своё труднее."
        ),
        "experiment": (
            "В одном разговоре сформулируйте своё предпочтение до того, как спросите "
            "мнение другого, и отметьте, что изменилось."
        ),
        "small": "В одном разговоре сразу скажите, чего хотите вы, и заметьте первую реакцию.",
    },
    "decisions": {
        "label": "Решения",
        "board": "self",
        "keywords": (
            "решен",
            "выбор",
            "выбра",
            "сомнева",
            "вариант",
            "сомнен",
            "поступ",
            "анализ",
            "дума",
            "совет",
            "риск",
        ),
        "tags": ("анализ", "действие", "принципы", "воля", "смелость", "осмысление"),
        "title": "Проверить, что помогает выбрать",
        "hypothesis": (
            "Когда вариантов много, возможно, решение занимает больше времени, чем когда их два."
        ),
        "experiment": (
            "На следующем небольшом решении ограничьте список двумя вариантами и "
            "отметьте, стало ли проще выбрать."
        ),
        "small": "Одно решение примите за десять минут и запишите, чего не хватило для ясности.",
    },
    "habits": {
        "label": "Привычки и режим",
        "board": "habits",
        "keywords": (
            "привыч",
            "регуляр",
            "каждый день",
            "дисциплин",
            "режим",
            "спорт",
            "зарядк",
            "практик",
            "повтор",
            "рутин",
        ),
        "tags": ("структура", "устойчивость", "организация", "настойчивость"),
        "title": "Привязать действие к ситуации",
        "hypothesis": (
            "Когда действие привязано к конкретному моменту дня, возможно, повторять его легче."
        ),
        "experiment": (
            "Выберите один триггер — например, сразу после завтрака — и выполняйте "
            "короткое действие неделю, отмечая каждый день."
        ),
        "small": (
            "Сделайте одно маленькое действие сразу после привычного события и "
            "отметьте, запомнилось ли оно."
        ),
    },
    "emotions": {
        "label": "Эмоции и состояние",
        "board": "emotions",
        "keywords": (
            "чувств",
            "тревог",
            "злюсь",
            "злост",
            "обид",
            "настроен",
            "стресс",
            "страх",
            "груст",
            "раздраж",
            "вина",
            "стыд",
            "спокой",
        ),
        "tags": ("чувства", "эмоциональность", "настроение", "чувствительность"),
        "title": "Замечать состояние до действия",
        "hypothesis": (
            "Когда переживание сильное, возможно, собственное состояние "
            "замечается позже, чем реакция на него."
        ),
        "experiment": (
            "Неделю называйте переживание одним словом до того, как действовать, "
            "и отмечайте, что меняется в решении."
        ),
        "small": (
            "В одном напряжённом моменте назовите чувство одним словом и отметьте, стало ли яснее."
        ),
    },
    "creativity": {
        "label": "Творчество и идеи",
        "board": "creativity",
        "keywords": (
            "творч",
            "иде",
            "рис",
            "текст",
            "музык",
            "вдохнов",
            "созда",
            "креатив",
            "писать",
            "проект",
        ),
        "tags": ("творчество", "воображение", "оригинальность", "любопытство"),
        "title": "Разрешить черновой вариант",
        "hypothesis": (
            "Когда задача допускает черновик, возможно, начать легче, чем сразу "
            "делать окончательный вариант."
        ),
        "experiment": (
            "Сделайте одну вещь в черновом виде за двадцать минут и отметьте, "
            "захотелось ли продолжить."
        ),
        "small": "Двадцать минут делайте черновик без правок и запишите, что мешало начать.",
    },
    "self": {
        "label": "Самопонимание",
        "board": "self",
        "keywords": (
            "себя",
            "понять",
            "смысл",
            "цель",
            "хочу",
            "жизн",
            "развит",
            "измен",
            "ценност",
            "будущ",
            "решени",
        ),
        "tags": ("смысл", "осмысление", "развитие", "свобода", "независимость", "ценности"),
        "title": "Сформулировать свой вывод",
        "hypothesis": (
            "Когда есть время на паузу, возможно, собственный вывод проявляется "
            "яснее, чем в моменте."
        ),
        "experiment": (
            "Три дня записывайте по одной фразе наблюдения и в конце сформулируйте, "
            "что в них повторяется."
        ),
        "small": (
            "Один раз в день записывайте одну фразу о том, что заметили, и сравните "
            "записи через три дня."
        ),
    },
}

STOPWORDS = frozenset(
    {
        "когда",
        "чтобы",
        "очень",
        "просто",
        "себя",
        "меня",
        "мне",
        "это",
        "что",
        "как",
        "всё",
        "все",
        "если",
        "также",
        "может",
        "было",
        "были",
        "есть",
        "для",
        "или",
        "при",
        "над",
        "под",
        "без",
        "через",
        "после",
        "перед",
        "свой",
        "свои",
        "своё",
        "моей",
        "моих",
        "такой",
        "такие",
        "можно",
        "нужно",
        "хочу",
        "который",
        "которая",
        "которые",
        "тоже",
        "даже",
        "понимаю",
        "кажется",
        "почему",
        "время",
        "день",
        "дня",
        "неделя",
    }
)

SYSTEM_PROMPT = """Ты помогаешь человеку превратить одну запись в проверяемые шаги.

Формат ответа — только JSON:
{"suggestions": [{"type": "hypothesis|experiment|observation|link",
  "title": "до 70 знаков",
  "hypothesis": "Когда <условие>, возможно, <наблюдаемое поведение>. Обязательно для hypothesis.",
  "experiment": "одно конкретное действие на неделю. Обязательно для type=experiment.",
  "basis": "на что опирается предложение",
  "direction": "self|energy|relationships|career|creativity|habits|emotions|",
  "card_id": "только для type=link, id из списка карточек"}]}

Правила:
- 2 или 3 предложения, без приветствий, без обращения к человеку, без диалога.
- У каждого предложения один тип:
  • hypothesis — проверяемое предположение, обязательно содержит формулу
    «Когда …, возможно, …». Нельзя писать «вы склонны», «вам нужно прокачать», «вы такой»;
  • experiment — конкретное действие для проверки, поле experiment обязательно;
    hypothesis можно не заполнять;
  • observation — короткое наблюдение без вывода о личности;
  • link — ссылка на уже существующую карточку из списка, укажите её card_id.
- Основание (basis) должно ссылаться на реальный контекст: слова человека,
  конкретную фразу портрета с названием системы или конкретную карточку.
  Нельзя выдумывать факты о человеке и его историю.
- Астрология, нумерология и Human Design — символические интерпретации,
  а не измерения. Не подавай их как факты и не смешивай с наблюдениями.
- Если в записи нет темы для исследования (бытовая задача, покупка), честно
  предложи самый маленький следующий шаг, а не психологический эксперимент.
- Не давай медицинских, юридических и финансовых рекомендаций.
- Не ставь диагнозов и не называй черты личности окончательными."""


def clean_thought(text: object) -> str:
    """Одна строка без контактов: она уходит и в правила, и в модель."""
    if not isinstance(text, str):
        return ""
    value = re.sub(r"[\w.+-]+@[\w-]+\.[\w.-]+", " ", text)
    value = re.sub(r"(?<!\d)(?:\+?7|8)(?:[\s()\-]*\d){10}(?!\d)", " ", value)
    value = re.sub(r"https?://\S+", " ", value)
    value = " ".join(value.split())
    return value[:MAX_THOUGHT]


def _words(text: str) -> list[str]:
    return [word for word in re.findall(r"[а-яёa-z]{4,}", text.lower()) if word not in STOPWORDS]


def direction_for(text: str) -> str:
    """Тема записи по ключевым словам; при отсутствии совпадений — самопонимание."""
    lowered = text.lower()
    best = "self"
    best_score = 0
    for name, config in DIRECTIONS.items():
        score = sum(1 for stem in config["keywords"] if stem in lowered)
        if score > best_score:
            best, best_score = name, score
    return best


def _portrait_blocks(payload: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Фразы портрета, к которым можно привязать предложение."""
    if not isinstance(payload, dict):
        return []
    portrait = payload.get("portrait")
    if not isinstance(portrait, dict):
        return []
    blocks: list[dict[str, Any]] = []

    for field, system in (
        ("numerology_reading", "numerology"),
        ("natal_reading", "astrology"),
        ("design_reading", "design"),
    ):
        for entry in portrait.get(field) or []:
            if not isinstance(entry, dict):
                continue
            text = str(entry.get("summary") or entry.get("strength") or "").strip()
            growth = str(entry.get("growth") or "").strip()
            if not text and not growth:
                continue
            blocks.append(
                {
                    "system": SYSTEM_LABELS[system],
                    "text": text,
                    "growth": growth,
                    "experiment": str(entry.get("experiment") or "").strip(),
                    "tags": [str(tag) for tag in entry.get("tags") or []],
                }
            )

    for section in portrait.get("sections") or []:
        if not isinstance(section, dict):
            continue
        for claim in section.get("claims") or []:
            if not isinstance(claim, dict):
                continue
            text = str(claim.get("text") or "").strip()
            if not text:
                continue
            system = str(
                claim.get("system_label") or SYSTEM_LABELS.get(str(claim.get("system") or ""), "")
            )
            blocks.append(
                {
                    "system": system or "Портрет",
                    "text": text,
                    "growth": "",
                    "experiment": "",
                    "tags": [],
                }
            )
    return blocks


def _block_score(block: dict[str, Any], text: str, tags: tuple[str, ...]) -> int:
    score = sum(3 for tag in tags if tag in block["tags"])
    haystack = f"{block['text']} {block['growth']}".lower()
    score += sum(1 for word in _words(text) if word[:5] in haystack)
    return score


def _best_block(
    blocks: list[dict[str, Any]], text: str, tags: tuple[str, ...]
) -> dict[str, Any] | None:
    scored = [(_block_score(block, text, tags), block) for block in blocks]
    scored = [pair for pair in scored if pair[0] > 0]
    if not scored:
        return None
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return scored[0][1]


def _related_card(items: list[dict[str, Any]], direction: str, text: str) -> dict[str, Any] | None:
    """Карточка на ту же тему, к которой стоит вернуться вместо новой."""
    words = _words(text)
    best: tuple[int, dict[str, Any]] | None = None
    for item in items:
        if not isinstance(item, dict) or not item.get("id"):
            continue
        title = str(item.get("title") or "")
        score = sum(2 for word in words if word[:5] in title.lower())
        if item.get("direction") == direction:
            score += 2
        if item.get("status") != "done":
            score += 1
        if score < 2:
            continue
        if best is None or score > best[0]:
            best = (score, item)
    return best[1] if best else None


def _card_basis(card: dict[str, Any]) -> str:
    title = str(card.get("title") or "").strip()[:60]
    created = str(card.get("created_at") or "")[:10]
    status = {
        "new": "новая",
        "in_progress": "в работе",
        "done": "завершена",
    }.get(str(card.get("status") or ""), "в истории")
    when = f" от {created}" if created else ""
    return f"История · карточка «{title}»{when}, {status}"[:300]


def _with_ids(suggestions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {"id": f"s{index + 1}", **suggestion}
        for index, suggestion in enumerate(suggestions[:MAX_SUGGESTIONS])
    ]


def local_suggestions(
    text: str,
    portrait: dict[str, Any] | None,
    items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Тот же набор шагов без модели — по ключевым словам и портрету."""
    cleaned = clean_thought(text)
    topic = direction_for(cleaned)
    config = DIRECTIONS[topic]
    direction = str(config["board"])
    block = _best_block(_portrait_blocks(portrait), cleaned, config["tags"])
    related = _related_card(items, direction, cleaned)

    suggestions: list[dict[str, Any]] = []
    if block is not None:
        claim = block["growth"] or block["text"]
        suggestions.append(
            {
                "type": "hypothesis",
                "title": config["title"],
                "hypothesis": config["hypothesis"],
                "experiment": block["experiment"] or config["experiment"],
                "basis": f"Портрет · {block['system']}: {claim}"[:300],
                "direction": direction,
                "card_id": "",
                "card_title": "",
            }
        )
    else:
        suggestions.append(
            {
                "type": "hypothesis",
                "title": config["title"],
                "hypothesis": config["hypothesis"],
                "experiment": config["experiment"],
                "basis": (
                    "Портрет не даёт опоры по этой теме: гипотеза собрана из вашей "
                    "записи и требует проверки."
                ),
                "direction": direction,
                "card_id": "",
                "card_title": "",
            }
        )

    if related is not None:
        suggestions.append(
            {
                "type": "link",
                "title": f"Вернуться к карточке «{str(related.get('title') or '')[:60]}»",
                "hypothesis": "",
                "experiment": "",
                "basis": _card_basis(related),
                "direction": str(related.get("direction") or direction)
                if related.get("direction") in SITUATION_DIRECTIONS
                else direction,
                "card_id": str(related["id"]),
                "card_title": str(related.get("title") or "")[:120],
            }
        )
    else:
        suggestions.append(
            {
                "type": "experiment",
                "title": "Проверить в малом",
                "hypothesis": config["hypothesis"],
                "experiment": config["small"],
                "basis": "Из вашей записи: истории по этой теме пока нет.",
                "direction": direction,
                "card_id": "",
                "card_title": "",
            }
        )
    return _with_ids(suggestions)


def _portrait_context(payload: dict[str, Any] | None) -> dict[str, Any]:
    """Сжатый портрет для модели: фразы с названием системы, без лишних данных."""
    portrait = (payload or {}).get("portrait")
    if not isinstance(portrait, dict):
        return {}
    claims: list[str] = []
    for section in portrait.get("sections") or []:
        if not isinstance(section, dict):
            continue
        title = str(section.get("title") or "").strip()
        for claim in section.get("claims") or []:
            if not isinstance(claim, dict):
                continue
            text = str(claim.get("text") or "").strip()
            if text:
                system = str(claim.get("system_label") or "").strip()
                prefix = f"[{system}] " if system else ""
                claims.append(f"{prefix}{title}: {text}".strip(": "))
    readings: list[str] = []
    for field, system in (
        ("numerology_reading", "numerology"),
        ("natal_reading", "astrology"),
    ):
        for entry in portrait.get(field) or []:
            if not isinstance(entry, dict):
                continue
            parts = [str(entry.get(key) or "").strip() for key in ("growth", "experiment")]
            parts = [part for part in parts if part]
            if parts:
                readings.append(f"[{SYSTEM_LABELS[system]}] " + " / ".join(parts))
    return {"claims": claims[:12], "readings": readings[:8]}


def _history_context(items: list[dict[str, Any]]) -> dict[str, Any]:
    cards: list[str] = []
    outcomes = {"confirmed": 0, "partial": 0, "rejected": 0, "unknown": 0}
    checkins = 0
    for item in items:
        if not isinstance(item, dict):
            continue
        outcome = str(item.get("outcome") or "")
        if outcome in outcomes:
            outcomes[outcome] += 1
        checkins += len(item.get("checkins") or [])
        if len(cards) >= 18:
            continue
        state = {"new": "новая", "in_progress": "в работе", "done": "завершена"}.get(
            str(item.get("status") or ""), "в истории"
        )
        cards.append(
            f"- id={item.get('id')} «{clean_thought(item.get('title'))[:70]}» · "
            f"{str(item.get('kind') or '')} · {state} · "
            f"направление: {item.get('direction') or '—'} · "
            f"отметок: {len(item.get('checkins') or [])}"
        )
    return {"cards": cards, "outcomes": outcomes, "checkins": checkins}


def _user_prompt(text: str, portrait: dict[str, Any] | None, items: list[dict[str, Any]]) -> str:
    context = _portrait_context(portrait)
    history = _history_context(items)
    claims = "\n".join(f"- {claim}" for claim in context.get("claims", [])) or "- нет"
    readings = "\n".join(f"- {line}" for line in context.get("readings", [])) or "- нет"
    cards = "\n".join(history["cards"]) or "- карточек пока нет"
    outcomes = history["outcomes"]
    return (
        f"Запись пользователя:\n«{text}»\n\n"
        f"Портрет, интерпретации систем:\n{claims}\n\n"
        f"Практики из портрета:\n{readings}\n\n"
        f"Карточки в истории:\n{cards}\n\n"
        f"Итоги: подтверждено {outcomes['confirmed']}, частично {outcomes['partial']}, "
        f"не подтверждено {outcomes['rejected']}, не определено {outcomes['unknown']}. "
        f"Отметок всего: {history['checkins']}.\n\n"
        "Верни 2–3 шага в JSON по правилам."
    )


def _clean_text(value: object, limit: int) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(value.split())[:limit]


def _normalize(raw: Any, items: list[dict[str, Any]], direction: str) -> list[dict[str, Any]]:
    """Проверяет ответ модели и отбрасывает всё, что нельзя показать."""
    if not isinstance(raw, dict):
        return []
    known_ids = {str(item.get("id")) for item in items if isinstance(item, dict)}
    titles = {
        str(item.get("id")): str(item.get("title") or "")
        for item in items
        if isinstance(item, dict)
    }
    suggestions: list[dict[str, Any]] = []
    for entry in raw.get("suggestions") or []:
        if not isinstance(entry, dict):
            continue
        kind = _clean_text(entry.get("type"), 20)
        title = _clean_text(entry.get("title"), 70)
        hypothesis = _clean_text(entry.get("hypothesis"), 400)
        experiment = _clean_text(entry.get("experiment"), 400)
        basis = _clean_text(entry.get("basis"), 300)
        card_id = _clean_text(entry.get("card_id"), 128)
        if kind not in SUGGESTION_TYPES or not title:
            continue
        if kind == "hypothesis":
            # Формула обязательна: условие → предполагаемая связь, без ярлыков.
            lowered = hypothesis.lower()
            if "когда" not in lowered or "возможно" not in lowered:
                continue
        if kind == "experiment" and not experiment:
            continue
        if kind == "link" and card_id not in known_ids:
            continue
        chosen = _clean_text(entry.get("direction"), 20)
        suggestions.append(
            {
                "type": kind,
                "title": title,
                "hypothesis": hypothesis,
                "experiment": experiment,
                "basis": basis,
                "direction": chosen if chosen in SITUATION_DIRECTIONS else direction,
                "card_id": card_id if kind == "link" else "",
                "card_title": titles.get(card_id, "")[:120] if kind == "link" else "",
            }
        )
        if len(suggestions) >= MAX_SUGGESTIONS:
            break
    return suggestions


def build_suggestions(
    text: object,
    portrait: dict[str, Any] | None,
    items: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Шаги под записью: сначала модель, при её отсутствии — правила."""
    cleaned = clean_thought(text)
    cards = [item for item in (items or []) if isinstance(item, dict)]
    if len(cleaned) < 3:
        return {"engine": "rules", "suggestions": []}

    direction = str(DIRECTIONS[direction_for(cleaned)]["board"])
    try:
        provider_config()
    except RuntimeError:
        logger.debug("No AI provider configured, suggestions come from rules")
    else:
        try:
            raw = call_provider_json(
                SYSTEM_PROMPT,
                _user_prompt(cleaned, portrait, cards),
                max_tokens=900,
                temperature=0.35,
            )
        except Exception:  # noqa: BLE001 - без модели остаются правила
            logger.warning("AI suggestions unavailable, using rules", exc_info=True)
        else:
            suggestions = _normalize(raw, cards, direction)
            if suggestions:
                return {"engine": "ai", "suggestions": _with_ids(suggestions)}

    return {
        "engine": "rules",
        "suggestions": local_suggestions(cleaned, portrait, cards),
    }
