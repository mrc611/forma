import type {
  BoardDirection,
  BoardEvidence,
  BoardItem,
  BoardItemPatch,
  BoardKind,
  BoardOutcome,
} from './types'

export type DirectionId = Exclude<BoardDirection, ''>

export const DIRECTIONS: Array<{ id: DirectionId; label: string; short: string }> = [
  { id: 'self', label: 'Самопознание', short: 'Кто я' },
  { id: 'energy', label: 'Энергия и продуктивность', short: 'Силы' },
  { id: 'relationships', label: 'Отношения', short: 'Люди' },
  { id: 'career', label: 'Карьера и реализация', short: 'Дело' },
  { id: 'creativity', label: 'Творчество', short: 'Творчество' },
  { id: 'habits', label: 'Привычки и дисциплина', short: 'Привычки' },
  { id: 'emotions', label: 'Эмоциональное состояние', short: 'Состояние' },
]

export const EVIDENCE: Array<{
  id: BoardEvidence
  label: string
  short: string
  note: string
}> = [
  {
    id: 'explore',
    label: 'Explore',
    short: 'Интерпретация',
    note: 'Интерпретация по выбранным системам, не факт о вас.',
  },
  {
    id: 'experience',
    label: 'Мой опыт',
    short: 'Мой опыт',
    note: 'Личные наблюдения, которые вы заметили сами.',
  },
  {
    id: 'practice',
    label: 'Практика',
    short: 'Практика',
    note: 'Результаты экспериментов, привычек и дел.',
  },
  {
    id: 'connections',
    label: 'Connections',
    short: 'Обратная связь',
    note: 'То, что заметили другие люди или совместная работа.',
  },
]

export const OUTCOMES: Array<{ id: Exclude<BoardOutcome, ''>; label: string }> = [
  { id: 'confirmed', label: 'Подтвердилось' },
  { id: 'partial', label: 'Частично подтвердилось' },
  { id: 'rejected', label: 'Не подтвердилось' },
  { id: 'unknown', label: 'Пока не могу определить' },
]

export const KINDS: Array<{
  id: BoardKind
  label: string
  glyph: string
  hint: string
  group: 'picture' | 'practice' | 'deal'
}> = [
  { id: 'thought', label: 'Наблюдение', glyph: '✳', hint: 'Заметить и зафиксировать', group: 'picture' },
  { id: 'hypothesis', label: 'Гипотеза', glyph: '◇', hint: 'Проверить в реальной жизни', group: 'picture' },
  { id: 'experiment', label: 'Эксперимент', glyph: '◌', hint: 'Практическая проверка гипотезы', group: 'practice' },
  { id: 'result', label: 'Итог', glyph: '✓', hint: 'Что получилось на самом деле', group: 'practice' },
  { id: 'task', label: 'Дело', glyph: '□', hint: 'Одно конкретное действие', group: 'deal' },
  { id: 'plan', label: 'План', glyph: '↗', hint: 'Несколько шагов подряд', group: 'deal' },
  { id: 'habit', label: 'Привычка', glyph: '↻', hint: 'Регулярная практика', group: 'deal' },
  { id: 'list', label: 'Список', glyph: '—', hint: 'Собрать отдельные пункты', group: 'deal' },
  { id: 'counter', label: 'Счётчик', glyph: '◷', hint: 'Отсчёт времени с выбранного дня', group: 'deal' },
]

export const KIND_LABELS: Record<BoardKind, string> = Object.fromEntries(
  KINDS.map((kind) => [kind.id, kind.label]),
) as Record<BoardKind, string>

export const KIND_GLYPHS: Record<BoardKind, string> = Object.fromEntries(
  KINDS.map((kind) => [kind.id, kind.glyph]),
) as Record<BoardKind, string>

export const DEAL_KINDS = new Set<BoardKind>(['task', 'plan', 'habit', 'list', 'counter'])
export const PICTURE_KINDS = new Set<BoardKind>(['thought', 'hypothesis', 'result'])

export function directionLabel(direction: BoardDirection): string {
  return DIRECTIONS.find((item) => item.id === direction)?.label ?? ''
}

export function evidenceLabel(evidence: BoardEvidence): string {
  return EVIDENCE.find((item) => item.id === evidence)?.label ?? ''
}

export function outcomeLabel(outcome: BoardOutcome): string {
  return OUTCOMES.find((item) => item.id === outcome)?.label ?? ''
}

