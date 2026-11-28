/**
 * Tarot lives only inside the free "Исследовать" cabinet tab. It is a separate
 * reflective language: no birth data, no account data, no link to the three
 * systems behind the portrait. The deck is shuffled once, then cards are drawn
 * from that shuffled queue without repeats or re-rolling an orientation.
 */

export type TarotTopicId = 'relations' | 'work' | 'self' | 'custom'
export type TarotSpreadId = 'day' | 'three' | 'cross'
export type TarotOrientation = 'upright' | 'reversed'
export type TarotArcanaType = 'major' | 'minor'

export type TarotCard = {
  id: string
  name: string
  type: TarotArcanaType
  upright: string
  reversed: string
  question: string
}

export type TarotPosition = {
  label: string
  hint: string
}

export type TarotSpread = {
  id: TarotSpreadId
  label: string
  short: string
  hint: string
  positions: TarotPosition[]
}

export type DrawnTarotCard = {
  card: TarotCard
  orientation: TarotOrientation
  position: string
}

export type TarotReading = {
  lead: string
  cards: { position: string; text: string }[]
  connections: string
  tension: string
  questions: string[]
  practice: string
  prompt_version?: string
}

export type TarotContext = {
  topic: string
  question: string
  spread: string
  cards: {
    position: string
    name: string
    orientation: TarotOrientation
    meaning: string
  }[]
}

export const TAROT_TOPICS: { id: TarotTopicId; label: string; placeholder: string }[] = [
  { id: 'relations', label: 'Отношения', placeholder: 'Что я хочу заметить в отношениях?' },
  { id: 'work', label: 'Работа и решения', placeholder: 'Что мешает мне двигаться дальше?' },
  { id: 'self', label: 'Самопознание', placeholder: 'Какую тему во мне хочется увидеть?' },
  { id: 'custom', label: 'Свой вопрос', placeholder: 'Сформулируйте вопрос как можно мягче' },
]

export const TAROT_SPREADS: TarotSpread[] = [
  {
    id: 'day',
    label: 'Карта дня',
    short: '1 карта',
    hint: 'Одна тема для наблюдения в течение дня.',
    positions: [{ label: 'Фокус', hint: 'На чём заметить внимание' }],
  },
  {
    id: 'three',
    label: 'Разбор ситуации',
    short: '3 карты',
    hint: 'Ситуация — препятствие — следующий шаг.',
    positions: [
      { label: 'Ситуация', hint: 'Что сейчас происходит' },
      { label: 'Препятствие', hint: 'Что мешает увидеть ясно' },
      { label: 'Шаг', hint: 'Что можно попробовать' },
    ],
  },
  {
    id: 'cross',
    label: 'Кельтский крест',
    short: '10 карт',
    hint: 'Глубокий, но всё же символический разбор.',
    positions: [
      { label: 'Суть', hint: 'О чём вопрос на самом деле' },
      { label: 'Препятствие', hint: 'Что мешает' },
      { label: 'Основа', hint: 'Что стоит за ситуацией' },
      { label: 'Прошлое', hint: 'Недавний след' },
      { label: 'Возможный исход', hint: 'Куда может прийти' },
      { label: 'Ближайшее', hint: 'Что разворачивается сейчас' },
      { label: 'Состояние', hint: 'Ваш внутренний фон' },
      { label: 'Окружение', hint: 'Влияние рядом' },
      { label: 'Надежды и страхи', hint: 'Что окрашивает взгляд' },
      { label: 'Итог', hint: 'Как с этим жить дальше' },
    ],
  },
]

