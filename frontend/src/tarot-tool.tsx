import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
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
const SHUFFLE_LEAD_MS = 520
const DEAL_STEP_MS = 90
const DEAL_DURATION_MS = 620
const DECK_SETTLE_MS = 240
const RETURN_STEP_MS = 70
const RETURN_DURATION_MS = 480
const RETURN_GAP_MS = 80
const REDUCED_RETURN_MS = 160

type Spin = { x: number; y: number; z: number }
type Flight = {
  x: number
  y: number
  midX: number
  midY: number
  rotation: number
  delay: number
}
type DragState = {
  index: number
  pointerId: number
  startX: number
  startY: number
  lastAngle: number
  base: Spin
  current: Spin
  moved: boolean
}
type PendingAction = 'reset' | 'shuffle'

function totalDealMs(positions: number) {
  return SHUFFLE_LEAD_MS + Math.max(0, positions - 1) * DEAL_STEP_MS + DEAL_DURATION_MS
}

function totalReturnMs(positions: number) {
  return Math.max(0, positions - 1) * RETURN_STEP_MS + RETURN_DURATION_MS
}

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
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

function cardStyle(
  index: number,
  spin: Spin,
  flight: Flight | null,
  duration = DEAL_DURATION_MS,
): CSSProperties {
  const side = index % 2 === 0 ? -1 : 1
  return {
    '--spin-x': `${spin.x.toFixed(2)}deg`,
    '--spin-y': `${spin.y.toFixed(2)}deg`,
    '--spin-z': `${spin.z.toFixed(2)}deg`,
    '--lift': '0px',
    '--fly-x': `${(flight?.x ?? 0).toFixed(1)}px`,
    '--fly-y': `${(flight?.y ?? 0).toFixed(1)}px`,
    '--fly-mid-x': `${(flight?.midX ?? 0).toFixed(1)}px`,
    '--fly-mid-y': `${(flight?.midY ?? 0).toFixed(1)}px`,
    '--fly-rotation': `${flight?.rotation ?? side * (5 + index * 2)}deg`,
    '--fly-delay': `${flight?.delay ?? SHUFFLE_LEAD_MS + index * DEAL_STEP_MS}ms`,
    '--fly-duration': `${duration}ms`,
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
  const [revealed, setRevealed] = useState<boolean[]>(() => Array(3).fill(false))
  const [spins, setSpins] = useState<Spin[]>(() => Array(3).fill({ x: 0, y: 0, z: 0 }))
  const [flight, setFlight] = useState<Flight[] | null>(null)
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
  const [returning, setReturning] = useState(false)
  const [deckVisible, setDeckVisible] = useState(true)
  const [deckSettling, setDeckSettling] = useState(false)
  const deckRef = useRef<HTMLDivElement | null>(null)
  const cardRefs = useRef<(HTMLSpanElement | null)[]>([])
  const timers = useRef<number[]>([])
  const dragRef = useRef<DragState | null>(null)
  const suppressClickRef = useRef(false)
  const pendingActionRef = useRef<PendingAction | null>(null)
  const pendingSpreadRef = useRef<TarotSpreadId | null>(null)
  const questionId = useId()
  const noteId = useId()
  const shareId = useId()

  const clearTimers = useCallback(() => {
    for (const timer of timers.current) window.clearTimeout(timer)
    timers.current = []
  }, [])

  useEffect(() => () => clearTimers(), [clearTimers])

  const spread = TAROT_SPREADS.find((item) => item.id === spreadId) ?? TAROT_SPREADS[1]
  const complete = drawn.length === spread.positions.length && drawn.every(Boolean)
  const allRevealed = complete && revealed.slice(0, spread.positions.length).every(Boolean)
  const showDeck = deckVisible || deckSettling || (!drawn.some(Boolean) && deck.length === 0)
  const busy = dealing || returning
  const localReading = useMemo(
    () =>
      complete
        ? buildLocalReading(drawn as DrawnTarotCard[], topicLabel(topic), question.trim())
        : null,
    [complete, drawn, topic, question],
  )

  const performReset = useCallback((nextId: TarotSpreadId = spreadId) => {
    const next = TAROT_SPREADS.find((item) => item.id === nextId) ?? TAROT_SPREADS[1]
    setDeck([])
    setDrawn(Array(next.positions.length).fill(null))
    setRevealed(Array(next.positions.length).fill(false))
    setSpins(Array(next.positions.length).fill({ x: 0, y: 0, z: 0 }))
    setFlight(null)
    setNotice('')
    setAiReading(null)
    setAiError('')
    setNote('')
    setShuffleRun((run) => run + 1)
    setShuffling(false)
    setDealing(false)
    setReturning(false)
    setDeckVisible(true)
    setDeckSettling(false)
  }, [spreadId])

  const performShuffle = useCallback(() => {
    const shuffled = createShuffledDeck(allowReversed)
    const dealt = spread.positions.map((position, index) => ({
      card: shuffled[index].card,
      orientation: shuffled[index].orientation,
      position: position.label,
    }))
    setDeck(shuffled.slice(spread.positions.length))
    setDrawn(dealt)
    setRevealed(Array(dealt.length).fill(false))
    setSpins(Array(dealt.length).fill({ x: 0, y: 0, z: 0 }))
    setFlight(null)
    setNotice(
      'Колода из 22 старших арканов перемешана один раз. Карты вылетают из колоды и ложатся по позициям.',
    )
    setAiReading(null)
    setAiError('')
    setNote('')
    setShuffleRun((run) => run + 1)
    setShuffling(true)
    setDealing(false)
    setReturning(false)
    setDeckVisible(true)
    setDeckSettling(false)
  }, [allowReversed, spread])

  const beginReturn = useCallback(
    (action: PendingAction, nextId?: TarotSpreadId) => {
      clearTimers()
      if (!drawn.some(Boolean)) {
        if (action === 'shuffle') performShuffle()
        else performReset(nextId)
        return
      }
      pendingActionRef.current = action
      pendingSpreadRef.current = nextId ?? null
      suppressClickRef.current = false
      dragRef.current = null
      setFlight(null)
      setDeckVisible(true)
      setDeckSettling(false)
      setShuffling(false)
      setDealing(false)
      setReturning(true)
      setNotice('Карты возвращаются в колоду…')
    },
    [clearTimers, drawn, performReset, performShuffle],
  )

  const reset = useCallback(
    (nextId: TarotSpreadId = spreadId) => {
      beginReturn('reset', nextId)
    },
    [beginReturn, spreadId],
  )

  const shuffle = () => beginReturn('shuffle')

  useLayoutEffect(() => {
    if (!shuffling || dealing || !drawn.some(Boolean)) return
    const deckRect = deckRef.current?.getBoundingClientRect()
    if (!deckRect) return
    const originX = deckRect.left + deckRect.width / 2
    const originY = deckRect.top + deckRect.height / 2
    const flights = drawn.map((_, index) => {
      const rect = cardRefs.current[index]?.getBoundingClientRect()
      const targetX = rect ? rect.left + rect.width / 2 : originX
      const targetY = rect ? rect.top + rect.height / 2 : originY
      const x = originX - targetX
      const y = originY - targetY
      return {
        x,
        y,
        midX: x * 0.52,
        midY: y * 0.52 - 34,
        rotation: (index % 2 === 0 ? -1 : 1) * (7 + index * 2),
        delay: SHUFFLE_LEAD_MS + index * DEAL_STEP_MS,
      }
    })
    setFlight(flights)
    setDealing(true)

    const total = totalDealMs(drawn.length)
    const finish = window.setTimeout(() => {
      setShuffling(false)
      setDealing(false)
      setDeckSettling(true)
      setNotice('Карты сданы. Нажмите на карту, чтобы открыть её, или зажмите и поверните.')
    }, total + 60)
    const settle = window.setTimeout(() => {
      setDeckVisible(false)
      setDeckSettling(false)
      setFlight(null)
    }, total + DECK_SETTLE_MS + 60)
    timers.current.push(finish, settle)
  }, [shuffleRun, shuffling, dealing, drawn])

  useLayoutEffect(() => {
    if (!returning) return
    const deckRect = deckRef.current?.getBoundingClientRect()
    if (!deckRect) return
    const originX = deckRect.left + deckRect.width / 2
    const originY = deckRect.top + deckRect.height / 2
    const flights = drawn.map((_, index) => {
      const rect = cardRefs.current[index]?.getBoundingClientRect()
      const targetX = rect ? rect.left + rect.width / 2 : originX
      const targetY = rect ? rect.top + rect.height / 2 : originY
      const x = originX - targetX
      const y = originY - targetY
      return {
        x,
        y,
        midX: x * 0.52,
        midY: y * 0.52 - 34,
        rotation: (index % 2 === 0 ? -1 : 1) * (7 + index * 2),
        delay: index * RETURN_STEP_MS,
      }
    })
    setFlight(flights)

    const total = reducedMotion() ? REDUCED_RETURN_MS : totalReturnMs(drawn.length)
    const finish = window.setTimeout(() => {
      const action = pendingActionRef.current
      const nextId = pendingSpreadRef.current
      pendingActionRef.current = null
      pendingSpreadRef.current = null
      setReturning(false)
      setFlight(null)
      if (action === 'shuffle') performShuffle()
      else performReset(nextId ?? undefined)
    }, total + RETURN_GAP_MS)
    timers.current.push(finish)
  }, [returning, drawn, performReset, performShuffle])

  const toggleReveal = (index: number) => {
    if (busy || !drawn[index]) return
    setRevealed((current) => current.map((value, position) => (position === index ? !value : value)))
  }

  const pointerAngle = (index: number, clientX: number, clientY: number) => {
    const rect = cardRefs.current[index]?.getBoundingClientRect()
    if (!rect) return 0
    return (
      (Math.atan2(clientY - (rect.top + rect.height / 2), clientX - (rect.left + rect.width / 2)) *
        180) /
      Math.PI
    )
  }

  const beginSpin = (index: number, event: PointerEvent<HTMLButtonElement>) => {
    if (busy || event.button !== 0 || !drawn[index]) return
    const base = spins[index] ?? { x: 0, y: 0, z: 0 }
    suppressClickRef.current = false
    dragRef.current = {
      index,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastAngle: pointerAngle(index, event.clientX, event.clientY),
      base,
      current: base,
      moved: false,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.classList.add('is-dragging')
    event.currentTarget.style.setProperty('--lift', '14px')
  }

  const moveSpin = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.hypot(dx, dy) > 6) {
      drag.moved = true
      suppressClickRef.current = true
    }
    const angle = pointerAngle(drag.index, event.clientX, event.clientY)
    let twist = angle - drag.lastAngle
    if (twist > 180) twist -= 360
    if (twist < -180) twist += 360
    drag.lastAngle = angle
    drag.current = {
      x: drag.base.x - dy * 0.85,
      y: drag.base.y + dx * 0.85,
      z: drag.base.z + twist,
    }
    event.currentTarget.style.setProperty('--spin-x', `${drag.current.x.toFixed(2)}deg`)
    event.currentTarget.style.setProperty('--spin-y', `${drag.current.y.toFixed(2)}deg`)
    event.currentTarget.style.setProperty('--spin-z', `${drag.current.z.toFixed(2)}deg`)
  }

  const endSpin = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (!cancelled) {
      const nextSpin = drag.current
      setSpins((current) => current.map((value, index) => (index === drag.index ? nextSpin : value)))
    }
    event.currentTarget.classList.remove('is-dragging')
    event.currentTarget.style.setProperty('--lift', '0px')
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    dragRef.current = null
  }

  const requestAi = async () => {
    if (!allRevealed || busy || aiBusy || !localReading) return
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
    if (!allRevealed || !localReading) return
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
        <h3 id="tarot-title">Таро: вопрос и выпавшие карты</h3>
        <p>
          В колоде 22 старших аркана с фирменными картами: вы задаёте вопрос, перемешиваете колоду
          один раз и читаете выпавшие карты как повод посмотреть на ситуацию со стороны.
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
                disabled={busy}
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
            disabled={busy}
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
                disabled={busy}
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
            disabled={busy}
            onChange={() => {
              setAllowReversed((value) => !value)
              reset()
            }}
          />
          <span>Учитывать перевёрнутые карты</span>
        </label>
      </div>

      <div className="tarot-actions">
        <button className="btn btn-primary" type="button" onClick={shuffle} disabled={busy}>
          <Shuffle size={16} aria-hidden="true" /> Перемешать колоду
        </button>
        {(deck.length > 0 || drawn.some(Boolean)) && (
          <button className="btn btn-quiet" type="button" onClick={() => reset()} disabled={busy}>
            <RotateCcw size={15} aria-hidden="true" /> Сбросить
          </button>
        )}
      </div>
      {showDeck && (
        <div
          ref={deckRef}
          className={`tarot-deck-stack${shuffling ? ' is-shuffling' : ''}${dealing ? ' is-dealing' : ''}${returning ? ' is-receiving' : ''}${deckSettling ? ' is-settling' : ''}${deck.length ? '' : ' is-idle'}`}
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
        className={`tarot-table tarot-layout-${spreadId}${dealing ? ' is-dealing' : ''}${returning ? ' is-returning' : ''}`}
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
              className={`tarot-card${item && revealed[index] ? ' is-revealed' : ''}${reversed ? ' is-reversed' : ''}`}
              style={cardStyle(
                index,
                spins[index] ?? { x: 0, y: 0, z: 0 },
                flight?.[index] ?? null,
                returning ? RETURN_DURATION_MS : DEAL_DURATION_MS,
              )}
              aria-pressed={Boolean(item) && revealed[index]}
              onPointerDown={(event) => beginSpin(index, event)}
              onPointerMove={moveSpin}
              onPointerUp={(event) => endSpin(event)}
              onPointerCancel={(event) => endSpin(event, true)}
              onLostPointerCapture={(event) => endSpin(event)}
              onClick={() => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false
                  return
                }
                toggleReveal(index)
              }}
              aria-label={
                item
                  ? `${position.label}: ${revealed[index] ? `${item.card.name}, ${orientation}. ${meaning}. Нажмите, чтобы закрыть.` : 'карта лицом вниз. Нажмите, чтобы открыть.'} Зажмите и тяните, чтобы повернуть.`
                  : `${position.label}: позиция расклада`
              }
            >
              <span
                ref={(node) => {
                  cardRefs.current[index] = node
                }}
                className="tarot-card-stage"
              >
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
                {item && revealed[index] ? (
                  <>
                    <strong>{item.card.name}</strong>
                    <span className="tarot-card-orientation">{orientation}</span>
                  </>
                ) : item ? (
                  <span className="tarot-card-hint">Открыть</span>
                ) : (
                  <span className="tarot-card-hint">{position.hint}</span>
                )}
              </span>
            </button>
          )
        })}
      </div>

      {allRevealed && !busy && localReading && (
        <div className="tarot-result" aria-live="polite" data-board-source="tarot" data-board-section="Расклад">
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
            </p>
            {aiError && <p className="field-error" role="alert">{aiError}</p>}
            {aiReading && (
              <div className="tarot-ai-reading" key={aiReading.lead} data-board-source="tarot" data-board-section="Дополнительный взгляд">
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
