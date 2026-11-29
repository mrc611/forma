import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'

export type Quote = {
  id: string
  text: string
  section: string
  system: string
  rank: number
}

const ROTATE_MS = 8000
const SWIPE_THRESHOLD = 42

export function QuoteRotator({ quotes }: { quotes: Quote[] }) {
  const ordered = [...quotes].sort((a, b) => a.rank - b.rank)
  const count = ordered.length
  const [index, setIndex] = useState(0)
  const [interacting, setInteracting] = useState(false)
  const [paused, setPaused] = useState(false)
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const [announcement, setAnnouncement] = useState('')
  const gesture = useRef<{ x: number; y: number; id: number } | null>(null)

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    if (paused || interacting || reduced || count < 2) return
    const timer = window.setInterval(() => {
      if (document.hidden || document.body.classList.contains('sheet-open')) return
      setIndex((current) => (current + 1) % count)
    }, ROTATE_MS)
    return () => window.clearInterval(timer)
  }, [count, index, interacting, paused, reduced])

  const quote = ordered[index % count]
  if (!quote) return null

  const step = (delta: number) => {
    const next = (index + delta + count) % count
    setIndex(next)
    setAnnouncement(`Фрагмент ${next + 1} из ${count}. ${ordered[next].text}`)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    gesture.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = gesture.current
    gesture.current = null
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) < Math.abs(dy) * 1.2) return
    step(dx < 0 ? 1 : -1)
  }

  const onPointerCancel = () => {
    gesture.current = null
  }

  return (
    <figure
      className="sample-card"
      aria-roledescription="карусель"
      aria-label="Фрагменты портрета"
    >
      <div
        className="quote-stage"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onMouseEnter={() => setInteracting(true)}
        onMouseLeave={() => setInteracting(false)}
        onFocusCapture={() => setInteracting(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setInteracting(false)
          }
        }}
      >
        {ordered.map((item) => (
          <blockquote className="quote-sizer" key={item.id} aria-hidden="true">
            {item.text}
          </blockquote>
        ))}
        <blockquote className="quote-live" id="quote-live" key={quote.id}>
          {quote.text}
        </blockquote>
      </div>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>

      <figcaption className="quote-aside">
        <div>
          <p className="quote-meta">
            Фрагмент раздела «{quote.section}» · {quote.system}
          </p>
          <div className="quote-dots" aria-hidden="true">
            {ordered.map((item, dotIndex) => (
              <span key={item.id} className={dotIndex === index % count ? 'is-active' : ''} />
            ))}
          </div>
        </div>
        <div className="quote-controls" role="group" aria-label="Навигация по фрагментам">
          <button
            className="quote-btn"
            type="button"
            onClick={() => step(-1)}
            aria-label="Предыдущий фрагмент"
            aria-controls="quote-live"
          >
            <ArrowLeft size={17} aria-hidden="true" />
          </button>
          <button
            className="quote-btn"
            type="button"
            onClick={() => step(1)}
            aria-label="Следующий фрагмент"
            aria-controls="quote-live"
          >
            <ArrowRight size={17} aria-hidden="true" />
          </button>
          {!reduced && count > 1 && (
            <button
              className="quote-btn quote-toggle"
              type="button"
              onClick={() => setPaused((current) => !current)}
              aria-pressed={paused}
            >
              {paused ? 'Продолжить' : 'Пауза'}
            </button>
          )}
        </div>
      </figcaption>
    </figure>
  )
}
