// Forma-адаптация присланного эффекта «060 Masked Vertical Image Rail —
// Cone Taper». Карточки идут вертикальным рельсом через центр экрана:
// центральная — большая, к краям конусно сужается.
//
// Почему раньше дёргалось: позиции считались цепочкой от «опорной» карточки
// (floor(activeIndex)). В момент смены опоры цепочка пересобиралась вокруг
// другой карточки и все Y прыгали на десятки пикселей за один кадр.
// Теперь позиция — закрытая формула: P(d) = ∫₀^d (h(u) + gap) du,
// где d = i - activeIndex. Никакой опорной карточки, никаких итераций —
// только непрерывная функция от прогресса.
//
// Маска всегда maxW × maxH; видимая область обрезается `clip-path: inset()`.
// В кадре меняются только transform / clip-path / opacity — ни одного reflow.
import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, ScrollTrigger)

export type LineageItem = {
  id: string
  label: string
  copy: string
  image: string
}

const CONFIG = {
  maxH: 0.43,
  minH: 0.025,
  maxW: 0.23,
  gap: 10,
  // затухание в единицах индекса, а не в пикселях: рельс сходится предсказуемо
  fade: 2.35,
  taperH: 1.35,
  taperW: 1.15,
}

type Dimensions = {
  vw: number
  vh: number
  maxW: number
  maxH: number
  minW: number
  minH: number
}

function getDimensions(): Dimensions {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const isMobile = vw < 768
  const maxW = isMobile ? Math.min(vw * 0.74, 340) : Math.max(280, vw * CONFIG.maxW)
  const maxH = Math.min(vh * CONFIG.maxH, maxW / 0.78)
  return {
    vw,
    vh,
    maxW,
    maxH,
    minW: isMobile ? Math.min(vw * 0.36, 170) : Math.max(130, maxW * 0.48),
    minH: vh * CONFIG.minH,
  }
}

// Ширина и высота зависят от расстояния в единицах индекса.
function sizeAt(distance: number, dims: Dimensions) {
  const t = Math.min(Math.abs(distance) / CONFIG.fade, 1)
  const easeH = Math.pow(1 - t, CONFIG.taperH)
  const easeW = Math.pow(1 - t, CONFIG.taperW)
  return {
    width: dims.minW + (dims.maxW - dims.minW) * easeW,
    height: dims.minH + (dims.maxH - dims.minH) * easeH,
  }
}

// Точный интеграл шага рельса: сумма (h(u) + gap) по u от 0 до d.
// Для d > fade высота постоянна, поэтому дальше просто линейный хвост.
function offsetAt(distance: number, dims: Dimensions) {
  const d = Math.min(Math.abs(distance), CONFIG.fade)
  const delta = dims.maxH - dims.minH
  const unit = dims.minH + CONFIG.gap
  const inner = unit * d
    + (delta * CONFIG.fade) / (CONFIG.taperH + 1)
      * (1 - Math.pow(1 - d / CONFIG.fade, CONFIG.taperH + 1))
  const tail = Math.max(0, Math.abs(distance) - CONFIG.fade) * unit
  return inner + tail
}

// Плавное появление подписи: 0 на 0.46, 1 ближе 0.18.
function textAlpha(distance: number) {
  const t = Math.min(Math.max((0.46 - Math.abs(distance)) / 0.28, 0), 1)
  return t * t * (3 - 2 * t)
}

// Прогресс → позиция рельса. Карточка держится в центре примерно треть
// шага, затем рельс плавно переезжает к следующей. Это даёт паузу для
// чтения и убирает ощущение «карусели», при этом a остаётся непрерывной.
function railIndex(progress: number, steps: number) {
  const raw = Math.min(Math.max(progress, 0), 1) * steps
  const base = Math.min(steps, Math.floor(raw))
  const local = raw - base
  const start = 0.28
  const end = 0.78
  const t = Math.min(Math.max((local - start) / (end - start), 0), 1)
  const eased = t * t * (3 - 2 * t)
  return Math.min(steps, base + eased)
}

