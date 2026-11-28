import type { Astrology, Design, RangeAnalysis } from './types'

const SIGNS = ['овен', 'телец', 'близнецы', 'рак', 'лев', 'дева', 'весы', 'скорпион', 'стрелец', 'козерог', 'водолей', 'рыбы']
const SIGN_SHORT = ['Овн', 'Тел', 'Блз', 'Рак', 'Лев', 'Дев', 'Вес', 'Скр', 'Стр', 'Коз', 'Вод', 'Рыб']
const BODY_SHORT: Record<string, string> = {
  sun: 'С',
  moon: 'Л',
  mercury: 'Мк',
  venus: 'В',
  mars: 'Мс',
  jupiter: 'Ю',
  saturn: 'Ст',
  uranus: 'У',
  neptune: 'Н',
  pluto: 'Пл',
  north_node: 'Уз',
}

const CENTER_POSITIONS: Record<string, [number, number]> = {
  head: [130, 28],
  ajna: [130, 76],
  throat: [130, 128],
  g: [130, 178],
  heart: [192, 178],
  sacral: [130, 228],
  solar_plexus: [68, 178],
  spleen: [68, 128],
  root: [130, 278],
}

const CENTER_SHORT: Record<string, string> = {
  head: 'Голова',
  ajna: 'Аджна',
  throat: 'Горло',
  g: 'G',
  heart: 'Сердце',
  sacral: 'Сакрал',
  solar_plexus: 'Солнечное',
  spleen: 'Селезёнка',
  root: 'Корень',
}

function point(cx: number, cy: number, radius: number, degrees: number): [number, number] {
  const radians = ((degrees - 90) * Math.PI) / 180
  return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)]
}

function signIndex(sign: string): number {
  const index = SIGNS.indexOf((sign || '').toLowerCase())
  return index >= 0 ? index : 0
}

function planetDegrees(planet: { body: string; sign: string; longitude?: number }): number {
  if (Number.isFinite(planet.longitude)) return Number(planet.longitude)
  return signIndex(planet.sign) * 30 + 15
}

export function NatalWheel({
  astrology,
  range,
}: {
  astrology: Astrology
  range?: RangeAnalysis | null
}) {
  const planets = astrology.planets ?? []
  const partial = Boolean(astrology.partial || range?.unstable?.includes('sun_sign'))
  const labels = planets
    .map((planet) => `${planet.sign_name || planet.sign}: ${planet.formatted || ''}`.trim())
    .join('; ')
  const ascendant = astrology.angles?.ascendant?.formatted

  return (
    <figure className="chart-visual">
      <svg
        className="chart-wheel"
        viewBox="0 0 240 240"
        role="img"
        aria-labelledby="natal-wheel-title natal-wheel-desc"
      >
        <title id="natal-wheel-title">Натальная карта</title>
        <desc id="natal-wheel-desc">
          {labels || 'Точное время рождения неизвестно, показаны только устойчивые знаки.'}
          {ascendant ? ` Асцендент: ${ascendant}.` : ''}
        </desc>
        <circle className="wheel-rim" cx="120" cy="120" r="104" />
        <circle className="wheel-inner" cx="120" cy="120" r="76" />
        {SIGNS.map((sign, index) => {
          const [x1, y1] = point(120, 120, 76, index * 30)
          const [x2, y2] = point(120, 120, 104, index * 30)
          const [tx, ty] = point(120, 120, 91, index * 30 + 15)
          return (
            <g key={sign}>
              <line className="wheel-spoke" x1={x1} y1={y1} x2={x2} y2={y2} />
              <text className="wheel-sign" x={tx} y={ty}>
                {SIGN_SHORT[index]}
              </text>
            </g>
          )
        })}
        {planets.map((planet) => {
          const degrees = planetDegrees(planet)
          const [x, y] = point(120, 120, 68, degrees)
          return (
            <g className="wheel-planet" key={planet.body}>
              <circle cx={x} cy={y} r="9" />
              <text x={x} y={y + 3}>
                {BODY_SHORT[planet.body] ?? planet.body.slice(0, 2)}
              </text>
            </g>
          )
        })}
        {partial && (
          <text className="wheel-note" x="120" y="124">
            Нужно время рождения
          </text>
        )}
      </svg>
      <figcaption>
        {partial
          ? 'Знаки, устойчивые для всего дня. Асцендент и дома требуют времени рождения.'
          : 'Схема показывает знаки и положения светил; дома и аспекты перечислены ниже.'}
      </figcaption>
    </figure>
  )
}

export function Bodygraph({
  design,
  range,
}: {
  design: Design
  range?: RangeAnalysis | null
}) {
  const states = design.centers ?? {}
  const defined = Object.values(states).filter((value) => value === 'defined').length
  const channels = design.channel_details ?? []
  const unstable = Boolean(range?.unstable?.includes('centers') || range?.unstable?.includes('channels'))
  const description = [
    design.type ? `Тип: ${design.type}.` : '',
    `Определённых центров: ${defined}.`,
    channels.length ? `Каналов: ${channels.length}.` : '',
    unstable ? 'Часть центров и каналов требует времени рождения.' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <figure className="chart-visual chart-visual--bodygraph">
      <svg
        className="bodygraph"
        viewBox="0 0 260 310"
        role="img"
        aria-labelledby="bodygraph-title bodygraph-desc"
      >
        <title id="bodygraph-title">Схема центров и каналов</title>
        <desc id="bodygraph-desc">{description}</desc>
        {channels.map((channel) => {
          const [from, to] = channel.centers ?? []
          const start = from ? CENTER_POSITIONS[from] : null
          const end = to ? CENTER_POSITIONS[to] : null
          if (!start || !end) return null
          return (
            <line
              className="body-channel"
              key={channel.gates}
              x1={start[0]}
              y1={start[1]}
              x2={end[0]}
              y2={end[1]}
            />
          )
        })}
        {Object.entries(CENTER_POSITIONS).map(([key, [x, y]]) => {
          const state = states[key]
          return (
            <g className={'body-center' + (state === 'defined' ? ' is-defined' : '')} key={key}>
              <rect x={x - 25} y={y - 13} width="50" height="26" rx="12" />
              <text x={x} y={y + 4}>
                {CENTER_SHORT[key]}
              </text>
            </g>
          )
        })}
        {unstable && (
          <text className="body-note" x="130" y="304">
            Нужно время рождения для полной схемы
          </text>
        )}
      </svg>
      <figcaption>
        Схема показывает центры и каналы как символы саморефлексии, а не прогноз событий.
      </figcaption>
    </figure>
  )
}
