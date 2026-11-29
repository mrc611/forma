import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ArrowRight, LoaderCircle, ShieldCheck } from 'lucide-react'
import { ApiError, register } from './api'
import { QuoteRotator } from './quote-rotator'
import { PLANS } from './plans'
import type { PortraitPlan, SessionUser } from './types'
import { isValidEmail, normalizeEmail } from './validation'
import { useTextReveal } from './text-reveal'

gsap.registerPlugin(useGSAP)

const SYSTEMS = [
  {
    id: 'numerology',
    title: 'Числовой профиль',
    kicker: 'Числа',
    copy: 'Числовые последовательности, дата рождения и персональные модели. Символические интерпретации — как повод для наблюдения.',
    note: 'Посмотрите, какие темы повторяются и где числовая модель откликается вашему опыту.',
  },
  {
    id: 'astro',
    title: 'Карта рождения',
    kicker: 'Координаты',
    copy: 'Положение небесных тел в момент рождения как отдельная система символических координат.',
    note: 'Карта предлагает дополнительные темы для размышления о себе и о том, в каких ролях вам легко быть.',
  },
  {
    id: 'design',
    title: 'Индивидуальная механика',
    kicker: 'Структура',
    copy: 'Упорядоченная система характеристик: принятие решений, взаимодействие и распределение личного ресурса.',
    note: 'Заметьте, как вы включаетесь в дело, где берёте уверенность и когда вовремя сделать паузу.',
  },
] as const

const SCRAMBLE_CHARS: Record<(typeof SYSTEMS)[number]['id'], string> = {
  numerology: '0123456789',
  astro: '♈♉♊♋♌♍♎♏♐♑♒♓',
  design: '△▽◇□○',
}

function SystemRow({ item, index }: { item: (typeof SYSTEMS)[number]; index: number }) {
  const rowRef = useRef<HTMLLIElement>(null)
  const titleRef = useRef<HTMLSpanElement>(null)
  const tweenRef = useRef<gsap.core.Tween | null>(null)

  useGSAP(
    (_context, contextSafe) => {
      const row = rowRef.current
      const title = titleRef.current
      if (!row || !title || !contextSafe) return
      const original = item.title
      const chars = SCRAMBLE_CHARS[item.id]
      const restore = () => {
        title.textContent = original
      }
      const play = contextSafe(() => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
        tweenRef.current?.kill()
        const state = { value: 0 }
        let seed = Math.floor(Math.random() * original.length)
        const paint = () => {
          const resolved = Math.floor(state.value * original.length)
          title.textContent = original
            .split('')
            .map((char, position) => {
              if (char === ' ' || position < resolved) return char
              const noise = (position + seed) % chars.length
              return chars[(noise + Math.floor(Math.random() * 3)) % chars.length] ?? char
            })
            .join('')
        }
        tweenRef.current = gsap.to(state, {
          value: 1,
          duration: 0.38,
          ease: 'power2.out',
          repeat: -1,
          repeatDelay: 0.22,
          onRepeat: () => {
            seed = Math.floor(Math.random() * original.length)
          },
          onUpdate: paint,
        })
      })
      const stop = contextSafe(() => {
        tweenRef.current?.kill()
        tweenRef.current = null
        restore()
      })

      row.addEventListener('mouseenter', play)
      row.addEventListener('mouseleave', stop)
      row.addEventListener('focusin', play)
      row.addEventListener('focusout', stop)
      return () => {
        row.removeEventListener('mouseenter', play)
        row.removeEventListener('mouseleave', stop)
        row.removeEventListener('focusin', play)
        row.removeEventListener('focusout', stop)
        tweenRef.current?.kill()
        restore()
      }
    },
    { scope: rowRef, dependencies: [item.id, item.title] },
  )

  return (
    <li ref={rowRef} className="system-item" tabIndex={0}>
      <span className="system-index">0{index + 1}</span>
      <div>
        <h3 aria-label={item.title}>
          <span ref={titleRef} aria-hidden="true">
            {item.title}
          </span>
        </h3>
        <p>{item.copy}</p>
      </div>
      <span className="system-kicker">{item.kicker}</span>
    </li>
  )
}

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
    subtitle: 'Символические координаты рождения',
    metrics: [
      { label: 'Солнце', value: 'Телец' },
      { label: 'Луна', value: 'Лев' },
      { label: 'Асцендент', value: '07' },
    ],
  },
  {
    subtitle: 'Решения и личный ресурс',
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
          <span>Forma / Instrument</span>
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
    system: 'Индивидуальная механика',
    section: 'Точка зрения',
    text: 'Попробуйте заметить, где вам проще увидеть систему целиком. Что меняется, когда вы делитесь этим наблюдением?',
  },
  {
    id: 'num-two',
    rank: 2,
    system: 'Числовой профиль',
    section: 'Наблюдение',
    text: 'Возможно, вам ближе договариваться, чем спорить. Проверьте это в обычной ситуации: что вы слышите первым?',
  },
  {
    id: 'moon-capricorn',
    rank: 3,
    system: 'Карта рождения',
    section: 'Тема для размышления',
    text: 'Понятные дела и ответственность могут помогать эмоциям укладываться. Бывало ли у вас иначе?',
  },
  {
    id: 'gate-44',
    rank: 4,
    system: 'Индивидуальная механика',
    section: 'Повторяющееся',
    text: 'Обратите внимание на ситуации, которые кажутся уже знакомыми. Что в них повторяется и что вы делаете первым?',
  },
  {
    id: 'channel-3-60',
    rank: 5,
    system: 'Индивидуальная механика',
    section: 'Изменения',
    text: 'Перемены не всегда идут по прямой: сначала ограничение, потом новая форма. Где вы замечали такой ритм?',
  },
  {
    id: 'num-five',
    rank: 6,
    system: 'Числовой профиль',
    section: 'Эксперимент',
    text: 'Свобода может быть нужна не от обязательств, а внутри них. Попробуйте одно сдержанное обещание вместо десяти новых идей.',
  },
]


