"""Forma Research Core — многослойное ядро самоисследования.

Архитектура (см. docs, вторая спецификация Фазы 1):

    Профиль пользователя ─┐
    Research Core ────────┼─→ Calculation Engine ─→ Interpretation Engine ─→ Forma
    (методики/источники)  ┘         (детерминированно)        (ИИ только здесь)

Четыре компонента Research Core:
  1. Knowledge Base   — методики, источники, правила, ограничения, допустимые выводы.
  2. User Context     — персональные результаты, записи, цели, наблюдения, карточки.
  3. Reasoning Engine — классификация записи, сопоставление контекста, поиск связей.
  4. Suggestion Engine— подбор следующего действия и создание карточки по согласию.

ЧЕСТНОСТЬ (жёстко):
- Это **каркас**, а не набор проверенных тестов. Для методик класса A
  (Big Five, Schwartz, VIA, RIASEC, SDT, ...) здесь НЕТ валидированного
  инструмента, русскоязычной версии, проверки лицензии и психометрии.
  `adapter_status="partial"`, `instrument=None`, `license="unverified"`.
  Сбор ответов + недиагностическая гипотеза реализованы (`hd_api/assessments.py`),
  но валидированный подсчёт — нет (`scoring_status="not_validated"`).
  Ничего не считается и не приписывается пользователю.
- Класс B (символические системы: астрология, нумерология, Human Design)
  уже рассчитывается в `hd_core`, но это **символическая интерпретация**,
  НЕ научное измерение. `scientific_status="symbolic"`.
- Класс A и класс B не смешиваются в один «объективный» показатель.
  Результаты опросника и астрологическая интерпретация остаются различимыми.
- ИИ (слой интерпретации) НЕ придумывает положения планет, результаты тестов
  или психологические характеристики; работает с рассчитанным + проверенным.
- Гипотеза ≠ ярлык/диагноз. Нет оснований → не притворяться, что найдено.
"""

from __future__ import annotations

from dataclasses import dataclass, field

RESEARCH_CORE_VERSION = "1.0.0"

# Три группы методик (§1 второй спецификации).
GROUP_PERSONALITY = "personality"  # оценка личности
GROUP_BEHAVIOR = "behavior"  # оценка поведения
GROUP_DYNAMICS = "dynamics"  # оценка динамики

CLASS_RESEARCH = "A"  # научная база / измерительный инструмент / теория
CLASS_SYMBOLIC = "B"  # символическая интерпретационная система

SCIENTIFIC_VALIDATED = "validated"
SCIENTIFIC_THEORY = "theory"
SCIENTIFIC_PRACTICE = "practice"
SCIENTIFIC_SYMBOLIC = "symbolic"

# Адаптер каждой методики (§7): данные→опрос→расчёт→интерпретация→гипотезы→карточки.
ADAPTER_STEPS = (
    "collect_data",
    "ask_or_test",
    "calculate",
    "interpret",
    "generate_hypotheses",
    "create_cards",
)

# Ключевой принцип (§8): со временем авторитет внешних систем падает,
# ценность собственного опыта пользователя растёт.
PRINCIPLES = (
    "Гипотеза описывает проверяемую связь «когда X → возможно Y», а не определяет личность.",
    "Формула: «Когда [условие], возможно, [наблюдаемое поведение]. Проверим через [эксперимент]».",
    "Обязательные элементы гипотезы: условие, предполагаемая связь, основание, способ проверки.",
    "Нет оснований → не притворяться, что найдена закономерность; предложить тему.",
    "Не путать повторяющиеся отметки с доказательством психологической закономерности.",
    "Не ставить диагнозы, ярлыки и прогнозы; формулировки допускают «не про меня».",
    "Не выдавать символические системы (класс B) за научно подтверждённые измерения.",
    "Не смешивать результат психометрики и символическую интерпретацию в один объективный балл.",
    "ИИ не придумывает факты, положения планет, результаты тестов или характеристики человека.",
    "Символический источник подключается только когда уместен для конкретной записи.",
    "Пользователь может исправить или удалить ошибочную интерпретацию.",
    "Не каждая запись → карточка: «купить молоко» — сохранить, не исследование личности.",
    "Новая карточка предлагается, только если есть основание; иначе Forma ничего не предлагает.",
    "Со временем авторитет внешних систем падает, ценность собственного опыта пользователя растёт.",
)

