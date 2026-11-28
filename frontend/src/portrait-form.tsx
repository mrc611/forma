import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import {
  ArrowRight,
  ChevronRight,
  Globe2,
  Info,
  LoaderCircle,
  MapPin,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { searchPlaces } from './api'
import { DatePicker, TimePicker } from './date-time-picker'
import type { BirthInput, Place, PortraitAccuracy, PortraitDraft } from './types'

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
  required = true,
}: {
  value: string
  onChange: (value: string) => void
  onSelect: (place: Place) => void
  error: string
  required?: boolean
}) {
  const [results, setResults] = useState<Place[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [searchError, setSearchError] = useState('')
  const [focused, setFocused] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!focused) return
    if (value.trim().length < 3) {
      setResults([])
      setOpen(false)
      setActiveIndex(-1)
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setSearchError('')
      try {
        const places = await searchPlaces(value, controller.signal)
        setResults(places)
        setActiveIndex(places.length ? 0 : -1)
        setOpen(true)
      } catch (cause) {
        if (!controller.signal.aborted) {
          setSearchError(cause instanceof Error ? cause.message : 'Поиск временно недоступен.')
          setResults([])
          setActiveIndex(-1)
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
  }, [focused, value])

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setFocused(false)
        setOpen(false)
        setActiveIndex(-1)
      }
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [])

  useEffect(() => {
    if (!open || activeIndex < 0) return
    document.getElementById(`place-option-${activeIndex}`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open])

  const choose = (place: Place) => {
    onSelect(place)
    setOpen(false)
    setActiveIndex(-1)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        setOpen(false)
        setActiveIndex(-1)
      }
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) {
        setOpen(results.length > 0)
        setActiveIndex(results.length ? 0 : -1)
        return
      }
      setActiveIndex((current) =>
        results.length ? (current + 1 + results.length) % results.length : -1,
      )
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(results.length > 0)
        setActiveIndex(results.length ? results.length - 1 : -1)
        return
      }
      setActiveIndex((current) =>
        results.length ? (current <= 0 ? results.length - 1 : current - 1) : -1,
      )
      return
    }
    if (event.key === 'Enter' && open && activeIndex >= 0 && results[activeIndex]) {
      event.preventDefault()
      choose(results[activeIndex])
    }
  }

  const status = loading
    ? 'Ищем места.'
    : open
      ? searchError || (results.length ? `Найдено мест: ${results.length}.` : 'Ничего не найдено.')
      : ''

  return (
    <div className="place-picker" ref={rootRef}>
      <div className={`input-wrap ${error ? 'has-error' : ''}`}>
        <MapPin size={17} aria-hidden="true" />
        <input
          id="birth-place"
          type="search"
          value={value}
          onChange={(event) => {
            onChange(event.target.value)
            setActiveIndex(-1)
          }}
          onFocus={() => {
            setFocused(true)
            if (results.length > 0) setOpen(true)
          }}
          onKeyDown={onKeyDown}
          onBlur={(event) => {
            if (!rootRef.current?.contains(event.relatedTarget as Node | null)) {
              setFocused(false)
              setOpen(false)
              setActiveIndex(-1)
            }
          }}
          autoComplete="off"
          maxLength={120}
          placeholder="Например, Рига"
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-controls={open ? 'place-results' : undefined}
          aria-expanded={open}
          aria-activedescendant={open && activeIndex >= 0 ? `place-option-${activeIndex}` : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'place-error' : undefined}
          required={required}
        />
        {loading ? (
          <LoaderCircle className="spin" size={17} aria-hidden="true" />
        ) : (
          <Search size={16} aria-hidden="true" />
        )}
      </div>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {status}
      </span>
      {error && (
        <span className="field-error" id="place-error" role="alert">
          {error}
        </span>
      )}
      {open && (
        <div className="place-menu">
          <div id="place-results" role="listbox" aria-label="Результаты поиска мест">
            {searchError ? (
              <p className="place-empty" role="status">{searchError}</p>
            ) : results.length ? (
              results.map((place, index) => (
                <div
                  key={place.place_id}
                  id={`place-option-${index}`}
                  className={`place-option ${activeIndex === index ? 'is-active' : ''}`}
                  role="option"
                  aria-selected={activeIndex === index}
                  onPointerDown={(event) => {
                    event.preventDefault()
                    choose(place)
                  }}
                  onMouseMove={() => setActiveIndex(index)}
                >
                  <MapPin size={16} aria-hidden="true" />
                  <span>
                    <strong>{place.label}</strong>
                    <small>{place.tz_id}</small>
                  </span>
                  <ChevronRight size={15} aria-hidden="true" />
                </div>
              ))
            ) : (
              <p className="place-empty" role="status">
                Ничего не найдено. Укажите город и страну.
              </p>
            )}
          </div>
          <div className="place-attribution">Поиск мест — Open-Meteo · GeoNames</div>
        </div>
      )}
    </div>
  )
}

