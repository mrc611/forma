"""Mini-IPIP — короткая форма Big Five, **публичный домен**.

Источник (официальный, проверен): https://ipip.ori.org/MiniIPIPkey.htm
IPIP: «items and scales are in the public domain; one can copy, edit, translate, or use them
for any purpose without asking permission and without paying a fee.» https://ipip.ori.org

Опора: Donnellan, M. B., Oswald, F. L., Baird, B. M., & Lucas, R. E. (2006).
The Mini-IPIP scales: Tiny-yet-effective measures of the Big Five factors of personality.
Psychological Assessment, 18, 192–203. Goldberg (1992)/(1999).

Подсчёт (официальные инструкции https://ipip.ori.org/newScoringInstructions.htm):
- шкала 1–5 (Very Inaccurate=1, Moderately Inaccurate=2, Neither=3,
  Moderately Accurate=4, Very Accurate=5);
- +keyed как есть; −keyed реверсированы (1↔5, 2↔4, 3=3);
- балл фактора = сумма (4 пункта → диапазон 4–20).
- Официальные оговорки источника: см. LIMITATIONS. Достоверность/валидность — по источнику;
  РУССКОЯЗЫЧНАЯ валидация перевода НЕ проверена нами.
"""

from __future__ import annotations

SOURCE = "https://ipip.ori.org/MiniIPIPkey.htm"
LICENSE = "public domain (IPIP: copy/edit/translate/use, no permission/fee); https://ipip.ori.org"
CITATION = (
    "Donnellan, M. B., Oswald, F. L., Baird, B. M., & Lucas, R. E. (2006). "
    "Psychological Assessment, 18, 192–203; Goldberg (1992)/(1999); IPIP public domain."
)
SCORING_SOURCE = "https://ipip.ori.org/newScoringInstructions.htm"
INSTRUMENT = "Mini-IPIP"

LIMITATIONS = (
    "Официальная оговорка IPIP: Mini-IPIP основан на 50-пунктной IPIP-репрезентации лексической "
    "Big Five, а не Five-Factor; конструкты Donnellan et al. описаны «not wholly accurate»; "
    "пункт Neuroticism соответствует Emotional Stability, считается обратно. Валидность — по "
    "источнику; RU-адаптация/перевод не верифицированы. Не диагноз."
)

RESPONSE_SCALE = {
    1: "Very Inaccurate",
    2: "Moderately Inaccurate",
    3: "Neither Inaccurate nor Accurate",
    4: "Moderately Accurate",
    5: "Very Accurate",
}

FACTORS = ("extraversion", "agreeableness", "conscientiousness", "neuroticism", "openness")
FACTOR_LABELS = {
    "extraversion": "Экстраверсия (Surgency)",
    "agreeableness": "Доброжелательность",
    "conscientiousness": "Добросовестность",
    "neuroticism": "Нейротизм (Emotional Stability обратно)",
    "openness": "Открытость новому (Intellect/Imagination)",
}