export function defaultEvidence(kind: BoardKind): BoardEvidence {
  if (kind === 'experiment' || kind === 'result' || kind === 'habit') return 'practice'
  if (kind === 'hypothesis') return 'explore'
  return 'experience'
}

function legacyEvidence(item: BoardItem): BoardEvidence {
  if (item.source !== 'manual') return 'explore'
  return defaultEvidence(item.kind)
}

export function normalizeItem(item: BoardItem): BoardItem {
  return {
    ...item,
    note: item.note ?? '',
    quote: item.quote ?? '',
    source_section: item.source_section ?? '',
    direction: item.direction ?? '',
    evidence: item.evidence ?? legacyEvidence(item),
    outcome: item.outcome ?? '',
    outcome_at: item.outcome_at ?? '',
    due_on: item.due_on ?? '',
    checkins: Array.isArray(item.checkins) ? item.checkins : [],
    checkin_log: Array.isArray(item.checkin_log) ? item.checkin_log : [],
  }
}

export type CardState =
  | 'draft'
  | 'hypothesis'
  | 'experiment'
  | 'observation'
  | 'result'
  | 'picture'
  | 'archive'

export const CARD_STATES: Array<{ id: CardState; label: string }> = [
  { id: 'draft', label: 'Черновик' },
  { id: 'hypothesis', label: 'Гипотеза' },
  { id: 'experiment', label: 'Эксперимент' },
  { id: 'observation', label: 'Наблюдение' },
  { id: 'result', label: 'Итог' },
  { id: 'picture', label: 'В «Моей картине»' },
  { id: 'archive', label: 'Архив' },
]

export function cardState(item: BoardItem): CardState {
  if (item.outcome && item.status === 'done') return 'picture'
  if (item.outcome || item.kind === 'result') return 'result'
  if (item.status === 'done') return 'archive'
  if (item.kind === 'experiment' || item.kind === 'habit' || item.status === 'in_progress') {
    return 'experiment'
  }
  if (item.checkin_log.length > 0 || item.kind === 'thought') return 'observation'
  if (item.kind === 'hypothesis') return 'hypothesis'
  return 'draft'
}

export function cardStateLabel(item: BoardItem): string {
  return CARD_STATES.find((state) => state.id === cardState(item))?.label ?? 'Карточка'
}

/** One conclusion closes the card and its experiment step everywhere. */
export function conclusionPatch(outcome: BoardOutcome): BoardItemPatch {
  return {
    outcome,
    outcome_at: outcome ? new Date().toISOString() : '',
    status: outcome ? 'done' : 'in_progress',
  }
}

/** Notes and habit marks are both marks of practice. */
export function checkinCount(item: BoardItem): number {
  return item.checkin_log.length + item.checkins.length
}

/**
 * The card of the day is a root card. An experiment nested into a hypothesis
 * is a step of that card and never replaces it on «Сегодня».
 */
export function openLifecycleCard(items: BoardItem[]): BoardItem | null {
  const open = items
    .filter((item) => !item.parent_id)
    .filter((item) => item.outcome === '' && item.status !== 'done')
    .filter((item) => item.kind !== 'result' && item.kind !== 'counter')
    .sort((left, right) => {
      const leftStep = left.kind === 'experiment' || left.kind === 'habit' ? 1 : 0
      const rightStep = right.kind === 'experiment' || right.kind === 'habit' ? 1 : 0
      if (leftStep !== rightStep) return leftStep - rightStep
      if (left.due_on && right.due_on) return left.due_on.localeCompare(right.due_on)
      if (left.due_on) return -1
      if (right.due_on) return 1
      return right.updated_at.localeCompare(left.updated_at)
    })
  return open[0] ?? null
}

export function normalizeItems(items: BoardItem[]): BoardItem[] {
  return items.map(normalizeItem)
}

export function buildChildIndex(items: BoardItem[]): Map<string, BoardItem[]> {
  const index = new Map<string, BoardItem[]>()
  const ids = new Set(items.map((item) => item.id))
  for (const item of items) {
    if (!item.parent_id || !ids.has(item.parent_id)) continue
    const list = index.get(item.parent_id) ?? []
    list.push(item)
    index.set(item.parent_id, list)
  }
  return index
}

export function rootItems(items: BoardItem[]): BoardItem[] {
  const ids = new Set(items.map((item) => item.id))
  return items.filter((item) => !item.parent_id || !ids.has(item.parent_id))
}

