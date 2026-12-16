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
    image: '/forma-media/lineage-1.webp',
  },
  {
    id: 'hypothesis',
    label: 'Гипотеза',
    copy: 'Предположение своими словами: «похоже, мне нужно…». Его не нужно принимать на веру — с ним можно пожить.',
    image: '/forma-media/lineage-2.webp',
  },
  {
    id: 'experiment',
    label: 'Эксперимент',
    copy: 'Небольшая проверка на срок: что сделать, как заметить результат и когда вернуться к выводу.',
    image: '/forma-media/lineage-3.webp',
  },
  {
    id: 'task',
    label: 'Задача',
    copy: 'Одно конкретное действие, которое следует из проверки, — с датой и понятным завершением.',
    image: '/forma-media/lineage-4.webp',
  },
  {
    id: 'habit',
    label: 'Привычка',
    copy: 'То, что остаётся после эксперимента: регулярный ритуал, который поддерживает выбранный ритм.',
    image: '/forma-media/lineage-5.webp',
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
        <h3>Начните с бесплатного портрета</h3>
        <p>Понадобится только email. Формат можно сменить позже в кабинете.</p>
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

      <TighteningLines text="Самопознание не требует приговора. Здесь можно заметить повторяющееся, сформулировать гипотезу и проверить её небольшим действием. Дальше — только ваша собственная картина." />

      <section className="section section-inside" id="inside" aria-labelledby="inside-title">
        <div className="section-head">
          <p className="eyebrow">Что внутри</p>
          <h2 id="inside-title">Три языка об одном человеке</h2>
          <p>
            Числовой профиль, карта рождения и индивидуальная механика описывают разные слои
            одного опыта. Мы не выбираем, какая система «правильная»: вы читаете интерпретации
            и проверяете, что из этого откликается именно вам.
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
          Все три системы — символические точки зрения, а не диагноз и не прогноз.
        </p>
      </section>

      <InterpretationStatement />

      <LineageRail items={LINEAGE} />

      <section className="board-block" id="board" aria-labelledby="board-title">
        <div className="section board-head">
          <div className="section-head">
            <p className="eyebrow">Рабочее пространство</p>
            <h2 id="board-title">Доска, которая замечает закономерности</h2>
            <p>
              Не отчёт и не оценка: доска держит ваши наблюдения рядом,
              показывает повторяющееся и предлагает следующий шаг.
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

      <section className="section section-next" id="connections" aria-labelledby="next-title">
        <div className="section-head">
          <p className="eyebrow">Что дальше</p>
          <h2 id="next-title">Следующие направления</h2>
          <p>
            Два направления ещё в разработке. Мы показываем их как планы,
            а не как работающие разделы: в сервисе появится то, что действительно
            готово.
          </p>
        </div>
        <div className="next-grid">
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
        <div className="section-head">
          <h2 id="plans-title">Бесплатный старт — после регистрации.</h2>
          <p>
            Аккаунт — первое условие заказа. Базовый разбор и стартовая доска доступны бесплатно;
            полный формат и расширенный доступ выбираются в кабинете.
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
