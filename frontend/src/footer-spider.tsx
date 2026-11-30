import { useEffect, useRef, useState } from 'react'

type Point = { x: number; y: number }

type Leg = {
  x: number
  y: number
  fromX: number
  fromY: number
  toX: number
  toY: number
  t: number
  duration: number
  stepping: boolean
}

type Surface = {
  el: HTMLElement
  x: number
  y: number
  width: number
  height: number
  push: number
  tilt: number
  live: boolean
  interactive: boolean
}

const LEG_ANGLES: number[] = []
for (let index = 0; index < 10; index += 1) {
  // The reference spider omits the top and bottom pair, leaving eight legs.
  if (index === 0 || index === 5) continue
  LEG_ANGLES.push((index / 10) * Math.PI * 2)
}

const LEG_REACH = [0.9, 0.84, 0.92, 1, 1, 0.92, 0.84, 0.9]

const PAW_RADIUS = 94
const PAW_HEIGHT = 200
const BODY_HEIGHT = 20
const SPIDER_OFFSET_X = 30
const SPIDER_OFFSET_Y = 40
const SHADOW_Y = 0.3

// A foot re-plants once it trails its resting spot by this much; the stride
// stretches with the pointer so the legs keep pace instead of dragging.
const STRIDE = 24
// Slightly different reach per leg so the steps ripple instead of snapping in
// unison when the pointer moves fast.
const LEG_STRIDE = [1.08, 0.92, 1.14, 1, 1, 1.14, 0.92, 1.08]
const STRIDE_PER_SPEED = 1 / 700
const STEP_MIN = 0.02
const STEP_MAX = 0.14
const GAIT_SPEED = 240
const BODY_TAU = 0.035
const SURFACE_TAU = 0.07
const PUSH_DEPTH = 6
const TILT_ANGLE = 2.4
const INFLUENCE_REACH = 76
const SETTLE = 0.35

const DEFORM_SELECTOR = [
  '.footer-eyebrow',
  '.footer-title-word',
  '.footer-actions > *',
  '.footer-brand',
  '.footer-nav span',
  '.footer-nav button',
  '.footer-end > *',
].join(',')

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max))

const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount

const easeInOut = (value: number) =>
  value < 0.5 ? 2 * value * value : 1 - ((-2 * value + 2) * (-2 * value + 2)) / 2

const pseudoRandom = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453
  return value - Math.floor(value)
}

function scaleFor(width: number, height: number) {
  return Math.min(1, Math.max(0.5, Math.min(width / 720, height / 480)))
}

