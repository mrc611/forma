import { useRef, useState, type FormEvent } from 'react'
import { ArrowRight, LoaderCircle, ShieldCheck } from 'lucide-react'
import { ApiError, register } from './api'
import { PLANS } from './plans'
import type { PortraitPlan, SessionUser } from './types'
import { isValidEmail, normalizeEmail } from './validation'
import { ShutterHero } from './shutter-hero'
import { ScrollListIndex } from './scroll-list-index'
import { TighteningLines } from './tightening-lines'
import { LineageRail } from './lineage-rail'
import { InterpretationStatement } from './interpretation-statement'
import { ScrollHighlight } from './scroll-highlight'

const SYSTEMS = [
  {
    id: 'numerology',
    title: 'Нумерология',
    kicker: 'Числа',
    copy: 'По дате рождения Forma рассчитывает число жизненного пути. В подробном разборе учитывается и написание имени.',
    note: 'Какие из этих тем вы узнаёте в своих поступках?',
  },
  {
    id: 'astro',
    title: 'Натальная карта',
    kicker: 'Координаты',
    copy: 'Дата, место и время рождения задают положение планет на карте. Если время неизвестно, часть деталей будет недоступна.',
    note: 'В каких ситуациях вы ведёте себя иначе, чем описано в карте?',
  },
  {
    id: 'design',
    title: 'Human Design',
    kicker: 'Структура',
    copy: 'В базовом портрете вы увидите свой тип. Подробный разбор включает профиль, центры и каналы.',
    note: 'Как вы обычно понимаете, что готовы сказать «да»?',
  },
] as const

const LINEAGE = [
  {
    id: 'card',
    label: 'Наблюдение',
    copy: 'После утренней переписки мне трудно сосредоточиться на работе.',
    image: '/forma-media/lineage-1.webp',
  },
  {
    id: 'hypothesis',
    label: 'Гипотеза',
    copy: 'Если начать день без сообщений, мне будет проще закончить первую задачу.',
    image: '/forma-media/lineage-2.webp',
  },
  {
    id: 'experiment',
    label: 'Эксперимент',
    copy: 'Три утра подряд поработаю полчаса до открытия чатов. Каждый раз отмечу, удалось ли закончить задачу.',
    image: '/forma-media/lineage-3.webp',
  },
  {
    id: 'task',
    label: 'Задача',
    copy: 'Сегодня вечером отключу утренние уведомления.',
    image: '/forma-media/lineage-4.webp',
  },
  {
    id: 'habit',
    label: 'Привычка',
    copy: 'В начале рабочего дня оставляю первые полчаса для одного дела.',
    image: '/forma-media/lineage-5.webp',
  },
] as const

