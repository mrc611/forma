import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { CustomEase } from 'gsap/CustomEase'
import { SplitText } from 'gsap/SplitText'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(useGSAP, CustomEase, SplitText, ScrollTrigger)
CustomEase.create('formaTextOut', '0.25,1,0.5,1')

const SVG_NS = 'http://www.w3.org/2000/svg'
const BLUR_START = 50
const GOO_MATRIX = '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -8'

const TEXT_REVEAL_SELECTOR = [
  '.hero-eyebrow',
  '.hero-title > span',
  '.hero-lead',
  '.hero-mantra',
  '.hero-start-intro > .eyebrow',
  '.hero-start-intro > h2',
  '.hero-start-intro > p',
  '.section-head > .eyebrow',
  '.section-head > .section-tag',
  '.section-head > h2',
  '.section-head > p',
  '.connections-note > span',
  '.connections-note > p',
  '.cta-band h2',
  '.cta-band p',
].join(',')

/**
 * Lines assemble out of blurred alpha blobs, following the same SVG goo
 * filter used by bleibtgleich.dev. Opacity is never animated.
 */
export function useTextReveal(rootRef: { current: HTMLElement | null }) {
  useGSAP(
    (_context) => {
      const root = rootRef.current
      if (!root || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return
      }
      if (!('IntersectionObserver' in window)) return

      const targets = Array.from(root.querySelectorAll<HTMLElement>(TEXT_REVEAL_SELECTOR))
      if (!targets.length) return

      const svg = document.createElementNS(SVG_NS, 'svg')
      svg.setAttribute('aria-hidden', 'true')
      svg.setAttribute('width', '0')
      svg.setAttribute('height', '0')
      svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;'

      const defs = document.createElementNS(SVG_NS, 'defs')
      svg.appendChild(defs)
      root.appendChild(svg)

      const splits: SplitText[] = []
      const filters: SVGFilterElement[] = []
      const triggers: ScrollTrigger[] = []

      targets.forEach((target, targetIndex) => {
        const split = new SplitText(target, {
          type: 'lines',
          linesClass: 'text-reveal-line',
          aria: 'auto',
        })
        splits.push(split)

        const lines = split.lines as HTMLElement[]
        if (!lines.length) return

        const lineFilters: SVGFilterElement[] = []
        const blurNodes: SVGFEGaussianBlurElement[] = []

        lines.forEach((line, lineIndex) => {
          const filterId = `forma-goo-${targetIndex}-${lineIndex}`
          const filter = document.createElementNS(SVG_NS, 'filter')
          filter.setAttribute('id', filterId)
          filter.setAttribute('x', '-25%')
          filter.setAttribute('y', '-25%')
          filter.setAttribute('width', '150%')
          filter.setAttribute('height', '150%')
          filter.setAttribute('color-interpolation-filters', 'sRGB')

          const blur = document.createElementNS(SVG_NS, 'feGaussianBlur')
          blur.setAttribute('in', 'SourceGraphic')
          blur.setAttribute('stdDeviation', String(BLUR_START))
          blur.setAttribute('result', 'blur')

          const matrix = document.createElementNS(SVG_NS, 'feColorMatrix')
          matrix.setAttribute('in', 'blur')
          matrix.setAttribute('mode', 'matrix')
          matrix.setAttribute('values', GOO_MATRIX)
          matrix.setAttribute('result', 'goo')

          filter.append(blur, matrix)
          defs.appendChild(filter)
          filters.push(filter)
          lineFilters.push(filter)
          blurNodes.push(blur)

          line.style.display = 'block'
          line.style.filter = `url(#${filterId})`
        })

        const scrollTrigger = ScrollTrigger.create({
          trigger: target,
          start: 'top 92%',
          end: 'top 22%',
          scrub: 2.2,
          onUpdate: (self) => {
            const blurValue = (1 - self.progress) * BLUR_START
            blurNodes.forEach((blur, lineIndex) => {
              blur.setAttribute('stdDeviation', String(blurValue + lineIndex * 0))
            })
          },
        })

        triggers.push(scrollTrigger)
      })

      return () => {
        triggers.forEach((trigger) => trigger.kill())
        splits.forEach((split) => split.revert())
        filters.forEach((filter) => filter.remove())
        svg.remove()
      }
    },
    { scope: rootRef },
  )
}
