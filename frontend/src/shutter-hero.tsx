import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { Observer } from 'gsap/Observer'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, Observer, ScrollTrigger)

export function ShutterHero() {
  const shutterRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      const shutter = shutterRef.current
      if (!shutter) return

      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const frontArt = shutter.querySelector<HTMLElement>('[data-shutter-front]')
      const backArt = shutter.querySelector<HTMLElement>('[data-shutter-back]')
      const underlay = shutter.querySelector<HTMLElement>('[data-shutter-underlay]')
      if (!frontArt || !underlay) return

      const slatCount = 12
      const maxAngle = 78
      const spread = 2.15

      const resize = () => {
        const height = shutter.getBoundingClientRect().height
        shutter.style.setProperty('--shutter-unit', `${height / slatCount}px`)
        shutter.style.setProperty('--shutter-h', '100%')
      }
      resize()

      if (reduced) return

      const slatsRoot = document.createElement('div')
      slatsRoot.className = 'shutter__slats'
      const slats: Array<{
        hinge: HTMLElement
        wave: HTMLElement
        shadow: HTMLElement
        specular: HTMLElement
        index: number
      }> = []

      for (let i = 0; i < slatCount; i += 1) {
        const slat = document.createElement('div')
        slat.className = 'shutter__slat'
        slat.style.setProperty('--slat-i', String(i))

        const hinge = document.createElement('div')
        hinge.className = 'shutter__hinge'

        const wave = document.createElement('div')
        wave.className = 'shutter__wave'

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
        backSlice.appendChild((backArt ?? frontArt).cloneNode(true))
        backFace.appendChild(backSlice)

        const specular = document.createElement('div')
        specular.className = 'shutter__specular'
        const shadow = document.createElement('div')
        shadow.className = 'shutter__shadow'

        wave.append(frontFace, backFace, specular, shadow)
        hinge.appendChild(wave)
        slat.appendChild(hinge)
        slatsRoot.appendChild(slat)
        slats.push({ hinge, wave, shadow, specular, index: i })
      }

      shutter.appendChild(slatsRoot)
      slatsRoot.style.transformOrigin = '50% 50%'
      shutter.classList.add('is-built')

      const hinges = slats.map((slat) => slat.hinge)
      const flipTween = gsap.timeline({
        scrollTrigger: {
          trigger: shutter,
          start: 'top top',
          end: 'bottom top',
          scrub: 1.2,
        },
      })
      flipTween.to(hinges, { rotateX: -78, duration: 0.35, stagger: 0.012, ease: 'power2.out' }, 0.5)
      flipTween.to(hinges, { rotateX: 180, duration: 0.35, stagger: 0.012, ease: 'power2.inOut' }, 0.72)

      const wave = (normX: number, normY: number) => {
        const center = normY * (slatCount - 1)
        slats.forEach(({ wave, shadow, specular }, index) => {
          const distance = Math.abs(index - center)
          const influence = Math.exp(-(distance * distance) / (2 * spread * spread))
          const angle = -maxAngle * influence
          gsap.to(wave, {
            rotateX: angle,
            z: -14 * influence,
            duration: 0.32,
            ease: 'power2.out',
            overwrite: 'auto',
          })
          gsap.to(shadow, {
            opacity: Math.max(0, influence * 0.9),
            scaleY: 1 + influence * 0.5,
            duration: 0.32,
            ease: 'power2.out',
            overwrite: 'auto',
          })
          gsap.to(specular, {
            opacity: Math.max(0, influence * 0.75),
            duration: 0.24,
            ease: 'power2.out',
            overwrite: 'auto',
          })
        })
        gsap.to(underlay, {
          x: (normX - 0.5) * 22,
          y: (normY - 0.5) * 22,
          duration: 0.45,
          ease: 'power2.out',
          overwrite: 'auto',
        })
      }

      const reset = () => {
        slats.forEach(({ wave, shadow, specular }) => {
          gsap.to(wave, {
            rotateX: 0,
            z: 0,
            duration: 0.62,
            ease: 'power3.out',
            overwrite: 'auto',
          })
          gsap.to(shadow, {
            opacity: 0,
            scaleY: 1,
            duration: 0.55,
            ease: 'power2.out',
            overwrite: 'auto',
          })
          gsap.to(specular, {
            opacity: 0,
            duration: 0.35,
            ease: 'power2.out',
            overwrite: 'auto',
          })
        })
        gsap.to(underlay, {
          x: 0,
          y: 0,
          duration: 0.62,
          ease: 'power3.out',
          overwrite: 'auto',
        })
      }

      const ripple = (centerIndex: number) => {
        slats.forEach(({ wave, shadow }, index) => {
          const distance = Math.abs(index - centerIndex)
          const delay = distance * 0.035
          gsap.to(wave, {
            rotateX: -58,
            z: -8,
            duration: 0.26,
            delay,
            ease: 'power2.out',
            overwrite: 'auto',
          })
          gsap.to(shadow, {
            opacity: 0.75,
            scaleY: 1.2,
            duration: 0.26,
            delay,
            ease: 'power2.out',
            overwrite: 'auto',
          })
          gsap.to(wave, {
            rotateX: 0,
            z: 0,
            duration: 0.68,
            delay: delay + 0.28,
            ease: 'power3.out',
            overwrite: 'auto',
          })
          gsap.to(shadow, {
            opacity: 0,
            scaleY: 1,
            duration: 0.62,
            delay: delay + 0.28,
            ease: 'power2.out',
            overwrite: 'auto',
          })
        })
      }

      const onMove = (event: PointerEvent) => {
        const rect = shutter.getBoundingClientRect()
        const x = (event.clientX - rect.left) / rect.width
        const y = (event.clientY - rect.top) / rect.height
        if (x < 0 || x > 1 || y < 0 || y > 1) {
          reset()
          return
        }
        wave(x, y)
      }

      const onLeave = () => reset()
      const onClick = (event: MouseEvent) => {
        const rect = shutter.getBoundingClientRect()
        const y = (event.clientY - rect.top) / rect.height
        const centerIndex = Math.min(
          slatCount - 1,
          Math.max(0, Math.floor(y * slatCount)),
        )
        ripple(centerIndex)
      }

      const onResize = () => resize()
      shutter.addEventListener('pointermove', onMove)
      shutter.addEventListener('pointerleave', onLeave)
      shutter.addEventListener('click', onClick)
      window.addEventListener('resize', onResize)

      return () => {
        shutter.removeEventListener('pointermove', onMove)
        shutter.removeEventListener('pointerleave', onLeave)
        shutter.removeEventListener('click', onClick)
        window.removeEventListener('resize', onResize)
        flipTween.kill()
        slatsRoot.remove()
        shutter.classList.remove('is-built')
      }
    },
    { scope: shutterRef },
  )

  return (
    <section className="shutter-hero" aria-label="Forma hero">
      <div
        className="shutter"
        ref={shutterRef}
        data-shutter
        data-shutter-slats="12"
        tabIndex={0}
        aria-label="Forma hero printed across kinetic louvre blinds"
      >
        <div className="shutter__underlay" data-shutter-underlay>
          <span className="underlay-glow" aria-hidden="true" />
          <p className="underlay-eyebrow">FORMA</p>
          <p className="underlay-title">
            ПРОСТРАНСТВО ДЛЯ
            <br />
            ПОНИМАНИЯ СЕБЯ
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
          <p className="art-foot">
            <span>
              Исследуй свои особенности, замечай закономерности, формулируй мысли и
              превращай понимание в действия.
            </span>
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
