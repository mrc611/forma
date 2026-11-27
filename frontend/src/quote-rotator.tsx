import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Pause, Play } from 'lucide-react'
import gsap from 'gsap'

export type Quote = {
  id: string
  text: string
  section: string
  system: string
  rank: number
}

const ROTATE_MS = 8000

export function QuoteRotator({ quotes }: { quotes: Quote[] }) {
  const ordered = [...quotes].sort((a, b) => a.rank - b.rank)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [paused, setPaused] = useState(false)
  const [reduced, setReduced] = useState(false)
  const wordsRef = useRef<HTMLSpanElement>(null)
  const captionRef = useRef<HTMLElement>(null)
  const quote = ordered[index % ordered.length]

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  useLayoutEffect(() => {
    const words = wordsRef.current?.children
    if (!words?.length) return
    if (reduced) {
      gsap.set(words, { opacity: 1, yPercent: 0 })
      return
    }
    const tween = gsap.fromTo(
      words,
      { opacity: 0, yPercent: 100 },
      {
        opacity: 1,
        yPercent: 0,
        duration: 0.5,
        stagger: 0.018,
        ease: 'expo.out',
        overwrite: true,
      },
    )
    return () => {
      tween.kill()
    }
  }, [index, reduced])

  useLayoutEffect(() => {
    if (!captionRef.current || reduced) return
    const tween = gsap.fromTo(
      captionRef.current,
      { opacity: 0, y: 8 },
      { opacity: 1, y: 0, duration: 0.35, delay: 0.12, ease: 'power2.out', overwrite: true },
    )
    return () => {
      tween.kill()
    }
  }, [index, reduced])

  useEffect(() => {
    if (!playing || paused || reduced) return
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % ordered.length)
    }, ROTATE_MS)
    return () => window.clearInterval(timer)
  }, [playing, paused, reduced, ordered.length])

  const step = useCallback(
    (delta: number) => setIndex((current) => (current + delta + ordered.length) % ordered.length),
    [ordered.length],
  )

  const words = quote.text.split(' ')

  return (
    <figure
      className="sample-card"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false)
      }}
    >
      <blockquote aria-label={quote.text}>
        <span className="quote-words" ref={wordsRef} aria-hidden="true">
          {words.map((word, wordIndex) => (
            <Fragment key={`${quote.id}-${wordIndex}`}>
              <span className="quote-word">{word}</span>
              {wordIndex < words.length - 1 ? ' ' : null}
            </Fragment>
          ))}
        </span>
      </blockquote>
      <figcaption ref={captionRef}>
        <span>
          Фрагмент раздела «{quote.section}» · {quote.system}
        </span>
        <span className="quote-counter">
          {String(index + 1).padStart(2, '0')} / {String(ordered.length).padStart(2, '0')} · 190
          блоков
        </span>
        <span className="quote-controls">
          <button
            className="quote-btn"
            type="button"
            onClick={() => step(-1)}
            aria-label="Предыдущий фрагмент"
          >
            <ArrowLeft size={17} aria-hidden="true" />
          </button>
          <button
            className="quote-btn"
            type="button"
            onClick={() => setPlaying((current) => !current)}
            aria-label={playing ? 'Приостановить смену фрагментов' : 'Возобновить смену фрагментов'}
            aria-pressed={!playing}
          >
            {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          </button>
          <button
            className="quote-btn"
            type="button"
            onClick={() => step(1)}
            aria-label="Следующий фрагмент"
          >
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </span>
      </figcaption>
    </figure>
  )
}