export function toBirthInput(draft: PortraitDraft): BirthInput {
  const unknownTime = draft.timeAccuracy === 'unknown'
  if (!unknownTime && !draft.birthTime) {
    throw new Error('Укажите время рождения или отметьте, что оно неизвестно.')
  }
  if (!unknownTime && !draft.place) {
    throw new Error('Выберите место рождения, чтобы учесть часовой пояс.')
  }
  return {
    name: draft.name.trim(),
    ...(draft.nameLatin.trim() ? { name_latin: draft.nameLatin.trim() } : {}),
    birth_date: draft.birthDate,
    ...(unknownTime
      ? {}
      : {
          birth_time: padLocalTime(draft.birthTime),
          tz_id: draft.place?.tz_id,
          latitude: draft.place?.lat,
          longitude: draft.place?.lon,
          place_label: draft.place?.label,
        }),
    ...(unknownTime && draft.place
      ? {
          tz_id: draft.place.tz_id,
          latitude: draft.place.lat,
          longitude: draft.place.lon,
          place_label: draft.place.label,
        }
      : {}),
    time_accuracy: draft.timeAccuracy,
    house_system: 'placidus',
    consent: true,
  }
}

export function PortraitForm({
  id = 'portrait-form',
  initial = null,
  title = 'Данные рождения',
  intro = 'Имя и дата обязательны. Если время неизвестно, выберите «Не знаю» — город тогда тоже можно не указывать.',
  submitLabel,
  busyLabel = 'Сохраняем…',
  busy = false,
  error = '',
  foot,
  className = '',
  largeName = false,
  showLatin = true,
  onSubmit,
}: {
  id?: string
  initial?: PortraitDraft | null
  title?: string
  intro?: string
  submitLabel: string
  busyLabel?: string
  busy?: boolean
  error?: string
  foot?: ReactNode
  className?: string
  largeName?: boolean
  showLatin?: boolean
  onSubmit: (draft: PortraitDraft) => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [nameLatin, setNameLatin] = useState(initial?.nameLatin ?? '')
  const [birthDate, setBirthDate] = useState(initial?.birthDate ?? '')
  const [birthTime, setBirthTime] = useState(initial?.birthTime ?? '')
  const [placeText, setPlaceText] = useState(initial?.place?.label ?? '')
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(initial?.place ?? null)
  const [timeAccuracy, setTimeAccuracy] = useState<PortraitAccuracy>(
    initial?.timeAccuracy ?? 'exact',
  )
  const [consent, setConsent] = useState(initial?.consent ?? false)
  const [formError, setFormError] = useState('')
  const [placeError, setPlaceError] = useState('')

  const today = new Date()
  const maxBirthDate = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-')

  const choosePlace = (place: Place) => {
    setSelectedPlace(place)
    setPlaceText(place.label)
    setPlaceError('')
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setFormError('')
    setPlaceError('')
    const localTime = padLocalTime(birthTime)
    if (name.trim().length < 2) {
      setFormError('Укажите имя так, как оно записано в свидетельстве о рождении.')
      return
    }
    if (!birthDate) {
      setFormError('Укажите дату рождения.')
      return
    }
    if (birthDate > maxBirthDate) {
      setFormError('Дата рождения не может быть в будущем.')
      return
    }
    if (timeAccuracy !== 'unknown' && !isValidLocalTime(localTime)) {
      setFormError('Укажите время в формате 24 часов, например 13:00.')
      return
    }
    if (timeAccuracy !== 'unknown' && !selectedPlace) {
      setPlaceError('Выберите место рождения, чтобы подтвердить часовой пояс.')
      return
    }
    if (!consent) {
      setFormError('Подтвердите обработку данных рождения для расчёта.')
      return
    }
    onSubmit({
      name: name.trim(),
      nameLatin: nameLatin.trim(),
      birthDate,
      birthTime: timeAccuracy === 'unknown' ? '' : localTime,
      place: selectedPlace,
      timeAccuracy,
      consent,
    })
  }

  return (
    <div
      className={`form-card${largeName ? ' has-large-name' : ''} ${className}`.trim()}
      id={id}
    >
      <div className="form-head">
        <h2 className="form-title">{title}</h2>
        <p className="form-intro">{intro}</p>
      </div>

      <form onSubmit={handleSubmit} noValidate aria-busy={busy}>
        <div className="form-row">
          <label className="field-group name-field" htmlFor="birth-name">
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
          {showLatin && (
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
          )}
        </div>

        <div className="form-row">
          <div className="field-group">
            <label className="field-label" id="birth-date-label" htmlFor="birth-date">
              Дата рождения
            </label>
            <DatePicker
              id="birth-date"
              labelledBy="birth-date-label"
              value={birthDate}
              max={maxBirthDate}
              onChange={(next) => {
                setBirthDate(next)
                if (formError) setFormError('')
              }}
            />
          </div>
          <div className="field-group">
            <label className="field-label" id="birth-time-label" htmlFor="birth-time">
              Время рождения <em>необязательно</em>
            </label>
            <TimePicker
              id="birth-time"
              labelledBy="birth-time-label"
              value={birthTime}
              disabled={timeAccuracy === 'unknown'}
              invalid={Boolean(birthTime) && !isValidLocalTime(birthTime)}
              onChange={(next) => {
                setBirthTime(next)
                if (formError) setFormError('')
              }}
            />
          </div>
        </div>

        <fieldset className="accuracy-field">
          <legend className="field-label">Насколько точно известно время</legend>
          <div className="accuracy-options">
            {(
              [
                ['exact', 'Точное', 'До минуты'],
                ['approximate', 'Примерное', '± 1 час'],
                ['unknown', 'Не знаю', 'Без времени'],
              ] as const
            ).map(([value, label, hint]) => (
              <label
                key={value}
                className={`accuracy-option ${timeAccuracy === value ? 'is-active' : ''}`}
              >
                <input
                  type="radio"
                  name="time-accuracy"
                  value={value}
                  checked={timeAccuracy === value}
                  onChange={() => {
                    setTimeAccuracy(value)
                    setFormError('')
                  }}
                />
                <span>
                  <strong>{label}</strong>
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </div>
          <p className="field-hint" id="time-hint">
            {timeAccuracy === 'unknown'
              ? 'Покажем только устойчивые элементы: асцендент, дома и часть карты не рассчитываются. Время можно уточнить позже.'
              : 'Время местное, в городе рождения.'}
          </p>
        </fieldset>

        <div className="field-group">
          <label className="field-label" htmlFor="birth-place">
            Место рождения{' '}
            {timeAccuracy === 'unknown' && <em>необязательно</em>}
          </label>
          <PlacePicker
            value={placeText}
            onChange={(value) => {
              setPlaceText(value)
              if (selectedPlace && value !== selectedPlace.label) setSelectedPlace(null)
              setPlaceError('')
            }}
            onSelect={choosePlace}
            error={placeError}
            required={timeAccuracy !== 'unknown'}
          />
          {timeAccuracy === 'unknown' && !selectedPlace && (
            <p className="field-hint">Без города расчёт проверит все часовые пояса даты.</p>
          )}
        </div>
        {selectedPlace && (
          <p className="timezone-chip">
            <Globe2 size={15} aria-hidden="true" />
            Часовой пояс <strong>{selectedPlace.tz_id}</strong>
          </p>
        )}

        <label className="check-row">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            required
          />
          <span>
            Разрешаю обработку даты, времени и места рождения для расчёта. Портрет не
            публикуется и доступен только в моём кабинете.
          </span>
        </label>

        {(error || formError) && (
          <p className="inline-alert" role="alert">
            <Info size={16} aria-hidden="true" /> {error || formError}
          </p>
        )}

        <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>
          {busy ? (
            <>
              <LoaderCircle className="spin" size={18} aria-hidden="true" /> {busyLabel}
            </>
          ) : (
            <>
              {submitLabel} <ArrowRight size={18} aria-hidden="true" />
            </>
          )}
        </button>
        <p className="form-foot">
          {foot ?? (
            <>
              <ShieldCheck size={14} aria-hidden="true" />
              Портрет не публикуется и доступен только в кабинете.
            </>
          )}
        </p>
      </form>
    </div>
  )
}
