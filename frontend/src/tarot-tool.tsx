import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import { ChevronLeft, ChevronRight, Eye, RotateCcw, Shuffle, Sparkles, Trash2, X } from 'lucide-react'
import { gsap } from 'gsap'
import { createBoardItem, fetchTarotReading } from './api'
import { SelectionMenu } from './selection-menu'
import {
  TAROT_CARD_BACK_IMAGE,
  TAROT_DECK,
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
import type { BoardSelectionMeta, SessionUser } from './types'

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

type Spin = { x: number; y: number; z: number }
type Focus = { rail: number; spread: number }
type Metrics = { width: number; height: number; cardWidth: number; radius: number }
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

const JOURNAL_KEY = 'forma.tarot.journal.v1'
const JOURNAL_LIMIT = 20
const RAIL_COUNT = TAROT_DECK.length

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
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
    // A blocked storage must not break the reading itself.
  }
}

function newId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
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

function deckCard(index: number) {
  return index % 2 === 0 ? -1 : 1
}

/**
 * Full-viewport tarot ritual. The deck is the 22 major arcana only; it is
 * shuffled once, dealt from that queue and never linked to portrait data.
 * The card rail and the spread use the same GSAP cylindrical travel as the
 * reference effect: the centred card stays straight, its neighbours warp.
 */
