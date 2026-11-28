import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { QuoteRotator } from './quote-rotator'
import { PLANS } from './plans'
import type { SessionUser } from './types'

const SYSTEMS = [
  {
    id: 'numerology',
    title: 'Нумерология',
    kicker: 'Числа',
    copy: 'Число жизненного пути, день рождения и личный год — из даты и написания имени.',
    note: 'Показывает ритм, с которым вам естественно двигаться: что даётся легко и где вы себя перегружаете.',
  },
  {
    id: 'astro',
    title: 'Натальная карта',
    kicker: 'Небо',
    copy: 'Планеты, асцендент и дома на момент рождения — по актуальным астрономическим данным.',
    note: 'Показывает декорации: в какой роли вы входите в комнату и какими темами жизнь возвращается к вам.',
  },
  {
    id: 'design',
    title: 'Human Design',
    kicker: 'Тело',
    copy: 'Тип, авторитет, профиль и центры — по положению планет на момент рождения.',
    note: 'Показывает механику решений: как вы устроены в действии и откуда берёте уверенность.',
  },
] as const

// ===== NUMEROLOGY: Sacred Geometry / Life Path =====
function NumerologyVisual() {
  const svgRef = useRef<SVGSVGElement>(null)
  
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) return
    
    // Subtle ambient: slow pulse on the central master numbers
    const pillars = svg.querySelectorAll('.pillar')
    const baseLine = svg.querySelector('.base-line')
    const masterShape = svg.querySelector('.master-shape')
    
    pillars.forEach((el, i) => {
      el.animate([
        { transform: 'scaleY(1)', opacity: 1 },
        { transform: 'scaleY(1.02)', opacity: 0.8 },
        { transform: 'scaleY(1)', opacity: 1 }
      ], { duration: 4000, easing: 'ease-in-out', iterations: Infinity, delay: i * 500 })
    })
    
    if (baseLine) {
      baseLine.animate([
        { opacity: 1 },
        { opacity: 0.5 },
        { opacity: 1 }
      ], { duration: 4000, easing: 'ease-in-out', iterations: Infinity, delay: 1000 })
    }
    
    if (masterShape) {
      masterShape.animate([
        { opacity: 0.7 },
        { opacity: 0.4 },
        { opacity: 0.7 }
      ], { duration: 5000, easing: 'ease-in-out', iterations: Infinity, delay: 1500 })
    }
  }, [])
  
  return (
    <div className="visual-numerology" aria-hidden="true">
      <svg ref={svgRef} viewBox="0 0 400 400" className="numerology-svg">
        <defs>
          <radialGradient id="numGrad1" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--signal)" stopOpacity="0.15" />
            <stop offset="100%" stopColor="var(--signal)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="numGrad2" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--pine)" stopOpacity="0.12" />
            <stop offset="100%" stopColor="var(--pine)" stopOpacity="0" />
          </radialGradient>
        </defs>
        
        {/* Background sacred geometry - Flower of Life pattern */}
        <g className="flower-of-life" fill="none" stroke="var(--pine-12)" strokeWidth="0.8">
          {[0, 60, 120, 180, 240, 300].map((angle, i) => (
            <circle
              key={i}
              cx={200 + 50 * Math.cos((angle - 90) * Math.PI / 180)}
              cy={200 + 50 * Math.sin((angle - 90) * Math.PI / 180)}
              r={50}
              className="flower-circle"
              style={{ animationDelay: `${i * 0.15}s` }}
            />
          ))}
          <circle cx="200" cy="200" r={50} className="flower-circle" style={{ animationDelay: '0.9s' }} />
        </g>

        {/* Central number geometry - 11/22 master numbers */}
        <g className="master-numbers" transform="translate(200, 200)">
          {/* Number 11 - two pillars */}
          <g className="number-eleven" transform="translate(-35, -20)">
            <rect x="0" y="0" width="8" height="60" rx="4" fill="var(--signal)" className="pillar" style={{ animationDelay: '0.2s' }} />
            <rect x="22" y="0" width="8" height="60" rx="4" fill="var(--signal)" className="pillar" style={{ animationDelay: '0.4s' }} />
            <line x1="4" y1="65" x2="30" y2="65" stroke="var(--signal)" strokeWidth="3" strokeLinecap="round" className="base-line" style={{ animationDelay: '0.6s' }} />
          </g>
          
          {/* Number 22 - master builder */}
          <g className="number-twentytwo" transform="translate(27, -20)">
            <path d="M0,0 L20,0 L20,20 L0,20 Z M0,20 L20,40 L20,60 L0,40 Z" fill="none" stroke="var(--pine)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="master-shape" style={{ animationDelay: '0.8s' }} />
          </g>
        </g>

        {/* Golden ratio spiral hint - static */}
        <path
          className="golden-spiral"
          d="M200,200 
             C200,200 210,200 210,190
             C210,190 220,190 220,180
             C220,180 220,170 230,170
             C230,170 230,160 240,160
             C240,160 240,150 250,150
             C250,150 250,140 260,140
             C260,140 260,130 270,130"
          fill="none"
          stroke="var(--signal-ink)"
          strokeWidth="1.5"
          strokeDasharray="8 4"
          opacity="0.3"
        />
      </svg>
    </div>
  )
}

