import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  ChevronRight,
  Clock3,
  Globe2,
  Info,
  LoaderCircle,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { ApiError, createPortrait, searchPlaces } from './api'
import { QuoteRotator, type Quote } from './quote-rotator'
import type { Place, PortraitResult } from './types'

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

const RING_RADII = [148, 116, 84]

const QUOTES: Quote[] = [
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

type Plan = {
  id: string
  name: string
  price: string
  note: string
  featured?: boolean
  features: string[]
}

const PLANS: Plan[] = [
  {
    id: 'basic',
    name: 'Базовый портрет',
    price: '0 ₽',
    note: 'Бесплатно',
    features: [
      'Краткое описание личности',
      'Число жизненного пути',
      'Знак Солнца',
      'Тип Human Design',
      'Несколько основных характеристик',
      'Предложение открыть полный разбор',
    ],
  },
  {
    id: 'full',
    name: 'Полный портрет',
    price: '990 ₽',
    note: 'Разовая покупка',
    featured: true,
    features: [
      'Все три системы',
      'Сильные стороны и зоны роста',
      'Синтез повторяющихся характеристик',
      'Противоречия и внутренние напряжения',
      'Рекомендации и эксперименты на неделю',
      'Персональный PDF',
    ],
  },
  {
    id: 'extended',
    name: 'Расширенный портрет',
    price: '1 990 ₽',
    note: 'Разовая покупка',
    features: [
      'Всё из полного портрета',
      'Подробная натальная карта',
      'Подробный Human Design',
      'Все активированные ворота и каналы',
      'Расшифровка центров',
      'Профиль, авторитет, крест воплощения',
      'Подробная интерпретация чисел имени',
      'Расширенный PDF',
    ],
  },
]

function HeroInstrument({ active }: { active: number }) {
  const ticks = Array.from({ length: 72 }, (_, index) => index)
  return (
    <div className="instrument" aria-hidden="true">
      <svg viewBox="0 0 360 360" role="presentation">
        {ticks.map((tick) => (
          <line
            key={tick}
            className={`instrument-tick ${tick % 6 === 0 ? 'is-major' : ''}`}
            x1="180"
            y1="10"
            x2="180"
            y2={tick % 6 === 0 ? 19 : 15}
            transform={`rotate(${tick * 5} 180 180)`}
          />
        ))}
        {RING_RADII.map((radius, index) => (
          <g key={radius} className={active === index ? 'is-active' : ''}>
            <circle
              className="instrument-ring"
              cx="180"
              cy="180"
              r={radius}
              strokeDasharray={`${2 * Math.PI * radius * 0.32} ${2 * Math.PI * radius}`}
              transform={`rotate(${-90 + index * 24} 180 180)`}
            />
            <circle
              className="instrument-dot"
              cx={180 + radius * Math.cos(((index * 24 - 68) * Math.PI) / 180)}
              cy={180 + radius * Math.sin(((index * 24 - 68) * Math.PI) / 180)}
              r={active === index ? 4.2 : 2.6}
            />
          </g>
        ))}
        <circle className="instrument-core" cx="180" cy="180" r="46" />
        <text className="instrument-core-title" x="180" y="178" textAnchor="middle">
          FORMA
        </text>
        <text className="instrument-core-sub" x="180" y="194" textAnchor="middle">
          3 системы
        </text>
      </svg>
    </div>
  )
}

function normalizeTimeInput(value: string) {
  const cleaned = value.replace(/[^\d:]/g, '').slice(0, 5)
  if (cleaned.includes(':')) {
    const [rawHour, rawMinute = ''] = cleaned.split(':')
    const hour = rawHour.replace(/\D/g, '').slice(0, 2)
    const minute = rawMinute.replace(/\D/g, '').slice(0, 2)
    return `${hour}:${minute}`
  }
  const digits = cleaned.replace(/\D/g, '').slice(0, 4)
  if (!digits) return ''
  if (digits.length <= 2) return digits
  if (digits.length === 3 && Number(digits[0]) > 2) return `0${digits[0]}:${digits.slice(1)}`
  return `${digits.slice(0, 2)}:${digits.slice(2)}`
}

function padLocalTime(value: string) {
  const match = value.match(/^(\d{1,2}):(\d{2})$/)
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : value
}

function isValidLocalTime(value: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(padLocalTime(value))
}

function PlacePicker({
  value,
  onChange,
  onSelect,
  error,
}: {
  value: string
  onChange: (value: string) => void
  onSelect: (place: Place) => void
  error: string
}) {
  const [results, setResults] = useState<Place[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [searchError, setSearchError] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (value.trim().length < 3) {
      setResults([])
      setOpen(false)
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setSearchError('')
      try {
        const places = await searchPlaces(value, controller.signal)
        setResults(places)
        setOpen(true)
      } catch (cause) {
        if (!controller.signal.aborted) {
          setSearchError(cause instanceof Error ? cause.message : 'Поиск временно недоступен.')
          setResults([])
          setOpen(true)
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 320)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [value])

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [])

  return (
    <div className="place-picker" ref={rootRef}>
      <div className={`input-wrap ${error ? 'has-error' : ''}`}>
        <MapPin size={17} aria-hidden="true" />
        <input
          id="birth-place"
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          autoComplete="off"
          maxLength={120}
          placeholder="Например, Рига"
          aria-autocomplete="list"
          aria-controls="place-results"
          aria-expanded={open}
          aria-invalid={Boolean(error)}
          required
        />
        {loading ? (
          <LoaderCircle className="spin" size={17} aria-label="Ищем места" />
        ) : (
          <Search size={16} aria-hidden="true" />
        )}
      </div>
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
      {open && (
        <div className="place-menu" id="place-results" role="listbox" aria-label="Результаты поиска мест">
          {searchError ? (
            <div className="place-empty">{searchError}</div>
          ) : results.length ? (
            results.map((place) => (
              <button
                key={place.place_id}
                className="place-option"
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => {
                  onSelect(place)
                  setOpen(false)
                }}
              >
                <MapPin size={16} aria-hidden="true" />
                <span>
                  <strong>{place.label}</strong>
                  <small>{place.tz_id}</small>
                </span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            ))
          ) : (
            <div className="place-empty">Ничего не найдено. Укажите город и страну.</div>
          )}
          <div className="place-attribution">Поиск мест — Open-Meteo · GeoNames</div>
        </div>
      )}
    </div>
  )
}

export function Landing({ onResult }: { onResult: (result: PortraitResult) => void }) {
  const [active, setActive] = useState(0)
  const [name, setName] = useState('')
  const [nameLatin, setNameLatin] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [birthTime, setBirthTime] = useState('')
  const [placeText, setPlaceText] = useState('')
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null)
  const [approximate, setApproximate] = useState(false)
  const [consent, setConsent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [formError, setFormError] = useState('')
  const [placeError, setPlaceError] = useState('')

  const system = SYSTEMS[active]

  const choosePlace = (place: Place) => {
    setSelectedPlace(place)
    setPlaceText(place.label)
    setPlaceError('')
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading) return
    setFormError('')
    setPlaceError('')
    const localTime = padLocalTime(birthTime)
    if (name.trim().length < 2) {
      setFormError('Укажите имя так, как оно записано в свидетельстве о рождении.')
      return
    }
    if (!isValidLocalTime(localTime)) {
      setFormError('Укажите время в формате 24 часов, например 13:00.')
      return
    }
    if (!selectedPlace) {
      setPlaceError('Выберите место рождения, чтобы подтвердить часовой пояс.')
      return
    }
    if (!consent) {
      setFormError('Подтвердите обработку данных рождения для расчёта.')
      return
    }

    setLoading(true)
    try {
      const result = await createPortrait({
        name: name.trim(),
        ...(nameLatin.trim() ? { name_latin: nameLatin.trim() } : {}),
        birth_date: birthDate,
        birth_time: localTime,
        tz_id: selectedPlace.tz_id,
        latitude: selectedPlace.lat,
        longitude: selectedPlace.lon,
        place_label: selectedPlace.label,
        time_accuracy: approximate ? 'approximate' : 'exact',
        house_system: 'placidus',
        consent: true,
      })
      onResult(result)
    } catch (cause) {
      setFormError(
        cause instanceof ApiError
          ? cause.detail
          : 'Не удалось собрать портрет. Проверьте соединение и попробуйте ещё раз.',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              Нумерология · Натальная карта · Human Design
            </p>
            <h1 id="hero-title" className="hero-title">
              Три системы.
              <br />
              <em>Один портрет</em> о вас.
            </h1>
            <p className="hero-lead">
              Числа, небо и тело складываются в один разбор: ваш ритм, способ принимать решения
              и сильные стороны — без общих фраз и чужих сценариев.
            </p>
            <div className="hero-switch" role="tablist" aria-label="Системы портрета">
              {SYSTEMS.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active === index}
                  className={active === index ? 'is-active' : ''}
                  onClick={() => setActive(index)}
                >
                  <span>{item.kicker}</span>
                  {item.title}
                </button>
              ))}
            </div>
            <p className="hero-system-note">{system.note}</p>
            <ul className="hero-facts">
              <li>
                <Clock3 size={15} aria-hidden="true" /> около 2 минут
              </li>
              <li>
                <ShieldCheck size={15} aria-hidden="true" /> без публикации
              </li>
              <li>
                <Sparkles size={15} aria-hidden="true" /> PDF в кабинете
              </li>
            </ul>
          </div>

          <HeroInstrument active={active} />
        </div>

        <div className="hero-form-shell">
          <div className="form-card" id="create">
            <div className="form-head">
              <div>
                <p className="eyebrow">
                  <span className="eyebrow-dot" aria-hidden="true" />
                  Собрать портрет
                </p>
                <h2 className="form-title">Данные рождения</h2>
              </div>
              <span className="form-badge">бесплатно</span>
            </div>
            <p className="form-intro">Заполните так, как записано в документах. Время — местное, в городе рождения.</p>
            <form onSubmit={handleSubmit} noValidate>
              <div className="form-row">
                <label className="field-group" htmlFor="birth-name">
                  <span className="field-label">Имя</span>
                  <span className="input-wrap">
                    <input
                      id="birth-name"
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value)
                        if (formError) setFormError('')
                      }}
                      autoComplete="given-name"
                      maxLength={120}
                      placeholder="Как в свидетельстве"
                      required
                    />
                  </span>
                </label>
                <label className="field-group" htmlFor="birth-name-latin">
                  <span className="field-label">
                    Латиницей <em>необязательно</em>
                  </span>
                  <span className="input-wrap">
                    <input
                      id="birth-name-latin"
                      value={nameLatin}
                      onChange={(event) => setNameLatin(event.target.value)}
                      autoComplete="off"
                      maxLength={120}
                      placeholder="Mark"
                    />
                  </span>
                </label>
              </div>

              <div className="form-row">
                <label className="field-group" htmlFor="birth-date">
                  <span className="field-label">Дата рождения</span>
                  <span className="input-wrap">
                    <input
                      id="birth-date"
                      type="date"
                      value={birthDate}
                      onChange={(event) => setBirthDate(event.target.value)}
                      max={new Date().toISOString().slice(0, 10)}
                      required
                    />
                  </span>
                </label>
                <label className="field-group" htmlFor="birth-time">
                  <span className="field-label">Время рождения</span>
                  <span className="input-wrap">
                    <input
                      id="birth-time"
                      className="time-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={5}
                      placeholder="чч:мм"
                      value={birthTime}
                      onChange={(event) => setBirthTime(normalizeTimeInput(event.target.value))}
                      onBlur={() => setBirthTime((current) => padLocalTime(current))}
                      aria-invalid={Boolean(birthTime) && !isValidLocalTime(birthTime)}
                      required
                    />
                    <Clock3 size={16} aria-hidden="true" />
                  </span>
                </label>
              </div>

              <label className="field-group" htmlFor="birth-place">
                <span className="field-label">Место рождения</span>
                <PlacePicker
                  value={placeText}
                  onChange={(value) => {
                    setPlaceText(value)
                    if (selectedPlace && value !== selectedPlace.label) setSelectedPlace(null)
                    setPlaceError('')
                  }}
                  onSelect={choosePlace}
                  error={placeError}
                />
              </label>
              {selectedPlace && (
                <p className="timezone-chip">
                  <Globe2 size={15} aria-hidden="true" />
                  Часовой пояс <strong>{selectedPlace.tz_id}</strong>
                </p>
              )}

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={approximate}
                  onChange={(event) => setApproximate(event.target.checked)}
                />
                <span>
                  <strong>Время приблизительное</strong>
                  <small>Покажем только устойчивые элементы карты</small>
                </span>
              </label>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                  required
                />
                <span>
                  Согласен(на) на обработку даты, времени и места рождения для расчёта. Без
                  отдельного действия ничего не сохраняется.
                </span>
              </label>

              {formError && (
                <p className="inline-alert" role="alert">
                  <Info size={16} aria-hidden="true" /> {formError}
                </p>
              )}

              <button
                className="btn btn-primary btn-block btn-lg"
                type="submit"
                disabled={loading || !birthDate || !birthTime || !consent}
              >
                {loading ? (
                  <>
                    <LoaderCircle className="spin" size={18} /> Собираем портрет…
                  </>
                ) : (
                  <>
                    Показать мой портрет <ArrowRight size={18} aria-hidden="true" />
                  </>
                )}
              </button>
              <p className="form-foot">
                <ShieldCheck size={14} aria-hidden="true" />
                Данные уходят на расчёт и не остаются в браузере. Портрет сохраняется только по
                вашей команде.
              </p>
            </form>
          </div>
        </div>
      </section>

      <section className="section section-sample" aria-labelledby="sample-title">
        <div className="section-head">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Как это читается
          </p>
          <h2 id="sample-title">Не «вы интроверт», а «вам нужен свой ритм»</h2>
          <p>
            Шесть фрагментов из разных разделов портрета — от чисел до ворот. Каждый говорит о
            конкретной ситуации и узнаваемом опыте.
          </p>
        </div>
        <QuoteRotator quotes={QUOTES} />
      </section>

      <section className="section section-inside" id="inside" aria-labelledby="inside-title">
        <div className="section-head">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Что внутри
          </p>
          <h2 id="inside-title">Три языка об одном человеке</h2>
          <p>
            Мы не выбираем «главную» систему. Портрет складывается там, где все три говорят
            похоже, — а расхождения объясняем честно.
          </p>
        </div>
        <ol className="system-list">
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
        <div className="section-head">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Форматы
          </p>
          <h2 id="plans-title">Сначала бесплатно. Дальше — глубже.</h2>
          <p>
            Базовый портрет показывает главное. Полный добавляет синтез и эксперименты, расширенный
            открывает ворота, каналы и натальную карту целиком.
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
          onClick={() =>
            document.getElementById('create')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
        >
          Начать с бесплатного портрета <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>

      <section className="section section-method" id="method" aria-labelledby="method-title">
        <div className="section-head">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Метод
          </p>
          <h2 id="method-title">Точный расчёт. Понятный язык.</h2>
        </div>
        <div className="method-grid">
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

      <section className="cta-band" aria-labelledby="cta-title">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Ваш портрет
          </p>
          <h2 id="cta-title">Начните с одного разбора.</h2>
        </div>
        <button
          className="btn btn-primary btn-lg"
          type="button"
          onClick={() =>
            document.getElementById('create')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
        >
          Заполнить данные <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>
    </main>
  )
}