# Шесть слоёв Forma Context (§7 второй спецификации).
CONTEXT_LAYERS = (
    "identity",  # имя, возрастная категория, предпочтения
    "portrait",  # результаты систем Explore
    "psychology",  # результаты опросников и методик (класс A, когда реализованы)
    "intentions",  # цели, планы, интересы
    "experience",  # записи, наблюдения, выводы
    "lifecycle",  # активные карточки, архив, история экспериментов
)


@dataclass(frozen=True)
class Method:
    """Описание методики в Knowledge Base."""

    id: str
    name: str
    klass: str
    group: str
    measures: str
    scientific_status: str
    source: str
    source_status: str = "unverified"  # unverified | sourced | verified
    license: str = "unverified"
    limitations: str = ""
    rules: str = ""
    data_requirements: str = ""
    adapter_status: str = "partial"  # implemented | partial | not_implemented
    hypothesis_scope: str = ""
    instrument: str | None = None
    name_en: str = ""

    def as_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "name": self.name,
            "name_en": self.name_en,
            "class": self.klass,
            "group": self.group,
            "measures": self.measures,
            "scientific_status": self.scientific_status,
            "source": self.source,
            "source_status": self.source_status,
            "license": self.license,
            "limitations": self.limitations,
            "rules": self.rules,
            "data_requirements": self.data_requirements,
            "adapter_status": self.adapter_status,
            "hypothesis_scope": self.hypothesis_scope,
            "instrument": self.instrument,
        }


# --- Класс B: символические системы, УЖЕ рассчитываются в hd_core -------------
SYMBOLIC: tuple[Method, ...] = (
    Method(
        id="natal",
        name="Натальная карта",
        name_en="Natal astrology",
        klass=CLASS_SYMBOLIC,
        group=GROUP_PERSONALITY,
        measures="Символическая карта рождения (планеты, дома, аспекты).",
        scientific_status=SCIENTIFIC_SYMBOLIC,
        source="hd_core/natal.py + hd_core/content (контент приложения А 1.1.0)",
        source_status="sourced",
        license="см. README: проверить лицензию контента",
        limitations="Не научное измерение; нужны дата/время/место; время влияет на дома.",
        rules="Тропический зодиак; Whole Sign/Плацидус; орбисы; диапазон при неизвестном времени.",
        data_requirements="birth_date (+birth_time, tz, место для домов/асцендента).",
        adapter_status="implemented",
        hypothesis_scope="Символические темы → проверяемые гипотезы, не факты о человеке.",
    ),
    Method(
        id="numerology",
        name="Нумерология (Пифагор)",
        klass=CLASS_SYMBOLIC,
        group=GROUP_PERSONALITY,
        measures="Числовая интерпретационная модель по имени и дате.",
        scientific_status=SCIENTIFIC_SYMBOLIC,
        source="hd_core/numerology.py + hd_core/content",
        source_status="sourced",
        license="см. README: проверить лицензию контента",
        limitations="Не научное измерение; зависит от написания имени и транслитерации.",
        rules="Мастер-числа 11/22 (+33 флагом); кириллица/латиница; число дня/личный год.",
        data_requirements="Имя + дата рождения.",
        adapter_status="implemented",
        hypothesis_scope="Символические темы → проверяемые гипотезы.",
    ),
    Method(
        id="human_design",
        name="Human Design",
        klass=CLASS_SYMBOLIC,
        group=GROUP_PERSONALITY,
        measures="Символическая механика (тип, авторитет, профиль, центры, каналы, ворота).",
        scientific_status=SCIENTIFIC_SYMBOLIC,
        source="hd_core/chart.py + hd_core/content (190 блоков)",
        source_status="sourced",
        license="см. README/ТЗ: проверить лицензию контента и конвенции",
        limitations=(
            "Не научное измерение; не сертификация по публичному HD-сервису; "
            "часть сочетаний в ТЗ не задана; не домысливать правдоподобно."
        ),
        rules="88° дуга Design; тропический кадр; детерминированная математика.",
        data_requirements="birth_date/time/tz/место; при неизвестном времени — диапазон.",
        adapter_status="implemented",
        hypothesis_scope="Символические темы → проверяемые гипотезы.",
    ),
)

