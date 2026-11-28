import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react'
import { RotateCcw, Shuffle, Sparkles, Trash2 } from 'lucide-react'
import { fetchTarotReading } from './api'
import {
  TAROT_CARD_BACK_IMAGE,
  TAROT_SPREADS,
  TAROT_TOPICS,
  buildLocalReading,
  cardMeaning,
  createShuffledDeck,
  tarotCardImage,
  toTarotAiContext,
  topicLabel,
  type DrawnTarotCard,
  type TarotReading,
  type TarotSpreadId,
  type TarotTopicId,
} from './tarot'
import type { SessionUser } from './types'

type JournalEntry = {
  id: string
  saved_at: string
  topic: string
  question: string
  spread: string
  cards: DrawnTarotCard[]
  reading: TarotReading
  note: string
}

const JOURNAL_KEY = 'forma.tarot.journal.v1'
const JOURNAL_LIMIT = 20
const DECK_CARDS = 6
const DEAL_START_MS = 320
const DEAL_STEP_MS = 70
const DEAL_DURATION_MS = 480

function dealDuration(positions: number) {
  return DEAL_START_MS + Math.max(0, positions - 1) * DEAL_STEP_MS + DEAL_DURATION_MS + 120
}

function journalKey(userId: string) {
  return `${JOURNAL_KEY}.${userId}`
}

function readJournal(userId: string): JournalEntry[] {
  try {
    const raw = localStorage.getItem(journalKey(userId))
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is JournalEntry =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof (entry as JournalEntry).id === 'string' &&
        Array.isArray((entry as JournalEntry).cards),
    )
  } catch {
    return []
  }
}

function writeJournal(userId: string, entries: JournalEntry[]) {
  try {
    localStorage.setItem(journalKey(userId), JSON.stringify(entries))
  } catch {
    // The reading still stays on screen if storage is unavailable.
  }
}

function newId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function tiltFromPointer(event: PointerEvent<HTMLButtonElement>) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const rect = event.currentTarget.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const x = ((event.clientX - rect.left) / rect.width) * 2 - 1
  const y = ((event.clientY - rect.top) / rect.height) * 2 - 1
  event.currentTarget.style.setProperty('--tilt-x', `${(-y * 11).toFixed(2)}deg`)
  event.currentTarget.style.setProperty('--tilt-y', `${(x * 13).toFixed(2)}deg`)
  event.currentTarget.style.setProperty('--lift', '8px')
}

function resetTilt(event: PointerEvent<HTMLButtonElement>) {
  event.currentTarget.style.setProperty('--tilt-x', '0deg')
  event.currentTarget.style.setProperty('--tilt-y', '0deg')
  event.currentTarget.style.setProperty('--lift', '0px')
}

function deckCardStyle(index: number): CSSProperties {
  const side = index % 2 === 0 ? -1 : 1
  return {
    '--stack-index': index,
    '--rest-x': `${index * 1.5}px`,
    '--rest-y': `${index * -1.5}px`,
    '--rest-z': `${index * 2}px`,
    '--rest-rotate': `${(index - (DECK_CARDS - 1) / 2) * 0.8}deg`,
    '--shuffle-x': `${side * (34 + index * 8)}px`,
    '--shuffle-x-back': `${-side * (26 + index * 7)}px`,
    '--shuffle-rot': `${side * (8 + index * 2)}deg`,
    '--shuffle-rot-back': `${-side * (6 + index * 1.5)}deg`,
    '--delay': `${index * 14}ms`,
  } as CSSProperties
}

function dealCardStyle(index: number): CSSProperties {
  const side = index % 2 === 0 ? -1 : 1
  return {
    '--deal-delay': `${DEAL_START_MS + index * DEAL_STEP_MS}ms`,
    '--deal-x': `${side * (12 + index * 3)}px`,
    '--deal-rotate': `${side * (4 + index)}deg`,
  } as CSSProperties
}

