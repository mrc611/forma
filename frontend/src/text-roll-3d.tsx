// Forma-адаптация присланного «3D Text Roll»: невидимый цилиндр, строки
// вращаются по скроллу, активная проходит через центр. Текст — наши гипотезы.
import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, ScrollTrigger)

const RADIUS = 320
const ANGLE_STEP = 22

export function TextRoll3D({ lines }: { lines: string[] }) {
  const root = useRef<HTMLElement>(null)

  useGSAP(
    () => {
      const section = root.current
      if (!section) return
      const mm = gsap.matchMedia()

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const cylinder = section.querySelector<HTMLElement>('.tr-cylinder')
        const linesEls = gsap.utils.toArray<HTMLElement>('.tr-line', section)
        if (!cylinder || !linesEls.length) return
        const maxRotation = (linesEls.length - 1) * ANGLE_STEP

        linesEls.forEach((line, index) => {
          // Важно: порядок как в исходнике — сначала rotateX, затем translateZ.
          // GSAP-свойства rotationX + z дают обратный порядок и складывают
          // все строки в одну точку, поэтому transform задаём строкой.
          const angle = -index * ANGLE_STEP
          line.style.transform = `rotateX(${angle}deg) translateZ(${RADIUS}px)`
        })

        const update = (progress: number) => {
          const rotation = progress * maxRotation
          gsap.set(cylinder, { rotationX: rotation })
          linesEls.forEach((line, index) => {
            const lineAngle = -index * ANGLE_STEP + rotation
            const distance = Math.abs(lineAngle)
            gsap.set(line, { opacity: Math.max(0.12, 1 - distance / 90) })
          })
        }

        const st = ScrollTrigger.create({
          trigger: section,
          start: 'top top',
          end: 'bottom bottom',
          onUpdate: (self) => update(self.progress),
        })
        update(st.progress)

        return () => st.kill()
      }, section)
      return () => mm.revert()
    },
    { scope: root },
  )

  return (
    <section className="tr-section" ref={root} aria-label="Формулировки Forma">
      <div className="tr-viewport">
        <div className="tr-cylinder">
          {lines.map((line, i) => (
            <p className="tr-line" key={i}><span>{line}</span></p>
          ))}
        </div>
        <div className="tr-vignette" aria-hidden="true" />
      </div>
    </section>
  )
}
