import { useRef, type ReactNode } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, ScrollTrigger)

export type TextRollLine = {
  id: string
  label: string
  content: ReactNode
}

export function TextRollSection({
  id,
  label,
  lines,
  className = '',
}: {
  id: string
  label: string
  lines: TextRollLine[]
  className?: string
}) {
  const rootRef = useRef<HTMLElement>(null)
  const pinRef = useRef<HTMLDivElement>(null)
  const cylinderRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      const root = rootRef.current
      const pin = pinRef.current
      const cylinder = cylinderRef.current
      if (!root || !pin || !cylinder) return

      // Without motion the markup stays a plain readable stack. GSAP switches
      // on the 3D drum only when it can actually drive it.
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

      const slots = Array.from(cylinder.querySelectorAll<HTMLElement>('.text-roll__slot'))
      if (slots.length < 2) return

      root.classList.add('is-roll-ready')
      const step = 360 / slots.length

      const applyGeometry = () => {
        const compact = window.innerWidth <= 640
        const radius = Math.min(
          compact ? 150 : 340,
          window.innerHeight * (compact ? 0.19 : 0.34),
        )
        cylinder.style.setProperty('--roll-radius', `${radius}px`)
        slots.forEach((slot, index) => {
          gsap.set(slot, { rotationX: index * step })
        })
      }
      applyGeometry()

      const timeline = gsap.timeline({
        scrollTrigger: {
          trigger: root,
          start: () =>
            `top ${document.querySelector('.topbar')?.getBoundingClientRect().height ?? 0}px`,
          end: () => `+=${window.innerHeight * (slots.length + 0.5)}`,
          scrub: true,
          pin,
          pinSpacing: true,
          anticipatePin: 1,
          invalidateOnRefresh: true,
        },
      })
      timeline.to(cylinder, { rotationX: -step * (slots.length - 1), ease: 'none' })

      const onResize = () => {
        applyGeometry()
        ScrollTrigger.refresh()
      }
      window.addEventListener('resize', onResize)

      let disposed = false
      void document.fonts.ready.then(() => {
        if (!disposed) ScrollTrigger.refresh()
      })

      return () => {
        disposed = true
        window.removeEventListener('resize', onResize)
        timeline.scrollTrigger?.kill()
        timeline.kill()
        gsap.set(slots, { clearProps: 'rotationX' })
        cylinder.style.removeProperty('--roll-radius')
        root.classList.remove('is-roll-ready')
      }
    },
    { scope: rootRef },
  )

  return (
    <section className={`text-roll ${className}`} id={id} aria-label={label} ref={rootRef}>
      <div className="text-roll__pin" ref={pinRef}>
        <div className="text-roll__cylinder" ref={cylinderRef}>
          {lines.map((line) => (
            <div className="text-roll__slot" key={line.id} role="group" aria-label={line.label}>
              <div className="text-roll__face">{line.content}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