// ===== NATAL CHART: Celestial Mechanics / Zodiac Wheel =====
function AstroVisual() {
  const svgRef = useRef<SVGSVGElement>(null)
  
  const planets = [
    { name: 'sun', angle: -90, distance: 0, size: 16, color: 'var(--signal)', orbit: 0, speed: 0 },
    { name: 'mercury', angle: -45, distance: 48, size: 5, color: 'var(--pine-72)', orbit: 48, speed: 4.15 },
    { name: 'venus', angle: 15, distance: 72, size: 7, color: '#e8c58d', orbit: 72, speed: 1.62 },
    { name: 'earth', angle: 60, distance: 96, size: 7, color: '#4a90d9', orbit: 96, speed: 1 },
    { name: 'mars', angle: 120, distance: 128, size: 6, color: '#d94a2b', orbit: 128, speed: 0.53 },
    { name: 'jupiter', angle: 200, distance: 176, size: 12, color: '#d4a574', orbit: 176, speed: 0.084 },
    { name: 'saturn', angle: 280, distance: 224, size: 10, color: '#f4e4bc', orbit: 224, speed: 0.034 },
  ]
  
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) return
    
    // Subtle ambient: slow starfield twinkle
    const stars = svg.querySelectorAll('.star')
    stars.forEach((star) => {
      const duration = 3000 + Math.random() * 4000
      star.animate([
        { opacity: 0.2, transform: 'scale(0.8)' },
        { opacity: 1, transform: 'scale(1.3)' },
        { opacity: 0.2, transform: 'scale(0.8)' }
      ], { duration, easing: 'linear', iterations: Infinity, delay: Math.random() * 2000 })
    })
    
    // Planet orbits using WAAPI - each at their own speed
    const planetGroups = svg.querySelectorAll('.planet-group[data-orbit-speed]')
    planetGroups.forEach((group) => {
      const el = group as HTMLElement
      const speed = parseFloat(el.getAttribute('data-orbit-speed') || '20')
      const initialAngle = parseFloat(el.getAttribute('data-initial-angle') || '0')
      const planetBody = el.querySelector('.planet-body')
      
      // Set initial rotation
      el.style.transform = `rotate(${initialAngle}deg)`
      
      // Orbit animation
      el.animate([
        { transform: `rotate(${initialAngle}deg)` },
        { transform: `rotate(${initialAngle + 360}deg)` }
      ], { duration: speed * 1000, easing: 'linear', iterations: Infinity })
      
      // Subtle planet pulse
      if (planetBody) {
        planetBody.animate([
          { transform: 'scale(1)' },
          { transform: 'scale(1.05)' },
          { transform: 'scale(1)' }
        ], { duration: 4000, easing: 'ease-in-out', iterations: Infinity, delay: Math.random() * 1000 })
      }
    })
    
    // Saturn rings slow rotation
    const saturnRings = svg.querySelector('.saturn-rings')
    if (saturnRings) {
      saturnRings.animate([
        { transform: 'rotate(0deg)' },
        { transform: 'rotate(360deg)' }
      ], { duration: 60000, easing: 'linear', iterations: Infinity })
    }
    
    // Sun corona subtle pulse
    const coronaRings = svg.querySelectorAll('.corona-ring')
    coronaRings.forEach((ring, i) => {
      ring.animate([
        { r: 24, opacity: 0.15 },
        { r: 40, opacity: 0.03 },
        { r: 24, opacity: 0.15 }
      ], { duration: 5000, easing: 'ease-in-out', iterations: Infinity, delay: i * 800 })
    })
    
  }, [])
  
  return (
    <div className="visual-astro" aria-hidden="true">
      <svg ref={svgRef} viewBox="0 0 400 400" className="astro-svg">
        <defs>
          <radialGradient id="skyGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--pine)" stopOpacity="0.08" />
            <stop offset="60%" stopColor="var(--pine)" stopOpacity="0.02" />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Background starfield */}
        <g className="starfield" fill="var(--pine-34)">
          {[...Array(60)].map((_, i) => (
            <circle
              key={i}
              cx={Math.random() * 400}
              cy={Math.random() * 400}
              r={Math.random() * 1.5 + 0.3}
              className="star"
            />
          ))}
        </g>

        {/* Zodiac wheel - 12 signs */}
        <g className="zodiac-wheel" transform="translate(200, 200)" fill="none" stroke="var(--pine-12)" strokeWidth="0.6">
          {[...Array(12)].map((_, i) => {
            const angle = i * 30 - 90
            return (
              <g key={i} className="zodiac-sector" style={{ animationDelay: `${i * 0.05}s` }}>
                <path d={`M0,0 L${240 * Math.cos(angle * Math.PI / 180)},${240 * Math.sin(angle * Math.PI / 180)}`} />
                <path d={`M0,0 L${240 * Math.cos((angle + 30) * Math.PI / 180)},${240 * Math.sin((angle + 30) * Math.PI / 180)}`} />
                <path d={`M${180 * Math.cos(angle * Math.PI / 180)},${180 * Math.sin(angle * Math.PI / 180)} A180,180 0 0,1 ${180 * Math.cos((angle + 30) * Math.PI / 180)},${180 * Math.sin((angle + 30) * Math.PI / 180)}`} />
                <text
                  x={210 * Math.cos((angle + 15) * Math.PI / 180)}
                  y={210 * Math.sin((angle + 15) * Math.PI / 180) + 4}
                  textAnchor="middle"
                  fontSize="9"
                  fill="var(--pine-56)"
                  fontFamily="var(--serif)"
                  transform={`rotate(${angle + 15})`}
                  className="zodiac-glyph"
                >
                  {['♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓'][i]}
                </text>
              </g>
            )
          })}
        </g>

        {/* Planetary orbits */}
        <g className="orbits" fill="none" stroke="var(--pine-06)" strokeWidth="0.8" transform="translate(200, 200)">
          {planets.filter(p => p.orbit > 0).map((planet, i) => (
            <circle
              key={planet.name}
              r={planet.orbit}
              className="orbit-ring"
              style={{ animationDelay: `${i * 0.1}s` }}
            />
          ))}
        </g>

        {/* Planets */}
        <g className="planets" transform="translate(200, 200)">
          {planets.map((planet) => (
            <g
              key={planet.name}
              className="planet-group"
              data-orbit-radius={planet.orbit}
              data-orbit-speed={20 / (planet.speed || 0.01)}
              data-initial-angle={planet.angle}
            >
              {/* Planet with glow */}
              <circle
                r={planet.size}
                fill={planet.color}
                filter="url(#glow)"
                className="planet-body"
              />
              {/* Saturn rings */}
              {planet.name === 'saturn' && (
                <ellipse
                  rx={planet.size * 2.2}
                  ry={planet.size * 0.8}
                  fill="none"
                  stroke="var(--paper)"
                  strokeWidth="1.5"
                  opacity="0.6"
                  className="saturn-rings"
                />
              )}
              {/* Sun corona */}
              {planet.name === 'sun' && (
                <g className="sun-corona" fill="var(--signal)" fillOpacity="0.15">
                  {[0, 1, 2].map((i) => (
                    <circle key={i} r={planet.size + 8 + i * 8} className="corona-ring" style={{ animationDelay: `${i * 0.5}s` }} />
                  ))}
                </g>
              )}
            </g>
          ))}
        </g>

        {/* Central ascendant/MC cross */}
        <g className="angles-cross" transform="translate(200, 200)" stroke="var(--signal)" strokeWidth="1.5" strokeLinecap="round" opacity="0.5">
          <line x1="-80" y1="0" x2="80" y2="0" className="mc-line" />
          <line x1="0" y1="-80" x2="0" y2="80" className="asc-line" />
          <circle r="4" fill="var(--signal)" className="center-point" />
        </g>

        {/* Aspect lines - subtle connections between planets */}
        <g className="aspect-lines" fill="none" stroke="var(--signal-ink)" strokeWidth="0.5" strokeDasharray="4 6" opacity="0.15" transform="translate(200, 200)">
          <line x1={96 * Math.cos(60 * Math.PI / 180)} y1={96 * Math.sin(60 * Math.PI / 180)} x2={128 * Math.cos(120 * Math.PI / 180)} y2={128 * Math.sin(120 * Math.PI / 180)} className="aspect-trine" />
          <line x1={0} y1={0} x2={176 * Math.cos(200 * Math.PI / 180)} y2={176 * Math.sin(200 * Math.PI / 180)} className="aspect-opposition" />
          <line x1={48 * Math.cos(-45 * Math.PI / 180)} y1={48 * Math.sin(-45 * Math.PI / 180)} x2={96 * Math.cos(60 * Math.PI / 180)} y2={96 * Math.sin(60 * Math.PI / 180)} className="aspect-sextile" />
        </g>
      </svg>
    </div>
  )
}