/** Deals stay visible even when they were created from a hypothesis card. */
export function dealRoots(items: BoardItem[]): BoardItem[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  return items.filter((item) => {
    if (!DEAL_KINDS.has(item.kind)) return false
    const parent = item.parent_id ? byId.get(item.parent_id) : undefined
    return !parent || !DEAL_KINDS.has(parent.kind)
  })
}

/** New child cards inherit the direction of the card they came from. */
export function resolveDirections(items: BoardItem[]): Map<string, BoardDirection> {
  const byId = new Map(items.map((item) => [item.id, item]))
  const resolved = new Map<string, BoardDirection>()
  const walk = (item: BoardItem, depth: number): BoardDirection => {
    const cached = resolved.get(item.id)
    if (cached !== undefined) return cached
    if (item.direction) {
      resolved.set(item.id, item.direction)
      return item.direction
    }
    const parent = item.parent_id ? byId.get(item.parent_id) : undefined
    const inherited = parent && depth < 8 ? walk(parent, depth + 1) : ''
    resolved.set(item.id, inherited)
    return inherited
  }
  for (const item of items) walk(item, 0)
  return resolved
}

export function subtreeIds(items: BoardItem[], id: string): Set<string> {
  const ids = new Set<string>([id])
  let changed = true
  while (changed) {
    changed = false
    for (const item of items) {
      if (item.parent_id && ids.has(item.parent_id) && !ids.has(item.id)) {
        ids.add(item.id)
        changed = true
      }
    }
  }
  return ids
}

export function pluralRu(count: number, one: string, few: string, many: string): string {
  const lastTwo = count % 100
  const last = count % 10
  if (last === 1 && lastTwo !== 11) return one
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few
  return many
}

export function startOfDay(date: Date): Date {
  const copy = new Date(date)
  copy.setHours(0, 0, 0, 0)
  return copy
}

export function startOfWeek(date: Date): Date {
  const copy = startOfDay(date)
  copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7))
  return copy
}

export function isoDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function todayISO(now = new Date()): string {
  return isoDay(now)
}

export function parseDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDay(value: string): string {
  const date = parseDay(value)
  if (!date) return ''
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(date)
}

export function formatShortDay(date: Date): string {
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit' }).format(date)
}

function isoWeekNumber(date: Date): number {
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  target.setDate(target.getDate() - ((target.getDay() + 6) % 7) + 3)
  const firstThursday = new Date(target.getFullYear(), 0, 4)
  firstThursday.setDate(firstThursday.getDate() - ((firstThursday.getDay() + 6) % 7) + 3)
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86_400_000))
}

function withinWeek(value: string, start: Date, end: Date): boolean {
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && date >= start && date < end
}

export type WeeklyReview = {
  weekNumber: number
  range: string
  tasksDone: number
  observations: number
  hypothesesChecked: number
  checkins: number
  hasData: boolean
  observation: string
  nextStep: string
}

