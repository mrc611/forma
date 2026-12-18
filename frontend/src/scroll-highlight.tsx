// Forma-адаптация бесплатного эффекта GSAP Vault
// «Scroll Text Highlight» — https://gsapvault.com/effects/scroll-text-highlight
// Логика взята целиком из публичного исходника; ВИЗУАЛ — палитра Forma:
// тёмный pine, кремовый paper, оранжевый signal как.front reading accent.
// SplitText слова → ghost preview →_signal edge → accent → ink; scrub/reversible.
import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText)

const STATEMENT =
  'У каждой идеи из портрета есть источник. У каждой проверки есть итог. '
  + 'Если описание расходится с тем, что произошло в жизни, запишите, в чём именно. Так вы сохраните важные для вас детали.'

const EDGE = 0.16
const FLASH = 0.28
const SETTLE = 0.72
const STEP = 1

export function ScrollHighlight({ id = 'method' }: { id?: string }) {
  const root = useRef<HTMLElement>(null)

  useGSAP(
    () => {
      const section = root.current
      if (!section) return
      const block = section.querySelector<HTMLElement>('.sh-block')
      const progress = section.querySelector<HTMLElement>('.sh-progress-fill')
      const current = section.querySelector<HTMLElement>('.sh-current')
      if (!block) return

      const mm = gsap.matchMedia()
      let splits: SplitText[] = []
      let active = true

      mm.add(
        {
          motion: '(prefers-reduced-motion: no-preference)',
          reduce: '(prefers-reduced-motion: reduce)',
        },
        (context) => {
          if (!context.conditions?.motion) {
            block.style.opacity = '1'
            return
          }

          section.classList.add('has-forma-highlight')
          const cleanup = () => {
            active = false
            splits.forEach((split) => split.revert())
            splits = []
            section.classList.remove('has-forma-highlight')
            const sr = section.querySelector('[data-sh-sr]')
            sr?.remove()
            block.removeAttribute('aria-hidden')
          }

          document.fonts.ready.then(() => {
            if (!active || !block.isConnected) return

            // полная фраза один раз для скринридера; разбитые слова — декорация
            const sr = document.createElement('p')
            sr.setAttribute('data-sh-sr', '')
            sr.textContent = STATEMENT.replace(/\s+/g, ' ').trim()
            sr.className = 'sh-sr-only'
            block.parentNode?.insertBefore(sr, block)
            block.setAttribute('aria-hidden', 'true')

            // aria:'none' — не ставим aria-label на <p> без role
            const split = new SplitText(block, { type: 'words', wordsClass: 'sh-word', aria: 'none' })
            splits.push(split)
            const words = split.words
            if (!words.length) return

            // два слоя в одном боксе: ghost из data-mark + реальный текст
            const texts = words.map((word) => {
              const text = document.createElement('span')
              text.className = 'sh-word__text'
              while (word.firstChild) text.appendChild(word.firstChild)
              word.appendChild(text)
              word.setAttribute('data-mark', text.textContent ?? '')
              return text
            })

            const foreground = getComputedStyle(block).color
            gsap.set(words, { y: 7 })
            gsap.set(texts, { autoAlpha: 0, color: foreground })
            if (progress) gsap.set(progress, { scaleX: 0, transformOrigin: 'left center' })

            const tl = gsap.timeline({ defaults: { ease: 'none' } })
            words.forEach((word, index) => {
              const at = index * STEP
              const text = texts[index]
              tl.fromTo(word, { '--sh-ghost': 0.13 }, { '--sh-ghost': 0, duration: EDGE }, at)
                .to(word, { y: -7 * 0.45, duration: EDGE }, at)
                .to(text, { autoAlpha: 1, color: 'var(--signal)', duration: EDGE }, at)
                .to(word, { y: -7, duration: FLASH }, at + EDGE)
                .to(text, { color: 'var(--paper)', duration: SETTLE }, at + EDGE + FLASH)
                .to(word, { y: 0, duration: SETTLE }, at + EDGE + FLASH)
            })

            ScrollTrigger.create({
              trigger: section,
              animation: tl,
              start: 'top top',
              end: 'bottom bottom',
              scrub: true,
              invalidateOnRefresh: true,
              onUpdate: (self) => {
                if (progress?.isConnected) gsap.set(progress, { scaleX: self.progress })
                if (current?.isConnected) {
                  const count = Math.min(words.length, Math.floor(self.progress * words.length))
                  current.textContent = `${String(count).padStart(2, '0')} / ${String(words.length).padStart(2, '0')}`
                }
              },
            })
            ScrollTrigger.refresh()
          })

          return cleanup
        },
        root,
      )

      return () => mm.revert()
    },
    { scope: root },
  )

  return (
    <section className="section sh-section" id={id} ref={root} aria-labelledby="sh-title">
      <div className="sh-stage">
        <header className="sh-meta">
          <p className="eyebrow">Метод Forma</p>
          <span className="sh-cue" aria-hidden="true">Читайте, прокручивая</span>
        </header>
        <h2 className="sh-title" id="sh-title">Как читать результат</h2>
        <p className="sh-block">{STATEMENT}</p>
        <footer className="sh-coord" aria-hidden="true">
          <span>Линия чтения</span>
          <span className="sh-progress-track"><span className="sh-progress-fill" /></span>
          <span className="sh-current">00 / 00</span>
        </footer>
      </div>
    </section>
  )
}
