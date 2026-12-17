// Forma-адаптация присланного эффекта «Tightening Word Lines».
// Текст стартует широко, строки постепенно сжимаются до естественной
// читаемой ширины — буквально «важное собирается в одну колонку».
// Логика построчного замера и easing взята из присланного кода; палитра —
// Forma (paper / pine), без dummy-текста.
import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, ScrollTrigger)

type LineRow = { el: HTMLDivElement; naturalWidth: number }

export function TighteningLines({ text }: { text: string }) {
  const root = useRef<HTMLElement>(null)

  useGSAP(
    () => {
      const section = root.current
      if (!section) return
      const stage = section.querySelector<HTMLElement>('.tl-stage')
      const host = section.querySelector<HTMLElement>('.tl-lines')
      if (!stage || !host) return

      const words = text.trim().split(/\s+/)
      if (!words.length) return

      const mm = gsap.matchMedia()

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        let rows: LineRow[] = []
        let progress = 0

        const getStageWidth = () => {
          const style = getComputedStyle(stage)
          const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
          return stage.clientWidth - pad
        }

        const update = (value: number) => {
          progress = value
          const stageWidth = getStageWidth()
          const count = rows.length
          if (!count || !stageWidth) return

          // Как в исходнике: каждая следующая строка включается с нахлёстом.
          const staggerSpan = 0.45

          rows.forEach((row, index) => {
            const start = (index / count) * (1 - staggerSpan)
            const end = start + staggerSpan
            let local = (value - start) / (end - start)
            local = Math.min(Math.max(local, 0), 1)

            const eased = 1 - Math.pow(1 - local, 3)
            const width = stageWidth - (stageWidth - row.naturalWidth) * eased

            row.el.style.width = `${width}px`
            row.el.style.opacity = `${0.35 + 0.65 * eased}`
          })
        }

        const build = () => {
          const stageWidth = getStageWidth()
          if (!stageWidth) return

          // 1. Меряем переносы в естественной читаемой колонке (680px).
          const measure = document.createElement('p')
          measure.className = 'tl-measure'
          measure.setAttribute('aria-hidden', 'true')

          const measured = words.map((word) => {
            const span = document.createElement('span')
            span.textContent = `${word} `
            measure.appendChild(span)
            return { word, el: span }
          })
          stage.appendChild(measure)

          const groups: string[][] = []
          let current: string[] = []
          let currentTop: number | null = null

          measured.forEach(({ word, el }) => {
            const top = Math.round(el.getBoundingClientRect().top)
            if (currentTop === null || Math.abs(top - currentTop) <= 4) {
              current.push(word)
              currentTop = top
            } else {
              groups.push(current)
              current = [word]
              currentTop = top
            }
          })
          if (current.length) groups.push(current)
          measure.remove()

          // 2. Пересобираем абзац как строки, которые умеют сжиматься.
          host.replaceChildren()
          rows = groups.map((group) => {
            const line = document.createElement('div')
            line.className = 'tl-line'
            group.forEach((word) => {
              const span = document.createElement('span')
              span.className = 'tl-word'
              span.textContent = word
              line.appendChild(span)
            })
            host.appendChild(line)
            return { el: line, naturalWidth: 0 }
          })

          // Показываем строки до замера: у display:none ширина всегда 0.
          section.classList.add('is-built')

          // 3. Запоминаем естественную ширину каждой строки.
          rows.forEach((row) => {
            row.el.style.width = 'fit-content'
            row.naturalWidth = row.el.getBoundingClientRect().width
          })

          update(progress)
          ScrollTrigger.refresh()
        }

        build()

        const st = ScrollTrigger.create({
          trigger: section,
          start: 'top top',
          end: 'bottom bottom',
          onUpdate: (self) => update(self.progress),
          invalidateOnRefresh: true,
        })
        update(st.progress)

        let raf = 0
        const onResize = () => {
          cancelAnimationFrame(raf)
          raf = requestAnimationFrame(build)
        }
        window.addEventListener('resize', onResize)

        let disposed = false
        void document.fonts.ready.then(() => {
          if (!disposed) build()
        })

        return () => {
          disposed = true
          cancelAnimationFrame(raf)
          window.removeEventListener('resize', onResize)
          st.kill()
          host.replaceChildren()
          section.classList.remove('is-built')
        }
      })

      return () => mm.revert()
    },
    { scope: root },
  )

  return (
    <section className="tl-section" ref={root} aria-label="Позиция Forma">
      <div className="tl-stage">
        <div className="tl-meta" aria-hidden="true">
          <span>Forma · Позиция</span>
          <span>Прокрутите</span>
        </div>
        <p className="tl-static">{text}</p>
        <div className="tl-lines" aria-hidden="true" />
      </div>
    </section>
  )
}