export function buildWeeklyReview(items: BoardItem[], now = new Date()): WeeklyReview {
  const start = startOfWeek(now)
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  const endInclusive = new Date(end)
  endInclusive.setDate(endInclusive.getDate() - 1)

  const doneDeals = items.filter(
    (item) =>
      DEAL_KINDS.has(item.kind) &&
      item.status === 'done' &&
      withinWeek(item.updated_at, start, end),
  )
  const doneWithDue = doneDeals.filter((item) => item.due_on)
  const observations = items.filter(
    (item) => item.kind === 'thought' && withinWeek(item.created_at, start, end),
  )
  const checked = items.filter(
    (item) =>
      item.kind === 'hypothesis' &&
      item.outcome !== '' &&
      withinWeek(item.updated_at, start, end),
  )
  const confirmed = checked.filter((item) => item.outcome === 'confirmed')
  const partial = checked.filter((item) => item.outcome === 'partial')
  const rejected = checked.filter((item) => item.outcome === 'rejected')
  const habitCheckins = items
    .filter((item) => item.kind === 'habit')
    .reduce(
      (total, item) =>
        total +
        item.checkins.filter((day) => {
          const date = parseDay(day)
          return date !== null && date >= start && date < end
        }).length,
      0,
    )
  const cardCheckins = items.reduce(
    (total, item) =>
      total +
      item.checkin_log.filter((entry) => withinWeek(`${entry.date}T12:00:00`, start, end))
        .length,
    0,
  )
  const checkins = habitCheckins + cardCheckins

  const hasData =
    doneDeals.length + observations.length + checked.length + checkins > 0

  let observation = 'Пока мало записей: один честный шаг важнее пустой статистики.'
  if (confirmed.length) {
    observation = `Практика подтвердила ${pluralRu(
      confirmed.length,
      'гипотезу',
      'гипотезы',
      'гипотез',
    )}: «${confirmed[0].title}».`
  } else if (partial.length) {
    observation = `Гипотеза «${partial[0].title}» подтвердилась частично — есть что уточнить.`
  } else if (rejected.length) {
    observation = `Гипотеза «${rejected[0].title}» не подтвердилась. Это тоже результат: картина стала точнее.`
  } else if (doneDeals.length && doneWithDue.length) {
    observation = `Вы закрыли ${doneDeals.length} ${pluralRu(
      doneDeals.length,
      'дело',
      'дела',
      'дел',
    )}, и у ${doneWithDue.length} из них был конкретный срок.`
  } else if (doneDeals.length) {
    observation = `На этой неделе закрыто ${doneDeals.length} ${pluralRu(
      doneDeals.length,
      'дело',
      'дела',
      'дел',
    )}.`
  } else if (observations.length) {
    observation = `Неделя прошла в наблюдениях: ${observations.length} ${pluralRu(
      observations.length,
      'запись',
      'записи',
      'записей',
    )}.`
  } else if (cardCheckins) {
    observation = `Вы отметили ${cardCheckins} ${pluralRu(
      cardCheckins,
      'день',
      'дня',
      'дней',
    )} — из этих отметок и складывается картина.`
  } else if (checkins) {
    observation = `Привычка отмечена ${checkins} ${pluralRu(
      checkins,
      'день',
      'дня',
      'дней',
    )} — регулярность начинает накапливаться.`
  }

  const activeHypothesis = items.find(
    (item) => item.kind === 'hypothesis' && item.outcome === '' && item.status !== 'done',
  )
  const openDeal = items
    .filter((item) => DEAL_KINDS.has(item.kind) && item.status !== 'done' && item.due_on)
    .sort((left, right) => left.due_on.localeCompare(right.due_on))[0]

  let nextStep = 'Выберите одно направление и одну гипотезу на следующую неделю.'
  if (activeHypothesis) {
    nextStep = `Добавьте одно наблюдение в гипотезу «${activeHypothesis.title}».`
  } else if (openDeal) {
    nextStep = `Закройте «${openDeal.title}» до ${formatDay(openDeal.due_on)}.`
  } else if (!items.some((item) => item.kind === 'hypothesis')) {
    nextStep = 'Сформулируйте гипотезу из «Моей картины» — с ней начнётся практика.'
  }

  return {
    weekNumber: isoWeekNumber(now),
    range: `${formatShortDay(start)} — ${formatShortDay(endInclusive)}`,
    tasksDone: doneDeals.length,
    observations: observations.length,
    hypothesesChecked: checked.length,
    checkins,
    hasData,
    observation,
    nextStep,
  }
}

