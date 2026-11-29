import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, ScrollTrigger)

export function ShutterHero() {
  const shutterRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      const shutter = shutterRef.current
      if (!shutter) return

      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

      const frontArt = shutter.querySelector<HTMLElement>('[data-shutter-front]')
      const backArt = shutter.querySelector<HTMLElement>('[data-shutter-back]')
      const underlay = shutter.querySelector<HTMLElement>('[data-shutter-underlay]')
      const underlayTitle = underlay?.querySelector<HTMLElement>('.underlay-title') ?? null
      if (!frontArt) return

      const slatCount = 12

      const resize = () => {
        const height = shutter.getBoundingClientRect().height
        shutter.style.setProperty('--shutter-unit', `${height / slatCount}px`)
        shutter.style.setProperty('--shutter-h', '100%')
      }
      resize()

      const slatsRoot = document.createElement('div')
      slatsRoot.className = 'shutter__slats'

      for (let i = 0; i < slatCount; i += 1) {
        const slat = document.createElement('div')
        slat.className = 'shutter__slat'
        slat.style.setProperty('--slat-i', String(i))

        const hinge = document.createElement('div')
        hinge.className = 'shutter__hinge'

        const frontFace = document.createElement('div')
        frontFace.className = 'shutter__face shutter__face--front'
        const frontSlice = document.createElement('div')
        frontSlice.className = 'shutter__slice'
        frontSlice.appendChild(frontArt.cloneNode(true))
        frontFace.appendChild(frontSlice)

        const backFace = document.createElement('div')
        backFace.className = 'shutter__face shutter__face--back'
        const backSlice = document.createElement('div')
        backSlice.className = 'shutter__slice'
        const backClone = (backArt ?? frontArt).cloneNode(true) as HTMLElement
        backClone.removeAttribute('hidden')
        backSlice.appendChild(backClone)
        backFace.appendChild(backSlice)

        hinge.append(frontFace, backFace)
        slat.appendChild(hinge)
        slatsRoot.appendChild(slat)
      }

      shutter.appendChild(slatsRoot)
      shutter.classList.add('is-built')

      const hinges = Array.from(slatsRoot.querySelectorAll<HTMLElement>('.shutter__hinge'))
      const heroSection = shutter.closest<HTMLElement>('.shutter-hero') ?? shutter
      const flipTween = gsap.timeline({
        scrollTrigger: {
          trigger: heroSection,
          start: () =>
            `top ${document.querySelector('.topbar')?.getBoundingClientRect().height ?? 0}px`,
          end: '+=150%',
          scrub: true,
          pin: heroSection,
          pinSpacing: true,
          anticipatePin: 1,
          invalidateOnRefresh: true,
        },
      })
      flipTween.to(hinges, { rotateX: 78, duration: 0.42, stagger: 0.01, ease: 'none' }, 0)
      flipTween.to(hinges, { rotateX: 180, duration: 0.42, stagger: 0.01, ease: 'none' }, 0.6)

      if (underlay) {
        flipTween.fromTo(
          underlay,
          { yPercent: 0 },
          { yPercent: -5, duration: 1.13, ease: 'none' },
          0,
        )
      }

      if (underlayTitle) {
        flipTween.fromTo(
          underlayTitle,
          { yPercent: 0, textShadow: '0px 4px 12px rgba(1, 50, 48, 0.14)' },
          {
            yPercent: -11,
            textShadow: '0px 18px 34px rgba(1, 50, 48, 0.28)',
            duration: 1.13,
            ease: 'none',
          },
          0,
        )
      }

      let disposed = false
      void document.fonts.ready.then(() => {
        if (!disposed) ScrollTrigger.refresh()
      })

      window.addEventListener('resize', resize)

      return () => {
        disposed = true
        window.removeEventListener('resize', resize)
        flipTween.scrollTrigger?.kill()
        flipTween.kill()
        slatsRoot.remove()
        shutter.classList.remove('is-built')
      }
    },
    { scope: shutterRef },
  )

  return (
    <section className="shutter-hero" aria-label="Forma hero">
      <div className="shutter" ref={shutterRef} data-shutter data-shutter-slats="12">
        <div className="shutter__underlay" data-shutter-underlay>
          <p className="underlay-eyebrow">FORMA</p>
          <p className="underlay-title">
            ПРОСТРАНСТВО ДЛЯ
            <br />
            ЗНАКОМСТВА С СОБОЙ
          </p>
          <p className="underlay-foot">
            <span>Understand. Explore. Evolve.</span>
            <span>Пространство для понимания себя и осознанного развития.</span>
          </p>
        </div>

        <div className="shutter__art shutter__art--front" data-shutter-front>
          <p className="art-eyebrow">
            <span>FORMA</span>
            <span>Портрет · три системы</span>
          </p>
          <h1 className="art-title">FORMA</h1>
          <p className="art-lead">
            Исследуй свои особенности, замечай закономерности, формулируй мысли и
            превращай понимание в действия.
          </p>
          <p className="art-foot">
            <span>Understand. Explore. Evolve.</span>
          </p>
        </div>

        <div
          className="shutter__art shutter__art--back"
          id="shutter-reverse"
          data-shutter-back
          hidden
        >
          <p className="art-eyebrow">
            <span>FORMA</span>
            <span>Обратная сторона</span>
          </p>
          <p className="art-title">
            FORMA
            <br />
            FUTURES
          </p>
          <p className="art-foot">
            <span>Понимание → действие</span>
            <span>Личный профиль</span>
          </p>
        </div>
      </div>
    </section>
  )
}
