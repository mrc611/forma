import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'

type DoorRect = {
  x: number
  y: number
  width: number
  height: number
}

type SceneStyle = CSSProperties & {
  '--scene-dx': string
  '--scene-dy': string
  '--scene-scale': number
}

type ZoomStyle = CSSProperties & {
  '--zoom-scale': number
  '--door-sx': number
  '--door-sy': number
}

const DOOR_BASE_WIDTH = 52
const DOOR_BASE_HEIGHT = 62

// The footer door is a 52px prop. Once it opens, the scene pushes the same
// drawing toward the middle of the viewport instead of swapping in a new one.
function getStageRect(rect: DoorRect): DoorRect {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const aspect = rect.height / rect.width
  let height = Math.min(330, Math.max(156, vh * 0.4))
  let width = height / aspect
  const maxWidth = Math.max(120, vw - 64)
  if (width > maxWidth) {
    width = maxWidth
    height = width * aspect
  }
  return {
    x: (vw - width) / 2,
    y: Math.max(84, Math.min(vh - height - 32, vh * 0.5 - height / 2)),
    width,
    height,
  }
}

type MarsDoorProps = {
  onEnter: () => void
}

function CatPeek() {
  return (
    <svg className="mars-cat" viewBox="0 0 72 76" aria-hidden="true" focusable="false">
      <g className="mars-cat__ear mars-cat__ear--left">
        <path
          d="M13 44 8 11c-.3-2.8 2-3.8 4-2.1l16 13Z"
          fill="#0d1b18"
          stroke="#f3ebdd"
          strokeOpacity=".44"
          strokeWidth="1"
        />
      </g>
      <g className="mars-cat__ear mars-cat__ear--right">
        <path
          d="M59 44 64 11c.3-2.8-2-3.8-4-2.1L44 22Z"
          fill="#0d1b18"
          stroke="#f3ebdd"
          strokeOpacity=".44"
          strokeWidth="1"
        />
      </g>
      <path
        d="M10 43C9 27 19 18 36 18s27 9 26 25c-1 14-12 21-26 21S11 57 10 43Z"
        fill="#0d1b18"
        stroke="#f3ebdd"
        strokeOpacity=".3"
        strokeWidth=".9"
      />
      <g className="mars-cat__inner-ears">
        <path d="M13 27 10 12l10 7Z" fill="#d8a3a6" />
        <path d="M59 27 62 12l-10 7Z" fill="#d8a3a6" />
      </g>
      <path
        d="M16 30c2-6 9-10 18-10"
        fill="none"
        stroke="#f3ebdd"
        strokeOpacity=".18"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <g className="mars-cat__eyes">
        <path d="M18 40c3-4.3 10-4.3 13 0-3 4.2-10 4.2-13 0Z" fill="#e6f57c" />
        <path d="M41 40c3-4.3 10-4.3 13 0-3 4.2-10 4.2-13 0Z" fill="#e6f57c" />
        <path d="M23.8 36.6c1.1 0 1.8.8 1.8 2.2v3.2c0 1.4-.7 2.2-1.8 2.2s-1.8-.8-1.8-2.2v-3.2c0-1.4.7-2.2 1.8-2.2Z" fill="#07110f" />
        <path d="M46.8 36.6c1.1 0 1.8.8 1.8 2.2v3.2c0 1.4-.7 2.2-1.8 2.2s-1.8-.8-1.8-2.2v-3.2c0-1.4.7-2.2 1.8-2.2Z" fill="#07110f" />
      </g>
      <path d="M32.8 48.2h6.4L36 51Z" fill="#d8a3a6" />
      <path
        d="M36 51v2.2m0 0c-1.5 2.2-4 1.8-5-.2m5 .2c1.5 2.2 4 1.8 5-.2"
        fill="none"
        stroke="#f3ebdd"
        strokeOpacity=".6"
        strokeWidth=".9"
        strokeLinecap="round"
      />
      <g stroke="#f3ebdd" strokeOpacity=".5" strokeWidth=".55" strokeLinecap="round">
        <path d="M14 46h13M13 50l14-1M14 54l12-3" />
        <path d="M58 46H45M59 50l-14-1M58 54l-12-3" />
      </g>
      <g fill="#0d1b18" stroke="#f3ebdd" strokeOpacity=".27" strokeWidth=".8">
        <path d="M10 65c0-2.4 3.4-3 4.7-1.1l2 3c1 1.4 0 3.2-1.7 3.2H12c-1.1 0-2-1-2-2.2Z" />
        <path d="M62 65c0-2.4-3.4-3-4.7-1.1l-2 3c-1 1.4 0 3.2 1.7 3.2H60c1.1 0 2-1 2-2.2Z" />
      </g>
    </svg>
  )
}