function formatSaved(value: string) {
  try {
    return new Date(value).toLocaleString('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return value
  }
}

/**
 * A standalone tarot ritual: question → spread → one shuffle → sequential draws
 * → reflection. It never reads or writes portrait data and stays a free tool.
 */
export function TarotTool({ user }: { user: SessionUser }) {
  const [topic, setTopic] = useState<TarotTopicId>('self')
  const [question, setQuestion] = useState('')
  const [spreadId, setSpreadId] = useState<TarotSpreadId>('three')
  const [allowReversed, setAllowReversed] = useState(false)
  const [deck, setDeck] = useState<ReturnType<typeof createShuffledDeck>>([])
  const [drawn, setDrawn] = useState<(DrawnTarotCard | null)[]>(() => Array(3).fill(null))
  const [notice, setNotice] = useState('')
  const [aiReading, setAiReading] = useState<TarotReading | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState('')
  const [shareQuestion, setShareQuestion] = useState(false)
  const [note, setNote] = useState('')
  const [journal, setJournal] = useState<JournalEntry[]>(() => readJournal(user.id))
  const [shuffleRun, setShuffleRun] = useState(0)
  const [shuffling, setShuffling] = useState(false)
  const [dealing, setDealing] = useState(false)
  const shuffleTimer = useRef<number | null>(null)
  const questionId = useId()
  const noteId = useId()
  const shareId = useId()

  useEffect(
    () => () => {
      if (shuffleTimer.current !== null) window.clearTimeout(shuffleTimer.current)
    },
    [],
  )

  const spread = TAROT_SPREADS.find((item) => item.id === spreadId) ?? TAROT_SPREADS[1]
  const complete = drawn.length === spread.positions.length && drawn.every(Boolean)
  const showDeck = shuffling || dealing || (!drawn.some(Boolean) && deck.length === 0)
  const localReading = useMemo(
    () =>
      complete
        ? buildLocalReading(drawn as DrawnTarotCard[], topicLabel(topic), question.trim())
        : null,
    [complete, drawn, topic, question],
  )

  const reset = useCallback((nextId: TarotSpreadId = spreadId) => {
    if (shuffleTimer.current !== null) window.clearTimeout(shuffleTimer.current)
    shuffleTimer.current = null
    const next = TAROT_SPREADS.find((item) => item.id === nextId) ?? TAROT_SPREADS[1]
    setDeck([])
    setDrawn(Array(next.positions.length).fill(null))
    setNotice('')
    setAiReading(null)
    setAiError('')
    setNote('')
    setShuffleRun((run) => run + 1)
    setShuffling(false)
    setDealing(false)
  }, [spreadId])

  const shuffle = () => {
    if (shuffleTimer.current !== null) window.clearTimeout(shuffleTimer.current)
    const shuffled = createShuffledDeck(allowReversed)
    const dealt = spread.positions.map((position, index) => ({
      card: shuffled[index].card,
      orientation: shuffled[index].orientation,
      position: position.label,
    }))
    setDeck(shuffled.slice(spread.positions.length))
    setDrawn(dealt)
    setNotice(
      'Колода из 22 старших арканов перемешана один раз. Карты сами разложатся по позициям — повторов не будет.',
    )
    setAiReading(null)
    setAiError('')
    setNote('')
    setShuffleRun((run) => run + 1)
    setShuffling(true)
    setDealing(true)
    shuffleTimer.current = window.setTimeout(() => {
      setShuffling(false)
      setDealing(false)
      shuffleTimer.current = null
    }, Math.max(900, dealDuration(spread.positions.length)))
  }

  const requestAi = async () => {
    if (!complete || aiBusy || !localReading) return
    setAiBusy(true)
    setAiError('')
    setAiReading(null)
    try {
      const reading = await fetchTarotReading(
        toTarotAiContext(
          drawn as DrawnTarotCard[],
          topicLabel(topic),
          question.trim(),
          spreadId,
          shareQuestion,
        ),
      )
      setAiReading(reading)
    } catch (cause) {
      setAiError(cause instanceof Error ? cause.message : 'Не удалось получить взгляд модели.')
    } finally {
      setAiBusy(false)
    }
  }

  const saveEntry = () => {
    if (!complete || !localReading) return
    const entry: JournalEntry = {
      id: newId(),
      saved_at: new Date().toISOString(),
      topic: topicLabel(topic),
      question: question.trim(),
      spread: spread.label,
      cards: drawn as DrawnTarotCard[],
      reading: localReading,
      note: note.trim(),
    }
    const next = [entry, ...journal].slice(0, JOURNAL_LIMIT)
    setJournal(next)
    writeJournal(user.id, next)
    setNotice('Расклад сохранён в дневник этого браузера.')
    setNote('')
  }

  const removeEntry = (id: string) => {
    const next = journal.filter((entry) => entry.id !== id)
    setJournal(next)
    writeJournal(user.id, next)
  }

  return (
    <section className="tarot" aria-labelledby="tarot-title">
      <div className="tarot-intro">
        <p className="eyebrow">Отдельный инструмент · бесплатно</p>
        <h3 id="tarot-title">Таро: символический расклад, а не четвёртая система</h3>
        <p>
          Здесь нет даты рождения, натальной карты и дизайна человека. Сейчас в колоде 22 старших
          аркана с фирменными картами: вы задаёте вопрос, перемешиваете колоду один раз и читаете
          выпавшие карты как повод посмотреть на ситуацию со стороны.
        </p>
      </div>

      <div className="tarot-setup">
        <fieldset className="tarot-field">
          <legend>Тема</legend>
          <div className="tarot-chips">
            {TAROT_TOPICS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="tarot-chip"
                aria-pressed={topic === item.id}
                onClick={() => {
                  setTopic(item.id)
                  setQuestion('')
                  reset()
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="tarot-field">
          <label htmlFor={questionId}>Вопрос — необязательно</label>
          <textarea
            id={questionId}
            className="tarot-question"
            rows={2}
            maxLength={180}
            placeholder={TAROT_TOPICS.find((item) => item.id === topic)?.placeholder}
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value)
              if (deck.length || drawn.some(Boolean)) reset()
            }}
          />
          <span className="tarot-counter">{question.length}/180</span>
        </div>

        <fieldset className="tarot-field">
          <legend>Расклад</legend>
          <div className="tarot-chips">
            {TAROT_SPREADS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="tarot-chip"
                aria-pressed={spreadId === item.id}
                onClick={() => {
                  setSpreadId(item.id)
                  reset(item.id)
                }}
              >
                {item.label} <span>{item.short}</span>
              </button>
            ))}
          </div>
          <p className="tarot-spread-hint">{spread.hint}</p>
        </fieldset>

        <label className="tarot-toggle">
          <input
            type="checkbox"
            checked={allowReversed}
            onChange={() => {
              setAllowReversed((value) => !value)
              reset()
            }}
          />
          <span>Учитывать перевёрнутые карты</span>
        </label>
      </div>

      <div className="tarot-actions">
        <button className="btn btn-primary" type="button" onClick={shuffle}>
          <Shuffle size={16} aria-hidden="true" /> Перемешать колоду
        </button>
        {(deck.length > 0 || drawn.some(Boolean)) && (
          <button className="btn btn-quiet" type="button" onClick={() => reset()}>
            <RotateCcw size={15} aria-hidden="true" /> Сбросить
          </button>
        )}
      </div>
      {showDeck && (
        <div
          className={`tarot-deck-stack${shuffling ? ' is-shuffling' : ''}${dealing ? ' is-dealing' : ''}${deck.length ? '' : ' is-idle'}`}
          key={shuffleRun}
          aria-hidden="true"
        >
          {Array.from({ length: DECK_CARDS }, (_, index) => (
            <span className="tarot-deck-card" key={index} style={deckCardStyle(index)}>
              <img src={TAROT_CARD_BACK_IMAGE} alt="" draggable={false} decoding="async" />
            </span>
          ))}
        </div>
      )}
      {notice && (
        <p className="tarot-notice" role="status">
          {notice}
        </p>
      )}

      <div
        className={`tarot-table tarot-layout-${spreadId}${dealing ? ' is-dealing' : ''}`}
        aria-label="Позиции расклада"
      >
        {spread.positions.map((position, index) => {
          const item = drawn[index]
          const reversed = item?.orientation === 'reversed'
          const orientation = reversed ? 'перевёрнутая' : 'прямая'
          const meaning = item ? cardMeaning(item.card, item.orientation) : ''
          return (
            <button
              key={`${spreadId}-${index}`}
              type="button"
              className={`tarot-card${item ? ' is-revealed' : ''}${reversed ? ' is-reversed' : ''}`}
              style={dealCardStyle(index)}
              aria-disabled={Boolean(item)}
              onPointerMove={tiltFromPointer}
              onPointerLeave={resetTilt}
              onPointerCancel={resetTilt}
              aria-label={
                item
                  ? `${position.label}: ${item.card.name}, ${orientation}. ${meaning}`
                  : `${position.label}: позиция расклада`
              }
            >
              <span className="tarot-card-stage">
                <span className="tarot-card-deal">
                  <span className="tarot-card-tilt">
                    <span className="tarot-card-inner">
                      <span className="tarot-face tarot-face-back" aria-hidden="true">
                        <img
                          className="tarot-card-image"
                          src={TAROT_CARD_BACK_IMAGE}
                          alt=""
                          decoding="async"
                          draggable={false}
                        />
                      </span>
                      <span className="tarot-face tarot-face-front" aria-hidden="true">
                        <img
                          className="tarot-card-image"
                          src={item ? tarotCardImage(item.card) : TAROT_CARD_BACK_IMAGE}
                          alt=""
                          decoding="async"
                          draggable={false}
                        />
                      </span>
                    </span>
                  </span>
                </span>
              </span>
              <span className="tarot-card-caption">
                <span className="tarot-card-label">{position.label}</span>
                {item ? (
                  <>
                    <strong>{item.card.name}</strong>
                    <span className="tarot-card-orientation">{orientation}</span>
                  </>
                ) : (
                  <span className="tarot-card-hint">{position.hint}</span>
                )}
              </span>
            </button>
          )
        })}
      </div>

      {complete && !dealing && localReading && (
        <div className="tarot-result" aria-live="polite">
          <p className="tarot-result-lead">{localReading.lead}</p>
          <div className="tarot-reading-grid">
            {localReading.cards.map((card) => (
              <article className="tarot-reading-card" key={card.position}>
                <span className="tarot-card-index">{card.position}</span>
                <p>{card.text}</p>
              </article>
            ))}
          </div>
          <div className="tarot-reading-notes">
            <p><strong>Связи.</strong> {localReading.connections}</p>
            <p><strong>Напряжение.</strong> {localReading.tension}</p>
            <div>
              <strong>Вопросы к себе</strong>
              <ul>
                {localReading.questions.map((questionItem) => (
                  <li key={questionItem}>{questionItem}</li>
                ))}
              </ul>
            </div>
            <p className="tarot-practice">{localReading.practice}</p>
          </div>

          <div className="tarot-ai">
            <label className="tarot-toggle" htmlFor={shareId}>
              <input
                id={shareId}
                type="checkbox"
                checked={shareQuestion}
                onChange={(event) => setShareQuestion(event.target.checked)}
              />
              <span>Передать формулировку вопроса модели (по умолчанию выключено)</span>
            </label>
            <button className="btn btn-quiet" type="button" onClick={requestAi} disabled={aiBusy}>
              <Sparkles size={16} aria-hidden="true" />
              {aiBusy ? 'Собираем взгляд…' : aiReading ? 'Обновить взгляд' : 'Дополнительный взгляд'}
            </button>
            <p className="tarot-privacy">
              Модель получает только тему, выпавшие карты и — если вы включили переключатель —
              вопрос без email, телефона и ссылок. Один запрос, без имени и данных аккаунта.
              Это символическая рефлексия, а не прогноз и не консультация.
            </p>
            {aiError && <p className="field-error" role="alert">{aiError}</p>}
            {aiReading && (
              <div className="tarot-ai-reading" key={aiReading.lead}>
                <p className="tarot-result-lead">{aiReading.lead}</p>
                <div className="tarot-reading-grid">
                  {aiReading.cards.map((card) => (
                    <article className="tarot-reading-card" key={card.position}>
                      <span className="tarot-card-index">{card.position}</span>
                      <p>{card.text}</p>
                    </article>
                  ))}
                </div>
                <div className="tarot-reading-notes">
                  <p><strong>Связи.</strong> {aiReading.connections}</p>
                  <p><strong>Напряжение.</strong> {aiReading.tension}</p>
                  <div>
                    <strong>Вопросы к себе</strong>
                    <ul>
                      {aiReading.questions.map((questionItem) => (
                        <li key={questionItem}>{questionItem}</li>
                      ))}
                    </ul>
                  </div>
                  <p className="tarot-practice">{aiReading.practice}</p>
                </div>
              </div>
            )}
          </div>

          <div className="tarot-journal-save">
            <label htmlFor={noteId}>Заметка к раскладу</label>
            <textarea
              id={noteId}
              className="tarot-question"
              rows={2}
              maxLength={500}
              placeholder="Что откликнулось? Что хочется проверить позже?"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <button className="btn btn-quiet" type="button" onClick={saveEntry}>
              Сохранить в дневник
            </button>
          </div>
        </div>
      )}

      {journal.length > 0 && (
        <details className="tarot-journal">
          <summary>Дневник раскладов · {journal.length}</summary>
          <p className="tarot-privacy">Хранится только в этом браузере, не отправляется на сервер.</p>
          <ol>
            {journal.map((entry) => (
              <li key={entry.id}>
                <div className="tarot-journal-head">
                  <strong>{entry.topic} · {entry.spread}</strong>
                  <span>{formatSaved(entry.saved_at)}</span>
                  <button
                    type="button"
                    className="tarot-journal-delete"
                    aria-label={`Удалить расклад от ${formatSaved(entry.saved_at)}`}
                    onClick={() => removeEntry(entry.id)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
                {entry.question && <p className="tarot-journal-question">Вопрос: {entry.question}</p>}
                <p className="tarot-journal-cards">
                  {entry.cards.map((item) => `${item.card.name} (${item.position})`).join(' · ')}
                </p>
                {entry.note && <p className="tarot-journal-note">Заметка: {entry.note}</p>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  )
}
