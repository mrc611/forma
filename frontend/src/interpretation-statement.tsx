// «Интерпретация — не приговор»: большая фраза, в которую встроены картинки.
// Референс 115, но в логике Forma: слева, крупно, без отдельной колонки
// изображений и без дубля текста над 3D-роллом.
//
// Механика: секция пиннится, колонка фраз едет снизу вверх на transform.
// Яркость каждой фразы считается от расстояния до центра экрана;
// никаких width/height/filter — только transform и opacity.
import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, ScrollTrigger)

type StatementLine = {
  before: string
  after: string
  image: string
}

const LINES: StatementLine[] = [
  { before: 'Интерпретация', after: '— не приговор.', image: '/tarot/major-09.webp' },
  { before: 'Гипотеза', after: '— не ярлык.', image: '/tarot/major-01.webp' },
  { before: 'Сначала', after: '— заметить.', image: '/tarot/major-00.webp' },
  { before: 'Потом', after: '— сформулировать.', image: '/tarot/major-07.webp' },
  { before: 'Затем', after: '— проверить действием.', image: '/tarot/major-19.webp' },
  { before: 'И собрать свою', after: 'картину.', image: '/tarot/major-21.webp' },
]

export function InterpretationStatement() {
  const root = useRef<HTMLElement>(null)

  useGSAP(
    () => {
      const section = root.current
      if (!section) return
      const column = section.querySelector<HTMLElement>('.st-column')
      const viewport = section.querySelector<HTMLElement>('.st-viewport')
      const counter = section.querySelector<HTMLElement>('.st-count')
      if (!column || !viewport) return
      const lines = gsap.utils.toArray<HTMLElement>('.st-line', column)
      if (!lines.length) return

      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        let centers: number[] = []
        let shiftFrom = 0
        let shiftTo = 0
        let progress = 0
        let frame = 0
        let disposed = false
        let active = -1

        const measure = () => {
          centers = lines.map((line) => line.offsetTop + line.offsetHeight / 2)
          const middle = window.innerHeight / 2
          shiftFrom = middle - centers[0]
          shiftTo = middle - centers[centers.length - 1]
        }

        const draw = () => {
          frame = 0
          if (disposed) return
          const shift = shiftFrom + (shiftTo - shiftFrom) * progress
          column.style.transform = `translate3d(0, ${shift.toFixed(2)}px, 0)`

          const middle = window.innerHeight / 2
          let nearest = 0
          let nearestDistance = Infinity

          lines.forEach((_line, index) => {
            const delta = Math.abs(centers[index] + shift - middle)
            if (delta < nearestDistance) {
              nearestDistance = delta
              nearest = index
            }
          })

          if (nearest !== active) {
            active = nearest
            lines.forEach((line, index) => line.classList.toggle('is-current', index === nearest))
            if (counter) {
              counter.textContent = `${String(nearest + 1).padStart(2, '0')} / ${String(lines.length).padStart(2, '0')}`
            }
          }
        }

        const schedule = () => {
          if (!frame && !disposed) frame = requestAnimationFrame(draw)
        }

        measure()
        draw()

        const st = ScrollTrigger.create({
          trigger: section,
          start: 'top top',
          end: 'bottom bottom',
          onUpdate: (self) => {
            progress = self.progress
            schedule()
          },
          onRefresh: (self) => {
            progress = self.progress
            measure()
            schedule()
          },
          onEnter: (self) => {
            progress = self.progress
            schedule()
          },
          onEnterBack: (self) => {
            progress = self.progress
            schedule()
          },
          onLeave: () => {
            progress = 1
            schedule()
          },
          onLeaveBack: () => {
            progress = 0
            schedule()
          },
        })

        let resizeFrame = 0
        const onResize = () => {
          if (resizeFrame) cancelAnimationFrame(resizeFrame)
          resizeFrame = requestAnimationFrame(() => {
            resizeFrame = 0
            measure()
            st.refresh()
          })
        }
        window.addEventListener('resize', onResize, { passive: true })

        document.fonts?.ready.then(() => {
          if (disposed) return
          measure()
          st.refresh()
        })

        return () => {
          disposed = true
          if (frame) cancelAnimationFrame(frame)
          if (resizeFrame) cancelAnimationFrame(resizeFrame)
          window.removeEventListener('resize', onResize)
          st.kill()
          lines.forEach((line) => line.classList.remove('is-current'))
          column.style.removeProperty('transform')
        }
      })

      return () => mm.revert()
    },
    { scope: root },
  )

  return (
    <section className="st-section" id="interpretation" ref={root} aria-labelledby="interpretation-title">
      <div className="st-sticky">
        <header className="st-meta" aria-hidden="true">
          <p className="eyebrow">Как читать интерпретацию</p>
          <span className="st-count">01 / 06</span>
        </header>

        <h2 className="sr-only" id="interpretation-title">Интерпретация — не приговор</h2>

        <div className="st-viewport">
          <div className="st-column">
            {LINES.map((line) => (
              <p className="st-line" key={line.image}>
                <span>{line.before}</span>
                <img
                  className="st-chip"
                  src={line.image}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
                <span className="st-tail">{line.after}</span>
              </p>
            ))}
          </div>
        </div>

        <footer className="st-foot" aria-hidden="true">
          <span>Не диагноз. Не прогноз. Рабочая гипотеза.</span>
          <span className="st-rule" />
        </footer>
      </div>
    </section>
  )
}