function DoorFace({ open, zoom = false }: { open: boolean; zoom?: boolean }) {
  return (
    <span className={`mars-door-face${open ? ' is-open' : ''}${zoom ? ' is-zoom' : ''}`}>
      <span className="mars-door__opening">
        <span className="mars-door__glow" />
        <CatPeek />
      </span>
      <span className="mars-door__panel">
        <span className="mars-door__panel-line" />
        <span className="mars-door__knob" />
      </span>
    </span>
  )
}

function ZoomOverlay({ rect, onDone }: { rect: DoorRect; onDone: () => void }) {
  const scale = Math.max(window.innerWidth / rect.width, window.innerHeight / rect.height) * 1.12
  const style: ZoomStyle = {
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
    '--zoom-scale': scale,
    '--door-sx': rect.width / DOOR_BASE_WIDTH,
    '--door-sy': rect.height / DOOR_BASE_HEIGHT,
  }

  return createPortal(
    <div className="mars-zoom" aria-hidden="true">
      <span className="mars-zoom__veil" />
      <span className="mars-zoom__bloom" />
      <span
        className="mars-zoom__door"
        style={style}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) onDone()
        }}
      >
        <span className="mars-zoom__door-inner">
          <DoorFace open zoom />
        </span>
      </span>
    </div>,
    document.body,
  )
}

type SceneProps = {
  rect: DoorRect
  open: boolean
  knocking: boolean
  question: 0 | 1 | 2
  stageRef: RefObject<HTMLSpanElement | null>
  onYes: () => void
  onNo: () => void
}