const MAJOR_ARCANA: TarotCard[] = [
  { id: 'major-0', name: 'Шут', type: 'major', upright: 'начало, доверие, лёгкость', reversed: 'осторожность, разбросанность', question: 'Какой шаг можно сделать без гарантий?' },
  { id: 'major-1', name: 'Маг', type: 'major', upright: 'инициатива, доступные ресурсы', reversed: 'неуверенность, давление', question: 'Какие ресурсы уже есть под рукой?' },
  { id: 'major-2', name: 'Жрица', type: 'major', upright: 'пауза, интуиция', reversed: 'спешка, скрытое напряжение', question: 'Что просит тишины?' },
  { id: 'major-3', name: 'Императрица', type: 'major', upright: 'забота, рост', reversed: 'переоценка, зависимость', question: 'Где нужно бережное внимание?' },
  { id: 'major-4', name: 'Император', type: 'major', upright: 'порядок, границы', reversed: 'контроль, упрямство', question: 'Где границы помогают, а где мешают?' },
  { id: 'major-5', name: 'Иерофант', type: 'major', upright: 'опыт, традиция', reversed: 'чужой сценарий, догма', question: 'Чей голос звучит вместо вашего?' },
  { id: 'major-6', name: 'Влюблённые', type: 'major', upright: 'созвучие, выбор', reversed: 'сомнение, компромисс', question: 'Что для вас действительно важно?' },
  { id: 'major-7', name: 'Колесница', type: 'major', upright: 'направление, воля', reversed: 'суета, давление', question: 'Куда хочется двигаться на самом деле?' },
  { id: 'major-8', name: 'Сила', type: 'major', upright: 'мягкая устойчивость', reversed: 'самокритика, усталость', question: 'Где терпение уже есть?' },
  { id: 'major-9', name: 'Отшельник', type: 'major', upright: 'пауза, пересмотр', reversed: 'изоляция, упрямство', question: 'Что хочется понять в одиночку?' },
  { id: 'major-10', name: 'Колесо Фортуны', type: 'major', upright: 'изменение, цикл', reversed: 'застой, сопротивление', question: 'Что уже меняется?' },
  { id: 'major-11', name: 'Справедливость', type: 'major', upright: 'ясность, соразмерность', reversed: 'самообвинение, предвзятость', question: 'Где нужна честная оценка?' },
  { id: 'major-12', name: 'Повешенный', type: 'major', upright: 'смена ракурса', reversed: 'застревание, жертва', question: 'Что видно с другой стороны?' },
  { id: 'major-13', name: 'Смерть', type: 'major', upright: 'завершение, обновление', reversed: 'страх перемен', question: 'Что пора отпустить?' },
  { id: 'major-14', name: 'Умеренность', type: 'major', upright: 'баланс, ритм', reversed: 'перекос, спешка', question: 'Какой ритм вас поддерживает?' },
  { id: 'major-15', name: 'Дьявол', type: 'major', upright: 'привычка, зависимость', reversed: 'разрыв, освобождение', question: 'Что держит слишком крепко?' },
  { id: 'major-16', name: 'Башня', type: 'major', upright: 'разрыв шаблона', reversed: 'хаос, отрицание', question: 'Какая уверенность трескается?' },
  { id: 'major-17', name: 'Звезда', type: 'major', upright: 'надежда, доверие', reversed: 'уныние, потеря ориентира', question: 'Что в вас остаётся светлым?' },
  { id: 'major-18', name: 'Луна', type: 'major', upright: 'неясность, интуиция', reversed: 'тревога, заблуждение', question: 'Что пока нельзя разглядеть?' },
  { id: 'major-19', name: 'Солнце', type: 'major', upright: 'ясность, тепло', reversed: 'переоценка, усталость', question: 'Где есть простая радость?' },
  { id: 'major-20', name: 'Суд', type: 'major', upright: 'пересмотр, призыв', reversed: 'самоосуждение, промедление', question: 'Что просит пересмотра?' },
  { id: 'major-21', name: 'Мир', type: 'major', upright: 'целостность, итог', reversed: 'незавершённость', question: 'Что уже сложилось?' },
]

const SUITS = [
  { id: 'wands', name: 'Жезлы', theme: 'энергия и намерение', upright: 'инициатива', reversed: 'растрата энергии' },
  { id: 'cups', name: 'Чаши', theme: 'чувства и отклик', upright: 'открытость', reversed: 'закрытость' },
  { id: 'swords', name: 'Мечи', theme: 'мысли и слова', upright: 'ясность', reversed: 'внутренний шум' },
  { id: 'pentacles', name: 'Пентакли', theme: 'практика и ресурсы', upright: 'опора', reversed: 'неустойчивость' },
]

const RANKS = [
  { name: 'Туз', upright: 'новый импульс', reversed: 'непроявленный потенциал' },
  { name: 'Двойка', upright: 'выбор, сопоставление', reversed: 'колебание' },
  { name: 'Тройка', upright: 'первый результат, поддержка', reversed: 'разрозненность' },
  { name: 'Четвёрка', upright: 'опора, пауза', reversed: 'застой' },
  { name: 'Пятёрка', upright: 'испытание, коррекция', reversed: 'застревание' },
  { name: 'Шестёрка', upright: 'поддержка, передача опыта', reversed: 'неравновесие' },
  { name: 'Семёрка', upright: 'проверка, стратегия', reversed: 'утомление' },
  { name: 'Восьмёрка', upright: 'движение, уточнение', reversed: 'суета' },
  { name: 'Девятка', upright: 'выдержка, почти итог', reversed: 'истощение' },
  { name: 'Десятка', upright: 'завершение цикла', reversed: 'перегрузка' },
  { name: 'Паж', upright: 'любопытство, послание', reversed: 'незрелость' },
  { name: 'Рыцарь', upright: 'действие, порыв', reversed: 'импульсивность' },
  { name: 'Королева', upright: 'внимание, зрелость', reversed: 'чрезмерная отдача' },
  { name: 'Король', upright: 'ответственность, влияние', reversed: 'давление' },
]

