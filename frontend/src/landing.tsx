import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { ArrowRight, LoaderCircle, ShieldCheck } from 'lucide-react'
import { ApiError, register } from './api'
import { QuoteRotator } from './quote-rotator'
import { PLANS } from './plans'
import type { PortraitPlan, SessionUser } from './types'
import { isValidEmail, normalizeEmail } from './validation'
import { useTextReveal } from './text-reveal'
import { ShutterHero } from './shutter-hero'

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

const LINEAGE = [
  {
    id: 'card',
    label: 'Карточка Explore',
    copy: 'Тема, которая откликнулась, сохраняется как наблюдение — вместе с источником: портретом, системой или прошлой карточкой.',
  },
  {
    id: 'hypothesis',
    label: 'Гипотеза',
    copy: 'Предположение своими словами: «похоже, мне нужно…». Его не нужно принимать на веру — с ним можно пожить.',
  },
  {
    id: 'experiment',
    label: 'Эксперимент',
    copy: 'Небольшая проверка на срок: что сделать, как заметить результат и когда вернуться к выводу.',
  },
  {
    id: 'task',
    label: 'Задача',
    copy: 'Одно конкретное действие, которое следует из проверки, — с датой и понятным завершением.',
  },
  {
    id: 'habit',
    label: 'Привычка',
    copy: 'То, что остаётся после эксперимента: регулярный ритуал, который поддерживает выбранный ритм.',
  },
] as const

const BOARD_POINTS = [
  {
    id: 'next',
    title: 'Следующий шаг',
    copy: 'Правило, а не гадание: доска смотрит на сроки, отметки и незакрытые гипотезы и предлагает одно действие — с объяснением, почему именно оно.',
  },
  {
    id: 'patterns',
    title: 'Закономерности',
    copy: 'Точные наблюдения по вашим записям: что повторяется, где гипотезы подтверждаются, а где нет. Без процентов и оценок.',
  },
  {
    id: 'cycles',
    title: 'Долгие циклы',
    copy: '30, 90, 180 и 365 дней. Цикл открывается, когда период действительно набран, и показывает, что изменилось за это время.',
  },
  {
    id: 'history',
    title: 'История',
    copy: 'Каждая карточка помнит, из чего выросла. Можно вернуться к источнику, сравнить формулировки и увидеть путь целиком.',
  },
] as const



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
  const landingRef = useRef<HTMLElement>(null)

  useReveal(landingRef)
  useTextReveal(landingRef)

  const start = () => onStart()
  const startLabel = user ? 'Продолжить в кабинете' : 'Создать аккаунт'

  return (
    <main className="landing" ref={landingRef}>
      <ShutterHero />

      <section className="section section-inside" id="inside" aria-labelledby="inside-title">
        <div className="section-head" data-reveal>
          <p className="eyebrow">Что внутри</p>
          <h2 id="inside-title">Три языка об одном человеке</h2>
          <p>
            Числовой профиль, карта рождения и индивидуальная механика описывают разные слои
            одного опыта. Мы не выбираем, какая система «правильная»: вы читаете интерпретации
            и проверяете, что из этого откликается именно вам.
          </p>
        </div>
        <div className="feature-grid feature-grid--three" data-reveal>
          {SYSTEMS.map((item, index) => (
            <article className="feature-card system-card" key={item.id}>
              <span className="method-index">0{index + 1} · {item.kicker}</span>
              <h3>{item.title}</h3>
              <p>{item.copy}</p>
              <p className="system-card__note">{item.note}</p>
            </article>
          ))}
        </div>
        <p className="section-footnote" data-reveal>
          Все три системы — символические точки зрения, а не диагноз и не прогноз.
        </p>
      </section>

      <section className="section section-sample" aria-labelledby="sample-title">
        <div className="section-head" data-reveal>
          <h2 id="sample-title">Не «вы интроверт», а «вам нужен свой ритм»</h2>
          <p>
            Интерпретация — это гипотеза, а не ярлык. С ней можно пожить, понаблюдать
            и проверить на своём опыте. Шесть фрагментов ниже — примеры таких гипотез
            из разных систем.
          </p>
        </div>
        <div className="sample-stage" data-reveal>
          <QuoteRotator quotes={QUOTES} />
        </div>
      </section>

      <section className="section section-lineage" id="lineage" aria-labelledby="lineage-title">
        <div className="section-head" data-reveal>
          <p className="eyebrow">Как связаны карточки</p>
          <h2 id="lineage-title">Каждый объект знает, откуда он появился</h2>
          <p>
            Портрет — не финальный документ, а начало пути. Наблюдение вырастает
            в гипотезу, гипотеза — в эксперимент, а он — в задачу или привычку.
            Связь сохраняется: у карточки всегда видно, из чего она выросла.
          </p>
        </div>
        <ol className="lineage-flow" data-reveal>
          {LINEAGE.map((step, index) => (
            <li className="lineage-step" key={step.id}>
              <span className="lineage-step__index">0{index + 1}</span>
              <h3>{step.label}</h3>
              <p>{step.copy}</p>
            </li>
          ))}
        </ol>
        <div className="lineage-example" data-reveal>
          <p className="eyebrow">Пример цепочки</p>
          <p className="lineage-example__path">
            Портрет → «Вам нужен свой ритм» → эксперимент «3 дня без спешки» →
            задача «Заблокировать утро» → привычка «10 минут тишины»
          </p>
          <p className="lineage-example__note">
            Откройте любую карточку — увидите хлебные крошки и сможете вернуться
            к источнику. Ничего не появляется «из воздуха».
          </p>
        </div>
      </section>

      <section className="section section-board" id="board" aria-labelledby="board-title">
        <div className="section-head" data-reveal>
          <p className="eyebrow">Рабочее пространство</p>
          <h2 id="board-title">Доска, которая замечает закономерности</h2>
          <p>
            Главный экран Forma — не отчёт о личности, а живая доска. Здесь
            наблюдения, гипотезы, эксперименты, задачи и привычки лежат рядом
            и постепенно складываются в картину.
          </p>
        </div>
        <div className="feature-grid" data-reveal>
          {BOARD_POINTS.map((item, index) => (
            <article className="feature-card" key={item.id}>
              <span className="method-index">0{index + 1}</span>
              <h3>{item.title}</h3>
              <p>{item.copy}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section section-next" id="connections" aria-labelledby="next-title">
        <div className="section-head" data-reveal>
          <p className="eyebrow">Что дальше</p>
          <h2 id="next-title">Следующие направления</h2>
          <p>
            Два направления ещё в разработке. Мы показываем их как планы,
            а не как работающие разделы: в сервисе появится то, что действительно
            готово.
          </p>
        </div>
        <div className="next-grid" data-reveal>
          <article className="next-card">
            <span className="section-tag">Forma Connections · скоро</span>
            <h3>Понимать себя — значит лучше понимать других</h3>
            <p>
              Сопоставлять профили, замечать возможные источники недопонимания
              и находить общий язык. Не для того, чтобы определить, кто кому
              подходит, а чтобы лучше понимать друг друга.
            </p>
          </article>
          <article className="next-card" id="wave">
            <span className="section-tag">Forma Wave · скоро</span>
            <h3>Найди собственный ритм</h3>
            <p>
              Потоки для разных состояний: спокойная концентрация, долгая работа,
              отдых и движение. Музыка как атмосфера — и полностью необязательная
              часть сервиса.
            </p>
          </article>
        </div>
      </section>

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