# --- Класс A: научные методики, запланированы, НЕ реализованы -----------------
# Честно: нет валидированного инструмента, RU-версии, лицензии, психометрии.
RESEARCH_METHODS: tuple[Method, ...] = (
    # Психология личности (высокий приоритет по спецификации)
    Method(
        "big_five_ocean",
        "Big Five / OCEAN",
        CLASS_RESEARCH,
        GROUP_PERSONALITY,
        "Открытость, добросовестность, экстраверсия, доброжелательность, "
        "эмоциональная стабильность.",
        SCIENTIFIC_VALIDATED,
        "https://ipip.ori.org/MiniIPIPkey.htm",
        name_en="Big Five",
        source_status="sourced",
        license="public domain (IPIP); https://ipip.ori.org",
        limitations=(
            "Mini-IPIP public domain; официальная оговорка: не Five-Factor, конструкты "
            "«not wholly accurate», Neuroticism обратно; валидность по источнику; "
            "RU-адаптация/перевод не верифицированы. Не диагноз."
        ),
        data_requirements="Ответы пользователя 1–5 по 20 пунктам Mini-IPIP, не дата рождения.",
        adapter_status="implemented",
        hypothesis_scope="Предпочтения, рабочий стиль, взаимодействие, организация деятельности.",
        instrument="Mini-IPIP",
    ),
    Method(
        "schwartz_values",
        "Теория базовых ценностей Шварца",
        CLASS_RESEARCH,
        GROUP_PERSONALITY,
        "Самостоятельность, достижения, безопасность, забота, традиции, новизна/изменения.",
        SCIENTIFIC_VALIDATED,
        "source_required",
        name_en="Schwartz Values",
        limitations="Нужен проверенный опросник; не диагностирует поведение.",
        data_requirements="Ответы пользователя.",
        hypothesis_scope="Внутренние приоритеты и возможные конфликты ценностей.",
    ),
    Method(
        "via_strengths",
        "VIA Character Strengths",
        CLASS_RESEARCH,
        GROUP_PERSONALITY,
        "Сильные стороны характера: любознательность, креативность, настойчивость, лидерство, "
        "социальный интеллект, чувство перспективы и др.",
        SCIENTIFIC_VALIDATED,
        "source_required",
        name_en="VIA Strengths",
        limitations="Нужен лицензионный инструмент VIA.",
        data_requirements="Ответы пользователя.",
        hypothesis_scope="Как применять сильные стороны в повседневных задачах.",
    ),
    Method(
        "riasec_holland",
        "RIASEC / Holland",
        CLASS_RESEARCH,
        GROUP_PERSONALITY,
        "Профессиональные интересы: реалистическое, исследовательское, артистическое, социальное, "
        "предпринимательское, конвенциональное.",
        SCIENTIFIC_VALIDATED,
        "https://ipip.ori.org/newORVISKey.htm",
        name_en="RIASEC",
        source_status="sourced",
        license="public domain (IPIP); https://ipip.ori.org",
        limitations=(
            "Официальный Holland SDS защищён; ОТКРЫТАЯ альтернатива ORVIS public domain, "
            "8 шкал, НЕ RIASEC-6; не определяет профессию; RU не верифицирована."
        ),
        data_requirements="Ответы пользователя 1–5 по пунктам ORVIS.",
        adapter_status="implemented",
        hypothesis_scope="Интересы, профессиональная среда, предпочитаемые виды деятельности.",
        instrument="ORVIS",
    ),
    # Поведенческие методики (особенно полезно для Board)
    Method(
        "self_determination_theory",
        "Self-Determination Theory",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Автономия, компетентность, связанность.",
        SCIENTIFIC_THEORY,
        "source_required",
        name_en="SDT (Deci & Ryan)",
        limitations="Теория; инструмент нужен для измерения.",
        hypothesis_scope="Гипотезы о мотивации; эксперимент «сам выбираешь способ».",
        data_requirements="Записи о мотивации + поведение.",
    ),
    Method(
        "self_regulation",
        "Self-Regulation Theory",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Управление собственным поведением.",
        SCIENTIFIC_THEORY,
        "source_required",
        limitations="Теория; измерять через поведение.",
        hypothesis_scope="Эксперименты с планированием.",
    ),
    Method(
        "implementation_intentions",
        "Implementation Intentions",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Связь ситуации и действия «если X, то Y».",
        SCIENTIFIC_VALIDATED,
        "source_required",
        limitations="Эффект по исследованиям; сила зависит от реализации.",
        hypothesis_scope="Практики «если X, то Y».",
        rules="Конкретный триггер X + конкретное действие Y.",
    ),
    Method(
        "habit_formation",
        "Habit Formation",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Формирование привычек: повторяемость, контекст, регулярность, условия автоматизма.",
        SCIENTIFIC_THEORY,
        "source_required",
        limitations="Не превращать в трекер галочек; "
        "не путать повторение с доказательством закономерности.",
        hypothesis_scope="Почему поведение закрепляется/не закрепляется.",
    ),
    Method(
        "cognitive_biases",
        "Cognitive Biases",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Когнитивные искажения в принятии решений.",
        SCIENTIFIC_THEORY,
        "source_required",
        hypothesis_scope="Проверка способов принятия решений; не ярлык «ты искажённый».",
    ),
    Method(
        "self_efficacy",
        "Self-Efficacy (Bandura)",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Уверенность в способности действовать.",
        SCIENTIFIC_VALIDATED,
        "source_required",
        hypothesis_scope="Эксперименты с небольшими достижениями.",
    ),
    Method(
        "goal_setting",
        "Goal-Setting Theory",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Постановка целей.",
        SCIENTIFIC_THEORY,
        "source_required",
        hypothesis_scope="Проверка конкретности и сложности целей.",
    ),
    # Когнитивные особенности
    Method(
        "cognitive_reflection",
        "Cognitive Reflection Test",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Склонность проверять интуитивные ответы.",
        SCIENTIFIC_VALIDATED,
        "source_required",
        limitations="Измеряет конкретную способность, не интеллект целиком.",
    ),
    Method(
        "need_for_cognition",
        "Need for Cognition",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Предпочтение интеллектуально сложной деятельности.",
        SCIENTIFIC_VALIDATED,
        "source_required",
        limitations="Не интеллект.",
    ),
    Method(
        "tolerance_of_ambiguity",
        "Tolerance of Ambiguity",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Отношение к неопределённости.",
        SCIENTIFIC_VALIDATED,
        "source_required",
        hypothesis_scope="При неопределённости сначала собрать информацию? Проверить ограничением.",
    ),
    Method(
        "decision_making_styles",
        "Decision-Making Styles",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Предпочитаемые способы принятия решений.",
        SCIENTIFIC_VALIDATED,
        "source_required",
    ),
    Method(
        "metacognition",
        "Metacognition",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Осознание собственных мыслительных процессов.",
        SCIENTIFIC_THEORY,
        "source_required",
    ),
    Method(
        "cognitive_flexibility",
        "Cognitive Flexibility",
        CLASS_RESEARCH,
        GROUP_BEHAVIOR,
        "Способность переключать стратегии мышления.",
        SCIENTIFIC_THEORY,
        "source_required",
        limitations="Не интеллект целиком.",
    ),
    # Жизненные ориентиры
    Method(
        "ikigai",
        "Ikigai",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Пересечение интересов, способностей, потребностей окружающих, деятельности.",
        SCIENTIFIC_PRACTICE,
        "source_required",
        limitations="Не научный психологический тест.",
        hypothesis_scope="Исследование жизненных ориентиров.",
    ),
    Method(
        "wheel_of_life",
        "Wheel of Life",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Удовлетворённость сферами: работа, отношения, здоровье, развитие, отдых, финансы.",
        SCIENTIFIC_PRACTICE,
        "source_required",
        limitations="Самооценка, не объективное измерение.",
        hypothesis_scope="Периодические ретроспективы; выбор направлений.",
    ),
    Method(
        "woop",
        "WOOP",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Wish, Outcome, Obstacle, Plan.",
        SCIENTIFIC_VALIDATED,
        "source_required",
        hypothesis_scope="Превращение намерения в проверяемый эксперимент.",
    ),
    Method(
        "life_review_life_design",
        "Life Review / Life Design",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Осмысление опыта, событий, решений, будущих направлений.",
        SCIENTIFIC_PRACTICE,
        "source_required",
        hypothesis_scope="Обзоры за 30, 90, 365 дней.",
    ),
    # Физиологические и временные особенности (отдельный слой, не смешивать с психопортретом)
    Method(
        "chronotype",
        "Chronotype",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Предпочитаемое время активности.",
        SCIENTIFIC_THEORY,
        "source_required",
        limitations="Не доказывает «сова/жаворонок» как личность; проверять продуктивностью.",
        hypothesis_scope="Задачи на концентрацию утром? Неделю отмечать продуктивность.",
    ),
    Method(
        "morningness_eveningness",
        "Morningness-Eveningness",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Утренний или вечерний тип.",
        SCIENTIFIC_VALIDATED,
        "source_required",
        limitations="Отдельный слой; не смешивать с психопортретом.",
    ),
    Method(
        "sleep_regularity",
        "Sleep Regularity",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Регулярность сна.",
        SCIENTIFIC_THEORY,
        "source_required",
        limitations="Без медицинских выводов; не терапия.",
    ),
    Method(
        "activity_patterns",
        "Activity Patterns",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Паттерны физической активности.",
        SCIENTIFIC_THEORY,
        "source_required",
        limitations="Не медицинский совет.",
    ),
    Method(
        "circadian_rhythms",
        "Circadian Rhythms",
        CLASS_RESEARCH,
        GROUP_DYNAMICS,
        "Суточные биологические ритмы.",
        SCIENTIFIC_THEORY,
        "source_required",
        limitations="Не смешивать с психологическим портретом; не медицина.",
    ),
)