const MINOR_ARCANA: TarotCard[] = SUITS.flatMap((suit) =>
  RANKS.map((rank) => ({
    id: `${suit.id}-${rank.name}`,
    name: `${rank.name} ${suit.name}`,
    type: 'minor' as const,
    upright: `${suit.upright} · ${rank.upright}`,
    reversed: `${suit.reversed} · ${rank.reversed}`,
    question: `Что в этой теме связано с ${suit.theme}?`,
  })),
)

export const TAROT_DECK: TarotCard[] = [...MAJOR_ARCANA, ...MINOR_ARCANA]

function browserRandom(): number {
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    const value = new Uint32Array(1)
    crypto.getRandomValues(value)
    return value[0] / 0x100000000
  }
  return Math.random()
}

/** Fisher–Yates over the full deck, with each card's orientation fixed once. */
export function createShuffledDeck(
  allowReversed: boolean,
  random: () => number = browserRandom,
): { card: TarotCard; orientation: TarotOrientation }[] {
  const deck = TAROT_DECK.map((card) => ({ card, orientation: 'upright' as TarotOrientation }))
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    ;[deck[index], deck[swap]] = [deck[swap], deck[index]]
  }
  return deck.map((entry) => ({
    ...entry,
    orientation: allowReversed && random() < 0.5 ? 'reversed' : 'upright',
  }))
}

export function cardMeaning(card: TarotCard, orientation: TarotOrientation): string {
  return orientation === 'reversed' ? card.reversed : card.upright
}

export function topicLabel(id: TarotTopicId): string {
  return TAROT_TOPICS.find((topic) => topic.id === id)?.label ?? 'Свой вопрос'
}

export function buildLocalReading(
  drawn: DrawnTarotCard[],
  topic: string,
  question: string,
): TarotReading {
  const reversedCount = drawn.filter((item) => item.orientation === 'reversed').length
  const lead = question
    ? `Расклад на тему «${topic}» смотрит на вопрос «${question}». Это зеркало формулировки, а не ответ извне.`
    : `Расклад на тему «${topic}» — способ задать себе вопрос, а не получить готовый прогноз.`

  const first = drawn[0]
  const last = drawn[drawn.length - 1]
  const sameLanguage = first && last && first.card.type === last.card.type
  const connections =
    drawn.length > 1
      ? sameLanguage
        ? `Первая и последняя карты говорят на одном языке: тема повторяется и просит внимания.`
        : `Первая и последняя карты говорят на разных языках: посмотрите, как символ начала отзывается в исходе.`
      : 'Одна карта даёт одну точку входа. Можно вернуться к вопросу позже и вытянуть ещё одну.'
  const tension =
    reversedCount === 0
      ? 'Все карты выпали прямыми: это можно прочесть как более заметный, «поверхностный» слой темы.'
      : `${reversedCount} из ${drawn.length} карт перевёрнуты. В таро это обычно читают как оборот темы: где внимание уходит в напряжение или уязвимость.`

  return {
    lead,
    cards: drawn.map(({ card, orientation, position }) => ({
      position,
      text: `${card.name} · ${orientation === 'reversed' ? 'перевёрнутая' : 'прямая'}: ${cardMeaning(card, orientation)}. В позиции «${position}» это приглашение: ${card.question}`,
    })),
    connections,
    tension,
    questions: drawn.slice(0, 3).map(({ card, position }) => `${position}: ${card.question}`),
    practice:
      'Практика: выберите один маленький шаг из прочитанного и просто заметьте, откликается ли он в течение дня. Если вопрос касается здоровья, денег или права, используйте расклад только для формулировки вопросов, а решения принимайте со специалистом.',
  }
}

export function toTarotAiContext(
  drawn: DrawnTarotCard[],
  topic: string,
  question: string,
  spreadId: TarotSpreadId,
  includeQuestion = false,
): TarotContext {
  return {
    topic,
    question: includeQuestion ? question : '',
    spread: spreadId,
    cards: drawn.map(({ card, orientation, position }) => ({
      position,
      name: card.name,
      orientation,
      meaning: cardMeaning(card, orientation),
    })),
  }
}