function drawSpider(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  bodyX: number,
  bodyY: number,
  legs: Leg[],
  scale: number,
  ink: string,
  shadow: string,
) {
  context.clearRect(0, 0, width, height)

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
    const footer = canvas?.closest<HTMLElement>('.footer')
    if (!canvas || !footer) return

    const context = canvas.getContext('2d')
    if (!context) return

    const theme = getComputedStyle(document.documentElement)
    const ink = theme.getPropertyValue('--pine').trim() || '#013230'
    const shadow = theme.getPropertyValue('--pine-12').trim() || 'rgba(1, 50, 48, 0.12)'

    let width = 0
    let height = 0
    let scale = 1
    let originX = 0
    let originY = 0
    let frame = 0
    let last = 0
    let stepSeed = 0

    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 }
    const legs: Leg[] = LEG_ANGLES.map(() => ({
      x: 0,
      y: 0,
      fromX: 0,
      fromY: 0,
      toX: 0,
      toY: 0,
      t: 1,
      duration: 0.1,
      stepping: false,
    }))
    let surfaces: Surface[] = []

    // Touch and mouse both drive the spider, but the canvas never captures a
    // gesture: scrolling the page with a finger over the footer keeps working.
    const cursor = { active: false, clientX: 0, clientY: 0 }

    const anchorsAt = (centerX: number, centerY: number): Point[] =>
      LEG_ANGLES.map((angle, index) => {
        const reach = PAW_RADIUS * scale * LEG_REACH[index]
        return {
          x: clamp(centerX + Math.sin(angle) * reach, 6, width - 6),
          y: clamp(centerY + Math.cos(angle) * reach, 6, height - 6),
        }
      })

    const measure = () => {
      const elements = Array.from(footer.querySelectorAll<HTMLElement>(DEFORM_SELECTOR))
      const footRect = footer.getBoundingClientRect()
      const canvasRect = canvas.getBoundingClientRect()
      originX = canvasRect.left - footRect.left
      originY = canvasRect.top - footRect.top

      const saved = elements.map((el) => ({
        transform: el.style.transform,
        translate: el.style.translate,
        rotate: el.style.rotate,
      }))
      for (const el of elements) {
        el.style.transform = ''
        el.style.translate = ''
        el.style.rotate = ''
      }
      const boxes = elements.map((el) => el.getBoundingClientRect())
      elements.forEach((el, index) => {
        el.style.transform = saved[index].transform
        el.style.translate = saved[index].translate
        el.style.rotate = saved[index].rotate
      })

      const known = new Map(surfaces.map((surface) => [surface.el, surface]))
      surfaces = elements.map((el, index) => {
        const box = boxes[index]
        const previous = known.get(el)
        return {
          el,
          x: box.left - footRect.left,
          y: box.top - footRect.top,
          width: box.width,
          height: box.height,
          push: previous?.push ?? 0,
          tilt: previous?.tilt ?? 0,
          live: previous?.live ?? false,
          interactive: el.matches('button, a, input, select, textarea, [role="button"]'),
        }
      })
    }

    const render = (bodyX: number, bodyY: number) => {
      drawSpider(context, width, height, bodyX, bodyY, legs, scale, ink, shadow)
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const previousWidth = width
      const previousHeight = height
      width = rect.width
      height = rect.height
      scale = scaleFor(width, height)
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)

      if (previousWidth && previousHeight) {
        pointer.x = (pointer.x / previousWidth) * width
        pointer.y = (pointer.y / previousHeight) * height
        pointer.targetX = (pointer.targetX / previousWidth) * width
        pointer.targetY = (pointer.targetY / previousHeight) * height
      } else {
        pointer.x = width / 2
        pointer.y = height / 2
        pointer.targetX = pointer.x
        pointer.targetY = pointer.y
      }

      const anchors = anchorsAt(
        pointer.x - SPIDER_OFFSET_X * scale,
        pointer.y - SPIDER_OFFSET_Y * scale,
      )
      legs.forEach((leg, index) => {
        leg.x = anchors[index].x
        leg.y = anchors[index].y
        leg.fromX = leg.x
        leg.fromY = leg.y
        leg.toX = leg.x
        leg.toY = leg.y
        leg.t = 1
        leg.stepping = false
      })

      measure()
      render(pointer.x - SPIDER_OFFSET_X * scale, pointer.y - SPIDER_OFFSET_Y * scale)
    }

    const tick = (now: number) => {
      frame = 0
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60
      last = now
      if (!width || !height) return

      if (cursor.active) {
        const rect = canvas.getBoundingClientRect()
        const localX = cursor.clientX - rect.left
        const localY = cursor.clientY - rect.top
        if (localX > -1 && localX < width + 1 && localY > -1 && localY < height + 1) {
          pointer.targetX = clamp(localX, 4, width - 4)
          pointer.targetY = clamp(localY, 4, height - 4)
        }
      }

      // Exponential follow keeps the body glued to the pointer regardless of
      // frame rate, so the legs never fall behind the hand.
      const follow = 1 - Math.exp(-dt / BODY_TAU)
      const previousX = pointer.x
      const previousY = pointer.y
      pointer.x = lerp(pointer.x, pointer.targetX, follow)
      pointer.y = lerp(pointer.y, pointer.targetY, follow)

      const leadX = pointer.targetX - pointer.x
      const leadY = pointer.targetY - pointer.y
      const lead = Math.hypot(leadX, leadY)
      const directionX = lead > 0.5 ? leadX / lead : 0
      const directionY = lead > 0.5 ? leadY / lead : 0
      const speed = Math.hypot(pointer.x - previousX, pointer.y - previousY) / dt

      const bodyX = pointer.x - SPIDER_OFFSET_X * scale
      const bodyY = pointer.y - SPIDER_OFFSET_Y * scale
      const anchors = anchorsAt(bodyX, bodyY)
      const stride =
        STRIDE * scale * (1 + Math.min(speed * STRIDE_PER_SPEED, 2.2))
      const gaitWalk = speed < GAIT_SPEED

      let moving =
        Math.abs(pointer.targetX - pointer.x) > SETTLE ||
        Math.abs(pointer.targetY - pointer.y) > SETTLE

      // Alternating groups: one half of the legs walks while the other half
      // holds the ground, which reads as a real insect gait.
      const walking = [false, false]
      for (let index = 0; index < legs.length; index += 1) {
        if (legs[index].stepping) walking[index % 2] = true
      }

      legs.forEach((leg, index) => {
        if (leg.stepping) {
          leg.t = Math.min(1, leg.t + dt / leg.duration)
          const eased = easeInOut(leg.t)
          leg.x = lerp(leg.fromX, leg.toX, eased)
          leg.y = lerp(leg.fromY, leg.toY, eased) - Math.sin(Math.PI * leg.t) * 4 * scale
          if (leg.t >= 1) {
            leg.x = leg.toX
            leg.y = leg.toY
            leg.stepping = false
          }
          moving = true
          return
        }

        const anchor = anchors[index]
        const legStride = stride * LEG_STRIDE[index]
        const distance = Math.hypot(anchor.x - leg.x, anchor.y - leg.y)
        if (distance <= legStride) return
        // Alternate the two halves of the body while walking calmly; above a
        // certain speed the legs must stream freely to stay under the hand.
        if (gaitWalk && distance < legStride * 2.4 && walking[(index + 1) % 2]) return

        stepSeed += 1
        const jitter = (pseudoRandom(stepSeed * 7.13) - 0.5) * 3 * scale
        leg.stepping = true
        leg.t = 0
        leg.fromX = leg.x
        leg.fromY = leg.y
        // Land a little ahead of the resting spot so the step reads as motion.
        leg.toX = clamp(anchor.x + directionX * legStride * 0.4 + jitter, 4, width - 4)
        leg.toY = clamp(anchor.y + directionY * legStride * 0.4 - jitter, 4, height - 4)
        leg.duration = clamp(distance / Math.max(speed, 260), STEP_MIN, STEP_MAX)
        walking[index % 2] = true
        moving = true
      })

      // The feet (plus the body) press the footer's own content: each element
      // under a foot tips and sinks a little until the spider walks away.
      const points: Point[] = [{ x: bodyX, y: bodyY }]
      legs.forEach((leg) => points.push({ x: leg.x, y: leg.y }))
      const reach = Math.max(40, INFLUENCE_REACH * scale)
      const settleAmount = 1 - Math.exp(-dt / SURFACE_TAU)
      const spiderX = bodyX + originX

      surfaces.forEach((surface) => {
        let nearest = Number.POSITIVE_INFINITY
        if (cursor.active) {
          points.forEach((point) => {
            const px = point.x + originX
            const py = point.y + originY
            const dx = px - clamp(px, surface.x, surface.x + surface.width)
            const dy = py - clamp(py, surface.y, surface.y + surface.height)
            const distance = Math.hypot(dx, dy)
            if (distance < nearest) nearest = distance
          })
        }

        const influence = nearest >= reach ? 0 : (1 - nearest / reach) ** 2
        const centerX = surface.x + surface.width / 2
        // Controls yield less so a click still lands where the person aimed.
        const pushTarget = influence * PUSH_DEPTH * (surface.interactive ? 0.35 : 1)
        const tiltTarget =
          clamp((spiderX - centerX) / Math.max(48, surface.width), -1, 1) *
          influence *
          TILT_ANGLE

        surface.push += (pushTarget - surface.push) * settleAmount
        surface.tilt += (tiltTarget - surface.tilt) * settleAmount

        if (
          Math.abs(pushTarget - surface.push) > 0.04 ||
          Math.abs(tiltTarget - surface.tilt) > 0.04
        ) {
          moving = true
        }

        if (Math.abs(surface.push) > 0.03 || Math.abs(surface.tilt) > 0.03) {
          surface.live = true
          surface.el.style.translate = `0px ${surface.push.toFixed(2)}px`
          surface.el.style.rotate = `${surface.tilt.toFixed(2)}deg`
        } else if (surface.live) {
          surface.push = 0
          surface.tilt = 0
          surface.live = false
          surface.el.style.removeProperty('translate')
          surface.el.style.removeProperty('rotate')
          moving = true
        }
      })

      render(bodyX, bodyY)
      if (moving) {
        frame = window.requestAnimationFrame(tick)
      } else {
        // Drop sub-pixel leftovers so resting elements carry no stray styles.
        surfaces.forEach((surface) => {
          if (surface.live && Math.abs(surface.push) < 0.08 && Math.abs(surface.tilt) < 0.12) {
            surface.push = 0
            surface.tilt = 0
            surface.live = false
            surface.el.style.removeProperty('translate')
            surface.el.style.removeProperty('rotate')
          }
        })
        last = 0
      }
    }

    const start = () => {
      if (frame) return
      last = 0
      frame = window.requestAnimationFrame(tick)
    }

    const onPointerMove = (event: PointerEvent) => {
      cursor.active = true
      cursor.clientX = event.clientX
      cursor.clientY = event.clientY
      start()
    }

    const onPointerLeave = () => {
      cursor.active = false
      pointer.targetX = width / 2
      pointer.targetY = height / 2
      start()
    }

    // A touch that turns into a page scroll cancels the pointer; keep the
    // spider where the hand left it instead of yanking it to the middle.
    const onPointerCancel = () => {
      cursor.active = false
      start()
    }

    resize()

    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize())
    observer?.observe(footer)
    if (!observer) window.addEventListener('resize', resize)

    if (!reduced) {
      footer.addEventListener('pointermove', onPointerMove, { passive: true })
      footer.addEventListener('pointerleave', onPointerLeave)
      footer.addEventListener('pointercancel', onPointerCancel)
    }

    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      frame = 0
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', resize)
      footer.removeEventListener('pointermove', onPointerMove)
      footer.removeEventListener('pointerleave', onPointerLeave)
      footer.removeEventListener('pointercancel', onPointerCancel)
      surfaces.forEach((surface) => {
        surface.el.style.removeProperty('translate')
        surface.el.style.removeProperty('rotate')
      })
    }
  }, [reduced])

  return (
    <div className="footer-spider" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  )
}