// ===== HUMAN DESIGN: BodyGraph / Energy Flow =====
function DesignVisual() {
  const svgRef = useRef<SVGSVGElement>(null)
  
  // 9 Centers with positions (simplified bodygraph layout)
  const centers = [
    { id: 'head', name: 'Голова', cx: 200, cy: 55, r: 22, type: 'pressure', gates: [64, 61, 63] },
    { id: 'ajna', name: 'Аджна', cx: 200, cy: 115, r: 28, type: 'awareness', gates: [47, 24, 4, 17, 43, 11] },
    { id: 'throat', name: 'Горло', cx: 200, cy: 170, r: 32, type: 'manifestation', gates: [62, 23, 56, 35, 12, 45, 33, 8, 31, 20, 16] },
    { id: 'g', name: 'G-центр', cx: 200, cy: 240, r: 30, type: 'identity', gates: [1, 13, 25, 46, 2, 15, 10, 7] },
    { id: 'heart', name: 'Сердце', cx: 115, cy: 195, r: 26, type: 'motor', gates: [21, 40, 26, 51] },
    { id: 'sacral', name: 'Сакральный', cx: 285, cy: 195, r: 26, type: 'motor', gates: [5, 14, 29, 59, 9, 3, 42, 27, 34] },
    { id: 'spleen', name: 'Селезёнка', cx: 115, cy: 280, r: 26, type: 'awareness', gates: [48, 57, 44, 50, 32, 28, 18] },
    { id: 'solar', name: 'Солнечное сплетение', cx: 285, cy: 280, r: 26, type: 'motor', gates: [6, 37, 22, 36, 30, 55, 49] },
    { id: 'root', name: 'Корень', cx: 200, cy: 345, r: 28, type: 'pressure', gates: [53, 60, 52, 19, 39, 41, 58, 38, 54] },
  ]
  
  const channels = [
    { from: 'head', to: 'ajna', gates: [64, 47] },
    { from: 'head', to: 'ajna', gates: [61, 24] },
    { from: 'head', to: 'ajna', gates: [63, 4] },
    { from: 'ajna', to: 'throat', gates: [17, 62] },
    { from: 'ajna', to: 'throat', gates: [43, 23] },
    { from: 'ajna', to: 'throat', gates: [11, 56] },
    { from: 'throat', to: 'g', gates: [1, 8] },
    { from: 'throat', to: 'g', gates: [13, 33] },
    { from: 'throat', to: 'g', gates: [46, 29] },
    { from: 'g', to: 'heart', gates: [21, 25] },
    { from: 'g', to: 'sacral', gates: [2, 14] },
    { from: 'g', to: 'sacral', gates: [15, 5] },
    { from: 'heart', to: 'root', gates: [21, 53] },
    { from: 'heart', to: 'spleen', gates: [26, 44] },
    { from: 'sacral', to: 'root', gates: [29, 60] },
    { from: 'sacral', to: 'solar', gates: [59, 6] },
    { from: 'sacral', to: 'spleen', gates: [9, 57] },
    { from: 'spleen', to: 'root', gates: [32, 54] },
    { from: 'solar', to: 'root', gates: [36, 39] },
  ]
  
  const centerColors = {
    pressure: 'var(--signal)',
    awareness: 'var(--pine)',
    manifestation: 'var(--signal-ink)',
    identity: '#e8c58d',
    motor: '#d94a2b',
  }
  
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) return
    
    // Subtle ambient: slow body field breathe
    const bodyField = svg.querySelector('.body-field')
    if (bodyField) {
      bodyField.animate([
        { opacity: 0.04 },
        { opacity: 0.08 },
        { opacity: 0.04 }
      ], { duration: 8000, easing: 'ease-in-out', iterations: Infinity })
    }
    
    // Subtle pulse on centers
    const centerBodies = svg.querySelectorAll('.center-body')
    centerBodies.forEach((body, i) => {
      body.animate([
        { transform: 'scale(1)', opacity: 0.15 },
        { transform: 'scale(1.03)', opacity: 0.22 },
        { transform: 'scale(1)', opacity: 0.15 }
      ], { duration: 5000, easing: 'ease-in-out', iterations: Infinity, delay: i * 200 })
    })
    
    // Kundalini path subtle flow
    const kundaliniPath = svg.querySelector('.kundalini-path')
    if (kundaliniPath) {
      kundaliniPath.animate([
        { strokeDashoffset: 400, opacity: 0.2 },
        { strokeDashoffset: 0, opacity: 0.35 },
        { strokeDashoffset: -400, opacity: 0.2 }
      ], { duration: 10000, easing: 'ease-in-out', iterations: Infinity })
    }
    
    // Chakra points gentle pulse
    const chakraPoints = svg.querySelectorAll('.chakra-point')
    chakraPoints.forEach((point, i) => {
      point.animate([
        { transform: 'scale(1)', opacity: 0.6 },
        { transform: 'scale(1.3)', opacity: 1 },
        { transform: 'scale(1)', opacity: 0.6 }
      ], { duration: 4000, easing: 'ease-in-out', iterations: Infinity, delay: i * 300 })
    })
    
  }, [])
  
  return (
    <div className="visual-design" aria-hidden="true">
      <svg ref={svgRef} viewBox="0 0 400 400" className="design-svg">
        <defs>
          <filter id="centerGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <linearGradient id="channelGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--signal)" stopOpacity="0.6" />
            <stop offset="50%" stopColor="var(--pine)" stopOpacity="0.4" />
            <stop offset="100%" stopColor="var(--signal-ink)" stopOpacity="0.6" />
          </linearGradient>
        </defs>

        {/* Background energy field */}
        <rect width="400" height="400" fill="url(#bodyField)" className="body-field" />
        <defs>
          <radialGradient id="bodyField" cx="50%" cy="55%" r="70%">
            <stop offset="0%" stopColor="var(--pine)" stopOpacity="0.04" />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
        </defs>

        {/* Channels - static, subtle opacity */}
        <g className="channels" fill="none" stroke="url(#channelGrad)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" filter="url(#centerGlow)">
          {channels.map((channel, i) => {
            const from = centers.find(c => c.id === channel.from)!
            const to = centers.find(c => c.id === channel.to)!
            return (
              <path
                key={`${channel.from}-${channel.to}-${i}`}
                d={`M${from.cx},${from.cy} Q${(from.cx + to.cx) / 2},${(from.cy + to.cy) / 2 - 20} ${to.cx},${to.cy}`}
                className="channel-path"
                style={{ opacity: 0.5 }}
              />
            )
          })}
        </g>

        {/* Centers */}
        <g className="centers">
          {centers.map((center, i) => (
            <g
              key={center.id}
              className="center-group"
              style={{ animationDelay: `${i * 0.1}s` }}
              transform={`translate(${center.cx}, ${center.cy})`}
            >
              {/* Outer glow ring */}
              <circle
                r={center.r + 8}
                fill={centerColors[center.type as keyof typeof centerColors]}
                fillOpacity="0.08"
                className="center-glow"
                style={{ animationDelay: `${i * 0.1}s` }}
              />
              {/* Center body */}
              <circle
                r={center.r}
                fill={centerColors[center.type as keyof typeof centerColors]}
                fillOpacity="0.15"
                stroke={centerColors[center.type as keyof typeof centerColors]}
                strokeWidth="2"
                className="center-body"
                filter="url(#centerGlow)"
              />
              {/* Inner pulse */}
              <circle
                r={center.r * 0.4}
                fill={centerColors[center.type as keyof typeof centerColors]}
                fillOpacity="0.4"
                className="center-pulse"
                style={{ animationDelay: `${i * 0.1}s` }}
              />
              {/* Center label */}
              <text
                x="0"
                y={center.r + 22}
                textAnchor="middle"
                fontSize="9"
                fill="var(--pine-72)"
                fontFamily="var(--sans)"
                fontWeight="500"
                className="center-label"
              >
                {center.name}
              </text>
              {/* Gate indicators - small dots around center */}
              <g className="gate-dots" fill={centerColors[center.type as keyof typeof centerColors]}>
                {center.gates.slice(0, 6).map((gate, gi) => {
                  const angle = (gi * 60 - 90) * Math.PI / 180
                  return (
                    <circle
                      key={gate}
                      cx={(center.r + 10) * Math.cos(angle)}
                      cy={(center.r + 10) * Math.sin(angle)}
                      r={2.5}
                      className="gate-dot"
                      style={{ animationDelay: `${i * 0.1 + gi * 0.05}s` }}
                    />
                  )
                })}
              </g>
            </g>
          ))}
        </g>

        {/* Central vertical energy line - Kundalini / Hara line */}
        <g className="central-channel" transform="translate(200, 0)" stroke="var(--signal)" strokeWidth="2" strokeLinecap="round" fill="none">
          <path d="M0,55 Q0,170 0,240 Q0,300 0,370" className="kundalini-path" strokeDasharray="400" strokeDashoffset="400" opacity="0.3" />
          {/* Chakra points along central channel */}
          {[55, 115, 170, 240, 280, 345].map((cy, i) => (
            <circle key={i} cx={0} cy={cy} r={4} fill="var(--signal)" className="chakra-point" style={{ animationDelay: `${i * 0.2}s` }} />
          ))}
        </g>
      </svg>
    </div>
  )
}

