import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, ScrollTrigger)

const WORDS = [
  { en: 'Understand.', ru: 'Понимай.' },
  { en: 'Explore.', ru: 'Исследуй.' },
  { en: 'Evolve.', ru: 'Развивайся.' },
] as const

export function FooterTitle() {
  const rootRef = useRef<HTMLHeadingElement>(null)

  useGSAP(
    () => {
      const root = rootRef.current
      if (!root || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

      const english = gsap.utils.toArray<HTMLElement>('.footer-title-en', root)
      const russian = gsap.utils.toArray<HTMLElement>('.footer-title-ru', root)
      const trigger = root.closest('.footer') ?? root

      gsap.set(english, { yPercent: 0, rotationX: 0, opacity: 1 })
      gsap.set(russian, { yPercent: 120, rotationX: 16, opacity: 0 })

      const timeline = gsap.timeline({
        defaults: { duration: 0.62, ease: 'expo.inOut' },
        scrollTrigger: {
          trigger,
          start: 'top 68%',
          end: 'bottom bottom',
          scrub: 0.65,
          invalidateOnRefresh: true,
        },
      })

      timeline
        .to(
          english,
          {
            yPercent: -120,
            rotationX: -16,
            opacity: 0,
            stagger: { each: 0.18, from: 'random' },
          },
          0,
        )
        .to(
          russian,
          {
            yPercent: 0,
            rotationX: 0,
            opacity: 1,
            stagger: { each: 0.18, from: 'random' },
          },
          0,
        )
        .to(
          russian,
          {
            yPercent: 120,
            rotationX: 16,
            opacity: 0,
            stagger: { each: 0.14, from: 'random' },
          },
          1.55,
        )
        .to(
          english,
          {
            yPercent: 0,
            rotationX: 0,
            opacity: 1,
            stagger: { each: 0.14, from: 'random' },
          },
          1.55,
        )
        .to({}, { duration: 0.35 })
    },
    { scope: rootRef },
  )

  return (
    <h2 className="footer-title" ref={rootRef}>
      <span className="sr-only">Understand. Explore. Evolve.</span>
      <span className="footer-title-inner" aria-hidden="true">
        {WORDS.map((word) => (
          <span className="footer-title-word" key={word.en}>
            <span className="footer-title-en">{word.en}</span>
            <span className="footer-title-ru">{word.ru}</span>
          </span>
        ))}
      </span>
    </h2>
  )
}