type StartErrors = {
  email?: string
  password?: string
  confirm?: string
  form?: string
}

function StartForm({
  user,
  onStarted,
  onLogin,
}: {
  user: SessionUser | null
  onStarted: (session: SessionUser, plan: PortraitPlan) => void
  onLogin: (plan?: PortraitPlan) => void
}) {
  const [plan, setPlan] = useState<PortraitPlan>('free')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<StartErrors>({})
  const [busy, setBusy] = useState(false)

  const fieldError = (field: 'email' | 'password' | 'confirm'): string | undefined => {
    if (field === 'email') {
      return isValidEmail(email.trim()) ? undefined : 'Введите корректный email.'
    }
    if (field === 'password') {
      return password.length >= 8 ? undefined : 'Пароль — минимум 8 символов.'
    }
    return confirm === password ? undefined : 'Пароли не совпадают.'
  }

  const checkField = (field: 'email' | 'password' | 'confirm') => {
    setErrors((current) => ({ ...current, [field]: fieldError(field) }))
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (user) {
      onStarted(user, plan)
      return
    }
    const next: StartErrors = {
      email: fieldError('email'),
      password: fieldError('password'),
      confirm: fieldError('confirm'),
    }
    if (next.email || next.password || next.confirm) {
      setErrors(next)
      const firstInvalid = next.email ? 'start-email' : next.password ? 'start-password' : 'start-confirm'
      window.setTimeout(() => document.getElementById(firstInvalid)?.focus(), 0)
      return
    }
    setBusy(true)
    setErrors({})
    try {
      const session = await register(normalizeEmail(email), password)
      onStarted(session, plan)
    } catch (cause) {
      setErrors({
        form:
          cause instanceof ApiError
            ? cause.detail
            : 'Не удалось создать аккаунт. Попробуйте ещё раз.',
      })
    } finally {
      setBusy(false)
    }
  }

  const privileged = user?.entitlement === 'extended'
  const paid = plan !== 'free' && !privileged
  const actionLabel = user
    ? paid
      ? 'Перейти к оплате'
      : 'Продолжить в кабинете'
    : paid
      ? 'Создать аккаунт и перейти к оплате'
      : 'Создать аккаунт и начать'

  return (
    <form
      className="hero-start-form"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <fieldset className="plan-field hero-plan-field">
        <legend>Выберите формат</legend>
        <div className="plan-choice hero-plan-choice">
          {PLANS.map((item) => (
            <label
              key={item.id}
              className={`plan-option ${item.featured ? 'is-featured' : ''} ${plan === item.id ? 'is-active' : ''}`}
            >
              <input
                type="radio"
                name="start-plan"
                value={item.id}
                checked={plan === item.id}
                onChange={() => setPlan(item.id)}
              />
              <span className="plan-option-top">
                <strong>{item.name}</strong>
                <span>{item.price}</span>
              </span>
              <small>{item.note}</small>
            </label>
          ))}
        </div>
      </fieldset>

      {!user && (
        <div className="hero-start-fields">
          <label className="field-group" htmlFor="start-email">
            <span className="field-label">Email</span>
            <span className="input-wrap">
              <input
                id="start-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setErrors((current) => ({ ...current, email: undefined, form: undefined }))
                }}
                onBlur={() => checkField('email')}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'start-email-error' : undefined}
              />
            </span>
            {errors.email && (
              <span className="field-error" id="start-email-error" role="alert">
                {errors.email}
              </span>
            )}
          </label>
          <label className="field-group" htmlFor="start-password">
            <span className="field-label">Пароль <em>от 8 символов</em></span>
            <span className="input-wrap">
              <input
                id="start-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value)
                  setErrors((current) => ({ ...current, password: undefined, form: undefined }))
                }}
                onBlur={() => checkField('password')}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'start-password-error' : undefined}
              />
            </span>
            {errors.password && (
              <span className="field-error" id="start-password-error" role="alert">
                {errors.password}
              </span>
            )}
          </label>
          <label className="field-group" htmlFor="start-confirm">
            <span className="field-label">Повторите пароль</span>
            <span className="input-wrap">
              <input
                id="start-confirm"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={confirm}
                onChange={(event) => {
                  setConfirm(event.target.value)
                  setErrors((current) => ({ ...current, confirm: undefined, form: undefined }))
                }}
                onBlur={() => checkField('confirm')}
                aria-invalid={Boolean(errors.confirm)}
                aria-describedby={errors.confirm ? 'start-confirm-error' : undefined}
              />
            </span>
            {errors.confirm && (
              <span className="field-error" id="start-confirm-error" role="alert">
                {errors.confirm}
              </span>
            )}
          </label>
        </div>
      )}

      {errors.form && (
        <p className="inline-alert" role="alert">{errors.form}</p>
      )}

      <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>
        {busy ? (
          <>Создаём аккаунт… <LoaderCircle size={18} aria-hidden="true" /></>
        ) : (
          <>{actionLabel} <ArrowRight size={18} aria-hidden="true" /></>
        )}
      </button>

      {!user && (
        <button className="link-button hero-start-login" type="button" onClick={() => onLogin(plan)}>
          Уже есть аккаунт? Войти
        </button>
      )}
    </form>
  )
}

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
  onStarted,
  onLogin,
}: {
  user: SessionUser | null
  onStart: () => void
  onStarted: (session: SessionUser, plan: PortraitPlan) => void
  onLogin: (plan?: PortraitPlan) => void
}) {
  const [active, setActive] = useState(0)
  const landingRef = useRef<HTMLElement>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const indicatorRef = useRef<HTMLDivElement>(null)

  useReveal(landingRef)
  useTextReveal(landingRef)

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
  const startLabel = user ? 'Продолжить в кабинете' : 'Создать аккаунт'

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
            <p className="hero-eyebrow">FORMA</p>
            <h1 id="hero-title" className="hero-title">
              <span>Пространство для</span>
              <span>
                <em>понимания себя</em>
              </span>
              <span>и осознанного</span>
              <span>развития.</span>
            </h1>
            <p className="hero-lead">
              Исследуй свои особенности, замечай закономерности, формулируй мысли и превращай
              понимание в действия.
            </p>
            <p className="hero-mantra">Understand. Explore. Evolve.</p>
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
          <div className="hero-start-intro">
            <p className="eyebrow">Шаг 1 · Личное пространство</p>
            <h2 id="start-title">Создайте своё пространство.</h2>
            <p className="hero-start-lead">
              Зарегистрируйтесь, чтобы собрать профиль и открыть доступ к доске
              планирования. Тезисы, задачи и эксперименты сохраняются в облаке и
              доступны с любого устройства.
            </p>
            <p className="hero-start-note">
              <ShieldCheck size={14} aria-hidden="true" />
              Базовый разбор и стартовая доска бесплатны сразу после регистрации.
            </p>
          </div>
          <StartForm user={user} onStarted={onStarted} onLogin={onLogin} />
        </aside>
      </section>

      <section className="section section-inside" id="inside" aria-labelledby="inside-title">
        <div className="section-head" data-reveal>
          <p className="eyebrow">Три языка об одном человеке</p>
          <h2 id="inside-title">Познакомься с собой с новой стороны</h2>
          <p>
            У каждого человека есть собственный способ воспринимать мир, принимать решения,
            взаимодействовать с окружающими и двигаться вперёд. Forma объединяет разные подходы
            к исследованию личности, чтобы привычные вещи стало видно под новым углом. Здесь можно
            сопоставлять наблюдения и постепенно формировать собственную систему ориентиров.
          </p>
        </div>
        <ol className="system-list" data-reveal>
          {SYSTEMS.map((item, index) => (
            <SystemRow key={item.id} item={item} index={index} />
          ))}
        </ol>
      </section>

      <section className="section section-sample" aria-labelledby="sample-title">
        <div className="section-head" data-reveal>
          <h2 id="sample-title">Не «вы интроверт», а «вам нужен свой ритм»</h2>
          <p>
            Шесть фрагментов из разных подходов — от чисел до ворот. Каждый не объясняет вас, а
            предлагает повод сопоставить интерпретацию со своим опытом.
          </p>
        </div>
        <div className="sample-stage" data-reveal>
          <QuoteRotator quotes={QUOTES} />
        </div>
      </section>

      <section className="section section-approaches" id="approaches" aria-labelledby="approaches-title">
        <div className="section-head" data-reveal>
          <h2 id="approaches-title">Исследуй разные стороны себя</h2>
          <p>
            Несколько способов посмотреть на личность. Каждый открывает свою перспективу, а вместе
            они формируют более объёмную картину.
          </p>
        </div>
        <div className="feature-grid" data-reveal>
          <article className="feature-card">
            <span className="method-index">01</span>
            <h3>Личный профиль</h3>
            <p>
              Индивидуальный портрет, который помогает исследовать особенности характера,
              привычные модели поведения, способы принятия решений и взаимодействия с миром.
            </p>
          </article>
          <article className="feature-card">
            <span className="method-index">02</span>
            <h3>Числовой профиль</h3>
            <p>
              Числовые последовательности, дата рождения и персональные числовые модели.
              Возможность взглянуть на привычные характеристики через символические интерпретации.
            </p>
          </article>
          <article className="feature-card">
            <span className="method-index">03</span>
            <h3>Карта рождения</h3>
            <p>
              Исследование положения небесных тел в момент рождения как отдельной системы
              символических координат. Дополнительные темы для размышления о себе.
            </p>
          </article>
          <article className="feature-card">
            <span className="method-index">04</span>
            <h3>Индивидуальная механика</h3>
            <p>
              Исследование восприятия, принятия решений, взаимодействия и распределения личного
              ресурса через структурированную систему характеристик.
            </p>
          </article>
        </div>
      </section>

      <section className="section section-practice" id="practice" aria-labelledby="practice-title">
        <div className="section-head" data-reveal>
          <h2 id="practice-title">Понимание становится ценнее, когда его можно применить</h2>
          <p>
            Одного знакомства с собой недостаточно. Важно замечать, как наблюдения проявляются в
            обычной жизни, и связывать их с реальными задачами, планами и небольшими изменениями.
          </p>
        </div>
        <div className="feature-grid feature-grid--four" data-reveal>
          <article className="feature-card">
            <span className="method-index">01</span>
            <h3>Наблюдай</h3>
            <p>Замечайте повторяющиеся ситуации, реакции и привычки.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">02</span>
            <h3>Осмысляй</h3>
            <p>Возвращайтесь к наблюдениям, сопоставляйте их и находите собственные выводы.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">03</span>
            <h3>Планируй</h3>
            <p>Превращайте идеи в конкретные задачи и небольшие шаги.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">04</span>
            <h3>Отслеживай</h3>
            <p>Замечайте изменения и возвращайтесь к тому, что действительно важно.</p>
          </article>
        </div>
      </section>

      <section className="section section-connections" id="connections" aria-labelledby="connections-title">
        <div className="section-head" data-reveal>
          <span className="section-tag">Forma Connections · скоро</span>
          <h2 id="connections-title">Понимать себя — значит лучше понимать других</h2>
          <p>
            Каждый человек смотрит на мир по-своему. Forma Connections помогает исследовать эти
            различия и находить общие точки: сопоставлять профили, замечать возможные источники
            недопонимания и открывать новые способы общения. Не для того, чтобы определить, кто
            кому подходит, а чтобы лучше понимать друг друга.
          </p>
        </div>
        <div className="connections-note" data-reveal>
          <span>Больше понимания. Меньше предположений.</span>
          <p>
            Создайте собственный круг, пригласите близких и делитесь только теми открытиями,
            которыми хочется поделиться. Личный профиль по умолчанию остаётся приватным.
          </p>
        </div>
      </section>

      <section className="section section-board" id="board" aria-labelledby="board-title">
        <div className="section-head" data-reveal>
          <h2 id="board-title">Твоё пространство. Твой ритм.</h2>
          <p>
            Собирайте наблюдения, сохраняйте важные мысли, создавайте планы и отмечайте
            достижения. Никакой необходимости становиться кем-то другим — достаточно лучше
            понимать себя. Forma постепенно становится пространством, в котором отражается ваш
            путь, интересы и изменения.
          </p>
        </div>
        <div className="feature-grid feature-grid--four" data-reveal>
          <article className="feature-card">
            <span className="method-index">01</span>
            <h3>Исследование</h3>
            <p>Получите новую точку зрения и проверьте её на собственном опыте.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">02</span>
            <h3>Наблюдение</h3>
            <p>Сохраните то, что откликнулось, как карточку на доске.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">03</span>
            <h3>Осмысление</h3>
            <p>Вернитесь через неделю и сравните интерпретацию с реальностью.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">04</span>
            <h3>Действие</h3>
            <p>Превратите вывод в задачу, привычку или маленький эксперимент.</p>
          </article>
        </div>
      </section>

      <section className="section section-wave" id="wave" aria-labelledby="wave-title">
        <div className="section-head" data-reveal>
          <span className="section-tag">Forma Wave · скоро</span>
          <h2 id="wave-title">Найди собственный ритм</h2>
          <p>
            Музыка помогает менять атмосферу, переключать внимание и создавать подходящее
            настроение. В Forma появятся потоки для разных состояний и занятий: от спокойного
            Ambient до глубокого Techno. Выбирайте звучание для концентрации, отдыха, работы или
            свободного времени.
          </p>
        </div>
        <div className="feature-grid feature-grid--three" data-reveal>
          <article className="feature-card">
            <span className="method-index">01</span>
            <h3>Focus</h3>
            <p>Ambient и минимализм для спокойной концентрации.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">02</span>
            <h3>Deep Flow</h3>
            <p>Deep techno и deep house для долгой работы.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">03</span>
            <h3>Slow Down</h3>
            <p>Downtempo и chillout, когда нужно замедлиться.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">04</span>
            <h3>Motion</h3>
            <p>Melodic techno и electronica для движения.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">05</span>
            <h3>Night</h3>
            <p>Hypnotic и dub techno для ночного времени.</p>
          </article>
          <article className="feature-card">
            <span className="method-index">06</span>
            <h3>Open Space</h3>
            <p>Атмосферная и экспериментальная музыка для свободного времени.</p>
          </article>
        </div>
      </section>

      <section className="section section-plans" id="plans" aria-labelledby="plans-title">
        <div className="section-head" data-reveal>
          <h2 id="plans-title">Бесплатный старт — после регистрации.</h2>
          <p>
            Аккаунт — первое условие заказа. Базовый разбор и стартовая доска доступны бесплатно;
            полный формат и расширенный доступ выбираются в кабинете.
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
          {user ? startLabel : 'Создать аккаунт и начать'} <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>

      <section className="section section-method" id="method" aria-labelledby="method-title">
        <div className="section-head" data-reveal>
          <h2 id="method-title">Корректный расчёт. Честный язык.</h2>
          <p>
            Расчёты делаются по данным рождения, а интерпретации остаются символической точкой
            зрения.
          </p>
        </div>
        <div className="method-grid" data-reveal>
          <div className="method-card">
            <span className="method-index">01</span>
            <h3>Расчёт по данным</h3>
            <p>
              Актуальные астрономические данные и проверенные правила расчёта — без устаревших
              таблиц.
            </p>
          </div>
          <div className="method-card">
            <span className="method-index">02</span>
            <h3>Точность координат</h3>
            <p>
              Планеты, асцендент и дома рассчитываются по времени и месту рождения с точностью до
              0,05°.
            </p>
          </div>
          <div className="method-card">
            <span className="method-index">03</span>
            <h3>Интерпретация как точка зрения</h3>
            <p>
              Символические выводы собраны по правилам: повторяющиеся темы, расхождения и одно
              наблюдение для проверки на опыте.
            </p>
          </div>
        </div>
      </section>

      <section className="cta-band" aria-labelledby="cta-title" data-reveal>
        <div>
          <h2 id="cta-title">Forma — пространство, которое меняется вместе с тобой</h2>
          <p>Forma futures. A space to explore, understand and evolve.</p>
        </div>
        <button className="btn btn-primary btn-lg" type="button" onClick={start}>
          {startLabel} <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>
    </main>
  )
}