// ===== HeroInstrument wrapper that renders the active visual =====
function HeroInstrument({ active }: { active: number }) {
  const visuals = [
    <NumerologyVisual key="numerology" />,
    <AstroVisual key="astro" />,
    <DesignVisual key="design" />,
  ]
  return (
    <div className="instrument" aria-hidden="true">
      <div className="instrument-viewport">
        {visuals[active]}
      </div>
    </div>
  )
}


const QUOTES = [
  {
    id: 'projector',
    rank: 1,
    system: 'Human Design',
    section: 'Сильные стороны',
    text: 'Ваша сила — видеть, где у людей и процессов слабое место. Без приглашения это знание остаётся невостребованным.',
  },
  {
    id: 'num-two',
    rank: 2,
    system: 'Нумерология',
    section: 'Сильные стороны',
    text: 'Вам проще договариваться, чем спорить: вы слышите то, что другие пропускают, и умеете это назвать.',
  },
  {
    id: 'moon-capricorn',
    rank: 3,
    system: 'Натальная карта',
    section: 'Суть',
    text: 'Вашим чувствам нужен порядок. Когда есть понятные дела и ответственность, эмоции укладываются сами.',
  },
  {
    id: 'gate-44',
    rank: 4,
    system: 'Human Design',
    section: 'Ворота 44',
    text: 'Вы быстро чувствуете, что в ситуации повторяется. Интуиция точнее, когда вы не спешите объяснять её словами.',
  },
  {
    id: 'channel-3-60',
    rank: 5,
    system: 'Human Design',
    section: 'Канал 3–60',
    text: 'Перемены приходят к вам не по прямой: сначала ограничение, потом форма. Спешка здесь только удлиняет путь.',
  },
  {
    id: 'num-five',
    rank: 6,
    system: 'Нумерология',
    section: 'Эксперимент',
    text: 'Свобода нужна вам не от обязательств, а внутри них: одно сдержанное обещание даёт больше, чем десять новых идей.',
  },
]