const BOARD_POINTS = [
  {
    id: 'next',
    title: 'Следующий шаг',
    copy: 'На странице «Сегодня» вы увидите одну актуальную карточку. Можно добавить наблюдение, начать проверку или подвести итог.',
  },
  {
    id: 'patterns',
    title: 'Закономерности',
    copy: 'В «Моей картине» видно, какие предположения подтвердились, а какие пришлось пересмотреть.',
  },
  {
    id: 'cycles',
    title: 'История за период',
    copy: 'Сравните свои записи за 30, 90, 180 или 365 дней. Периоды открываются по мере накопления истории.',
  },
  {
    id: 'history',
    title: 'История',
    copy: 'У связанных карточек можно проследить путь от привычки до мысли, с которой всё началось.',
  },
] as const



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
  const [age18, setAge18] = useState(false)
  const [personalData, setPersonalData] = useState(false)
  const [marketing, setMarketing] = useState(false)
  const [subjectFor, setSubjectFor] = useState<'self' | 'other'>('self')
  const [thirdParty, setThirdParty] = useState(false)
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
    if (!age18 || !personalData || (subjectFor === 'other' && !thirdParty)) {
      setErrors({ form: 'Нужно подтвердить 18+ и дать отдельное согласие на обработку данных.' })
      return
    }
    setBusy(true)
    setErrors({})
    try {
      const session = await register(normalizeEmail(email), password, {
        age_18_confirmed: age18,
        personal_data_consent: personalData,
        marketing_consent: marketing,
        subject_for: subjectFor,
        third_party_consent: thirdParty,
      })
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
      <header className="hero-form-head">
        <p className="eyebrow">Регистрация</p>
        <h3>Выберите портрет</h3>
        <p>Можно начать бесплатно и выбрать подробный разбор позже.</p>
      </header>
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

      {!user && (
        <div className="consent-fields" style={{ display: 'grid', gap: '0.5rem', margin: '0.5rem 0' }}>
          <label className="check-row">
            <input type="checkbox" checked={age18} onChange={(e) => setAge18(e.target.checked)} required />
            <span>Мне исполнилось 18 лет.</span>
          </label>
          <label className="check-row">
            <input type="checkbox" checked={personalData} onChange={(e) => setPersonalData(e.target.checked)} required />
            <span>
              Отдельное согласие на обработку персональных данных (не внутри оферты).{' '}
              <a href="/privacy" target="_blank" rel="noreferrer">Политика данных</a>
            </span>
          </label>
          <label className="check-row">
            <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
            <span>Отдельно согласен получать рассылки и напоминания (можно отключить).</span>
          </label>
          <label className="field-group">
            <span className="field-label">Для кого портрет?</span>
            <select value={subjectFor} onChange={(e) => setSubjectFor(e.target.value === 'other' ? 'other' : 'self')}>
              <option value="self">Для себя</option>
              <option value="other">Для другого человека</option>
            </select>
          </label>
          {subjectFor === 'other' && (
            <label className="check-row">
              <input type="checkbox" checked={thirdParty} onChange={(e) => setThirdParty(e.target.checked)} required />
              <span>У человека есть согласие; это совершеннолетний человек.</span>
            </label>
          )}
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

  const start = () => onStart()
  const startLabel = user ? 'Продолжить в кабинете' : 'Создать аккаунт'

  return (
    <main className="landing" ref={landingRef}>
      <ShutterHero />

      <TighteningLines text="«Мне легче решать утром». Это правда для каждого решения или только для сложных? Запишите мысль, вспомните пару случаев и посмотрите, что повторяется." />

      <section className="section section-inside" id="inside" aria-labelledby="inside-title">
        <div className="section-head">
          <p className="eyebrow">Что внутри</p>
          <h2 id="inside-title">Три взгляда на один вопрос</h2>
          <p>
            Forma собирает портрет по имени и данным рождения. В нём можно увидеть, где три системы сходятся и где дают разные трактовки.
          </p>
        </div>
        <div className="feature-grid feature-grid--three">
          {SYSTEMS.map((item, index) => (
            <article className="feature-card system-card" key={item.id}>
              <span className="method-index">0{index + 1} · {item.kicker}</span>
              <h3>{item.title}</h3>
              <p>{item.copy}</p>
              <p className="system-card__note">{item.note}</p>
            </article>
          ))}
        </div>
        <p className="section-footnote">
          Все три системы символические. Их трактовки не позволяют ставить диагнозы или предсказывать будущее.
        </p>
      </section>

      <InterpretationStatement />

      <LineageRail items={LINEAGE} />

      <section className="board-block" id="board" aria-labelledby="board-title">
        <div className="section board-head">
          <div className="section-head">
            <p className="eyebrow">Рабочее пространство</p>
            <h2 id="board-title">Что вы замечаете со временем</h2>
            <p>
              Сохраняйте мысли в карточках, отмечайте, что произошло, и возвращайтесь к своим выводам в разделе «Моя картина».
            </p>
          </div>
        </div>
        <ScrollListIndex items={BOARD_POINTS.map((b, i) => ({
          title: b.title,
          note: b.copy,
          image: `/forma-media/p${(i % 4) + 1}.jpg`,
          alt: '',
        }))} />
      </section>

      <aside className="hero-start" id="create" aria-labelledby="start-title">
        <div className="hero-start-intro">
          <p className="eyebrow">Регистрация</p>
          <h2 id="start-title">С чего начать</h2>
          <p className="hero-start-lead">
            Укажите почту и придумайте пароль. В кабинете можно сразу записать мысль или ввести данные рождения и собрать портрет.
          </p>
          <p className="hero-start-note">
            <ShieldCheck size={14} aria-hidden="true" />
            Базовый разбор и стартовая доска бесплатны сразу после регистрации.
          </p>
        </div>
        <StartForm user={user} onStarted={onStarted} onLogin={onLogin} />
      </aside>

      <section className="section section-plans" id="plans" aria-labelledby="plans-title">
        <div className="section-head">
          <h2 id="plans-title">Что входит в каждый портрет</h2>
          <p>
            Начните с краткого разбора. Если захотите разобрать каждую систему подробнее и сохранить портрет в PDF, выберите один из двух платных форматов. Оплата разовая.
          </p>
        </div>
        <div className="plans-grid">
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
         
        >
          {user ? startLabel : 'Создать аккаунт и начать'} <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>

      <ScrollHighlight id="method" />

      <section className="cta-band" aria-labelledby="cta-title">
        <div>
          <h2 id="cta-title">Что вы хотите проверить первым?</h2>
          <p>Начните со своей мысли или выберите тему из портрета.</p>
        </div>
        <button className="btn btn-primary btn-lg" type="button" onClick={start}>
          {startLabel} <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>
    </main>
  )
}