export function LineageRail({ items }: { items: readonly LineageItem[] }) {
  const root = useRef<HTMLElement>(null)

  useGSAP(
    () => {
      const section = root.current
      if (!section) return

      const track = section.querySelector<HTMLElement>('.lr-track')
      const rail = section.querySelector<HTMLElement>('.lr-rail')
      if (!track || !rail) return

      const slots = gsap.utils.toArray<HTMLElement>('.lr-slot', rail)
      if (!slots.length) return

      const hudSteps = Array.from(section.querySelectorAll<HTMLElement>('.lr-step'))
      const hudIndex = section.querySelector<HTMLElement>('.lr-hud__index')
      const masks = slots.map((slot) => slot.querySelector<HTMLElement>('.lr-mask'))
      const cards = masks.map((mask) => mask?.querySelector<HTMLElement>('.lr-card') ?? null)
      const rings = masks.map((mask) => mask?.querySelector<HTMLElement>('.lr-ring') ?? null)
      const scrims = masks.map((mask) => mask?.querySelector<HTMLElement>('.lr-scrim') ?? null)
      const total = slots.length

      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        let dims = getDimensions()
        let lastActive = -1
        let lastProgress = -1
        let frame = 0
        let disposed = false

        const setActive = (index: number) => {
          if (index === lastActive) return
          lastActive = index
          hudSteps.forEach((item, i) => item.classList.toggle('is-active', i === index))
          if (hudIndex) {
            hudIndex.textContent = `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`
          }
        }

        const sizeMasks = () => {
          rail.style.setProperty('--lr-w', `${dims.maxW}px`)
          rail.style.setProperty('--lr-h', `${dims.maxH}px`)
        }

        const draw = (progress: number) => {
          const a = railIndex(progress, total - 1)

          for (let i = 0; i < total; i += 1) {
            const d = i - a
            const abs = Math.abs(d)
            const y = Math.sign(d) * offsetAt(abs, dims)
            const { width, height } = sizeAt(abs, dims)
            const insetY = (dims.maxH - height) / 2
            const insetX = (dims.maxW - width) / 2

            slots[i].style.transform = `translate(-50%, -50%) translate3d(0, ${y.toFixed(2)}px, 0)`

            const mask = masks[i]
            if (mask) {
              mask.style.clipPath = `inset(${insetY.toFixed(2)}px ${insetX.toFixed(2)}px ${insetY.toFixed(2)}px ${insetX.toFixed(2)}px round var(--lr-radius))`
            }

            const card = cards[i]
            if (card) {
              card.style.transform = `translate3d(0, ${(-insetY).toFixed(2)}px, 0)`
              card.style.opacity = textAlpha(d).toFixed(3)
            }

            const ring = rings[i]
            if (ring) ring.style.opacity = (Math.max(0, 1 - abs / 0.55) * 0.72).toFixed(3)

            const scrim = scrims[i]
            if (scrim) scrim.style.opacity = Math.min(0.62, abs * 0.5).toFixed(3)
          }

          const nearest = Math.min(total - 1, Math.max(0, Math.round(a)))
          if (nearest !== lastActive) setActive(nearest)
          section.classList.toggle('is-scrolled', progress > 0.001)
        }

        const schedule = (progress?: number) => {
          if (typeof progress === 'number') lastProgress = progress
          if (frame || disposed) return
          frame = requestAnimationFrame(() => {
            frame = 0
            if (disposed) return
            draw(lastProgress < 0 ? 0 : lastProgress)
          })
        }

        sizeMasks()
        setActive(0)
        section.classList.add('is-ready')

        const st = ScrollTrigger.create({
          trigger: track,
          start: 'top top',
          end: 'bottom bottom',
          onUpdate: (self) => schedule(self.progress),
          onRefresh: (self) => schedule(self.progress),
          onEnter: (self) => schedule(self.progress),
          onEnterBack: (self) => schedule(self.progress),
          onLeave: () => schedule(1),
          onLeaveBack: () => schedule(0),
        })

        lastProgress = st.progress
        draw(lastProgress)

        let resizeFrame = 0
        const onResize = () => {
          if (resizeFrame) cancelAnimationFrame(resizeFrame)
          resizeFrame = requestAnimationFrame(() => {
            resizeFrame = 0
            dims = getDimensions()
            sizeMasks()
            st.refresh()
            lastProgress = st.progress
            draw(lastProgress)
          })
        }
        window.addEventListener('resize', onResize, { passive: true })

        return () => {
          disposed = true
          if (frame) cancelAnimationFrame(frame)
          if (resizeFrame) cancelAnimationFrame(resizeFrame)
          window.removeEventListener('resize', onResize)
          st.kill()
          section.classList.remove('is-ready', 'is-scrolled')
          hudSteps.forEach((item) => item.classList.remove('is-active'))
          rail.style.removeProperty('--lr-w')
          rail.style.removeProperty('--lr-h')
        }
      })

      return () => mm.revert()
    },
    { scope: root },
  )

  return (
    <section className="lr-section" id="lineage" ref={root} aria-labelledby="lineage-title">
      <header className="lr-intro">
        <p className="eyebrow">Как связаны карточки</p>
        <h2 id="lineage-title">Каждый объект знает, откуда он появился</h2>
        <p>
          Портрет — не финальный документ, а начало пути. Наблюдение вырастает
          в гипотезу, гипотеза — в эксперимент, а он — в задачу или привычку.
          Связь сохраняется: у карточки всегда видно, из чего она выросла.
        </p>
      </header>

      <div
        className="lr-track"
        style={{ height: `calc(100svh + ${items.length - 1} * var(--lr-step))` }}
      >
        <div className="lr-sticky">
          <div className="lr-rail">
            {items.map((item, index) => (
              <div className="lr-slot" key={item.id}>
                <div className="lr-mask">
                  <img src={item.image} alt="" loading="lazy" draggable={false} />
                  <span className="lr-scrim" aria-hidden="true" />
                  <span className="lr-ring" aria-hidden="true" />
                  <div className="lr-card">
                    <span className="lr-card__index">{String(index + 1).padStart(2, '0')}</span>
                    <h3>{item.label}</h3>
                    <p>{item.copy}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="lr-hud" aria-hidden="true">
            <div className="lr-hud__side lr-hud__side--left">
              <span className="lr-hud__label">Путь карточки</span>
              <ol className="lr-steps">
                {items.map((item, index) => (
                  <li className="lr-step" key={item.id}>
                    <span className="lr-step__index">{String(index + 1).padStart(2, '0')}</span>
                    <span className="lr-step__label">{item.label}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="lr-hud__side lr-hud__side--right">
              <span className="lr-hud__index">01 / {String(items.length).padStart(2, '0')}</span>
              <span className="lr-hud__hint">Прокрутите</span>
            </div>
          </div>
        </div>
      </div>

      <footer className="lr-outro">
        <p className="eyebrow">Пример цепочки</p>
        <p className="lr-outro__path">
          Портрет → «Вам нужен свой ритм» → эксперимент «3 дня без спешки» →
          задача «Заблокировать утро» → привычка «10 минут тишины»
        </p>
        <p className="lr-outro__note">
          Откройте любую карточку — увидите хлебные крошки и сможете вернуться
          к источнику. Ничего не появляется «из воздуха».
        </p>
      </footer>

      <ol className="sr-only">
        {items.map((item) => (
          <li key={item.id}>
            <strong>{item.label}.</strong> {item.copy}
          </li>
        ))}
      </ol>
    </section>
  )
}