function useReveal(rootRef: { current: HTMLElement | null }) {
  useEffect(() => {
    const root = rootRef.current
    if (!root || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (!('IntersectionObserver' in window)) return
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'))
    if (!items.length) return
    root.classList.add('reveal-ready')
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.classList.add('is-revealed')
          observer.unobserve(entry.target)
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    )
    for (const item of items) observer.observe(item)
    return () => {
      observer.disconnect()
      root.classList.remove('reveal-ready')
    }
  }, [rootRef])
}

export function Landing({
  user,
  onStart,
  onLogin,
}: {
  user: SessionUser | null
  onStart: () => void
  onLogin: () => void
}) {
  const [active, setActive] = useState(0)
  const landingRef = useRef<HTMLElement>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const indicatorRef = useRef<HTMLDivElement>(null)

  useReveal(landingRef)

  const system = SYSTEMS[active]

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null
    if (event.key === 'ArrowRight') next = (index + 1) % SYSTEMS.length
    if (event.key === 'ArrowLeft') next = (index - 1 + SYSTEMS.length) % SYSTEMS.length
    if (event.key === 'Home') next = 0
    if (event.key === 'End') next = SYSTEMS.length - 1
    if (next === null) return
    event.preventDefault()
    setActive(next)
    tabRefs.current[next]?.focus()
  }

  const start = () => onStart()

  const updateIndicator = () => {
    const activeTab = tabRefs.current[active]
    const indicator = indicatorRef.current
    if (activeTab && indicator) {
      const rect = activeTab.getBoundingClientRect()
      const containerRect = activeTab.parentElement?.getBoundingClientRect()
      if (containerRect) {
        indicator.style.transform = `translateX(${rect.left - containerRect.left}px)`
        indicator.style.width = `${rect.width}px`
      }
    }
  }

  useEffect(() => {
    updateIndicator()
    window.addEventListener('resize', updateIndicator)
    return () => window.removeEventListener('resize', updateIndicator)
  }, [active])

  return (
    <main className="landing" ref={landingRef}>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-grid">
          <div className="hero-copy">
            <h1 id="hero-title" className="hero-title">
              <span>Три системы.</span>
              <span>
                <em>Один портрет</em>
              </span>
              <span>о вас.</span>
            </h1>
            <p className="hero-lead">
              Числа, небо и тело складываются в один разбор: ваш ритм, способ принимать решения
              и сильные стороны — без общих фраз и чужих сценариев.
            </p>
            <div className="hero-tabs" role="tablist" aria-label="Системы портрета">
              <div className="hero-tabs-track" ref={(el) => { tabRefs.current = []; if (el) Array.from(el.children).forEach((child, i) => { tabRefs.current[i] = child as HTMLButtonElement; }); }}>
                {SYSTEMS.map((item, index) => (
                  <button
                    key={item.id}
                    id={`system-tab-${item.id}`}
                    ref={(element) => {
                      tabRefs.current[index] = element
                    }}
                    type="button"
                    role="tab"
                    aria-selected={active === index}
                    aria-controls="system-panel"
                    tabIndex={active === index ? 0 : -1}
                    className={`hero-tab ${active === index ? 'is-active' : ''}`}
                    onClick={() => setActive(index)}
                    onKeyDown={(event) => onTabKeyDown(event, index)}
                  >
                    <span className="hero-tab-kicker">{item.kicker}</span>
                    <span className="hero-tab-title">{item.title}</span>
                  </button>
                ))}
                <div className="hero-tab-indicator" ref={indicatorRef} aria-hidden="true" />
              </div>
            </div>
            <div
              className="hero-system-panel"
              id="system-panel"
              role="tabpanel"
              aria-labelledby={`system-tab-${system.id}`}
              tabIndex={0}
            >
              <p className="hero-system-note">{system.note}</p>
            </div>
          </div>

          <HeroInstrument active={active} />
        </div>

        <aside className="hero-start" id="create" aria-labelledby="start-title">
          <p className="eyebrow">Шаг 1 · Аккаунт</p>
          <h2 id="start-title">Сначала аккаунт. Потом — портрет.</h2>
          <p className="hero-start-lead">
            Заказ открывается в личном кабинете. Так данные рождения и готовый разбор
            остаются только у вас и доступны с любого устройства.
          </p>
          <ul className="hero-start-list">
            <li><span>01</span> Создайте аккаунт</li>
            <li><span>02</span> Проверьте данные и выберите формат</li>
            <li><span>03</span> Получите портрет в кабинете</li>
          </ul>
          <button className="btn btn-primary btn-lg btn-block" type="button" onClick={start}>
            {user ? 'Перейти в кабинет' : 'Создать аккаунт'} <ArrowRight size={18} aria-hidden="true" />
          </button>
          {!user && (
            <button className="link-button hero-start-login" type="button" onClick={onLogin}>
              Уже есть аккаунт? Войти
            </button>
          )}
          <p className="hero-start-note">
            <ShieldCheck size={14} aria-hidden="true" />
            Бесплатный расчёт тоже доступен только после регистрации.
          </p>
        </aside>
      </section>

      <section className="section section-sample" aria-labelledby="sample-title">
        <div className="section-head" data-reveal>
          <h2 id="sample-title">Не «вы интроверт», а&nbsp;«вам нужен свой ритм»</h2>
          <p>
            Шесть фрагментов из разных разделов портрета — от чисел до ворот. Каждый говорит о
            конкретной ситуации и узнаваемом опыте.
          </p>
        </div>
        <div className="sample-stage" data-reveal>
          <QuoteRotator quotes={QUOTES} />
        </div>
      </section>

      <section className="section section-inside" id="inside" aria-labelledby="inside-title">
        <div className="section-head" data-reveal>
          <h2 id="inside-title">Три языка об одном человеке</h2>
          <p>
            Мы не выбираем «главную» систему. Портрет складывается там, где все три говорят
            похоже, — а расхождения объясняем честно.
          </p>
        </div>
        <ol className="system-list" data-reveal>
          {SYSTEMS.map((item, index) => (
            <li key={item.id} className="system-item">
              <span className="system-index">0{index + 1}</span>
              <div>
                <h3>{item.title}</h3>
                <p>{item.copy}</p>
              </div>
              <span className="system-kicker">{item.kicker}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="section section-plans" id="plans" aria-labelledby="plans-title">
        <div className="section-head" data-reveal>
          <h2 id="plans-title">Бесплатный старт — после регистрации.</h2>
          <p>
            Аккаунт — первое условие заказа. Дальше в кабинете вы проверите данные и выберете
            формат: бесплатный, полный или расширенный.
          </p>
        </div>
        <div className="plans-grid" data-reveal>
          {PLANS.map((plan) => (
            <article
              key={plan.id}
              className={`plan-card ${plan.featured ? 'is-featured' : ''}`}
              aria-labelledby={`plan-${plan.id}`}
            >
              <header className="plan-head">
                <h3 id={`plan-${plan.id}`}>{plan.name}</h3>
                <p className="plan-note">{plan.note}</p>
              </header>
              <p className="plan-price">{plan.price}</p>
              <ul className="plan-list">
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
        <button
          className="btn btn-primary btn-lg plans-cta"
          type="button"
          onClick={start}
          data-reveal
        >
          Создать аккаунт и начать <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>

      <section className="section section-method" id="method" aria-labelledby="method-title">
        <div className="section-head" data-reveal>
          <h2 id="method-title">Точный расчёт. Понятный язык.</h2>
        </div>
        <div className="method-grid" data-reveal>
          <div className="method-card">
            <span className="method-index">01</span>
            <h3>Современные данные</h3>
            <p>
              Актуальные астрономические данные, проверенные модели домов и полный набор текстов —
              без устаревших таблиц.
            </p>
          </div>
          <div className="method-card">
            <span className="method-index">02</span>
            <h3>Точность до долей градуса</h3>
            <p>
              Планеты, асцендент и дома рассчитываются по времени и месту рождения с точностью до
              0,05°.
            </p>
          </div>
          <div className="method-card">
            <span className="method-index">03</span>
            <h3>Синтез, а не набор фраз</h3>
            <p>
              Каждый вывод собирается по правилам: повторяющиеся темы, противоречия и один
              эксперимент на неделю.
            </p>
          </div>
        </div>
      </section>

      <section className="cta-band" aria-labelledby="cta-title" data-reveal>
        <h2 id="cta-title">Начните с одного разбора.</h2>
        <button className="btn btn-primary btn-lg" type="button" onClick={start}>
          Создать аккаунт <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>
    </main>
  )
}
