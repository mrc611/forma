import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { ArrowUpRight, Check, Plus, ScrollText, Trash2, X } from 'lucide-react'
import { createBoardItem, deleteBoardItem, listBoardItems, updateBoardItem } from './api'
import { haptic } from './pwa'
import {
  buildChildIndex,
  buildDynamics,
  buildLineage,
  buildNextStep,
  buildPatterns,
  buildSkillMap,
  buildWeeklyReview,
  DEAL_KINDS,
  dealRoots,
  DIRECTIONS,
  directionLabel,
  EVIDENCE,
  evidenceLabel,
  formatDay,
  habitStreak,
  isoDay,
  KIND_GLYPHS,
  KIND_LABELS,
  KINDS,
  normalizeItem,
  normalizeItems,
  OUTCOMES,
  outcomeLabel,
  PICTURE_KINDS,
  type SkillNode,
  pluralRu,
  resolveDirections,
  rootItems,
  todayISO,
} from './board-model'
import type { NextStep } from './board-model'
import type {
  BoardDirection,
  BoardEvidence,
  BoardItem,
  BoardItemInput,
  BoardItemPatch,
  BoardKind,
  BoardSelectionMeta,
} from './types'

const VIEWS = [
  { id: 'picture', label: 'Моя картина' },
  { id: 'directions', label: 'Направления' },
  { id: 'hypotheses', label: 'Гипотезы' },
  { id: 'deals', label: 'Дела' },
  { id: 'dynamics', label: 'Моя динамика' },
] as const

type ViewId = (typeof VIEWS)[number]['id']

const LOOP = [
  { step: '01', label: 'Explore', note: 'исходная модель' },
  { step: '02', label: 'Board', note: 'наблюдения и гипотезы' },
  { step: '03', label: 'Action', note: 'эксперименты в жизни' },
  { step: '04', label: 'Connections', note: 'обратная связь' },
  { step: '05', label: 'Growth', note: 'обновлённая картина' },
]

const DEFAULT_TITLES: Record<BoardKind, string> = {
  thought: 'Новое наблюдение',
  task: 'Новое дело',
  plan: 'Новый план',
  experiment: 'Новый эксперимент',
  list: 'Новый список',
  result: 'Новый итог',
  counter: 'Новый отсчёт',
  hypothesis: 'Новая гипотеза',
  habit: 'Новая привычка',
}

type Draft = {
  kind: BoardKind
  title: string
  note: string
  direction: BoardDirection
  evidence: BoardEvidence
  due_on: string
}

function draftFor(
  kind: BoardKind,
  parent: BoardItem | null,
  overrides: Partial<Draft> = {},
): Draft {
  return {
    kind,
    title: DEFAULT_TITLES[kind],
    note: '',
    direction: parent?.direction ?? '',
    evidence:
      kind === 'hypothesis' ? 'explore' : parent?.evidence ?? 'experience',
    due_on: '',
    ...overrides,
  }
}

