import { useEffect, useRef, useState } from 'react'

type Point = { x: number; y: number }

const LEG_COUNT = 8
const CELL_SIZE = 40
const PAW_RADIUS = 94
const PAW_HEIGHT = 200
const PAW_RANDOM_STEP = 0.2
const BODY_HEIGHT = 20
const SPIDER_OFFSET_X = 30
const SPIDER_OFFSET_Y = 40
const SHADOW_Y = 0.3
const SPEED = 0.12
const POINTER_SPEED = 0.1
const SETTLE_EPSILON = 0.4

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max))

const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount

const pseudoRandom = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453
  return value - Math.floor(value)
}

function scaleFor(width: number, height: number) {
  return Math.min(1, Math.max(0.5, Math.min(width / 720, height / 480)))
}

function makeTargets(
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  scale: number,
  stepX: number,
  stepY: number,
): Point[] {
  const radius = PAW_RADIUS * scale
  const jitter = PAW_RANDOM_STEP * radius
  const targets: Point[] = []

  for (let index = 0; index < 10; index += 1) {
    // The reference spider omits the top and bottom pair, leaving eight legs.
    if (index === 0 || index === 5) continue
    const angle = (index / 10) * Math.PI * 2
    const seed = stepX * 17.13 + stepY * 91.7 + index * 37.719
    const x = centerX + Math.sin(angle) * radius + (pseudoRandom(seed) - 0.5) * 2 * jitter
    const y = centerY + Math.cos(angle) * radius + (pseudoRandom(seed + 11.7) - 0.5) * 2 * jitter
    targets.push({
      x: clamp(x, 8, width - 8),
      y: clamp(y, 8, height - 8),
    })
  }

  return targets.slice(0, LEG_COUNT)
}

function drawSpider(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  pointer: { x: number; y: number; lerpX: number; lerpY: number },
  legs: Point[],
  scale: number,
  ink: string,
  shadow: string,
) {
  context.clearRect(0, 0, width, height)

  const bodyX = pointer.lerpX - SPIDER_OFFSET_X * scale
  const bodyY = pointer.lerpY - SPIDER_OFFSET_Y * scale

  context.lineWidth = 1
  context.strokeStyle = shadow
  legs.forEach((leg) => {
    context.beginPath()
    context.moveTo(bodyX, bodyY + BODY_HEIGHT * scale)
    context.quadraticCurveTo(
      lerp(bodyX, leg.x, 0.5),
      lerp(bodyY, leg.y, SHADOW_Y),
      leg.x,
      leg.y,
    )
    context.stroke()
  })

  context.lineWidth = Math.max(1, 1.15 * scale)
  context.strokeStyle = ink
  legs.forEach((leg) => {
    context.beginPath()
    context.moveTo(bodyX, bodyY)
    context.quadraticCurveTo(
      lerp(bodyX, leg.x, 0.5),
      lerp(bodyY, leg.y - PAW_HEIGHT * scale, 0.5),
      leg.x,
      leg.y,
    )
    context.stroke()
  })

  context.fillStyle = ink
  context.beginPath()
  context.arc(bodyX, bodyY, Math.max(2, 3.2 * scale), 0, Math.PI * 2)
  context.fill()
}

export function FooterSpider() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(media.matches)
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const footer = canvas?.closest('.footer')
    if (!canvas || !footer) return

    const context = canvas.getContext('2d')
    if (!context) return

    const theme = getComputedStyle(document.documentElement)
    const ink = theme.getPropertyValue('--pine').trim() || '#013230'
    const shadow = theme.getPropertyValue('--pine-12').trim() || 'rgba(1, 50, 48, 0.12)'

    let width = 0
    let height = 0
    let scale = 1
    let frame = 0
    let stepX = 0
    let stepY = 0
    const pointer = {
      x: 0,
      y: 0,
      lerpX: 0,
      lerpY: 0,
    }
    let legs: Point[] = []
    let targets: Point[] = []

    const refreshTargets = () => {
      const nextX = Math.round(pointer.x / (CELL_SIZE * scale))
      const nextY = Math.round(pointer.y / (CELL_SIZE * scale))
      if (nextX !== stepX || nextY !== stepY || targets.length !== LEG_COUNT) {
        stepX = nextX
        stepY = nextY
        targets = makeTargets(width, height, pointer.x, pointer.y, scale, stepX, stepY)
      }
    }

    const render = () => drawSpider(context, width, height, pointer, legs, scale, ink, shadow)

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      width = rect.width
      height = rect.height
      scale = scaleFor(width, height)
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)

      pointer.x = width / 2
      pointer.y = height / 2
      pointer.lerpX = pointer.x
      pointer.lerpY = pointer.y
      targets = []
      legs = makeTargets(width, height, pointer.x, pointer.y, scale, 0, 0)
      refreshTargets()
      render()
    }

    const tick = () => {
      pointer.lerpX = lerp(pointer.lerpX, pointer.x, POINTER_SPEED)
      pointer.lerpY = lerp(pointer.lerpY, pointer.y, POINTER_SPEED)
      refreshTargets()

      let moving =
        Math.abs(pointer.lerpX - pointer.x) > SETTLE_EPSILON ||
        Math.abs(pointer.lerpY - pointer.y) > SETTLE_EPSILON

      legs.forEach((leg, index) => {
        const target = targets[index]
        if (!target) return
        const amount = SPEED * (1 + (index % 4) * 0.12)
        leg.x = lerp(leg.x, target.x, amount)
        leg.y = lerp(leg.y, target.y, amount)
        if (Math.abs(leg.x - target.x) > SETTLE_EPSILON || Math.abs(leg.y - target.y) > SETTLE_EPSILON) {
          moving = true
        }
      })

      render()
      frame = moving ? window.requestAnimationFrame(tick) : 0
    }

    const start = () => {
      if (!frame) frame = window.requestAnimationFrame(tick)
    }

    const stop = () => {
      if (frame) window.cancelAnimationFrame(frame)
      frame = 0
    }

    const onPointerMove = (event: Event) => {
      const pointerEvent = event as PointerEvent
      const rect = canvas.getBoundingClientRect()
      const x = pointerEvent.clientX - rect.left
      const y = pointerEvent.clientY - rect.top
      if (x < 0 || x > width || y < 0 || y > height) return
      pointer.x = x
      pointer.y = y
      start()
    }

    const onPointerLeave = () => {
      pointer.x = width / 2
      pointer.y = height / 2
      start()
    }

    resize()

    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize())
    observer?.observe(canvas)
    if (!observer) window.addEventListener('resize', resize)

    if (!reduced) {
      footer.addEventListener('pointermove', onPointerMove)
      footer.addEventListener('pointerleave', onPointerLeave)
    }

    return () => {
      stop()
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', resize)
      footer.removeEventListener('pointermove', onPointerMove)
      footer.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [reduced])

  return (
    <div className="footer-spider" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  )
}
