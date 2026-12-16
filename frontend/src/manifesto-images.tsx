// Forma-адаптация присланного эффекта «115»: манифест «Интерпретация —
// не приговор». Текст + картинки, плотный межстрочный интервал, скролл-
// driven clip-path reveal. Палитра и токены Forma.
import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, ScrollTrigger)

const LINES = [
  'Интерпретация — не приговор.',
  'Гипотеза — не ярлык.',
  'Сначала — заметить.',
  'Потом — сформулировать.',
  'Затем — проверить действием.',
  'И собрать свою картину.',
]

export function InterpretationManifesto({ images }: { images: readonly string[] }) {
  const root = useRef<HTMLElement>(null)

  useGSAP(
    () => {
      const section = root.current
      if (!section) return

      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const lines = gsap.utils.toArray<HTMLElement>('.im-line', section)
        const imgs = gsap.utils.toArray<HTMLElement>('.im-img', section)

        gsap.set(lines, { yPercent: 14, autoAlpha: 0 })
        gsap.set(imgs, { clipPath: 'inset(0 100% 0 0 round 14px)', autoAlpha: 1 })

        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: section,
            start: 'top 75%',
            end: 'bottom 40%',
            scrub: 0.6,
          },
        })
        tl.to(lines, { yPercent: 0, autoAlpha: 1, stagger: 0.06, duration: 0.6, ease: 'power2.out' }, 0)
        tl.to(imgs, { clipPath: 'inset(0 0% 0 0 round 14px)', stagger: 0.12, duration: 0.7, ease: 'power2.out' }, 0.1)

        return () => {
          tl.scrollTrigger?.kill()
          tl.kill()
        }
      })

      return () => mm.revert()
    },
    { scope: root },
  )

  return (
    <section className="im-section" id="interpretation" aria-labelledby="im-title" ref={root}>
      <div className="im-grid">
        <div className="im-text">
          <p className="eyebrow">Принцип</p>
          <h2 id="im-title">Интерпретация — не приговор</h2>
          <p className="im-lede">
            Символические системы описывают возможные направления, а не факты. Вы читаете
            интерпретацию, проверяете её на своём опыте и решаете, что откликается.
            Ничего не навязывается и не диагностируется.
          </p>
          <ul className="im-lines">
            {LINES.map((line) => (
              <li className="im-line" key={line}>
                {line}
              </li>
            ))}
          </ul>
        </div>
        <div className="im-images">
          {images.slice(0, 3).map((src, i) => (
            <figure className="im-img" key={src + i}>
              <img src={src} alt="" loading="lazy" />
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}
