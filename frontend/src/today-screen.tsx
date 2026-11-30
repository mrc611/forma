import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowRight, BookOpen, CalendarDays, CircleDot, Plus, Sparkles } from 'lucide-react'
import { createBoardItem, listBoardItems, updateBoardItem } from './api'
import {
  buildChildIndex,
  buildWeeklyReview,
  cardStateLabel,
  formatDay,
  normalizeItems,
  OUTCOMES,
  outcomeLabel,
  todayISO,
} from './board-model'
import { haptic } from './pwa'
import type {
  BoardCheckinReaction,
  BoardItem,
  BoardItemInput,
  BoardItemPatch,
  BoardOutcome,
} from './types'

const REACTIONS: Array<{ id: BoardCheckinReaction; label: string; note: string }> = [
  { id: 'similar', label: 'Похоже', note: 'Совпало с моим опытом' },
  { id: 'different', label: 'Не похоже', note: 'В жизни было иначе' },
  { id: 'unknown', label: 'Не знаю', note: 'Пока не могу сказать' },
]

function padNumber(value: number): string {
  return String(value).padStart(3, '0')
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00`)
  date.setDate(date.getDate() + days)
  return todayISO(date)
}

function activeCard(items: BoardItem[]): BoardItem | null {
  const open = items
    .filter((item) => item.outcome === '' && item.status !== 'done')
    .filter((item) => item.kind !== 'result' && item.kind !== 'counter')
    .sort((left, right) => {
      if (left.due_on && right.due_on) return left.due_on.localeCompare(right.due_on)
      if (left.due_on) return -1
      if (right.due_on) return 1
      return right.updated_at.localeCompare(left.updated_at)
    })
  return open[0] ?? null
}

export function TodayScreen({
  active,
  refreshKey = 0,
  portraitLabel,
  onOpenBoard,
  onOpenPicture,
  onOpenPortrait,
}: {
  active: boolean
  refreshKey?: number
  portraitLabel?: string
  onOpenBoard: (id?: string) => void
  onOpenPicture: () => void
  onOpenPortrait: () => void
}) {
  const [items, setItems] = useState<BoardItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [experimentOpen, setExperimentOpen] = useState(false)
  const [experimentTitle, setExperimentTitle] = useState('')
  const [experimentDue, setExperimentDue] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setItems(normalizeItems(await listBoardItems()))
      setLoaded(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось открыть карточки.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (active) void load()
  }, [active, load])

  useEffect(() => {
    if (active && refreshKey > 0) void load()
  }, [active, refreshKey, load])

  const childIndex = useMemo(() => buildChildIndex(items), [items])
  const review = useMemo(() => buildWeeklyReview(items), [items])
  const today = todayISO()
  const card = useMemo(() => activeCard(items), [items])

  useEffect(() => {
    if (!card) return
    setExperimentTitle(`Проверить: ${card.title.slice(0, 60)}`)
    setExperimentDue(addDays(today, 7))
    setExperimentOpen(false)
  }, [card?.id, today])

  const cardNumber = useMemo(() => {
    if (!card) return '001'
    const ordered = [...items].sort((left, right) => left.created_at.localeCompare(right.created_at))
    return padNumber(ordered.findIndex((item) => item.id === card.id) + 1)
  }, [items, card])

  const patchCard = useCallback(
    async (id: string, patch: BoardItemPatch) => {
      setBusy(true)
      const previous = items
      setItems((current) =>
        current.map((item) =>
          item.id === id
            ? { ...item, ...patch, updated_at: new Date().toISOString() }
            : item,
        ),
      )
      try {
        await updateBoardItem(id, patch)
        setError('')
      } catch (cause) {
        setItems(previous)
        setError(cause instanceof Error ? cause.message : 'Не удалось сохранить отметку.')
      } finally {
        setBusy(false)
      }
    },
    [items],
  )

  const react = (reaction: BoardCheckinReaction) => {
    if (!card || busy) return
    haptic('light')
    const log = card.checkin_log.filter((entry) => entry.date !== today)
    log.push({ date: today, reaction, note: '' })
    log.sort((left, right) => left.date.localeCompare(right.date))
    const checkins = Array.from(new Set([...card.checkins, today])).sort()
    void patchCard(card.id, { checkin_log: log, checkins })
  }

  const conclude = (outcome: BoardOutcome) => {
    if (!card || busy) return
    haptic('medium')
    void patchCard(card.id, { outcome, status: outcome ? 'done' : 'in_progress' })
  }

  const addExperiment = async (event: FormEvent) => {
    event.preventDefault()
    if (!card || busy) return
    const title = experimentTitle.trim()
    if (!title) return
    setBusy(true)
    try {
      const input: BoardItemInput = {
        kind: 'experiment',
        title: title.slice(0, 160),
        note: '',
        status: 'in_progress',
        source: card.source,
        source_section: card.source_section,
        quote: '',
        position: { x: 0, y: 0 },
        parent_id: card.id,
        counter_started_at: '',
        direction: card.direction,
        evidence: 'practice',
        outcome: '',
        due_on: experimentDue,
        checkins: [],
        checkin_log: [],
      }
      const created = await createBoardItem(input)
      setItems((current) => [...current, created])
      if (card.status === 'new') {
        await updateBoardItem(card.id, { status: 'in_progress' })
        setItems((current) =>
          current.map((item) =>
            item.id === card.id ? { ...item, status: 'in_progress' } : item,
          ),
        )
      }
      setExperimentOpen(false)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось начать эксперимент.')
    } finally {
      setBusy(false)
    }
  }

  const experiments = card ? (childIndex.get(card.id) ?? []).filter((item) => item.kind === 'experiment') : []
  const experiment = experiments[0] ?? null
  const todayCheckin = card?.checkin_log.find((entry) => entry.date === today) ?? null
  const history = card ? [...card.checkin_log].sort((a, b) => b.date.localeCompare(a.date)) : []

  const dateLabel = new Intl.DateTimeFormat('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date())

  return (
    <section
      className="kabinet-section today-screen"
      id="kabinet-panel-today"
      role="tabpanel"
      aria-labelledby="kabinet-tab-today"
      hidden={!active}
    >
      <div className="today-head">
        <p className="eyebrow">Одна карточка за раз</p>
        <h1>Сегодня</h1>
        <p className="today-date">{dateLabel}</p>
      </div>

      {error && (
        <p className="inline-alert" role="alert">
          {error}
        </p>
      )}
      {loading && !loaded && <p className="bw-muted">Загружаем карточку…</p>}

      {loaded && !card && items.length > 0 && (
        <div className="today-empty">
          <Sparkles size={20} aria-hidden="true" />
          <h2>На сегодня активных карточек нет</h2>
          <p>
            Завершённые выводы сохранены в «Моей картине». Новую карточку можно
            создать на Board или взять тему в Explore — но только когда вам это
            действительно интересно.
          </p>
          <div className="today-empty-actions">
            <button className="btn btn-primary" type="button" onClick={() => onOpenBoard()}>
              Открыть Board <ArrowRight size={16} aria-hidden="true" />
            </button>
            <button className="btn btn-outline" type="button" onClick={onOpenPicture}>
              <BookOpen size={16} aria-hidden="true" /> Моя картина
            </button>
          </div>
        </div>
      )}

      {loaded && !card && items.length === 0 && (
        <div className="today-empty">
          <Sparkles size={20} aria-hidden="true" />
          <h2>Начните первый цикл</h2>
          <p>
            В Forma всё держится на одной карточке: гипотеза из портрета или ваше
            собственное наблюдение, небольшой эксперимент и честный вывод.
            {portraitLabel ? ` Портрет «${portraitLabel}» уже готов — возьмите из него одну тему.` : ''}
          </p>
          <div className="today-empty-actions">
            <button className="btn btn-primary" type="button" onClick={() => onOpenBoard()}>
              Создать гипотезу <ArrowRight size={16} aria-hidden="true" />
            </button>
            {!portraitLabel && (
              <button className="btn btn-outline" type="button" onClick={onOpenPortrait}>
                Собрать портрет
              </button>
            )}
          </div>
        </div>
      )}

      {card && (
        <>
          <article className="today-card" aria-labelledby="today-card-title">
            <header className="today-card-head">
              <div>
                <p className="today-card-number">Карточка №{cardNumber}</p>
                <span className="today-state">{cardStateLabel(card)}</span>
              </div>
              <p className="today-source">
                Источник: {card.evidence === 'explore' ? 'Explore' : card.evidence === 'connections' ? 'Connections' : card.evidence === 'practice' ? 'Практика' : 'Мой опыт'}
                {card.source_section ? ` · ${card.source_section}` : ''}
                <br />
                Создана {formatDay(card.created_at)}
              </p>
            </header>

            <h2 id="today-card-title">{card.title}</h2>
            {card.note && <p className="today-note">{card.note}</p>}

            <section className="today-block" aria-labelledby="today-hypothesis">
              <h3 id="today-hypothesis">Гипотеза</h3>
              <p>
                {card.kind === 'hypothesis'
                  ? 'Возможное наблюдение, которое можно подтвердить или опровергнуть собственным опытом.'
                  : 'Наблюдение, с которого начинается проверка. При желании переформулируйте его в гипотезу на Board.'}
              </p>
            </section>

            <section className="today-block" aria-labelledby="today-experiment">
              <h3 id="today-experiment">Эксперимент</h3>
              {experiment ? (
                <div className="today-experiment">
                  <p>{experiment.title}</p>
                  <p className="today-muted">
                    {experiment.due_on ? `До ${formatDay(experiment.due_on)}` : 'Без срока'}
                    {experiment.checkin_log.length
                      ? ` · ${experiment.checkin_log.length} отм.`
                      : ' · отметок пока нет'}
                  </p>
                </div>
              ) : experimentOpen ? (
                <form className="today-experiment-form" onSubmit={(event) => void addExperiment(event)}>
                  <label className="field-group">
                    <span className="field-label">Что проверить</span>
                    <span className="input-wrap">
                      <input
                        value={experimentTitle}
                        onChange={(event) => setExperimentTitle(event.target.value)}
                        maxLength={160}
                        required
                      />
                    </span>
                  </label>
                  <label className="field-group">
                    <span className="field-label">Когда вернуться к выводу</span>
                    <span className="input-wrap">
                      <input
                        type="date"
                        value={experimentDue}
                        min={today}
                        onChange={(event) => setExperimentDue(event.target.value)}
                      />
                    </span>
                  </label>
                  <div className="today-form-actions">
                    <button className="btn btn-quiet" type="button" onClick={() => setExperimentOpen(false)}>
                      Отмена
                    </button>
                    <button className="btn btn-primary" type="submit" disabled={busy}>
                      Начать эксперимент
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  className="today-inline-action"
                  type="button"
                  onClick={() => setExperimentOpen(true)}
                >
                  <Plus size={15} aria-hidden="true" /> Добавить небольшой эксперимент
                </button>
              )}
            </section>

            <section className="today-block" aria-labelledby="today-checkins">
              <h3 id="today-checkins">Отметки</h3>
              <p className="today-muted">Как это отозвалось сегодня?</p>
              <div className="today-reactions" role="group" aria-label="Отметка на сегодня">
                {REACTIONS.map((reaction) => (
                  <button
                    key={reaction.id}
                    type="button"
                    className={`today-reaction ${todayCheckin?.reaction === reaction.id ? 'is-active' : ''}`}
                    title={reaction.note}
                    aria-pressed={todayCheckin?.reaction === reaction.id}
                    disabled={busy}
                    onClick={() => react(reaction.id)}
                  >
                    <CircleDot size={15} aria-hidden="true" />
                    {reaction.label}
                  </button>
                ))}
              </div>
              {todayCheckin && (
                <p className="today-checkin-note">
                  Отмечено сегодня: {REACTIONS.find((entry) => entry.id === todayCheckin.reaction)?.label.toLowerCase()}.
                </p>
              )}
            </section>

            <section className="today-block" aria-labelledby="today-outcome">
              <h3 id="today-outcome">Вывод</h3>
              {card.outcome ? (
                <div className="today-outcome">
                  <span className="bw-chip bw-chip--outcome" data-outcome={card.outcome}>
                    {outcomeLabel(card.outcome)}
                  </span>
                  <button
                    className="today-inline-action"
                    type="button"
                    disabled={busy}
                    onClick={() => conclude('')}
                  >
                    Вернуть в работу
                  </button>
                </div>
              ) : (
                <div className="today-outcomes" role="group" aria-label="Итог проверки">
                  {OUTCOMES.map((outcome) => (
                    <button
                      key={outcome.id}
                      type="button"
                      className="today-outcome-btn"
                      disabled={busy}
                      onClick={() => conclude(outcome.id)}
                    >
                      {outcome.label}
                    </button>
                  ))}
                </div>
              )}
            </section>

            {history.length > 0 && (
              <section className="today-block" aria-labelledby="today-history">
                <h3 id="today-history">История отметок</h3>
                <ol className="today-history">
                  {history.slice(0, 6).map((entry) => (
                    <li key={entry.date}>
                      <span>{formatDay(entry.date)}</span>
                      <strong>
                        {REACTIONS.find((reaction) => reaction.id === entry.reaction)?.label}
                      </strong>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <footer className="today-card-foot">
              <button className="btn btn-quiet" type="button" onClick={() => onOpenBoard(card.id)}>
                Открыть на Board <ArrowRight size={15} aria-hidden="true" />
              </button>
              <button className="btn btn-quiet" type="button" onClick={onOpenPicture}>
                <BookOpen size={15} aria-hidden="true" /> Моя картина
              </button>
            </footer>
          </article>

          <aside className="today-side">
            <div className="today-week">
              <p className="eyebrow">Ваша неделя · {review.range}</p>
              <p>{review.observation}</p>
            </div>
            <p className="eyebrow">Как устроен день</p>
            <ol>
              <li>
                <span>01</span>
                <p>Посмотрите на одну гипотезу — без списка из двадцати задач.</p>
              </li>
              <li>
                <span>02</span>
                <p>Отметьте, что заметили: «похоже», «не похоже» или «не знаю».</p>
              </li>
              <li>
                <span>03</span>
                <p>В конце недели сформулируйте собственный вывод.</p>
              </li>
            </ol>
            <p className="today-side-note">
              <CalendarDays size={14} aria-hidden="true" />
              Следующая карточка появится, когда эта будет завершена.
            </p>
          </aside>
        </>
      )}
    </section>
  )
}