ALL_METHODS: tuple[Method, ...] = SYMBOLIC + RESEARCH_METHODS

# FORMA Research Core MVP (§7): первые 8 методик. НЕ всё сразу.
RESEARCH_CORE_MVP_IDS = (
    "big_five_ocean",
    "schwartz_values",
    "via_strengths",
    "riasec_holland",
    "self_determination_theory",
    "habit_formation",
    "woop",
    "metacognition",
)

# Открытые этапы (§7 второй спецификации).
ROADMAP = (
    ("MVP", "Данные рождения, короткий Big Five, ценности, первичная картина, 3 гипотезы."),
    ("v2", "VIA, RIASEC, поведенческие наблюдения, персональные эксперименты."),
    ("v3", "Автоматическое выявление закономерностей, расширенный Research Core, Connections."),
)

# Источники персональной картины (§2/§8): четыре входа + динамика.
CONTEXT_SOURCES = (
    "birth_data",  # символические расчёты (не измерение способностей)
    "psychometric",  # ответы на проверенные методики (класс A, когда реализованы)
    "behavior_observations",  # что откладывает/завершает/где теряет концентрацию
    "intentions",  # цели, что важно, какие изменения интересны
)


def knowledge_base() -> list[dict[str, object]]:
    """Статическая база знаний (Knowledge Base)."""
    return [m.as_dict() for m in ALL_METHODS]