function ItemForm({
  initial,
  lockKind,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: Draft
  lockKind?: boolean
  submitLabel: string
  busy?: boolean
  onSubmit: (draft: Draft) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<Draft>(initial)
  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }))
  const kind = KINDS.find((item) => item.id === draft.kind)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!draft.title.trim()) return
    onSubmit({ ...draft, title: draft.title.trim() })
  }

  return (
    <form className="bw-form" onSubmit={submit}>
      <div className="bw-form-row">
        {lockKind ? (
          <span className="bw-form-kind">
            <span aria-hidden="true">{KIND_GLYPHS[draft.kind]}</span> {KIND_LABELS[draft.kind]}
          </span>
        ) : (
          <label className="bw-field">
            <span>Тип записи</span>
            <select
              value={draft.kind}
              onChange={(event) => update({ kind: event.target.value as BoardKind })}
            >
              {KINDS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="bw-field">
          <span>Направление</span>
          <select
            value={draft.direction}
            onChange={(event) => update({ direction: event.target.value as BoardDirection })}
          >
            <option value="">Не задано</option>
            {DIRECTIONS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="bw-field">
          <span>Источник</span>
          <select
            value={draft.evidence}
            onChange={(event) => update({ evidence: event.target.value as BoardEvidence })}
          >
            {EVIDENCE.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="bw-field">
        <span>Название</span>
        <input
          value={draft.title}
          maxLength={160}
          autoFocus
          onChange={(event) => update({ title: event.target.value })}
        />
      </label>
      <label className="bw-field">
        <span>Заметка</span>
        <textarea
          value={draft.note}
          rows={3}
          maxLength={2000}
          placeholder={kind?.hint}
          onChange={(event) => update({ note: event.target.value })}
        />
      </label>
      {(draft.kind === 'task' || draft.kind === 'plan' || draft.kind === 'habit') && (
        <label className="bw-field bw-field--narrow">
          <span>Срок</span>
          <input
            type="date"
            value={draft.due_on}
            onChange={(event) => update({ due_on: event.target.value })}
          />
        </label>
      )}
      <div className="bw-form-actions">
        <button className="bw-btn is-primary" type="submit" disabled={busy || !draft.title.trim()}>
          {submitLabel}
        </button>
        <button className="bw-btn" type="button" onClick={onCancel}>
          Отмена
        </button>
      </div>
    </form>
  )
}

function HabitStrip({
  item,
  onPatch,
}: {
  item: BoardItem
  onPatch: (id: string, patch: BoardItemPatch) => void
}) {
  const today = todayISO()
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date()
    date.setDate(date.getDate() - (6 - index))
    return date
  })
  const checked = new Set(item.checkins)
  const streak = habitStreak(item.checkins)

  const toggle = (day: string) => {
    const next = checked.has(day)
      ? item.checkins.filter((entry) => entry !== day)
      : [...item.checkins, day]
    haptic(next.length > item.checkins.length ? 'success' : 'light')
    onPatch(item.id, { checkins: next })
  }

  return (
    <div className="bw-habit">
      <div className="bw-habit-days" role="group" aria-label="Отметки привычки за неделю">
        {days.map((date) => {
          const day = isoDay(date)
          const label = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(date)
          const on = checked.has(day)
          return (
            <button
              key={day}
              type="button"
              className={`bw-habit-day ${on ? 'is-on' : ''}`}
              aria-pressed={on}
              aria-label={`${on ? 'Снять' : 'Поставить'} отметку за ${day}`}
              onClick={() => toggle(day)}
            >
              {label.slice(0, 1).toUpperCase()}
            </button>
          )
        })}
      </div>
      <span className="bw-habit-meta">
        {checked.has(today) ? 'Сегодня отмечено' : 'Сегодня не отмечено'}
        {streak > 0 && ` · ${streak} ${pluralRu(streak, 'день', 'дня', 'дней')} подряд`}
      </span>
    </div>
  )
}

function SkillPips({ filled }: { filled: number }) {
  const total = 5
  const count = Math.min(filled, total)
  return (
    <span className="bw-pips" aria-hidden="true">
      {Array.from({ length: total }, (_, index) => (
        <span key={index} className={index < count ? 'bw-pip is-on' : 'bw-pip'} />
      ))}
    </span>
  )
}

function skillCaption(node: SkillNode) {
  if (!node.entries) return 'пока пусто'
  const checked = node.confirmed + node.partial
  if (checked) return `проверено ${checked}`
  if (node.active) return `${node.active} в проверке`
  return 'пока без гипотез'
}

/**
 * Карта навыков: семь направлений как узлы вокруг вашей системы.
 * Размер узла и линии к центру считаются только из реальных записей,
 * подписей вроде «уровень 7» и процентов здесь нет.
 */
function SkillMap({
  nodes,
  onOpen,
}: {
  nodes: SkillNode[]
  onOpen: (id: BoardDirection) => void
}) {
  const width = 660
  const height = 520
  const cx = width / 2
  const cy = height / 2
  const rx = 230
  const ry = 176
  const max = Math.max(1, ...nodes.map((node) => node.entries))
  const total = nodes.reduce((sum, node) => sum + node.entries, 0)
  const checked = nodes.reduce((sum, node) => sum + node.confirmed + node.partial, 0)

  const placed = nodes.map((node, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / nodes.length
    const ratio = node.entries / max
    const radius = 40 + Math.round(ratio * 10)
    return {
      node,
      ratio,
      radius,
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    }
  })

  const open = (node: SkillNode) => onOpen(node.id)

  return (
    <section className="bw-skills" aria-labelledby="bw-skills-title">
      <header className="bw-skills-head">
        <div>
          <p className="bw-eyebrow">Карта навыков</p>
          <h3 id="bw-skills-title">Семь направлений · одна система</h3>
        </div>
        <p className="bw-skills-note">
          Размер узла — сколько у вас реальных записей в направлении. Оранжевая обводка —
          гипотезы, проверенные практикой, пунктир — там пока пусто. Это ваши данные, а не
          оценка.
        </p>
      </header>

      <div className="bw-skills-chart">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label="Карта навыков по семи направлениям"
        >
          <ellipse
            className="bw-skill-orbit"
            cx={cx}
            cy={cy}
            rx={rx}
            ry={ry}
          />
          {placed.map(({ node, ratio, x, y }) => (
            <line
              key={`edge-${node.id}`}
              className="bw-skill-edge"
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              strokeWidth={0.8 + ratio * 2.2}
              opacity={0.1 + ratio * 0.4}
            />
          ))}

          <g className="bw-skill-hub">
            <circle className="bw-skill-hub-ring" cx={cx} cy={cy} r={62} />
            <circle className="bw-skill-hub-disc" cx={cx} cy={cy} r={50} />
            <text className="bw-skill-hub-value" x={cx} y={cy - 2}>
              {total}
            </text>
            <text className="bw-skill-hub-label" x={cx} y={cy + 16}>
              записей
            </text>
          </g>

          {placed.map(({ node, radius, x, y }) => {
            const state = !node.entries
              ? 'is-empty'
              : node.confirmed + node.partial > 0
                ? 'is-confirmed'
                : 'is-open'
            return (
              <g
                key={node.id}
                className={`bw-skill-node ${state}`}
                role="button"
                tabIndex={0}
                aria-label={`${node.label}: ${node.entries} записей, проверено практикой ${node.confirmed + node.partial}`}
                onClick={() => open(node)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    open(node)
                  }
                }}
              >
                <circle className="bw-skill-disc" cx={x} cy={y} r={radius} />
                <text className="bw-skill-name" x={x} y={y - 2}>
                  {node.short}
                </text>
                <text className="bw-skill-count" x={x} y={y + 14}>
                  {node.entries} {pluralRu(node.entries, 'запись', 'записи', 'записей')}
                </text>
                <text className="bw-skill-foot" x={x} y={y + radius + 17}>
                  {skillCaption(node)}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      <ul className="bw-skills-list">
        {nodes.map((node) => (
          <li key={node.id}>
            <button type="button" onClick={() => open(node)}>
              <span className="bw-skills-list-head">
                <strong>{node.label}</strong>
                <span>{node.entries}</span>
              </span>
              <span className="bw-skills-list-meta">
                <SkillPips filled={node.confirmed + node.partial} />
                <span>{skillCaption(node)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <p className="bw-skills-summary">
        {total
          ? `${total} ${pluralRu(total, 'запись', 'записи', 'записей')} в семи направлениях, ${checked} ${pluralRu(checked, 'гипотеза', 'гипотезы', 'гипотез')} проверено практикой.`
          : 'Навыки растут из записей: начните с одного наблюдения или гипотезы — узлы оживут сами.'}
      </p>
    </section>
  )
}

function descendantsOf(
  id: string,
  childIndex: Map<string, BoardItem[]>,
  acc: BoardItem[] = [],
): BoardItem[] {
  for (const child of childIndex.get(id) ?? []) {
    acc.push(child)
    descendantsOf(child.id, childIndex, acc)
  }
  return acc
}

type NodeProps = {
  item: BoardItem
  depth: number
  childIndex: Map<string, BoardItem[]>
  editingId: string | null
  directionMap: Map<string, BoardDirection>
  lineage: Map<string, BoardItem[]>
  focusId: string | null
  onEdit: (id: string | null) => void
  onPatch: (id: string, patch: BoardItemPatch) => void
  onDelete: (id: string) => void
  onCreateChild: (parent: BoardItem, kind: BoardKind) => void
  onJump: (id: string) => void
  onOpenPortrait?: () => void
  portraitLabel?: string
}

function NodeCard({
  item,
  depth,
  childIndex,
  editingId,
  directionMap,
  lineage,
  focusId,
  onEdit,
  onPatch,
  onDelete,
  onCreateChild,
  onJump,
  onOpenPortrait,
  portraitLabel,
}: NodeProps) {
  const children = childIndex.get(item.id) ?? []
  const experiment = children.find((child) => child.kind === 'experiment')
  const observations = children.filter((child) => child.kind !== 'experiment')
  const ancestors = lineage.get(item.id) ?? []
  const descendants = item.kind === 'hypothesis' ? descendantsOf(item.id, childIndex) : []
  const chainDeals = descendants.filter(
    (entry) => entry.kind === 'task' || entry.kind === 'plan',
  )
  const chainHabits = descendants.filter((entry) => entry.kind === 'habit')
  const editing = editingId === item.id
  const direction = directionMap.get(item.id) ?? item.direction
  const isDone = item.status === 'done'
  const linkedToPortrait = item.source === 'portrait' || item.source === 'ai'

  const nested = (entry: BoardItem) => (
    <NodeCard
      key={entry.id}
      item={entry}
      depth={depth + 1}
      childIndex={childIndex}
      editingId={editingId}
      directionMap={directionMap}
      lineage={lineage}
      focusId={focusId}
      onEdit={onEdit}
      onPatch={onPatch}
      onDelete={onDelete}
      onCreateChild={onCreateChild}
      onJump={onJump}
      onOpenPortrait={onOpenPortrait}
      portraitLabel={portraitLabel}
    />
  )

  return (
    <article
      className={`bw-item ${editing ? 'is-editing' : ''} ${isDone ? 'is-done' : ''} ${item.id === focusId ? 'is-target' : ''}`}
      data-kind={item.kind}
      data-depth={Math.min(depth, 3)}
      data-item-id={item.id}
    >
      <header className="bw-item-head">
        <span className="bw-kind">
          <span className="bw-glyph" aria-hidden="true">
            {KIND_GLYPHS[item.kind]}
          </span>
          {KIND_LABELS[item.kind]}
        </span>
        <div className="bw-item-chips">
          {direction && (
            <span className="bw-chip bw-chip--direction">{directionLabel(direction)}</span>
          )}
          <span className="bw-chip bw-chip--evidence" data-evidence={item.evidence}>
            {evidenceLabel(item.evidence)}
          </span>
          {item.due_on && <span className="bw-chip">до {formatDay(item.due_on)}</span>}
          {item.outcome && (
            <span className="bw-chip bw-chip--outcome" data-outcome={item.outcome}>
              {outcomeLabel(item.outcome)}
            </span>
          )}
        </div>
        <button
          type="button"
          className="bw-check"
          data-checked={isDone}
          aria-pressed={isDone}
          aria-label={isDone ? 'Вернуть в работу' : 'Отметить выполненным'}
          onClick={() => {
            haptic(isDone ? 'light' : 'success')
            onPatch(item.id, { status: isDone ? 'new' : 'done' })
          }}
        >
          {isDone && <Check size={12} aria-hidden="true" />}
        </button>
      </header>

      {ancestors.length > 0 && (
        <nav className="bw-lineage" aria-label="Откуда появилась карточка">
          {ancestors.map((ancestor) => (
            <span className="bw-lineage-item" key={ancestor.id}>
              <button
                type="button"
                onClick={() => onJump(ancestor.id)}
                title={ancestor.title}
              >
                <span aria-hidden="true">{KIND_GLYPHS[ancestor.kind]}</span>
                {ancestor.title.length > 26
                  ? `${ancestor.title.slice(0, 26)}…`
                  : ancestor.title}
              </button>
              <span className="bw-lineage-sep" aria-hidden="true">
                ›
              </span>
            </span>
          ))}
          <span className="bw-lineage-here">{KIND_LABELS[item.kind]}</span>
        </nav>
      )}

      {editing ? (
        <ItemForm
          initial={{
            kind: item.kind,
            title: item.title,
            note: item.note,
            direction,
            evidence: item.evidence,
            due_on: item.due_on,
          }}
          lockKind
          submitLabel="Сохранить"
          onSubmit={(draft) => {
            onPatch(item.id, draft)
            onEdit(null)
          }}
          onCancel={() => onEdit(null)}
        />
      ) : (
        <>
          <h4 className="bw-title">{item.title}</h4>
          {item.note && <p className="bw-note">{item.note}</p>}
        </>
      )}

      {item.kind === 'habit' && <HabitStrip item={item} onPatch={onPatch} />}

      {item.kind === 'counter' && (
        <p className="bw-counter">
          Идёт с {formatDay(item.counter_started_at || item.created_at)}
        </p>
      )}

      {item.quote && (
        <div className="bw-quote">
          <p>“{item.quote}”</p>
          <div className="bw-quote-meta">
            {item.source_section && <small>{item.source_section}</small>}
            {linkedToPortrait && onOpenPortrait && (
              <button type="button" className="bw-link" onClick={onOpenPortrait}>
                <ScrollText size={12} aria-hidden="true" />
                {portraitLabel ? `Портрет: ${portraitLabel}` : 'К портрету'}
                <ArrowUpRight size={12} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {item.kind === 'hypothesis' && (
        <section className="bw-hypothesis" aria-label={`Гипотеза ${item.title}`}>
          <ol className="bw-chain" aria-label="Путь гипотезы">
            <li className="is-on">
              <span aria-hidden="true">1</span>Гипотеза
            </li>
            <li className={experiment ? 'is-on' : ''}>
              <span aria-hidden="true">2</span>Эксперимент
            </li>
            <li className={chainDeals.length ? 'is-on' : ''}>
              <span aria-hidden="true">3</span>Дела
              {chainDeals.length > 0 && <em>{chainDeals.length}</em>}
            </li>
            <li className={chainHabits.length ? 'is-on' : ''}>
              <span aria-hidden="true">4</span>Привычка
              {chainHabits.length > 0 && <em>{chainHabits.length}</em>}
            </li>
            <li className={item.outcome ? 'is-on is-final' : 'is-final'}>
              <span aria-hidden="true">5</span>
              {item.outcome ? outcomeLabel(item.outcome) : 'Итог'}
            </li>
          </ol>

          <div className="bw-hyp-block">
            <h5>Эксперимент</h5>
            {experiment ? (
              nested(experiment)
            ) : (
              <button
                type="button"
                className="bw-add-child"
                onClick={() => onCreateChild(item, 'experiment')}
              >
                <Plus size={13} aria-hidden="true" /> Предложить эксперимент
              </button>
            )}
          </div>

          <div className="bw-hyp-block">
            <h5>Наблюдения</h5>
            {observations.length === 0 && (
              <p className="bw-muted">Пока нет наблюдений — отметьте первый шаг.</p>
            )}
            {observations.map((child) => nested(child))}
            <div className="bw-hyp-add">
              <button type="button" onClick={() => onCreateChild(item, 'thought')}>
                <Plus size={13} aria-hidden="true" /> Наблюдение
              </button>
              <button type="button" onClick={() => onCreateChild(item, 'task')}>
                <Plus size={13} aria-hidden="true" /> Задача
              </button>
              <button type="button" onClick={() => onCreateChild(item, 'habit')}>
                <Plus size={13} aria-hidden="true" /> Привычка
              </button>
            </div>
          </div>

          <div className="bw-hyp-block">
            <h5>Итог недели</h5>
            <div className="bw-outcome" role="group" aria-label="Итог недели">
              {OUTCOMES.map((outcome) => (
                <button
                  key={outcome.id}
                  type="button"
                  data-outcome={outcome.id}
                  className={item.outcome === outcome.id ? 'is-active' : ''}
                  aria-pressed={item.outcome === outcome.id}
                  onClick={() => {
                    haptic(item.outcome === outcome.id ? 'light' : 'medium')
                    onPatch(item.id, {
                      outcome: item.outcome === outcome.id ? '' : outcome.id,
                    })
                  }}
                >
                  {outcome.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {item.kind === 'experiment' && (
        <div className="bw-chain-actions" aria-label="Продолжить путь эксперимента">
          <button type="button" onClick={() => onCreateChild(item, 'task')}>
            <Plus size={13} aria-hidden="true" /> Задача
          </button>
          <button type="button" onClick={() => onCreateChild(item, 'habit')}>
            <Plus size={13} aria-hidden="true" /> Привычка
          </button>
        </div>
      )}

      {item.kind !== 'hypothesis' && children.length > 0 && (
        <div className="bw-children">{children.map((child) => nested(child))}</div>
      )}

      <footer className="bw-item-actions">
        <button type="button" className="bw-action" onClick={() => onEdit(editing ? null : item.id)}>
          Изменить
        </button>
        {DEAL_KINDS.has(item.kind) && item.kind !== 'habit' && (
          <button
            type="button"
            className="bw-action"
            onClick={() => onCreateChild(item, 'habit')}
          >
            В привычку
          </button>
        )}
        {(item.kind === 'thought' || item.kind === 'result') && (
          <button
            type="button"
            className="bw-action"
            onClick={() => onCreateChild(item, 'hypothesis')}
          >
            В гипотезу
          </button>
        )}
        <button
          type="button"
          className="bw-action is-danger"
          aria-label={`Удалить «${item.title}»`}
          onClick={() => onDelete(item.id)}
        >
          <Trash2 size={12} aria-hidden="true" /> Удалить
        </button>
      </footer>
    </article>
  )
}

export interface BoardScreenHandle {
  saveFromSelection(text: string, meta: BoardSelectionMeta, kind?: BoardKind): Promise<void>
}

export const BoardScreen = forwardRef<
  BoardScreenHandle,
  {
    active: boolean
    notice?: string
    onSaved?: () => void
    portraitLabel?: string
    onOpenPortrait?: () => void
  }
>(function BoardScreen({ active, notice = '', onSaved, portraitLabel, onOpenPortrait }, ref) {
  const [items, setItems] = useState<BoardItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState<ViewId>('picture')
  const [directionFilter, setDirectionFilter] = useState<BoardDirection>('')
  const [activeDirection, setActiveDirection] = useState<BoardDirection>('')
  const [dealFilter, setDealFilter] = useState<'all' | 'open' | 'done'>('open')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [composer, setComposer] = useState<{ draft: Draft; parent: BoardItem | null } | null>(null)
  const [composerBusy, setComposerBusy] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const itemsRef = useRef<BoardItem[]>([])
  const composerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    itemsRef.current = items
  }, [items])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setItems(normalizeItems(await listBoardItems()))
      setLoaded(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить Board.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (active && !loaded && !loading) void load()
  }, [active, loaded, loading, load])

  useEffect(() => {
    if (!composer) return
    composerRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [composer])

  const childIndex = useMemo(() => buildChildIndex(items), [items])
  const directionMap = useMemo(() => resolveDirections(items), [items])
  const roots = useMemo(() => rootItems(items), [items])
  const dynamics = useMemo(() => buildDynamics(items), [items])
  const review = useMemo(() => buildWeeklyReview(items), [items])
  const skillMap = useMemo(() => buildSkillMap(items), [items])
  const lineage = useMemo(() => buildLineage(items), [items])
  const patterns = useMemo(() => buildPatterns(items), [items])
  const nextStep = useMemo(() => buildNextStep(items), [items])

  const patchMany = useCallback(
    (updates: Array<{ id: string; patch: BoardItemPatch }>) => {
      const previous = itemsRef.current
      setItems((current) =>
        current.map((item) => {
          const update = updates.find((entry) => entry.id === item.id)
          return update ? { ...item, ...update.patch } : item
        }),
      )
      const touchedAt = new Date().toISOString()
      setItems((current) =>
        current.map((item) =>
          updates.some((entry) => entry.id === item.id)
            ? { ...item, updated_at: touchedAt }
            : item,
        ),
      )
      void Promise.all(updates.map((entry) => updateBoardItem(entry.id, entry.patch))).catch(
        (cause: unknown) => {
          setItems(previous)
          setError(cause instanceof Error ? cause.message : 'Не удалось сохранить карточку.')
        },
      )
    },
    [],
  )

  const patchItem = useCallback(
    (id: string, patch: BoardItemPatch) => patchMany([{ id, patch }]),
    [patchMany],
  )

  const create = useCallback(
    async (input: BoardItemInput): Promise<BoardItem | null> => {
      try {
        const created = await createBoardItem(input)
        setItems((current) => [...current, normalizeItem(created)])
        setError('')
        return created
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось создать карточку.')
        return null
      }
    },
    [],
  )

  const openComposer = (
    kind: BoardKind,
    parent: BoardItem | null = null,
    direction: BoardDirection = '',
  ) => {
    setEditingId(null)
    setComposer({
      draft: draftFor(kind, parent, direction ? { direction } : {}),
      parent,
    })
    setMenuOpen(false)
  }

  const submitComposer = async (draft: Draft) => {
    setComposerBusy(true)
    const parent = composer?.parent ?? null
    const input: BoardItemInput = {
      kind: draft.kind,
      title: draft.title.slice(0, 160),
      note: draft.note,
      status: 'new',
      source: parent && parent.source !== 'manual' ? parent.source : 'manual',
      source_section: parent?.source_section ?? '',
      quote: '',
      position: { x: 0, y: 0 },
      parent_id: parent?.id ?? null,
      counter_started_at: draft.kind === 'counter' ? new Date().toISOString() : '',
      direction: draft.direction,
      evidence: draft.evidence,
      outcome: '',
      due_on: draft.due_on,
      checkins: [],
    }
    const created = await create(input)
    setComposerBusy(false)
    if (created) setComposer(null)
  }

  const createChild = (parent: BoardItem, kind: BoardKind) => {
    const draft = draftFor(kind, parent, {
      title:
        kind === 'experiment'
          ? `Проверить: ${parent.title.slice(0, 40)}`
          : kind === 'task'
            ? `Шаг к «${parent.title.slice(0, 32)}»`
            : kind === 'habit'
              ? `Практика: ${parent.title.slice(0, 40)}`
              : kind === 'hypothesis'
                ? `Гипотеза из «${parent.title.slice(0, 36)}»`
                : 'Наблюдение',
      evidence: kind === 'thought' ? 'experience' : kind === 'hypothesis' ? 'explore' : 'practice',
    })
    void create({
      kind: draft.kind,
      title: draft.title.slice(0, 160),
      note: '',
      status: 'new',
      source: parent.source,
      source_section: parent.source_section,
      quote: '',
      position: { x: 0, y: 0 },
      parent_id: parent.id,
      counter_started_at: '',
      direction: draft.direction,
      evidence: draft.evidence,
      outcome: '',
      due_on: '',
      checkins: [],
    })
  }

  const jumpToItem = useCallback(
    (id: string) => {
      const target = itemsRef.current.find((item) => item.id === id)
      if (!target) return
      setEditingId(null)
      setComposer(null)
      setActiveDirection('')
      // An experiment, observation or habit nested inside a hypothesis is only
      // rendered on the hypotheses tab, so the jump follows its ancestry.
      const ancestors = lineage.get(id) ?? []
      const hasHypothesisAncestor = ancestors.some((entry) => entry.kind === 'hypothesis')
      if (target.kind === 'hypothesis' || hasHypothesisAncestor) {
        setView('hypotheses')
      } else if (DEAL_KINDS.has(target.kind)) {
        setDealFilter('all')
        setDirectionFilter('')
        setView('deals')
      } else {
        setView('picture')
      }
      setFocusId(id)
    },
    [lineage],
  )

  useEffect(() => {
    if (!focusId) return
    const scrollTimer = window.setTimeout(() => {
      document
        .querySelector<HTMLElement>(`[data-item-id="${focusId}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 90)
    const clearTimer = window.setTimeout(() => setFocusId(null), 2200)
    return () => {
      window.clearTimeout(scrollTimer)
      window.clearTimeout(clearTimer)
    }
  }, [focusId, view])

  const runNextStep = (step: NextStep) => {
    haptic('medium')
    const action = step.action
    if (action.type === 'composer') {
      openComposer(action.kind)
    } else if (action.type === 'child') {
      const parent = itemsRef.current.find((item) => item.id === action.parentId)
      if (parent) createChild(parent, action.kind)
    } else if (action.type === 'outcome') {
      jumpToItem(action.id)
    } else if (action.type === 'view') {
      setView(action.view)
    }
  }

  const removeCard = async (id: string) => {
    const previous = itemsRef.current
    setItems((current) =>
      current
        .filter((item) => item.id !== id)
        .map((item) => (item.parent_id === id ? { ...item, parent_id: null } : item)),
    )
    if (editingId === id) setEditingId(null)
    try {
      await deleteBoardItem(id)
      setError('')
    } catch (cause) {
      setItems(previous)
      setError(cause instanceof Error ? cause.message : 'Не удалось удалить карточку.')
    }
  }

  useImperativeHandle(ref, () => ({
    async saveFromSelection(text, meta, kind = 'thought') {
      if (!loaded) await load()
      const clean = text.replace(/\s+/g, ' ').trim()
      if (!clean) return
      const created = await create({
        kind,
        title: clean.slice(0, 70),
        note: '',
        status: 'new',
        source: meta.source,
        source_section: meta.source_section.slice(0, 120),
        quote: clean.slice(0, 2000),
        position: { x: 0, y: 0 },
        parent_id: null,
        counter_started_at: '',
        direction: '',
        evidence: 'explore',
        outcome: '',
        due_on: '',
        checkins: [],
      })
      if (created) {
        setView(kind === 'hypothesis' ? 'hypotheses' : 'picture')
        setEditingId(created.id)
        onSaved?.()
      }
    },
  }))

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const index = VIEWS.findIndex((entry) => entry.id === view)
    let next: number | null = null
    if (event.key === 'ArrowRight') next = (index + 1) % VIEWS.length
    if (event.key === 'ArrowLeft') next = (index - 1 + VIEWS.length) % VIEWS.length
    if (event.key === 'Home') next = 0
    if (event.key === 'End') next = VIEWS.length - 1
    if (next === null) return
    event.preventDefault()
    setView(VIEWS[next].id)
    document.querySelector<HTMLButtonElement>(`[data-board-view="${VIEWS[next].id}"]`)?.focus()
  }

  const openPortrait = onOpenPortrait
  const nodeProps = {
    childIndex,
    editingId,
    directionMap,
    lineage,
    focusId,
    onEdit: setEditingId,
    onPatch: patchItem,
    onDelete: (id: string) => void removeCard(id),
    onCreateChild: createChild,
    onJump: jumpToItem,
    onOpenPortrait: openPortrait,
    portraitLabel,
  }

  const renderItem = (item: BoardItem, depth = 0) => (
    <NodeCard key={item.id} item={item} depth={depth} {...nodeProps} />
  )

  const composerForm = composer && (
    <div className="bw-composer" ref={composerRef}>
      <div className="bw-composer-head">
        <h3>
          {composer.parent ? `Добавить в «${composer.parent.title}»` : 'Новая запись'}
        </h3>
        <button
          type="button"
          className="bw-icon-btn"
          aria-label="Закрыть форму"
          onClick={() => setComposer(null)}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <ItemForm
        initial={composer.draft}
        busy={composerBusy}
        submitLabel="Сохранить в Board"
        onSubmit={(draft) => void submitComposer(draft)}
        onCancel={() => setComposer(null)}
      />
    </div>
  )

  const pictureItems = roots.filter(
    (item) => PICTURE_KINDS.has(item.kind) || item.kind === 'experiment',
  )
  const growthDirections = DIRECTIONS.filter(
    (direction) =>
      items.some(
        (item) =>
          directionMap.get(item.id) === direction.id &&
          item.kind === 'hypothesis' &&
          item.outcome === '',
      ),
  )
  const confirmed = items.filter(
    (item) =>
      item.kind === 'hypothesis' &&
      (item.outcome === 'confirmed' || item.outcome === 'partial'),
  )

  const directionItems = (direction: BoardDirection) =>
    roots.filter((item) => directionMap.get(item.id) === direction)
  const selectedDirectionItems = activeDirection ? directionItems(activeDirection) : []
  const selectedHypotheses = selectedDirectionItems.filter(
    (item) => item.kind === 'hypothesis',
  )
  const selectedDeals = dealRoots(items).filter(
    (item) => directionMap.get(item.id) === activeDirection,
  )
  const selectedObservations = selectedDirectionItems.filter(
    (item) => item.kind === 'thought' || item.kind === 'result',
  )

  const dealItems = dealRoots(items)
    .filter(
      (item) =>
        (!directionFilter || directionMap.get(item.id) === directionFilter) &&
        (dealFilter === 'all' ||
          (dealFilter === 'done' ? item.status === 'done' : item.status !== 'done')),
    )
    .sort((left, right) => {
      if (left.status === 'done' && right.status !== 'done') return 1
      if (right.status === 'done' && left.status !== 'done') return -1
      if (left.due_on && right.due_on) return left.due_on.localeCompare(right.due_on)
      if (left.due_on) return -1
      if (right.due_on) return 1
      return right.created_at.localeCompare(left.created_at)
    })

  const maxBar = Math.max(1, ...dynamics.weeks.map((week) => week.entries))
  const hasItems = items.length > 0

  return (
    <section
      className="board-screen bw-screen"
      id="kabinet-panel-board"
      role="tabpanel"
      aria-labelledby="kabinet-tab-board"
      hidden={!active}
    >
      <div className="bw-head">
        <p className="bw-intro">
          Board собирает ваши наблюдения, гипотезы, дела и итоги в одну историю. Каждый следующий
          шаг опирается на предыдущий: Explore даёт материал, практика проверяет его, картина
          становится точнее.
        </p>
        <ol className="bw-loop" aria-label="Цикл Forma">
          {LOOP.map((entry) => (
            <li key={entry.step}>
              <span className="bw-loop-step">{entry.step}</span>
              <span className="bw-loop-label">{entry.label}</span>
              <span className="bw-loop-note">{entry.note}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="bw-tabs-row">
        <div
          className="bw-tabs"
          role="tablist"
          aria-label="Разделы Board"
          aria-orientation="horizontal"
          onKeyDown={onTabKeyDown}
        >
          {VIEWS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`board-view-tab-${entry.id}`}
              data-board-view={entry.id}
              aria-selected={view === entry.id}
              aria-controls={`board-view-panel-${entry.id}`}
              tabIndex={view === entry.id ? 0 : -1}
              className={view === entry.id ? 'is-active' : ''}
              onClick={() => setView(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div className="bw-add">
          <button
            type="button"
            className="bw-btn is-primary"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen((current) => !current)}
          >
            <Plus size={14} aria-hidden="true" /> Записать
          </button>
          {menuOpen && (
            <div className="bw-add-menu" role="menu" aria-label="Что записать">
              {KINDS.map((kind) => (
                <button
                  key={kind.id}
                  type="button"
                  role="menuitem"
                  title={kind.hint}
                  onClick={() => openComposer(kind.id)}
                >
                  <span aria-hidden="true">{kind.glyph}</span>
                  {kind.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {notice && (
        <p className="inline-alert is-success" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="inline-alert" role="alert">
          {error}
        </p>
      )}
      {loading && !loaded && <p className="bw-muted">Загружаем Board…</p>}
      {composer && composerForm}

      <div
        className="bw-panel"
        id={`board-view-panel-${view}`}
        role="tabpanel"
        aria-labelledby={`board-view-tab-${view}`}
      >
        {view === 'picture' && (
          <>
            <p className="bw-disclaimer">
              Explore показывает интерпретацию, а не факт о вас. Фактом её делает только ваш опыт
              и практика — поэтому у каждой записи виден источник.
            </p>

            <SkillMap
              nodes={skillMap.nodes}
              onOpen={(id) => {
                setActiveDirection(id)
                setView('directions')
              }}
            />

            {hasItems && (
              <section className="bw-next" aria-labelledby="bw-next-title">
                <div className="bw-next-copy">
                  <p className="bw-eyebrow">Следующий шаг</p>
                  <h3 id="bw-next-title">{nextStep.title}</h3>
                  <p>{nextStep.note}</p>
                </div>
                <button
                  type="button"
                  className="bw-btn is-primary"
                  onClick={() => runNextStep(nextStep)}
                >
                  {nextStep.cta}
                </button>
              </section>
            )}

            {patterns.length > 0 && (
              <section className="bw-section bw-patterns" aria-labelledby="bw-patterns-title">
                <h3 id="bw-patterns-title">Закономерности</h3>
                <p className="bw-section-note">
                  То, что повторялось в ваших записях. Это наблюдения, а не диагноз, и их
                  можно перепроверить.
                </p>
                <ul className="bw-pattern-list">
                  {patterns.map((pattern) => (
                    <li key={pattern.id} data-tone={pattern.tone}>
                      <strong>{pattern.title}</strong>
                      <span>{pattern.note}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {!hasItems && (
              <div className="bw-empty">
                <h3>Начните с одного наблюдения</h3>
                <p>
                  Выделите текст в портрете или раскладе и сохраните его в Board. Затем превратите
                  наблюдение в гипотезу и проверьте её в обычной жизни.
                </p>
                <div className="bw-empty-actions">
                  <button
                    type="button"
                    className="bw-btn is-primary"
                    onClick={() => openComposer('hypothesis')}
                  >
                    Сформулировать гипотезу
                  </button>
                  <button type="button" className="bw-btn" onClick={() => setView('directions')}>
                    Посмотреть направления
                  </button>
                  {!portraitLabel && onOpenPortrait && (
                    <button type="button" className="bw-btn" onClick={onOpenPortrait}>
                      Собрать портрет
                    </button>
                  )}
                </div>
              </div>
            )}

            {confirmed.length > 0 && (
              <section className="bw-section">
                <h3>Подтверждено практикой</h3>
                <p className="bw-section-note">
                  Это ваши собственные результаты, а не интерпретация. Полные карточки — ниже,
                  у своего источника.
                </p>
                <ul className="bw-confirmed">
                  {confirmed.map((item) => (
                    <li key={item.id}>
                      <span className="bw-glyph" aria-hidden="true">
                        {KIND_GLYPHS[item.kind]}
                      </span>
                      <span className="bw-confirmed-title">{item.title}</span>
                      <span
                        className="bw-chip bw-chip--outcome"
                        data-outcome={item.outcome}
                      >
                        {outcomeLabel(item.outcome)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="bw-evidence-grid">
              {EVIDENCE.map((source) => {
                const scoped = pictureItems.filter((item) => item.evidence === source.id)
                return (
                  <section className="bw-evidence" key={source.id} data-evidence={source.id}>
                    <header>
                      <h3>{source.label}</h3>
                      <span>{source.short}</span>
                      <p>{source.note}</p>
                    </header>
                    {scoped.length ? (
                      <div className="bw-list">{scoped.map((item) => renderItem(item))}</div>
                    ) : (
                      <p className="bw-muted">
                        {source.id === 'connections'
                          ? 'Здесь появятся наблюдения, которыми с вами поделились другие.'
                          : 'Пока пусто.'}
                      </p>
                    )}
                  </section>
                )
              })}
            </div>

            <section className="bw-section">
              <h3>Зоны роста</h3>
              <p className="bw-section-note">
                Направления, где есть непроверенные гипотезы. Это не оценка, а приглашение к
                действию.
              </p>
              {growthDirections.length ? (
                <div className="bw-growth">
                  {growthDirections.map((direction) => (
                    <button
                      key={direction.id}
                      type="button"
                      className="bw-growth-item"
                      onClick={() => {
                        setActiveDirection(direction.id)
                        setView('directions')
                      }}
                    >
                      <span>{direction.label}</span>
                      <small>
                        {items.filter(
                          (item) =>
                            directionMap.get(item.id) === direction.id &&
                            item.kind === 'hypothesis' &&
                            item.outcome === '',
                        ).length}{' '}
                        в проверке
                      </small>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="bw-muted">Нет активных гипотез — картина пока спокойна.</p>
              )}
              {onOpenPortrait && (
                <button type="button" className="bw-link" onClick={onOpenPortrait}>
                  <ScrollText size={13} aria-hidden="true" /> Открыть полный портрет
                  <ArrowUpRight size={13} aria-hidden="true" />
                </button>
              )}
            </section>
          </>
        )}

        {view === 'directions' && (
          <>
            {!activeDirection ? (
              <>
                <p className="bw-section-note">
                  Семь направлений вместо категорий задач. У каждого — своя мини-доска.
                </p>
                <SkillMap
                  nodes={skillMap.nodes}
                  onOpen={(id) => setActiveDirection(id)}
                />
                {dynamics.unassigned > 0 && (
                  <p className="bw-muted">
                    Без направления: {dynamics.unassigned}. Откройте карточку и выберите
                    направление, чтобы собрать её мини-доску.
                  </p>
                )}
              </>
            ) : (
              <section className="bw-direction-detail">
                <div className="bw-direction-detail-head">
                  <button
                    type="button"
                    className="bw-back"
                    onClick={() => setActiveDirection('')}
                  >
                    ← Все направления
                  </button>
                  <h3>{directionLabel(activeDirection)}</h3>
                  <button
                    type="button"
                    className="bw-btn"
                    onClick={() => openComposer('task', null, activeDirection)}
                  >
                    <Plus size={13} aria-hidden="true" /> Запись
                  </button>
                </div>
                <div className="bw-columns">
                  <section>
                    <h4>Гипотезы</h4>
                    {selectedHypotheses.length ? (
                      selectedHypotheses.map((item) => renderItem(item))
                    ) : (
                      <p className="bw-muted">Нет гипотез в этом направлении.</p>
                    )}
                  </section>
                  <section>
                    <h4>Дела</h4>
                    {selectedDeals.length ? (
                      selectedDeals.map((item) => renderItem(item))
                    ) : (
                      <p className="bw-muted">Нет дел в этом направлении.</p>
                    )}
                  </section>
                  <section>
                    <h4>Наблюдения и итоги</h4>
                    {selectedObservations.length ? (
                      selectedObservations.map((item) => renderItem(item))
                    ) : (
                      <p className="bw-muted">Пока пусто.</p>
                    )}
                  </section>
                </div>
              </section>
            )}
          </>
        )}

        {view === 'hypotheses' && (
          <>
            <p className="bw-section-note">
              Гипотеза связывает Explore с реальной жизнью: эксперимент, наблюдения и честный итог.
              Вы можете не согласиться с любой формулировкой и переписать её.
            </p>
            <div className="bw-list">
              {items
                .filter((item) => item.kind === 'hypothesis')
                .sort((left, right) => right.created_at.localeCompare(left.created_at))
                .map((item) => renderItem(item))}
            </div>
            {!items.some((item) => item.kind === 'hypothesis') && (
              <div className="bw-empty">
                <p>Пока нет гипотез. Начните с той, которую хочется проверить.</p>
                <button
                  type="button"
                  className="bw-btn is-primary"
                  onClick={() => openComposer('hypothesis')}
                >
                  Создать гипотезу
                </button>
              </div>
            )}
          </>
        )}

        {view === 'deals' && (
          <>
            <div className="bw-filters">
              <label className="bw-field">
                <span>Направление</span>
                <select
                  value={directionFilter}
                  onChange={(event) =>
                    setDirectionFilter(event.target.value as BoardDirection)
                  }
                >
                  <option value="">Все направления</option>
                  {DIRECTIONS.map((direction) => (
                    <option key={direction.id} value={direction.id}>
                      {direction.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="bw-segmented" role="group" aria-label="Фильтр по состоянию">
                {(
                  [
                    ['open', 'В работе'],
                    ['done', 'Готово'],
                    ['all', 'Все'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={dealFilter === id ? 'is-active' : ''}
                    aria-pressed={dealFilter === id}
                    onClick={() => setDealFilter(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <p className="bw-section-note">
              Дела рождаются из гипотез: разбейте проверку на конкретные шаги, поставьте срок и
              отметьте результат.
            </p>
            <div className="bw-list">
              {dealItems.map((item) => renderItem(item))}
            </div>
            {dealItems.length === 0 && (
              <div className="bw-empty">
                <p>Здесь пока нет дел.</p>
                <button
                  type="button"
                  className="bw-btn is-primary"
                  onClick={() => openComposer('task', null, directionFilter)}
                >
                  Добавить дело
                </button>
              </div>
            )}
          </>
        )}

        {view === 'dynamics' && (
          <>
            <div className="bw-stats">
              <div className="bw-stat">
                <strong>{review.tasksDone}</strong>
                <span>задач выполнено</span>
              </div>
              <div className="bw-stat">
                <strong>{review.observations}</strong>
                <span>наблюдений</span>
              </div>
              <div className="bw-stat">
                <strong>{review.hypothesesChecked}</strong>
                <span>гипотез проверено</span>
              </div>
              <div className="bw-stat">
                <strong>{review.checkins}</strong>
                <span>отметок привычек</span>
              </div>
            </div>

            <section className="bw-review" aria-labelledby="bw-review-title">
              <header>
                <p className="bw-eyebrow">Ваша неделя</p>
                <h3 id="bw-review-title">Неделя {String(review.weekNumber).padStart(2, '0')}</h3>
                <span>{review.range}</span>
              </header>
              <div className="bw-review-block">
                <h4>Что удалось заметить</h4>
                <p>{review.observation}</p>
              </div>
              <div className="bw-review-block">
                <h4>Следующий шаг</h4>
                <p>{review.nextStep}</p>
              </div>
              <small>
                Собрано из ваших записей за неделю. Это наблюдение, а не диагноз и не оценка.
              </small>
            </section>

            <section className="bw-section">
              <h3>Активность по неделям</h3>
              <div className="bw-bars" role="img" aria-label="Записи и отметки по неделям">
                {dynamics.weeks.map((week) => (
                  <div className="bw-bar" key={week.label}>
                    <span
                      className="bw-bar-fill"
                      style={{ height: `${Math.round((week.entries / maxBar) * 100)}%` }}
                      title={`${week.entries} записей, ${week.done} закрыто`}
                    />
                    <span className="bw-bar-label">{week.label}</span>
                  </div>
                ))}
              </div>
              <p className="bw-muted">
                Записи и отметки привычек по неделям. Данные копятся с{' '}
                {dynamics.totals.since ? formatDay(dynamics.totals.since) : '—'}.
              </p>
            </section>

            <div className="bw-columns">
              <section>
                <h4>Итоги гипотез</h4>
                <ul className="bw-facts">
                  <li>
                    <span>Подтвердилось</span>
                    <strong>{dynamics.outcomes.confirmed}</strong>
                  </li>
                  <li>
                    <span>Частично</span>
                    <strong>{dynamics.outcomes.partial}</strong>
                  </li>
                  <li>
                    <span>Не подтвердилось</span>
                    <strong>{dynamics.outcomes.rejected}</strong>
                  </li>
                  <li>
                    <span>Ещё в проверке</span>
                    <strong>{dynamics.outcomes.pending}</strong>
                  </li>
                </ul>
              </section>
              <section>
                <h4>Направления</h4>
                <ul className="bw-facts">
                  {dynamics.directions.map((direction) => (
                    <li key={direction.id}>
                      <span>{direction.label}</span>
                      <strong>{direction.items}</strong>
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h4>Привычки</h4>
                {dynamics.activeHabits.length ? (
                  <ul className="bw-facts">
                    {dynamics.activeHabits.map((habit) => (
                      <li key={habit.id}>
                        <span>{habit.title}</span>
                        <strong>{habitStreak(habit.checkins)} дн.</strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="bw-muted">Пока нет привычек с отметками за неделю.</p>
                )}
              </section>
            </div>

            <section className="bw-section" aria-labelledby="bw-cycles-title">
              <h3 id="bw-cycles-title">Долгие циклы</h3>
              <p className="bw-section-note">
                Что уже накопилось за период. Проценты не выдумываются: только ваши записи
                и даты.
              </p>
              <div className="bw-cycles">
                {dynamics.horizons.map((horizon) => (
                  <article
                    key={horizon.days}
                    className={`bw-cycle ${horizon.ready ? 'is-ready' : 'is-locked'}`}
                  >
                    <header>
                      <strong>{horizon.label}</strong>
                      <small>
                        {horizon.ready ? 'период набран' : `ещё ${horizon.daysLeft} дн.`}
                      </small>
                    </header>
                    {horizon.ready ? (
                      <>
                        <p className="bw-cycle-summary">{horizon.summary}</p>
                        <dl className="bw-cycle-facts">
                          <div>
                            <dt>записей</dt>
                            <dd>{horizon.items}</dd>
                          </div>
                          <div>
                            <dt>закрыто</dt>
                            <dd>{horizon.done}</dd>
                          </div>
                          <div>
                            <dt>итогов</dt>
                            <dd>{horizon.outcomes}</dd>
                          </div>
                          <div>
                            <dt>отметок</dt>
                            <dd>{horizon.checkins}</dd>
                          </div>
                        </dl>
                      </>
                    ) : (
                      <p className="bw-cycle-locked">
                        Откроется, когда накопится {horizon.days} дней истории. Сейчас —{' '}
                        {dynamics.totals.horizonDays}{' '}
                        {pluralRu(
                          dynamics.totals.horizonDays,
                          'день',
                          'дня',
                          'дней',
                        )}
                        .
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </section>
  )
})
