import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CircleDot,
  CornerDownLeft,
  LoaderCircle,
  Plus,
  Sparkles,
  X,
} from 'lucide-react'
import { createBoardItem, listBoardItems, suggestLifecycleSteps, updateBoardItem } from './api'
import {
  buildChildIndex,
  buildWeeklyReview,
  cardStateLabel,
  conclusionPatch,
  formatDay,
  normalizeItems,
  openLifecycleCard,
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
  LifecycleSuggestion,
} from './types'

const REACTIONS: Array<{ id: BoardCheckinReaction; label: string; note: string }> = [
  { id: 'similar', label: 'Похоже', note: 'Совпало с моим опытом' },
  { id: 'different', label: 'Не похоже', note: 'В жизни было иначе' },
  { id: 'unknown', label: 'Не знаю', note: 'Пока не могу сказать' },
]

const SUGGESTION_LABELS: Record<LifecycleSuggestion['type'], string> = {
  hypothesis: 'Гипотеза',
  experiment: 'Эксперимент',
  observation: 'Наблюдение',
  link: 'Связь с историей',
}

function padNumber(value: number): string {
  return String(value).padStart(3, '0')
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00`)
  date.setDate(date.getDate() + days)
  return todayISO(date)
}

export function TodayScreen({
  active,
  refreshKey = 0,
  portraitLabel,
  onOpenBoard,
  onOpenPicture,
  onOpenPortrait,
  onCreateHypothesis,
}: {
  active: boolean
  refreshKey?: number
  portraitLabel?: string
  onOpenBoard: (id?: string) => void
  onOpenPicture: () => void
  onOpenPortrait: () => void
  onCreateHypothesis: () => void
}) {
  const [items, setItems] = useState<BoardItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [experimentOpen, setExperimentOpen] = useState(false)
  const [experimentTitle, setExperimentTitle] = useState('')
  const [experimentDue, setExperimentDue] = useState('')
  const [noteDraft, setNoteDraft] = useState('')
  const [thought, setThought] = useState('')
  const [suggesting, setSuggesting] = useState(false)
  const [suggestions, setSuggestions] = useState<LifecycleSuggestion[]>([])
  const [suggestNote, setSuggestNote] = useState('')
  const [createdCard, setCreatedCard] = useState<{ id: string; title: string } | null>(null)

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
  const card = useMemo(() => openLifecycleCard(items), [items])
  const experiments = card
    ? (childIndex.get(card.id) ?? []).filter((item) => item.kind === 'experiment')
    : []
  const experiment = experiments[0] ?? null
  // Marks belong to the experiment step when it exists, so the whole chain
  // keeps one place where practice is recorded.
  const checkinCard = experiment ?? card
  const todayCheckin = checkinCard?.checkin_log.find((entry) => entry.date === today) ?? null
  const history = checkinCard
    ? [...checkinCard.checkin_log].sort((left, right) => right.date.localeCompare(left.date))
    : []

  useEffect(() => {
    setNoteDraft(todayCheckin?.note ?? '')
  }, [todayCheckin?.date, todayCheckin?.note])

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

  const patchCards = useCallback(
    async (updates: Array<{ id: string; patch: BoardItemPatch }>) => {
      setBusy(true)
      const previous = items
      const touchedAt = new Date().toISOString()
      setItems((current) =>
        current.map((item) => {
          const update = updates.find((entry) => entry.id === item.id)
          return update ? { ...item, ...update.patch, updated_at: touchedAt } : item
        }),
      )
      try {
        await Promise.all(updates.map((update) => updateBoardItem(update.id, update.patch)))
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
    if (!checkinCard || busy) return
    haptic('light')
    const log = checkinCard.checkin_log.filter((entry) => entry.date !== today)
    log.push({ date: today, reaction, note: todayCheckin?.note ?? '' })
    log.sort((left, right) => left.date.localeCompare(right.date))
    const checkins = Array.from(new Set([...checkinCard.checkins, today])).sort()
    void patchCards([{ id: checkinCard.id, patch: { checkin_log: log, checkins } }])
  }

  const saveNote = () => {
    if (!checkinCard || !todayCheckin || busy) return
    const note = noteDraft.trim().slice(0, 400)
    if (note === todayCheckin.note) return
    const log = checkinCard.checkin_log.map((entry) =>
      entry.date === today ? { ...entry, note } : entry,
    )
    void patchCards([{ id: checkinCard.id, patch: { checkin_log: log } }])
  }

  const conclude = (outcome: BoardOutcome) => {
    if (!card || busy) return
    haptic('medium')
    const updates: Array<{ id: string; patch: BoardItemPatch }> = [
      { id: card.id, patch: conclusionPatch(outcome) },
    ]
    if (experiment) {
      updates.push({
        id: experiment.id,
        patch: { status: outcome ? 'done' : 'in_progress' },
      })
    }
    void patchCards(updates)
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
        outcome_at: '',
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

  const newCard = (
    values: Pick<BoardItemInput, 'kind' | 'title' | 'note' | 'direction' | 'evidence' | 'source' | 'source_section' | 'quote'>,
  ): BoardItemInput => ({
    status: 'new',
    position: { x: 0, y: 0 },
    parent_id: null,
    counter_started_at: '',
    outcome: '',
    outcome_at: '',
    due_on: '',
    checkins: [],
    checkin_log: [],
    ...values,
  })

  const requestSuggestions = async () => {
    const text = thought.trim()
    if (text.length < 3 || suggesting) return
    setSuggesting(true)
    setCreatedCard(null)
    setSuggestNote('')
    setError('')
    try {
      const result = await suggestLifecycleSteps(text)
      setSuggestions(result.suggestions)
      if (result.suggestions.length === 0) {
        setSuggestNote('Пока не за что зацепиться — добавьте чуть больше контекста.')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось собрать шаги.')
    } finally {
      setSuggesting(false)
    }
  }

  const askForma = (event: FormEvent) => {
    event.preventDefault()
    void requestSuggestions()
  }

  const saveThought = async () => {
    const text = thought.trim()
    if (text.length < 3 || busy) return
    setBusy(true)
    setError('')
    try {
      const firstLine = text.split(/[.!?\n]/)[0].trim()
      const created = await createBoardItem(
        newCard({
          kind: 'thought',
          title: (firstLine || text).slice(0, 80),
          note: text.slice(0, 2000),
          direction: '',
          evidence: 'experience',
          source: 'manual',
          source_section: 'Личная запись',
          quote: text.slice(0, 2000),
        }),
      )
      setItems((current) => [...current, created])
      setThought('')
      setSuggestions([])
      setSuggestNote('Запись сохранена в истории.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сохранить запись.')
    } finally {
      setBusy(false)
    }
  }

  const createFromSuggestion = async (suggestion: LifecycleSuggestion) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const text = thought.trim()
      const isObservation = suggestion.type === 'observation'
      const hypothesisKind = suggestion.type === 'experiment' ? 'experiment' : 'hypothesis'
      const note = isObservation
        ? text.slice(0, 2000)
        : [suggestion.hypothesis, suggestion.experiment ? `Как проверить: ${suggestion.experiment}` : '']
            .filter(Boolean)
            .join('\n\n')
            .slice(0, 2000)
      const created = await createBoardItem(
        newCard({
          kind: isObservation ? 'thought' : hypothesisKind,
          title: (suggestion.title || text.split(/[.!?\n]/)[0] || text).slice(0, 160),
          note,
          direction: suggestion.direction,
          evidence: suggestion.type === 'hypothesis' ? 'explore' : 'practice',
          source: 'explore',
          source_section: suggestion.basis.slice(0, 120),
          quote: text.slice(0, 2000),
        }),
      )
      setItems((current) => [...current, created])
      setCreatedCard({ id: created.id, title: created.title })
      setSuggestions((current) => current.filter((entry) => entry.id !== suggestion.id))
      setSuggestNote('Карточка создана — она уже в «Сегодня» и на Board.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось создать карточку.')
    } finally {
      setBusy(false)
    }
  }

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

      <section className="today-capture" aria-labelledby="today-capture-title">
        <form onSubmit={askForma}>
          <label className="today-capture-label" id="today-capture-title" htmlFor="today-thought">
            Что сейчас у вас на уме?
          </label>
          <p className="today-capture-hint">
            Мысль, наблюдение, цель или ситуация. Forma не ведёт диалог — предложит 2–3 шага
            с опорой на ваш портрет и историю. Предложения, не выводы о вас.
          </p>
          <textarea
            id="today-thought"
            className="today-capture-field"
            value={thought}
            rows={2}
            maxLength={2000}
            placeholder="Например: понимаю, что берусь за несколько проектов и ни один не довожу до конца."
            onChange={(event) => setThought(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                void requestSuggestions()
              }
            }}
          />
          <div className="today-capture-actions">
            <button
              className="btn btn-primary"
              type="submit"
              disabled={suggesting || busy || thought.trim().length < 3}
            >
              {suggesting ? (
                <LoaderCircle className="spin" size={16} aria-hidden="true" />
              ) : (
                <Sparkles size={16} aria-hidden="true" />
              )}
              {suggesting ? 'Собираем шаги…' : 'Предложить шаги'}
            </button>
            <button
              className="btn btn-quiet"
              type="button"
              disabled={busy || thought.trim().length < 3}
              onClick={() => void saveThought()}
            >
              Сохранить наблюдением
            </button>
            {suggestNote && <span className="today-capture-note">{suggestNote}</span>}
          </div>
        </form>

        {suggestions.length > 0 && (
          <div className="today-suggestions" aria-live="polite">
            <div className="today-suggestions-head">
              <p className="eyebrow">Варианты для проверки</p>
              <button
                className="today-suggestions-close"
                type="button"
                aria-label="Убрать варианты"
                onClick={() => setSuggestions([])}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            <ul className="today-suggestion-list">
              {suggestions.map((suggestion) => (
                <li className="today-suggestion" key={suggestion.id}>
                  <span className="today-suggestion-type">
                    {SUGGESTION_LABELS[suggestion.type]}
                  </span>
                  <h3>{suggestion.title}</h3>
                  {suggestion.hypothesis && (
                    <p className="today-suggestion-hypothesis">{suggestion.hypothesis}</p>
                  )}
                  {suggestion.experiment && (
                    <p className="today-suggestion-experiment">
                      <span>Как проверить.</span> {suggestion.experiment}
                    </p>
                  )}
                  {suggestion.basis && (
                    <p className="today-suggestion-basis">{suggestion.basis}</p>
                  )}
                  <div className="today-suggestion-actions">
                    {suggestion.type === 'link' && suggestion.card_id ? (
                      <button
                        className="btn btn-outline"
                        type="button"
                        onClick={() => onOpenBoard(suggestion.card_id)}
                      >
                        Открыть карточку <ArrowRight size={15} aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        className="btn btn-outline"
                        type="button"
                        disabled={busy}
                        onClick={() => void createFromSuggestion(suggestion)}
                      >
                        <Plus size={15} aria-hidden="true" /> Создать карточку
                      </button>
                    )}
                    <button
                      className="btn btn-quiet"
                      type="button"
                      onClick={() =>
                        setSuggestions((current) =>
                          current.filter((entry) => entry.id !== suggestion.id),
                        )
                      }
                    >
                      Не сейчас
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="today-suggestions-foot">
              <CornerDownLeft size={13} aria-hidden="true" />
              {createdCard
                ? 'Карточка создана: откройте Board, чтобы дополнить её.'
                : 'Варианты — это предложения, а не выводы о вас.'}
            </p>
          </div>
        )}

        {createdCard && suggestions.length === 0 && (
          <div className="today-created">
            <p>
              Карточка «{createdCard.title}» создана.
            </p>
            <button className="btn btn-quiet" type="button" onClick={() => onOpenBoard(createdCard.id)}>
              Открыть на Board <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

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
            <button className="btn btn-primary" type="button" onClick={onCreateHypothesis}>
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
                  : card.kind === 'experiment' || card.kind === 'habit'
                    ? 'Практическая проверка: что вы делаете и что замечаете по ходу.'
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
                    {experiment.status === 'done' ? ' · шаг завершён' : ''}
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
                <>
                  <p className="today-checkin-note">
                    Отмечено сегодня: {REACTIONS.find((entry) => entry.id === todayCheckin.reaction)?.label.toLowerCase()}.
                  </p>
                  <label className="field-group today-note-field">
                    <span className="field-label">Заметка к отметке</span>
                    <span className="input-wrap">
                      <input
                        value={noteDraft}
                        maxLength={400}
                        placeholder="Что именно заметили"
                        onChange={(event) => setNoteDraft(event.target.value)}
                        onBlur={saveNote}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            saveNote()
                          }
                        }}
                      />
                    </span>
                  </label>
                </>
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
