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
      if (!frontArt) return

      const slatCount = 8

      const slatsRoot = document.createElement('div')
      slatsRoot.className = 'shutter__slats'

      for (let i = 0; i < slatCount; i += 1) {
        const slat = document.createElement('div')
        slat.className = 'shutter__slat'

        const hinge = document.createElement('div')
        hinge.className = 'shutter__hinge'

        const frontFace = document.createElement('div')
        frontFace.className = 'shutter__face shutter__face--front'

        const backFace = document.createElement('div')
        backFace.className = 'shutter__face shutter__face--back'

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
      // Текст живёт над жалюзи: переворот не режет буквы на полосы.
      gsap.set(frontArt, { opacity: 1 })
      if (backArt) {
        backArt.removeAttribute('hidden')
        gsap.set(backArt, { opacity: 0 })
      }
      flipTween.to(frontArt, { opacity: 0, duration: 0.1, ease: 'none' }, 0)
      flipTween.to(
        hinges,
        { rotateX: 180, duration: 0.52, stagger: 0.004, ease: 'none' },
        0.04,
      )
      if (backArt) {
        flipTween.to(backArt, { opacity: 1, duration: 0.12, ease: 'none' }, 0.56)
      }
      flipTween.to({}, { duration: 0.32 }, 0.68)
      let disposed = false
      void document.fonts.ready.then(() => {
        if (!disposed) ScrollTrigger.refresh()
      })

      return () => {
        disposed = true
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
      <div className="shutter" ref={shutterRef} data-shutter data-shutter-slats="8">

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