export function habitStreak(checkins: string[], now = new Date()): number {
  const days = new Set(checkins)
  const cursor = startOfDay(now)
  if (!days.has(isoDay(cursor))) cursor.setDate(cursor.getDate() - 1)
  let streak = 0
  while (days.has(isoDay(cursor))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export type DirectionStat = {
  id: DirectionId
  label: string
  items: number
  openDeals: number
  hypotheses: number
  activeHypotheses: number
  checkins: number
  lastActivity: string
}

export type SkillNode = {
  id: DirectionId
  label: string
  short: string
  entries: number
  hypotheses: number
  active: number
  confirmed: number
  partial: number
  checkins: number
  openDeals: number
  lastActivity: string
}

export type SkillMap = {
  nodes: SkillNode[]
  totals: { entries: number; confirmed: number; active: number }
}

/**
 * Навык здесь — не выдуманный уровень, а накопленные данные направления:
 * сколько записей, гипотез, подтверждений и отметок привычек реально есть.
 */
export function buildSkillMap(items: BoardItem[]): SkillMap {
  const directions = resolveDirections(items)
  const nodes: SkillNode[] = DIRECTIONS.map((direction) => {
    const scoped = items.filter((item) => directions.get(item.id) === direction.id)
    const hypotheses = scoped.filter((item) => item.kind === 'hypothesis')
    const last = scoped
      .map((item) => item.updated_at)
      .sort((left, right) => right.localeCompare(left))[0]
    return {
      id: direction.id,
      label: direction.label,
      short: direction.short,
      entries: scoped.length,
      hypotheses: hypotheses.length,
      active: hypotheses.filter((item) => item.outcome === '').length,
      confirmed: hypotheses.filter((item) => item.outcome === 'confirmed').length,
      partial: hypotheses.filter((item) => item.outcome === 'partial').length,
      checkins: scoped
        .filter((item) => item.kind === 'habit')
        .reduce((total, item) => total + item.checkins.length, 0),
      openDeals: scoped.filter(
        (item) => DEAL_KINDS.has(item.kind) && item.kind !== 'habit' && item.status !== 'done',
      ).length,
      lastActivity: last ?? '',
    }
  })

  return {
    nodes,
    totals: {
      entries: nodes.reduce((total, node) => total + node.entries, 0),
      confirmed: nodes.reduce((total, node) => total + node.confirmed, 0),
      active: nodes.reduce((total, node) => total + node.active, 0),
    },
  }
}

export type WeekBar = {
  start: Date
  label: string
  entries: number
  done: number
}

export type Horizon = {
  days: number
  label: string
  items: number
  done: number
  outcomes: number
  checkins: number
  ready: boolean
  daysLeft: number
  summary: string
}

export type Dynamics = {
  totals: {
    items: number
    hypotheses: number
    deals: number
    observations: number
    habits: number
    checkins: number
    horizonDays: number
    since: string
  }
  outcomes: Record<Exclude<BoardOutcome, ''>, number> & { pending: number }
  directions: DirectionStat[]
  unassigned: number
  weeks: WeekBar[]
  horizons: Horizon[]
  confirmed: BoardItem[]
  rejected: BoardItem[]
  practiceResults: BoardItem[]
  activeHabits: BoardItem[]
}

export function buildDynamics(items: BoardItem[], now = new Date()): Dynamics {
  const directions = resolveDirections(items)
  const created = items
    .map((item) => new Date(item.created_at).getTime())
    .filter((value) => !Number.isNaN(value))
  const since = created.length ? Math.min(...created) : now.getTime()
  const horizonDays = Math.max(0, Math.floor((now.getTime() - since) / 86_400_000))
  const weekStart = startOfWeek(now)
  const weekAgo = new Date(now)
  weekAgo.setDate(weekAgo.getDate() - 7)

  const outcomes: Dynamics['outcomes'] = {
    confirmed: 0,
    partial: 0,
    rejected: 0,
    unknown: 0,
    pending: 0,
  }
  for (const item of items) {
    if (item.kind !== 'hypothesis') continue
    if (item.outcome) outcomes[item.outcome] += 1
    else outcomes.pending += 1
  }

  const weekBars: WeekBar[] = []
  for (let index = 7; index >= 0; index -= 1) {
    const start = new Date(weekStart)
    start.setDate(start.getDate() - index * 7)
    const end = new Date(start)
    end.setDate(end.getDate() + 7)
    const createdHere = items.filter((item) => {
      const date = new Date(item.created_at)
      return date >= start && date < end
    }).length
    const checkinsHere = items
      .filter((item) => item.kind === 'habit')
      .reduce(
        (total, item) =>
          total +
          item.checkins.filter((day) => {
            const date = parseDay(day)
            return date !== null && date >= start && date < end
          }).length,
        0,
      )
    const doneHere = items.filter(
      (item) =>
        item.status === 'done' &&
        new Date(item.updated_at) >= start &&
        new Date(item.updated_at) < end,
    ).length
    weekBars.push({
      start,
      label: formatShortDay(start),
      entries: createdHere + checkinsHere,
      done: doneHere,
    })
  }

  const directionsStats: DirectionStat[] = DIRECTIONS.map((direction) => {
    const scoped = items.filter((item) => directions.get(item.id) === direction.id)
    const last = scoped
      .map((item) => item.updated_at)
      .sort((left, right) => right.localeCompare(left))[0]
    return {
      id: direction.id,
      label: direction.label,
      items: scoped.length,
      openDeals: scoped.filter(
        (item) =>
          DEAL_KINDS.has(item.kind) && item.kind !== 'habit' && item.status !== 'done',
      ).length,
      hypotheses: scoped.filter((item) => item.kind === 'hypothesis').length,
      activeHypotheses: scoped.filter(
        (item) => item.kind === 'hypothesis' && item.outcome === '',
      ).length,
      checkins: scoped
        .filter((item) => item.kind === 'habit')
        .reduce(
          (total, item) =>
            total +
            item.checkins.filter((day) => {
              const date = parseDay(day)
              return date !== null && date >= weekAgo
            }).length,
          0,
        ),
      lastActivity: last ?? '',
    }
  })

  const horizon = (days: number, label: string): Horizon => {
    const from = new Date(now)
    from.setDate(from.getDate() - days)
    const scoped = items.filter((item) => new Date(item.created_at) >= from)
    const done = items.filter(
      (item) => item.status === 'done' && new Date(item.updated_at) >= from,
    ).length
    const outcomes = items.filter(
      (item) =>
        item.kind === 'hypothesis' &&
        item.outcome !== '' &&
        new Date(item.updated_at) >= from,
    ).length
    const checkins = items
      .filter((item) => item.kind === 'habit')
      .reduce(
        (total, item) =>
          total +
          item.checkins.filter((day) => {
            const date = parseDay(day)
            return date !== null && date >= from
          }).length,
        0,
      )
    const ready = horizonDays >= days
    const parts = [`${scoped.length} ${pluralRu(scoped.length, 'запись', 'записи', 'записей')}`]
    if (done) parts.push(`закрыто ${done} ${pluralRu(done, 'дело', 'дела', 'дел')}`)
    if (outcomes) {
      parts.push(`${outcomes} ${pluralRu(outcomes, 'итог', 'итога', 'итогов')} по гипотезам`)
    }
    if (checkins) {
      parts.push(`${checkins} ${pluralRu(checkins, 'отметка', 'отметки', 'отметок')} привычек`)
    }
    return {
      days,
      label,
      items: scoped.length,
      done,
      outcomes,
      checkins,
      ready,
      daysLeft: Math.max(0, days - horizonDays),
      summary: parts.join(' · '),
    }
  }

  return {
    totals: {
      items: items.length,
      hypotheses: items.filter((item) => item.kind === 'hypothesis').length,
      deals: items.filter((item) => DEAL_KINDS.has(item.kind)).length,
      observations: items.filter((item) => item.kind === 'thought').length,
      habits: items.filter((item) => item.kind === 'habit').length,
      checkins: items
        .filter((item) => item.kind === 'habit')
        .reduce((total, item) => total + item.checkins.length, 0),
      horizonDays,
      since: created.length ? new Date(since).toISOString() : '',
    },
    outcomes,
    directions: directionsStats,
    unassigned: items.filter((item) => !directions.get(item.id)).length,
    weeks: weekBars,
    horizons: [
      horizon(30, '30 дней'),
      horizon(90, '90 дней'),
      horizon(180, '180 дней'),
      horizon(365, '365 дней'),
    ],
    confirmed: items.filter(
      (item) => item.kind === 'hypothesis' && item.outcome === 'confirmed',
    ),
    rejected: items.filter(
      (item) => item.kind === 'hypothesis' && item.outcome === 'rejected',
    ),
    practiceResults: items.filter(
      (item) =>
        (item.kind === 'result' || item.kind === 'experiment') &&
        item.evidence === 'practice',
    ),
    activeHabits: items.filter(
      (item) =>
        item.kind === 'habit' &&
        item.checkins.some((day) => {
          const date = parseDay(day)
          return date !== null && date >= weekAgo
        }),
    ),
  }
}

/* ---------- Связи карточек ---------- */

/**
 * Цепочка предков карточки, от корня к родителю: портрет/таро → гипотеза →
 * эксперимент → задача. Нужна, чтобы каждая карточка знала, откуда появилась.
 */
export function buildLineage(items: BoardItem[]): Map<string, BoardItem[]> {
  const byId = new Map(items.map((item) => [item.id, item]))
  const result = new Map<string, BoardItem[]>()
  for (const item of items) {
    const chain: BoardItem[] = []
    let cursor = item.parent_id ? byId.get(item.parent_id) : undefined
    let guard = 0
    while (cursor && guard < 12) {
      chain.unshift(cursor)
      cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined
      guard += 1
    }
    result.set(item.id, chain)
  }
  return result
}

function daysSince(value: string, now: Date): number {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 0
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / 86_400_000))
}

