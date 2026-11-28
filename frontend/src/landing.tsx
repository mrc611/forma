import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { QuoteRotator } from './quote-rotator'
import { DestinyMatrixTool } from './destiny-matrix-tool'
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

type PlateMetric = { label: string; value: string }

const PLATE_DATA: { subtitle: string; metrics: PlateMetric[] }[] = [
  {
    subtitle: 'Дата и написание имени',
    metrics: [
      { label: 'Жизненный путь', value: '01' },
      { label: 'День рождения', value: '07' },
      { label: 'Личный год', value: '03' },
    ],
  },
  {
    subtitle: 'Небо на момент рождения',
    metrics: [
      { label: 'Солнце', value: 'Телец' },
      { label: 'Луна', value: 'Лев' },
      { label: 'Асцендент', value: '07' },
    ],
  },
  {
    subtitle: 'Механика принятия решений',
    metrics: [
      { label: 'Тип', value: 'Проектор' },
      { label: 'Авторитет', value: 'Эмоц.' },
      { label: 'Профиль', value: '4/6' },
    ],
  },
]

function PlateArt({ active }: { active: number }) {
  return (
    <svg className="plate-art" viewBox="0 0 240 240" aria-hidden="true">
      <g className="plate-grid">
        <line x1="40" y1="12" x2="40" y2="228" />
        <line x1="120" y1="12" x2="120" y2="228" />
        <line x1="200" y1="12" x2="200" y2="228" />
        <line x1="12" y1="80" x2="228" y2="80" />
        <line x1="12" y1="160" x2="228" y2="160" />
      </g>
      <rect className="plate-frame" x="18" y="18" width="204" height="204" rx="4" />
      <path className="plate-tick" d="M18 32h10 M18 32v10 M222 32h-10 M222 32v10 M18 208h10 M18 208v-10 M222 208h-10 M222 208v-10" />

      <g className={`plate-layer ${active === 0 ? 'is-active' : ''}`}>
        <circle className="plate-figure" cx="120" cy="120" r="88" />
        <circle className="plate-figure" cx="120" cy="120" r="52" />
        <path className="plate-figure" d="M32 120h176 M120 32v176" />
        <path className="plate-figure-accent" d="M120 48 L64 152 L176 152 Z" />
        <text className="plate-num" x="120" y="56">1</text>
        <text className="plate-num" x="64" y="160">7</text>
        <text className="plate-num" x="176" y="160">3</text>
        <circle className="plate-dot-accent" cx="120" cy="120" r="4" />
      </g>

      <g className={`plate-layer ${active === 1 ? 'is-active' : ''}`}>
        <circle className="plate-figure" cx="120" cy="120" r="88" />
        <path className="plate-tick" d="M120 24v14 M120 202v14 M24 120h14 M202 120h14 M52 52l10 10 M178 178l10 10 M188 52l-10 10 M62 178l-10 10" />
        <path className="plate-figure" d="M32 120h176 M120 32v176" />
        <path className="plate-figure-accent" d="M120 32 A88 88 0 0 1 196 92" />
        <circle className="plate-dot-accent" cx="120" cy="32" r="7" />
        <circle className="plate-dot" cx="196" cy="120" r="5" />
        <circle className="plate-dot" cx="72" cy="164" r="4" />
        <text className="plate-label" x="120" y="226" textAnchor="middle">ASC 07</text>
      </g>

      <g className={`plate-layer ${active === 2 ? 'is-active' : ''}`}>
        <path className="plate-figure" d="M120 30v30 M120 60v32 M120 92v36 M120 128v26 M120 154v36 M120 68 L66 104 M120 68 L174 104 M120 112 L66 154 M120 112 L174 154 M66 104 L66 154 M174 104 L174 154" />
        <circle className="plate-node is-active" cx="120" cy="30" r="11" />
        <circle className="plate-node" cx="120" cy="60" r="13" />
        <circle className="plate-node is-active" cx="120" cy="92" r="15" />
        <circle className="plate-node" cx="120" cy="128" r="14" />
        <circle className="plate-node" cx="66" cy="104" r="12" />
        <circle className="plate-node" cx="174" cy="104" r="12" />
        <circle className="plate-node" cx="66" cy="154" r="12" />
        <circle className="plate-node" cx="174" cy="154" r="12" />
        <circle className="plate-node" cx="120" cy="190" r="13" />
        <path className="plate-figure-accent" d="M120 30 L120 92 L120 128 L120 190" />
      </g>
    </svg>
  )
}

function HeroInstrument({ active }: { active: number }) {
  const system = SYSTEMS[active]
  const data = PLATE_DATA[active]
  const index = String(active + 1).padStart(2, '0')

  return (
    <div className="instrument" aria-hidden="true">
      <div className="plate">
        <div className="plate-head">
          <span>Forma / Reading plate</span>
          <span>{index} — 03</span>
        </div>
        <div className="plate-stage">
          <div className="plate-copy" key={system.id}>
            <span className="plate-index">{index}</span>
            <span className="plate-name">{system.title}</span>
            <span className="plate-subtitle">{data.subtitle}</span>
          </div>
          <PlateArt active={active} />
        </div>
        <div className="plate-metrics" key={system.id}>
          {data.metrics.map((metric, itemIndex) => (
            <div
              className="plate-metric"
              key={metric.label}
              style={{ animationDelay: `${itemIndex * 30}ms` }}
            >
              <span>{metric.label}</span>
              <strong>{metric.value}</strong>
            </div>
          ))}
        </div>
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
          <h2 id="sample-title">Не «вы интроверт», а «вам нужен свой ритм»</h2>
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

      <section className="section section-explore" id="explore" aria-labelledby="explore-title">
        <div className="section-head" data-reveal>
          <p className="eyebrow">Исследовать себя · другие системы</p>
          <h2 id="explore-title">Один дополнительный язык — без обязательных шагов</h2>
          <p>
            Основной портрет по-прежнему собирают три системы. Здесь — Матрица судьбы: 22 аркана
            как 22 жизненные темы. Это способ задать себе вопросы, а не ещё одно предсказание.
            Можно попробовать без аккаунта и не включать в расчёт.
          </p>
        </div>
        <div data-reveal>
          <DestinyMatrixTool />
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