function MarsScene({ rect, open, knocking, question, stageRef, onYes, onNo }: SceneProps) {
  const [target, setTarget] = useState<DoorRect>(() => getStageRect(rect))

  useEffect(() => {
    const onResize = () => setTarget(getStageRect(rect))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [rect])

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  const style: SceneStyle = {
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
    '--scene-dx': `${target.x - rect.x}px`,
    '--scene-dy': `${target.y - rect.y}px`,
    '--scene-scale': target.width / rect.width,
  }

  return createPortal(
    <div className="mars-scene">
      <span className="mars-scene__veil" onClick={onNo} />
      <span
        className="mars-scene__halo"
        style={{
          left: target.x + target.width / 2,
          top: target.y + target.height * 0.56,
          width: target.width * 3.4,
          height: target.height * 2.1,
        }}
      />
      <span
        ref={stageRef}
        className={`mars-scene__door${knocking ? ' is-knocking' : ''}${open ? ' is-staged' : ''}`}
        style={style}
      >
        <DoorFace open={open} />
      </span>
      {question > 0 && (
        <span
          className="mars-scene__bubble-anchor"
          style={{ left: target.x, top: target.y, width: target.width, height: target.height }}
        >
          <span className="mars-door__bubble" role="dialog" aria-label="Кот Марс" aria-live="polite" aria-atomic="true">
            <span className="mars-door__line" key={question}>
              {question === 1 ? 'Ну?' : 'Зайдешь?'}
            </span>
            {question === 2 && (
              <span className="mars-door__choices">
                <button className="mars-door__choice is-primary" type="button" onClick={onYes}>
                  Да
                </button>
                <button className="mars-door__choice" type="button" onClick={onNo}>
                  Не сейчас
                </button>
              </span>
            )}
          </span>
        </span>
      )}
    </div>,
    document.body,
  )
}

export function MarsDoor({ onEnter }: MarsDoorProps) {
  const [scene, setScene] = useState(false)
  const [sceneRect, setSceneRect] = useState<DoorRect | null>(null)
  const [knocking, setKnocking] = useState(false)
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState<0 | 1 | 2>(0)
  const [zoomRect, setZoomRect] = useState<DoorRect | null>(null)
  const doorRef = useRef<HTMLButtonElement>(null)
  const sceneDoorRef = useRef<HTMLSpanElement>(null)
  const timers = useRef<number[]>([])
  const fallback = useRef<number | null>(null)
  const entered = useRef(false)

  const clearTimers = useCallback(() => {
    timers.current.forEach((timer) => window.clearTimeout(timer))
    timers.current = []
    if (fallback.current !== null) {
      window.clearTimeout(fallback.current)
      fallback.current = null
    }
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  const closeDoor = useCallback(() => {
    clearTimers()
    setZoomRect(null)
    setQuestion(0)
    setOpen(false)
    setKnocking(false)
    setScene(false)
    setSceneRect(null)
    window.requestAnimationFrame(() => doorRef.current?.focus({ preventScroll: true }))
  }, [clearTimers])

  const openDoor = useCallback(() => {
    const door = doorRef.current
    if (!door) return
    const bounds = door.getBoundingClientRect()
    clearTimers()
    setQuestion(0)
    setOpen(false)
    setKnocking(true)
    setSceneRect({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    })
    setScene(true)
    // Two soft knocks first, then the door hesitates before opening. Mars is
    // curious, not a popup: the scene is allowed to take its time.
    timers.current.push(window.setTimeout(() => setKnocking(false), 620))
    timers.current.push(window.setTimeout(() => setOpen(true), 700))
    timers.current.push(window.setTimeout(() => setQuestion(1), 1900))
    timers.current.push(window.setTimeout(() => setQuestion(2), 3300))
  }, [clearTimers])

  const enter = useCallback(() => {
    if (entered.current) return
    entered.current = true
    clearTimers()
    onEnter()
  }, [clearTimers, onEnter])

  const startZoom = useCallback(() => {
    const stage = sceneDoorRef.current ?? doorRef.current
    if (!stage || zoomRect) return
    clearTimers()
    setQuestion(2)
    const bounds = stage.getBoundingClientRect()
    setZoomRect({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    })
    fallback.current = window.setTimeout(enter, 1600)
  }, [clearTimers, enter, zoomRect])

  useEffect(() => {
    if (!scene || zoomRect) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      closeDoor()
      doorRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [closeDoor, scene, zoomRect])

  return (
    <span className={`mars-door-wrap${scene ? ' is-scened' : ''}`}>
      <button
        ref={doorRef}
        className={`mars-door${open ? ' is-open' : ''}${zoomRect ? ' is-zooming' : ''}`}
        type="button"
        aria-label={scene ? 'Сцена с дверью в Марс' : 'Открыть дверь в Марс'}
        aria-expanded={scene}
        disabled={scene || Boolean(zoomRect)}
        onClick={openDoor}
      >
        <DoorFace open={open} />
      </button>
      <span className="mars-door__name" aria-hidden="true">Марс</span>

      {scene && sceneRect && (
        <MarsScene
          rect={sceneRect}
          open={open}
          knocking={knocking}
          question={question}
          stageRef={sceneDoorRef}
          onYes={startZoom}
          onNo={closeDoor}
        />
      )}
      {zoomRect && <ZoomOverlay rect={zoomRect} onDone={enter} />}
    </span>
  )
}