/* ---------- Карта закономерностей ---------- */

export type PatternTone = 'positive' | 'attention' | 'neutral'

export type Pattern = {
  id: string
  title: string
  note: string
  tone: PatternTone
}

const WEEKDAY_DATIVE = [
  'понедельникам',
  'вторникам',
  'средам',
  'четвергам',
  'пятницам',
  'субботам',
  'воскресеньям',
]

/**
 * Только наблюдаемые закономерности из записей пользователя. Каждая содержит
 * точные числа; если данных мало, закономерность не выдумывается.
 */
export function buildPatterns(items: BoardItem[], now = new Date()): Pattern[] {
  const patterns: Pattern[] = []
  const directions = resolveDirections(items)

  const tasks = items.filter((item) => item.kind === 'task' || item.kind === 'plan')
  const withDue = tasks.filter((item) => item.due_on)
  const withoutDue = tasks.filter((item) => !item.due_on)
  if (withDue.length >= 2 && withoutDue.length >= 2) {
    const doneWithDue = withDue.filter((item) => item.status === 'done').length
    const doneWithoutDue = withoutDue.filter((item) => item.status === 'done').length
    const difference =
      doneWithDue / withDue.length - doneWithoutDue / withoutDue.length
    patterns.push({
      id: 'due',
      tone: difference > 0.15 ? 'positive' : difference < -0.15 ? 'neutral' : 'neutral',
      title:
        difference > 0.15
          ? 'Со сроком закрывается чаще'
          : difference < -0.15
            ? 'Срок пока не помогает'
            : 'Срок и без срока идут ровно',
      note: `Со сроком закрыто ${doneWithDue} из ${withDue.length}, без срока — ${doneWithoutDue} из ${withoutDue.length}.`,
    })
  }

  const habits = items.filter((item) => item.kind === 'habit')
  const weekday = Array.from({ length: 7 }, () => 0)
  for (const habit of habits) {
    for (const day of habit.checkins) {
      const date = parseDay(day)
      if (date) weekday[(date.getDay() + 6) % 7] += 1
    }
  }
  const checkinTotal = weekday.reduce((total, count) => total + count, 0)
  const bestDay = Math.max(...weekday)
  if (checkinTotal >= 7 && bestDay >= 3) {
    const index = weekday.indexOf(bestDay)
    patterns.push({
      id: 'weekday',
      tone: 'neutral',
      title: `Чаще отмечаете по ${WEEKDAY_DATIVE[index]}`,
      note: `${bestDay} из ${checkinTotal} отметок привычек приходятся на этот день.`,
    })
  }

  const confirmedHypotheses = items.filter(
    (item) => item.kind === 'hypothesis' && item.outcome === 'confirmed',
  )
  if (confirmedHypotheses.length >= 2) {
    const byDirection = new Map<string, number>()
    for (const item of confirmedHypotheses) {
      const direction = directions.get(item.id)
      if (!direction) continue
      byDirection.set(direction, (byDirection.get(direction) ?? 0) + 1)
    }
    const top = [...byDirection.entries()].sort((left, right) => right[1] - left[1])[0]
    if (top && top[1] >= 2) {
      patterns.push({
        id: 'direction',
        tone: 'positive',
        title: `Подтверждается в направлении «${directionLabel(top[0] as BoardDirection)}»`,
        note: `${top[1]} ${pluralRu(top[1], 'гипотеза', 'гипотезы', 'гипотез')} проверены практикой именно здесь.`,
      })
    }
  }

  const streaks = habits
    .map((habit) => ({ habit, streak: habitStreak(habit.checkins, now) }))
    .filter((entry) => entry.streak >= 3)
    .sort((left, right) => right.streak - left.streak)
  if (streaks[0]) {
    patterns.push({
      id: 'streak',
      tone: 'positive',
      title: 'Привычка держится',
      note: `«${streaks[0].habit.title}» — ${streaks[0].streak} ${pluralRu(streaks[0].streak, 'день', 'дня', 'дней')} подряд.`,
    })
  }

  const stale = items
    .filter(
      (item) =>
        item.kind === 'hypothesis' &&
        item.outcome === '' &&
        daysSince(item.updated_at, now) >= 10,
    )
    .sort((left, right) => daysSince(right.updated_at, now) - daysSince(left.updated_at, now))[0]
  if (stale) {
    const days = daysSince(stale.updated_at, now)
    patterns.push({
      id: 'stale',
      tone: 'attention',
      title: 'Гипотеза ждёт итога',
      note: `«${stale.title}» без движения ${days} ${pluralRu(days, 'день', 'дня', 'дней')}. Достаточно одного наблюдения, чтобы вернуться.`,
    })
  }

  return patterns.slice(0, 4)
}

