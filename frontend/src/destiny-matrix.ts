/**
 * Destiny Matrix as a reflective language, not a prediction system.
 *
 * Everything here is deterministic and local: no network, no account, no name,
 * no stored data. The only input is a birth date, and the output is a set of
 * questions for self-observation. The arithmetic is returned with the result so
 * the reader can see exactly how each arcana was chosen.
 */

export type DestinyArcana = {
  number: number
  name: string
  theme: string
  text: string
}

export type DestinyPosition = {
  id: 'path' | 'resource' | 'time'
  label: string
  source: string
  hint: string
  arcana: DestinyArcana
  sum: number
  steps: number[]
}

export type DestinyReading = {
  date: string
  positions: DestinyPosition[]
}

/** 22 arcana, each framed as a life theme and a question — never a forecast. */
export const DESTINY_ARCANA: readonly DestinyArcana[] = [
  { number: 1, name: 'Маг', theme: 'Самость и начало', text: 'Речь о том, что уже есть в ваших руках. Вместо «получится ли» спросите «с чего я начну».' },
  { number: 2, name: 'Жрица', theme: 'Внутренний голос', text: 'Тема того, что пока не сказано вслух. Заметьте, какие решения вы принимаете тихо и почему.' },
  { number: 3, name: 'Императрица', theme: 'Забота и рост', text: 'О том, что вы растите: себя, отношения, дело. Спросите, что требует ухода, а что — просто времени.' },
  { number: 4, name: 'Император', theme: 'Опора и границы', text: 'Тема правил, которые вы выбираете сами. Посмотрите, где нужна ясность, а где — разрешение быть гибким.' },
  { number: 5, name: 'Иерофант', theme: 'Смысл и традиция', text: 'О том, чему готовы учиться и что готовы передать. Отделите чужое «так принято» от своего «мне близко».' },
  { number: 6, name: 'Влюблённые', theme: 'Выбор и близость', text: 'Тема решения, где важна согласованность с собой. Спросите, чего хотите, а чего боитесь выбрать.' },
  { number: 7, name: 'Колесница', theme: 'Движение и воля', text: 'О том, как вы ведёте себя вперёд. Заметьте, где напор помогает, а где превращается в гонку.' },
  { number: 8, name: 'Сила', theme: 'Мягкая уверенность', text: 'Тема смелости без борьбы. Посмотрите, где достаточно просто быть рядом с трудным, чтобы оно сдвинулось.' },
  { number: 9, name: 'Отшельник', theme: 'Пауза и ясность', text: 'О праве на тишину и свой темп. Спросите, чего не замечаете, когда всё время заняты.' },
  { number: 10, name: 'Колесо Фортуны', theme: 'Циклы и перемены', text: 'Тема повторяющихся ситуаций. Полезно увидеть, что уже проходили, чтобы не называть это новым.' },
  { number: 11, name: 'Справедливость', theme: 'Баланс и мера', text: 'О взвешенных решениях и честном взгляде. Спросите, что справедливо именно для вас.' },
  { number: 12, name: 'Повешенный', theme: 'Другой угол', text: 'Тема паузы, в которой меняется угол зрения. Посмотрите на знакомое глазами стороннего человека.' },
  { number: 13, name: 'Смерть', theme: 'Завершение и обновление', text: 'О том, что отжило и больше не подходит. Мягко спросите, что готовы отпустить без жалости.' },
  { number: 14, name: 'Умеренность', theme: 'Ритм и пропорция', text: 'Тема сочетания отдыха и усилия, близости и автономии. Ищите свою меру, а не идеальную.' },
  { number: 15, name: 'Дьявол', theme: 'Привычки и привязанности', text: 'О том, что держит крепче, чем хочется признать. Без ярлыков: посмотрите, что даёт вам эта привычка.' },
  { number: 16, name: 'Башня', theme: 'Перестройка основ', text: 'Тема перемен там, где старое уже не держало. Спросите, что в вас остаётся устойчивым.' },
  { number: 17, name: 'Звезда', theme: 'Надежда и доверие', text: 'О способности видеть дальше трудного дня. Заметьте, что поддерживает вас в тишине.' },
  { number: 18, name: 'Луна', theme: 'Неясность и воображение', text: 'Тема снов, предчувствий и неполной картины. Отделите факт от догадки, не обесценивая ни то, ни другое.' },
  { number: 19, name: 'Солнце', theme: 'Ясность и радость', text: 'О том, что становится видимым без усилия. Спросите, когда вы чувствуете себя собой.' },
  { number: 20, name: 'Суд', theme: 'Переоценка и отклик', text: 'Тема зова к тому, что давно откладывалось. Послушайте, что говорите себе, когда никто не слышит.' },
  { number: 21, name: 'Мир', theme: 'Целостность и итог', text: 'О способности собрать разрозненное в одно. Заметьте, что уже завершено, даже если не отмечено.' },
  { number: 22, name: 'Шут', theme: 'Начало и доверие', text: 'О готовности идти без полной карты. Спросите, какой маленький шаг готовы сделать сегодня.' },
]

const POSITIONS = [
  {
    id: 'path',
    label: 'Тема пути',
    source: 'Все цифры даты',
    hint: 'Общий фон, с которого вы начинаете.',
  },
  {
    id: 'resource',
    label: 'Тема ресурса',
    source: 'День и месяц',
    hint: 'То, к чему вы возвращаетесь.',
  },
  {
    id: 'time',
    label: 'Тема времени',
    source: 'Год рождения',
    hint: 'Фон поколения, на котором всё это происходит.',
  },
] as const

function digitSum(value: string): number {
  return [...value].reduce((total, char) => total + (Number(char) || 0), 0)
}

/** Reduce to 1–22 by summing digits again; keep every intermediate step. */
function reduceToArcana(value: number): { number: number; steps: number[] } {
  const steps = [value]
  let current = value
  while (current > 22) {
    current = digitSum(String(current))
    steps.push(current)
  }
  return { number: Math.max(1, Math.min(22, current)), steps }
}

function makePosition(
  definition: (typeof POSITIONS)[number],
  digits: string,
): DestinyPosition {
  const sum = digitSum(digits)
  const reduced = reduceToArcana(sum)
  return {
    ...definition,
    arcana: DESTINY_ARCANA[reduced.number - 1],
    sum,
    steps: reduced.steps,
  }
}

/** Accepts only a real calendar date in YYYY-MM-DD form. */
export function calculateDestinyMatrix(value: string): DestinyReading | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return null
  const [, yearText, monthText, dayText] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }

  return {
    date: `${dayText}.${monthText}.${yearText}`,
    positions: [
      makePosition(POSITIONS[0], `${dayText}${monthText}${yearText}`),
      makePosition(POSITIONS[1], `${dayText}${monthText}`),
      makePosition(POSITIONS[2], yearText),
    ],
  }
}