export function TarotTool({ user, onClose }: { user: SessionUser; onClose: () => void }) {
  const [topic, setTopic] = useState<TarotTopicId>('self')
  const [question, setQuestion] = useState('')
  const [spreadId, setSpreadId] = useState<TarotSpreadId>('three')
  const [allowReversed, setAllowReversed] = useState(false)
  const [deck, setDeck] = useState<ReturnType<typeof createShuffledDeck>>([])
  const [drawn, setDrawn] = useState<(DrawnTarotCard | null)[]>(() => Array(3).fill(null))
  const [revealed, setRevealed] = useState<boolean[]>(() => Array(3).fill(false))
  const [spins, setSpins] = useState<Spin[]>(() => Array(3).fill({ x: 0, y: 0, z: 0 }))
  const [notice, setNotice] = useState('')
  const [aiReading, setAiReading] = useState<TarotReading | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState('')
  const [shareQuestion, setShareQuestion] = useState(false)
  const [note, setNote] = useState('')
  const [journal, setJournal] = useState<JournalEntry[]>(() => readJournal(user.id))
  const [phase, setPhase] = useState<'deck' | 'spread'>('deck')
  const [dealing, setDealing] = useState(false)
  const [returning, setReturning] = useState(false)
  const [readingOpen, setReadingOpen] = useState(false)
  const [activeCard, setActiveCard] = useState(0)
  const [shuffleRun, setShuffleRun] = useState(0)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const railRef = useRef<HTMLDivElement | null>(null)
  const railCardRefs = useRef<(HTMLSpanElement | null)[]>([])
  const railFaceRefs = useRef<(HTMLSpanElement | null)[]>([])
  const spreadRef = useRef<HTMLDivElement | null>(null)
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([])
  const dealRefs = useRef<(HTMLSpanElement | null)[]>([])
  const tiltRefs = useRef<(HTMLSpanElement | null)[]>([])
  const timelineRef = useRef<gsap.core.Timeline | null>(null)
  const focusRef = useRef<Focus>({ rail: (RAIL_COUNT - 1) / 2, spread: 1 })
  const metricsRef = useRef<Metrics>({ width: 0, height: 0, cardWidth: 88, radius: 520 })
  const dragRef = useRef<DragState | null>(null)
  const suppressClickRef = useRef(false)
  const pendingActionRef = useRef<PendingAction | null>(null)
  const pendingSpreadRef = useRef<TarotSpreadId | null>(null)
  const busyRef = useRef(false)
  const phaseRef = useRef(phase)
  const drawnRef = useRef(drawn)
  const questionId = useId()
  const noteId = useId()
  const shareId = useId()

  busyRef.current = dealing || returning
  phaseRef.current = phase
  drawnRef.current = drawn

  const spread = TAROT_SPREADS.find((item) => item.id === spreadId) ?? TAROT_SPREADS[1]
  const complete = drawn.length === spread.positions.length && drawn.every(Boolean)
  const allRevealed = complete && revealed.slice(0, spread.positions.length).every(Boolean)
  const busy = dealing || returning
  const localReading = useMemo(
    () =>
      complete
        ? buildLocalReading(drawn as DrawnTarotCard[], topicLabel(topic), question.trim())
        : null,
    [complete, drawn, topic, question],
  )

  const layoutRail = useCallback(() => {
    const { radius, cardWidth, width } = metricsRef.current
    const step = clamp(cardWidth / Math.max(radius, 1), 0.11, 0.3)
    const visibleLimit = width < 560 ? 3.1 : 5.1
    railCardRefs.current.forEach((element, index) => {
      if (!element) return
      const distance = index - focusRef.current.rail
      const angle = distance * step
      const visible = Math.abs(distance) <= visibleLimit
      gsap.set(element, {
        x: Math.sin(angle) * radius,
        y: Math.abs(distance) * 8,
        z: (Math.cos(angle) - 1) * radius,
        rotationY: (-angle * 180) / Math.PI,
        rotationZ: distance * 0.7,
        scale: Math.max(0.56, 1 - Math.abs(distance) * 0.05),
        opacity: visible ? Math.max(0.28, 1 - Math.abs(distance) * 0.14) : 0,
        zIndex: Math.round(200 - Math.abs(distance) * 20),
        transformOrigin: '50% 50%',
        force3D: true,
      })
    })
  }, [])

  const layoutSpread = useCallback(() => {
    const count = drawnRef.current.length
    if (!count) return
    const { radius, cardWidth, width } = metricsRef.current
    const factor = width < 560 ? 1.8 : 1.25
    const maxStep = width < 560 ? 0.13 : 0.2
    const step = clamp(cardWidth / (radius * factor), 0.06, maxStep)
    cardRefs.current.slice(0, count).forEach((element, index) => {
      if (!element) return
      const distance = index - focusRef.current.spread
      const angle = distance * step
      const focused = Math.abs(distance) < 0.5
      gsap.set(element, {
        x: Math.sin(angle) * radius,
        y: Math.abs(distance) * 6,
        z: (Math.cos(angle) - 1) * radius + (focused ? 190 : 0),
        rotationY: (-angle * 180) / Math.PI,
        rotationZ: distance * 0.35,
        scale: focused ? 1.12 : Math.max(0.74, 1 - Math.abs(distance) * 0.045),
        opacity: Math.abs(distance) > count / 2 + 1 ? 0 : 1,
        zIndex: Math.round(240 - Math.abs(distance) * 10),
        transformOrigin: '50% 50%',
        force3D: true,
      })
    })
  }, [])

  const measure = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    const width = stage.clientWidth
    const height = stage.clientHeight
    const cardWidth = railCardRefs.current[0]?.offsetWidth || cardRefs.current[0]?.offsetWidth || 88
    metricsRef.current = { width, height, cardWidth, radius: Math.max(220, width * 0.64) }
    layoutRail()
    layoutSpread()
  }, [layoutRail, layoutSpread])

  useLayoutEffect(() => {
    measure()
    const stage = stageRef.current
    if (!stage || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [measure, spreadId, drawn.length])

  const stepFocus = useCallback(
    (amount: number) => {
      const key = phaseRef.current === 'deck' ? 'rail' : 'spread'
      const maximum = key === 'rail' ? RAIL_COUNT - 1 : Math.max(0, drawnRef.current.length - 1)
      const target = clamp(focusRef.current[key] + amount, 0, maximum)
      if (reducedMotion()) {
        focusRef.current[key] = target
        if (key === 'rail') layoutRail()
        else {
          layoutSpread()
          setActiveCard(clamp(Math.round(target), 0, maximum))
        }
        return
      }
      gsap.to(focusRef.current, {
        [key]: target,
        duration: 0.45,
        ease: 'power2.out',
        overwrite: 'auto',
        onUpdate: () => (key === 'rail' ? layoutRail() : layoutSpread()),
        onComplete: () => {
          if (key === 'spread') setActiveCard(clamp(Math.round(focusRef.current.spread), 0, maximum))
        },
      })
    },
    [layoutRail, layoutSpread],
  )

  const focusCard = useCallback(
    (index: number) => {
      if (phaseRef.current !== 'spread') return
      const maximum = Math.max(0, drawnRef.current.length - 1)
      const target = clamp(index, 0, maximum)
      if (reducedMotion()) {
        focusRef.current.spread = target
        layoutSpread()
        return
      }
      gsap.to(focusRef.current, {
        spread: target,
        duration: 0.4,
        ease: 'power3.out',
        overwrite: 'auto',
        onUpdate: layoutSpread,
      })
    },
    [layoutSpread],
  )

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (event: WheelEvent) => {
      if (busyRef.current) return
      event.preventDefault()
      stepFocus(event.deltaY > 0 ? 0.65 : -0.65)
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [stepFocus])

  useEffect(() => {
    spins.forEach((spin, index) => {
      const element = tiltRefs.current[index]
      if (!element) return
      gsap.set(element, {
        rotationX: spin.x,
        rotationY: spin.y,
        rotationZ: spin.z,
        z: 0,
        transformOrigin: '50% 50%',
      })
    })
  }, [spins, drawn.length, shuffleRun])

  useEffect(() => {
    if (!readingOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setReadingOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [readingOpen])

  useEffect(
    () => () => {
      timelineRef.current?.kill()
      gsap.killTweensOf(focusRef.current)
    },
    [],
  )

  const performReset = useCallback(
    (nextId: TarotSpreadId = spreadId) => {
      timelineRef.current?.kill()
      timelineRef.current = null
      const next = TAROT_SPREADS.find((item) => item.id === nextId) ?? TAROT_SPREADS[1]
      setDeck([])
      setDrawn(Array(next.positions.length).fill(null))
      setRevealed(Array(next.positions.length).fill(false))
      setSpins(Array(next.positions.length).fill({ x: 0, y: 0, z: 0 }))
      setNotice('')
      setAiReading(null)
      setAiError('')
      setNote('')
      setReadingOpen(false)
      setPhase('deck')
      phaseRef.current = 'deck'
      setDealing(false)
      setReturning(false)
      setActiveCard(0)
      focusRef.current = { rail: (RAIL_COUNT - 1) / 2, spread: Math.max(0, (next.positions.length - 1) / 2) }
      setShuffleRun((run) => run + 1)
      if (railRef.current) gsap.set(railRef.current, { autoAlpha: 1 })
      if (spreadRef.current) gsap.set(spreadRef.current, { autoAlpha: 0 })
      gsap.set(railFaceRefs.current.filter(Boolean), { clearProps: 'x,y,z,rotation,scale' })
      gsap.set(dealRefs.current.filter(Boolean), { clearProps: 'x,y,z,rotation,scale,opacity' })
      window.requestAnimationFrame(measure)
    },
    [measure, spreadId],
  )

  const performShuffle = useCallback(() => {
    const shuffled = createShuffledDeck(allowReversed)
    setDeck(shuffled)
    setDrawn(
      spread.positions.map((position, index) => ({
        card: shuffled[index].card,
        orientation: shuffled[index].orientation,
        position: position.label,
      })),
    )
    setRevealed(Array(spread.positions.length).fill(false))
    setSpins(Array(spread.positions.length).fill({ x: 0, y: 0, z: 0 }))
    setNotice('Колода из 22 старших арканов перемешана один раз. Карты идут по дуге и ложатся в расклад.')
    setAiReading(null)
    setAiError('')
    setNote('')
    setReadingOpen(false)
    setPhase('deck')
    phaseRef.current = 'deck'
    setReturning(false)
    setDealing(true)
    setActiveCard(0)
    focusRef.current = { ...focusRef.current, spread: Math.max(0, (spread.positions.length - 1) / 2) }
    setShuffleRun((run) => run + 1)
  }, [allowReversed, spread])

  useLayoutEffect(() => {
    if (!dealing || !drawn.some(Boolean)) return
    const rail = railRef.current
    const spreadElement = spreadRef.current
    if (!rail || !spreadElement) return
    gsap.set(rail, { autoAlpha: 1 })
    gsap.set(spreadElement, { autoAlpha: 1 })
    measure()

    const finish = () => {
      timelineRef.current = null
      setDealing(false)
      setPhase('spread')
      phaseRef.current = 'spread'
      setActiveCard(clamp(Math.round(focusRef.current.spread), 0, drawn.length - 1))
      gsap.to(rail, { autoAlpha: 0, duration: reducedMotion() ? 0 : 0.3, ease: 'power2.out' })
      setNotice('Карты сданы. Нажмите на карту, чтобы открыть её, или зажмите и поверните.')
    }

    if (reducedMotion()) {
      gsap.set(focusRef.current, {
        rail: (RAIL_COUNT - 1) / 2,
        spread: Math.max(0, (drawn.length - 1) / 2),
      })
      layoutRail()
      layoutSpread()
      gsap.set(dealRefs.current.filter(Boolean), { clearProps: 'x,y,z,rotation,scale,opacity' })
      const timer = window.setTimeout(finish, 120)
      return () => window.clearTimeout(timer)
    }

    const timeline = gsap.timeline({ onComplete: finish })
    timelineRef.current = timeline
    timeline.to(
      focusRef.current,
      { rail: RAIL_COUNT - 1, duration: 0.8, ease: 'power2.inOut', onUpdate: layoutRail },
      0,
    )
    timeline.to(
      railFaceRefs.current.filter(Boolean),
      {
        y: () => gsap.utils.random(-24, 24),
        rotation: () => gsap.utils.random(-14, 14),
        scale: () => gsap.utils.random(0.94, 1.04),
        duration: 0.18,
        stagger: { each: 0.01, from: 'center' },
        yoyo: true,
        repeat: 1,
        ease: 'sine.inOut',
      },
      0,
    )
    timeline.to(focusRef.current, {
      rail: (RAIL_COUNT - 1) / 2,
      duration: 0.52,
      ease: 'power3.out',
      onUpdate: layoutRail,
    })
    gsap.set(focusRef.current, { spread: Math.max(0, (drawn.length - 1) / 2) })
    layoutSpread()
    const dealStart = timeline.duration() - 0.12

    drawn.forEach((_, index) => {
      const element = dealRefs.current[index]
      const from = railCardRefs.current[index]?.getBoundingClientRect()
      const to = element?.getBoundingClientRect()
      if (!element || !from || !to) return
      const x = from.left + from.width / 2 - (to.left + to.width / 2)
      const y = from.top + from.height / 2 - (to.top + to.height / 2)
      const rotation = deckCard(index) * (10 + index * 2)
      gsap.set(element, { x, y, z: 130, rotation, scale: 0.55, opacity: 0, force3D: true })
      timeline.to(
        element,
        { x: 0, y: 0, z: 0, rotation: 0, scale: 1, opacity: 1, duration: 0.62, ease: 'power3.out' },
        dealStart + index * 0.075,
      )
    })

    return () => {
      timeline.kill()
      if (timelineRef.current === timeline) timelineRef.current = null
    }
  }, [dealing, shuffleRun, drawn, measure, layoutRail, layoutSpread])

  const beginReturn = useCallback(
    (action: PendingAction, nextId?: TarotSpreadId) => {
      if (!drawn.some(Boolean)) {
        if (action === 'shuffle') performShuffle()
        else performReset(nextId)
        return
      }
      timelineRef.current?.kill()
      pendingActionRef.current = action
      pendingSpreadRef.current = nextId ?? null
      suppressClickRef.current = false
      dragRef.current = null
      setReadingOpen(false)
      setReturning(true)
      setNotice('Карты возвращаются в колоду…')
    },
    [drawn, performReset, performShuffle],
  )

  const reset = useCallback(
    (nextId: TarotSpreadId = spreadId) => beginReturn('reset', nextId),
    [beginReturn, spreadId],
  )

  const shuffle = useCallback(() => beginReturn('shuffle'), [beginReturn])

  useLayoutEffect(() => {
    if (!returning) return
    const rail = railRef.current
    if (!rail) return
    gsap.set(rail, { autoAlpha: 1 })

    const finish = () => {
      timelineRef.current = null
      const action = pendingActionRef.current
      const nextId = pendingSpreadRef.current
      pendingActionRef.current = null
      pendingSpreadRef.current = null
      setReturning(false)
      if (action === 'shuffle') performShuffle()
      else performReset(nextId ?? undefined)
    }

    if (reducedMotion()) {
      const timer = window.setTimeout(finish, 120)
      return () => window.clearTimeout(timer)
    }

    const timeline = gsap.timeline({ onComplete: finish })
    timelineRef.current = timeline
    drawn.forEach((_, index) => {
      const element = dealRefs.current[index]
      const from = element?.getBoundingClientRect()
      const to = railCardRefs.current[index]?.getBoundingClientRect()
      if (!element || !from || !to) return
      const x = to.left + to.width / 2 - (from.left + from.width / 2)
      const y = to.top + to.height / 2 - (from.top + from.height / 2)
      gsap.set(element, { x: 0, y: 0, z: 0, rotation: 0, scale: 1, opacity: 1 })
      timeline.to(
        element,
        {
          x,
          y,
          z: 140,
          rotation: deckCard(index) * (10 + index * 2),
          scale: 0.55,
          opacity: 0,
          duration: 0.44,
          ease: 'power2.in',
        },
        index * 0.045,
      )
    })
    return () => {
      timeline.kill()
      if (timelineRef.current === timeline) timelineRef.current = null
    }
  }, [returning, drawn, performReset, performShuffle])

  const toggleReveal = useCallback(
    (index: number) => {
      if (busyRef.current || !drawn[index]) return
      setActiveCard(index)
      focusCard(index)
      if (revealed[index] && activeCard !== index) return
      setRevealed((current) => current.map((value, position) => (position === index ? !value : value)))
    },
    [activeCard, drawn, focusCard, revealed],
  )

  const revealAll = useCallback(() => {
    if (busyRef.current || !drawn.some(Boolean)) return
    setRevealed(drawn.map(Boolean))
    setActiveCard(-1)
    setNotice('Все карты открыты. Нажмите на карту, чтобы увидеть значение рядом с ней.')
  }, [drawn])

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
    const tilt = tiltRefs.current[index]
    if (tilt) gsap.to(tilt, { z: 16, duration: reducedMotion() ? 0 : 0.16, ease: 'power2.out' })
  }

  const moveSpin = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.hypot(dx, dy) > 6) drag.moved = true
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
    const tilt = tiltRefs.current[drag.index]
    if (tilt) {
      gsap.set(tilt, {
        rotationX: drag.current.x,
        rotationY: drag.current.y,
        rotationZ: drag.current.z,
        z: 16,
      })
    }
  }

  const endSpin = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (drag.moved) suppressClickRef.current = true
    if (!cancelled) {
      const nextSpin = drag.current
      setSpins((current) => current.map((value, index) => (index === drag.index ? nextSpin : value)))
    }
    const tilt = tiltRefs.current[drag.index]
    if (tilt) gsap.to(tilt, { z: 0, duration: reducedMotion() ? 0 : 0.18, ease: 'power2.out' })
    event.currentTarget.classList.remove('is-dragging')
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

  const saveToBoard = async (text: string, meta: BoardSelectionMeta) => {
    const clean = text.replace(/\s+/g, ' ').trim()
    if (!clean) return
    try {
      await createBoardItem({
        kind: 'thought',
        title: clean.slice(0, 70),
        note: '',
        status: 'new',
        source: meta.source,
        source_section: meta.source_section.slice(0, 120),
        quote: clean.slice(0, 2000),
        parent_id: null,
        position: { x: 32, y: 32 },
      })
      setNotice('Фрагмент сохранён на доску.')
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'Не удалось сохранить фрагмент на доску.')
    }
  }

  return (
    <section className="tarot-studio" aria-labelledby="tarot-title">
      <header className="tarot-studio__header">
        <div className="tarot-studio__identity">
          <p className="eyebrow">Отдельный инструмент · бесплатно</p>
          <h1 id="tarot-title">Таро</h1>
        </div>
        <p className="tarot-studio__lead">
          22 старших аркана. Вопрос, одно перемешивание и карты как повод посмотреть на ситуацию
          со стороны — без прогнозов и гарантий.
        </p>
        <button className="tarot-studio__back" type="button" onClick={onClose}>
          <X size={18} aria-hidden="true" /> В кабинет
        </button>
      </header>

      <div className="tarot-studio__body">
        <aside className="tarot-console" aria-label="Настройки расклада">
          <div className="tarot-console__inner">
            <div className="tarot-field">
              <span className="tarot-console__label">Тема</span>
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
            </div>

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
                    {item.short}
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
              <span>Перевёрнутые карты</span>
            </label>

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
          </div>
        </aside>

        <div className="tarot-stage" ref={stageRef}>
          <div className="tarot-stage__meta">
            <span>{phase === 'deck' ? 'Колода · 22 аркана' : spread.label}</span>
            <span>{phase === 'deck' ? 'Прокрутите или стрелки — колода едет по дуге' : 'Откройте карту — значение появится рядом с ней'}</span>
          </div>

          <div className="tarot-rail" ref={railRef} aria-hidden="true">
            {TAROT_DECK.map((card, index) => (
              <span className="tarot-rail-card" key={card.id} ref={(node) => { railCardRefs.current[index] = node }}>
                <span className="tarot-rail-card__face" ref={(node) => { railFaceRefs.current[index] = node }}>
                  <img src={TAROT_CARD_BACK_IMAGE} alt="" draggable={false} decoding="async" />
                </span>
              </span>
            ))}
          </div>

          <div className="tarot-spread" ref={spreadRef} data-spread={spreadId} aria-label="Позиции расклада">
            {spread.positions.map((position, index) => {
              const item = drawn[index]
              const reversed = item?.orientation === 'reversed'
              const orientation = reversed ? 'перевёрнутая' : 'прямая'
              const meaning = item ? cardMeaning(item.card, item.orientation) : ''
              const current = activeCard === index
              return (
                <button
                  key={`${spreadId}-${index}`}
                  ref={(node) => { cardRefs.current[index] = node }}
                  type="button"
                  className={`tarot-card${item && revealed[index] ? ' is-revealed' : ''}${reversed ? ' is-reversed' : ''}${current ? ' is-current' : ''}`}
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
                  aria-pressed={Boolean(item) && revealed[index]}
                  aria-label={
                    item
                      ? `${position.label}: ${revealed[index] ? `${item.card.name}, ${orientation}. ${meaning}. Нажмите, чтобы закрыть.` : 'карта лицом вниз. Нажмите, чтобы открыть.'} Зажмите и тяните, чтобы повернуть.`
                      : `${position.label}: позиция расклада`
                  }
                >
                  <span className="tarot-card-stage">
                    <span className="tarot-card-deal" ref={(node) => { dealRefs.current[index] = node }}>
                      <span className="tarot-card-tilt" ref={(node) => { tiltRefs.current[index] = node }}>
                        <span className="tarot-card-inner">
                          <span className="tarot-face tarot-face-back" aria-hidden="true">
                            <img className="tarot-card-image" src={TAROT_CARD_BACK_IMAGE} alt="" decoding="async" draggable={false} />
                          </span>
                          <span className="tarot-face tarot-face-front" aria-hidden="true">
                            <img className="tarot-card-image" src={item ? tarotCardImage(item.card) : TAROT_CARD_BACK_IMAGE} alt="" decoding="async" draggable={false} />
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
                  {item && revealed[index] && activeCard === index && (
                    <span className="tarot-card-meaning" role="note">
                      <span className="tarot-card-meaning__label">
                        {item.card.name} · {orientation}
                      </span>
                      <span className="tarot-card-meaning__copy">
                        {localReading?.cards[index]?.text ?? `${cardMeaning(item.card, item.orientation)} ${item.card.question}`}
                      </span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="tarot-stage__controls">
            <button
              type="button"
              className="btn btn-quiet tarot-stage__reveal-all"
              onClick={revealAll}
              disabled={phase !== 'spread' || busy || !drawn.some(Boolean) || allRevealed}
            >
              <Eye size={16} aria-hidden="true" /> Открыть все
            </button>
            <button
              type="button"
              className="tarot-stage__step"
              aria-label="Предыдущая карта"
              disabled={busy}
              onClick={() => stepFocus(-1)}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={phase !== 'spread' || busy || !drawn[activeCard]}
              onClick={() => toggleReveal(activeCard)}
            >
              {revealed[activeCard] ? 'Закрыть карту' : 'Открыть карту'}
            </button>
            <button
              type="button"
              className="tarot-stage__step"
              aria-label="Следующая карта"
              disabled={busy}
              onClick={() => stepFocus(1)}
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>

          {notice && <p className="tarot-notice" role="status">{notice}</p>}
          {allRevealed && !busy && (
            <button className="btn btn-primary tarot-stage__read" type="button" onClick={() => setReadingOpen(true)}>
              Прочитать расклад
            </button>
          )}
        </div>
      </div>

      {readingOpen && allRevealed && localReading && (
        <section className="tarot-reading-sheet" aria-label="Разбор расклада">
          <div className="tarot-reading-sheet__head">
            <div>
              <p className="eyebrow">Разбор</p>
              <h2>Что показал расклад</h2>
            </div>
            <button
              type="button"
              className="tarot-sheet-close"
              aria-label="Закрыть разбор"
              onClick={() => setReadingOpen(false)}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>

          <div className="tarot-reading-sheet__body" data-board-source="tarot" data-board-section="Расклад">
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
                  {localReading.questions.map((item) => <li key={item}>{item}</li>)}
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
              <button className="btn btn-quiet" type="button" onClick={() => void requestAi()} disabled={aiBusy}>
                <Sparkles size={16} aria-hidden="true" />
                {aiBusy ? 'Собираем взгляд…' : aiReading ? 'Обновить взгляд' : 'Дополнительный взгляд'}
              </button>
              <p className="tarot-privacy">
                Модель получает только тему, выпавшие карты и — если вы включили переключатель —
                вопрос без email, телефона и ссылок. Один запрос, без имени и данных аккаунта.
              </p>
              {aiError && <p className="field-error" role="alert">{aiError}</p>}
              {aiReading && (
                <div className="tarot-ai-reading" key={aiReading.lead} data-board-section="Дополнительный взгляд">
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
                        {aiReading.questions.map((item) => <li key={item}>{item}</li>)}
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
          </div>
        </section>
      )}

      <SelectionMenu onSave={saveToBoard} />
    </section>
  )
}