# (id, text, keying +1/-1, factor). Дословно из публичного домена IPIP.
ITEMS: tuple[dict[str, object], ...] = (
    {
        "id": "ext_1",
        "text": "Am the life of the party.",
        "key": 1,
        "factor": "extraversion",
    },
    {
        "id": "ext_2",
        "text": "Talk to a lot of different people at parties.",
        "key": 1,
        "factor": "extraversion",
    },
    {
        "id": "ext_3",
        "text": "Don't talk a lot.",
        "key": -1,
        "factor": "extraversion",
    },
    {
        "id": "ext_4",
        "text": "Keep in the background.",
        "key": -1,
        "factor": "extraversion",
    },
    {
        "id": "agr_1",
        "text": "Sympathize with others' feelings.",
        "key": 1,
        "factor": "agreeableness",
    },
    {
        "id": "agr_2",
        "text": "Feel others' emotions.",
        "key": 1,
        "factor": "agreeableness",
    },
    {
        "id": "agr_3",
        "text": "Am not really interested in others.",
        "key": -1,
        "factor": "agreeableness",
    },
    {
        "id": "agr_4",
        "text": "Am not interested in other people's problems.",
        "key": -1,
        "factor": "agreeableness",
    },
    {
        "id": "con_1",
        "text": "Get chores done right away.",
        "key": 1,
        "factor": "conscientiousness",
    },
    {
        "id": "con_2",
        "text": "Like order.",
        "key": 1,
        "factor": "conscientiousness",
    },
    {
        "id": "con_3",
        "text": "Often forget to put things back in their proper place.",
        "key": -1,
        "factor": "conscientiousness",
    },
    {
        "id": "con_4",
        "text": "Make a mess of things.",
        "key": -1,
        "factor": "conscientiousness",
    },
    {
        "id": "neu_1",
        "text": "Have frequent mood swings.",
        "key": 1,
        "factor": "neuroticism",
    },
    {
        "id": "neu_2",
        "text": "Get upset easily.",
        "key": 1,
        "factor": "neuroticism",
    },
    {
        "id": "neu_3",
        "text": "Am relaxed most of the time.",
        "key": -1,
        "factor": "neuroticism",
    },
    {
        "id": "neu_4",
        "text": "Seldom feel blue.",
        "key": -1,
        "factor": "neuroticism",
    },
    {
        "id": "ope_1",
        "text": "Have a vivid imagination.",
        "key": 1,
        "factor": "openness",
    },
    {
        "id": "ope_2",
        "text": "Have difficulty understanding abstract ideas.",
        "key": -1,
        "factor": "openness",
    },
    {
        "id": "ope_3",
        "text": "Am not interested in abstract ideas.",
        "key": -1,
        "factor": "openness",
    },
    {
        "id": "ope_4",
        "text": "Do not have a good imagination.",
        "key": -1,
        "factor": "openness",
    },
)

ITEM_COUNT = len(ITEMS)


def questionnaire() -> dict[str, object]:
    return {
        "instrument": INSTRUMENT,
        "source": SOURCE,
        "license": LICENSE,
        "citation": CITATION,
        "scoring_source": SCORING_SOURCE,
        "response_scale": RESPONSE_SCALE,
        "factors": list(FACTORS),
        "factor_labels": FACTOR_LABELS,
        "items": list(ITEMS),
        "scoring": "1–5; +keyed as-is; -keyed reversed (6-x); factor score = sum of 4 (4–20).",
        "limitations": LIMITATIONS,
    }


def _keyed_value(item: dict[str, object], raw: int) -> int:
    return raw if item["key"] == 1 else 6 - raw


def score(answers: dict[str, object]) -> dict[str, object]:
    """Подсчитать Big Five.

    answers: {item_id: 1..5}. Неизвестные id игнорируются; полнота не требуется.
    """
    per_factor: dict[str, list[int]] = {f: [] for f in FACTORS}
    answered = 0
    for item in ITEMS:
        raw = answers.get(item["id"])
        if isinstance(raw, bool) or not isinstance(raw, int):
            continue
        if raw < 1 or raw > 5:
            continue
        per_factor[str(item["factor"])].append(_keyed_value(item, raw))
        answered += 1
    scores: dict[str, object] = {}
    for factor in FACTORS:
        values = per_factor[factor]
        scores[factor] = {
            "score": sum(values),
            "answered": len(values),
            "max": 5 * len(values),
            "label": FACTOR_LABELS[factor],
        }
    return {
        "instrument": INSTRUMENT,
        "scoring_status": "open_source_validated",  # валидность по источнику; RU не верифицировано
        "source": SOURCE,
        "license": LICENSE,
        "citation": CITATION,
        "scoring_source": SCORING_SOURCE,
        "scores": scores,
        "answered_total": answered,
        "item_count": ITEM_COUNT,
        "range": "4–20 per factor (sum of 4; partial answers → lower max)",
        "not_a_diagnosis": True,
        "ru_validation": "not_verified",
        "limitations": LIMITATIONS,
    }