/* ---------- Следующий шаг ---------- */

export type NextStepAction =
  | { type: 'composer'; kind: BoardKind }
  | { type: 'child'; parentId: string; kind: BoardKind }
  | { type: 'outcome'; id: string }
  | { type: 'view'; view: 'deals' | 'hypotheses' | 'directions' }

export type NextStep = {
  id: string
  title: string
  note: string
  cta: string
  action: NextStepAction
}

export function buildNextStep(items: BoardItem[], now = new Date()): NextStep {
  const openDeals = items
    .filter((item) => DEAL_KINDS.has(item.kind) && item.status !== 'done')
    .sort((left, right) => (left.due_on || '9999').localeCompare(right.due_on || '9999'))

  if (!items.length) {
    return {
      id: 'start',
      title: 'Начните с одного наблюдения',
      note: 'Выделите фразу в портрете или раскладе и сохраните её сюда — так появится первая карточка.',
      cta: 'Записать наблюдение',
      action: { type: 'composer', kind: 'thought' },
    }
  }

  const childCount = new Map<string, number>()
  for (const item of items) {
    if (!item.parent_id) continue
    childCount.set(item.parent_id, (childCount.get(item.parent_id) ?? 0) + 1)
  }

  const bareHypothesis = items.find(
    (item) =>
      item.kind === 'hypothesis' &&
      item.outcome === '' &&
      item.status !== 'done' &&
      !childCount.get(item.id),
  )
  if (bareHypothesis) {
    return {
      id: 'experiment',
      title: 'Добавьте первый шаг к гипотезе',
      note: `У гипотезы «${bareHypothesis.title}» ещё нет проверки. Эксперимент или наблюдение превратят её в практику.`,
      cta: 'Добавить эксперимент',
      action: { type: 'child', parentId: bareHypothesis.id, kind: 'experiment' },
    }
  }

  const pendingOutcome = items
    .filter(
      (item) =>
        item.kind === 'hypothesis' && item.outcome === '' && item.status !== 'done',
    )
    .sort((left, right) => left.updated_at.localeCompare(right.updated_at))[0]
  if (pendingOutcome && daysSince(pendingOutcome.updated_at, now) >= 7) {
    const days = daysSince(pendingOutcome.updated_at, now)
    return {
      id: 'outcome',
      title: 'Отметьте итог гипотезы',
      note: `«${pendingOutcome.title}» в работе ${days} ${pluralRu(days, 'день', 'дня', 'дней')}. Честный итог важнее ещё одной записи.`,
      cta: 'Открыть гипотезу',
      action: { type: 'outcome', id: pendingOutcome.id },
    }
  }

  const noDue = openDeals.filter((item) => !item.due_on)
  if (noDue.length >= 2) {
    return {
      id: 'due',
      title: 'Дайте делам срок',
      note: `${noDue.length} ${pluralRu(noDue.length, 'дело', 'дела', 'дел')} без даты. Даже примерный срок помогает доводить до конца.`,
      cta: 'Открыть дела',
      action: { type: 'view', view: 'deals' },
    }
  }

  const thoughtWithoutHypothesis = items.find(
    (item) => item.kind === 'thought' && !childCount.get(item.id),
  )
  if (thoughtWithoutHypothesis) {
    return {
      id: 'hypothesis',
      title: 'Превратите наблюдение в гипотезу',
      note: `«${thoughtWithoutHypothesis.title}» можно проверить. Гипотеза свяжет Explore с реальной жизнью.`,
      cta: 'Создать гипотезу',
      action: {
        type: 'child',
        parentId: thoughtWithoutHypothesis.id,
        kind: 'hypothesis',
      },
    }
  }

  if (openDeals[0]) {
    return {
      id: 'deal',
      title: 'Сделайте шаг привычкой',
      note: `«${openDeals[0].title}» может повторяться. Привычка с отметками покажет, закрепляется ли изменение.`,
      cta: 'Добавить привычку',
      action: { type: 'child', parentId: openDeals[0].id, kind: 'habit' },
    }
  }

  return {
    id: 'continue',
    title: 'Продолжите работу',
    note: 'Все открытые дела закрыты. Сформулируйте новую гипотезу из того, что заметили на этой неделе.',
    cta: 'Создать гипотезу',
    action: { type: 'composer', kind: 'hypothesis' },
  }
}