def method(method_id: str) -> dict[str, object] | None:
    for m in ALL_METHODS:
        if m.id == method_id:
            return m.as_dict()
    return None


def research_core_info() -> dict[str, object]:
    """Описание Research Core целиком + честные ограничения."""
    return {
        "version": RESEARCH_CORE_VERSION,
        "principles": list(PRINCIPLES),
        "groups": [GROUP_PERSONALITY, GROUP_BEHAVIOR, GROUP_DYNAMICS],
        "classes": {
            CLASS_RESEARCH: "A — наука/инструмент; НЕ реализовано, нужны валидация и лицензия.",
            CLASS_SYMBOLIC: "B — символическая интерпретация; не научное измерение.",
        },
        "components": ["knowledge_base", "user_context", "reasoning_engine", "suggestion_engine"],
        "context_layers": list(CONTEXT_LAYERS),
        "context_sources": list(CONTEXT_SOURCES),
        "adapter_steps": list(ADAPTER_STEPS),
        "mvp_ids": list(RESEARCH_CORE_MVP_IDS),
        "roadmap": [{"stage": s, "content": c} for s, c in ROADMAP],
        "knowledge_base": knowledge_base(),
        "honesty": (
            "Каркас. Методики класса A не считаются, нет валидированных RU-версий/лицензий; "
            "класс B символичен. ИИ не выдумывает факты; символическое не смешивается с научным."
        ),
        # Уже реализованный класс B (hd_core) + существующий suggestion engine.
        "implemented_now": [m.id for m in SYMBOLIC]
        + [
            "rules_suggestion_engine",
            "optional_ai_interpretation",
            "universal_input",
            "assessment_capture",
        ],
    }


@dataclass
class SuggestionContext:
    """Релевантная часть Forma Context для одной записи (не бесконтрольный доступ)."""

    text: str
    layers: dict[str, object] = field(default_factory=dict)
