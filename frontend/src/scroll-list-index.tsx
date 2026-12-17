// Forma-адаптация присланного «Scroll List Index Effect» (105).
// Список закреплён; активная строка — та, что ближе к центру чтения.
// Раньше каждая строка получала свой ScrollTrigger и горизонтальный сдвиг:
// на быстром скролле это давало лишнее движение и мигание. Теперь один
// триггер на секцию и только смена активного класса — без x/y-анимаций.
import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, ScrollTrigger)

export type IndexItem = { title: string; note: string; image: string; alt: string }

export function ScrollListIndex({ items }: { items: IndexItem[] }) {
  const root = useRef<HTMLElement>(null)

  useGSAP(
    () => {
      const section = root.current
      if (!section) return
      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const itemsEls = gsap.utils.toArray<HTMLElement>('.sli-item', section)
        const images = gsap.utils.toArray<HTMLElement>('.sli-img', section)
        let active = -1

        const setActive = (index: number) => {
          if (index === active) return
          active = index
          itemsEls.forEach((el, i) => el.classList.toggle('is-active', i === index))
          images.forEach((img, i) => img.classList.toggle('is-active', i === index))
        }

        setActive(0)

        const st = ScrollTrigger.create({
          trigger: section,
          start: 'top top',
          end: 'bottom bottom',
          onUpdate: (self) => {
            const index = Math.round(self.progress * (itemsEls.length - 1))
            setActive(Math.min(itemsEls.length - 1, Math.max(0, index)))
          },
        })

        return () => {
          st.kill()
          itemsEls.forEach((el) => el.classList.remove('is-active'))
          images.forEach((img) => img.classList.remove('is-active'))
        }
      })
      return () => mm.revert()
    },
    { scope: root },
  )

  return (
    <section className="sli-section" ref={root} aria-label="Направления исследования">
      <div className="sli-stage">
        <div className="sli-list">
          {items.map((item, i) => (
            <div className={`sli-item${i === 0 ? ' is-active' : ''}`} key={item.title}>
              <span className="sli-num">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <h3>{item.title}</h3>
                <p>{item.note}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="sli-preview" aria-hidden="true">
          {items.map((item, i) => (
            <img
              className={`sli-img${i === 0 ? ' is-active' : ''}`}
              src={item.image}
              alt={item.alt}
              key={item.image}
              loading="lazy"
            />
          ))}
        </div>
      </div>
    </section>
  )
}
