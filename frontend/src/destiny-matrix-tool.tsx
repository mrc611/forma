import { useEffect, useId, useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { calculateDestinyMatrix, DESTINY_ARCANA, type DestinyReading } from './destiny-matrix'

/** Привести дату из профиля к формату `<input type="date">` без UTC-сдвига. */
export function toDateInputValue(value: string | null | undefined): string {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  const ru = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text)
  const withTime = /^(\d{4})-(\d{2})-(\d{2})[T ]/.exec(text)
  const parts = iso
    ? [iso[1], iso[2], iso[3]]
    : ru
      ? [ru[3], ru[2], ru[1]]
      : withTime
        ? [withTime[1], withTime[2], withTime[3]]
        : null
  if (!parts) return ''
  const [year, month, day] = parts.map(Number)
  if (!year || year < 1800 || year > 9999 || !month || month > 12 || !day || day > 31) return ''
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return ''
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * A small optional tool: one date, three arcana, three questions.
 * It deliberately asks for less data than the main portrait and never asks
 * for an account — the point is to explore, not to add another required step.
 */
export function DestinyMatrixTool({ initialDate = '' }: { initialDate?: string }) {
  const [date, setDate] = useState(() => toDateInputValue(initialDate))
  const [touched, setTouched] = useState(false)
  const [reading, setReading] = useState<DestinyReading | null>(null)
  const [error, setError] = useState('')
  const inputId = useId()
  const errorId = useId()

  // The saved portrait arrives after the cabinet mounts; fill the field once
  // it is known, but never overwrite a date the person entered themselves.
  useEffect(() => {
    if (touched || date) return
    const next = toDateInputValue(initialDate)
    if (next) setDate(next)
  }, [initialDate, touched, date])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const next = calculateDestinyMatrix(date)
    if (!next) {
      setReading(null)
      setError('Введите реальную дату рождения — например, 07.03.1995.')
      return
    }
    setError('')
    setReading(next)
  }

  return (
    <div className="destiny">
      <form className="destiny-form" onSubmit={handleSubmit} noValidate>
        <label className="destiny-label" htmlFor={inputId}>
          Дата рождения
        </label>
        <div className="destiny-form-row">
          <input
            id={inputId}
            className="destiny-input"
            type="date"
            value={date}
            max="9999-12-31"
            onChange={(event) => {
              setTouched(true)
              setDate(event.target.value)
            }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
          />
          <button className="btn btn-primary" type="submit">
            Посмотреть темы <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
        <p className="destiny-hint">
          Только дата. Без имени, почты и регистрации — ничего не сохраняется и никуда не отправляется.
        </p>
        {!touched && date && (
          <p className="destiny-hint destiny-hint-profile">
            Дата подставлена из данных вашего профиля. При желании измените её — расчёт остаётся
            локальным.
          </p>
        )}
        {error && (
          <p id={errorId} className="field-error" role="alert">
            {error}
          </p>
        )}
      </form>

      <details className="destiny-all">
        <summary>Все 22 аркана как жизненные темы</summary>
        <ol className="destiny-all-grid">
          {DESTINY_ARCANA.map((arcana) => (
            <li key={arcana.number}>
              <span className="destiny-all-num">{String(arcana.number).padStart(2, '0')}</span>
              <div>
                <strong>{arcana.name}</strong>
                <span className="destiny-all-theme"> · {arcana.theme}</span>
                <p>{arcana.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </details>

      {reading && (
        <div
          className="destiny-result"
          key={reading.date}
          aria-live="polite"
          data-board-source="explore"
          data-board-section="Матрица судьбы"
        >
          <p className="destiny-result-lead">
            Три аркана как три вопроса к себе. Посмотрите, какой из них откликается сейчас, а какой — нет.
          </p>
          <div className="destiny-grid">
            {reading.positions.map((position, index) => (
              <article className="destiny-card" key={position.id}>
                <span className="destiny-card-index">0{index + 1} · {position.label}</span>
                <div className="destiny-arcana">
                  <span className="destiny-number">{String(position.arcana.number).padStart(2, '0')}</span>
                  <div>
                    <h3>{position.arcana.name}</h3>
                    <p className="destiny-theme">{position.arcana.theme}</p>
                  </div>
                </div>
                <p className="destiny-text">{position.arcana.text}</p>
                <p className="destiny-card-foot">{position.hint}</p>
              </article>
            ))}
          </div>

          <details className="destiny-method">
            <summary>Как это посчитано</summary>
            <ol>
              {reading.positions.map((position) => (
                <li key={position.id}>
                  <strong>{position.label}</strong> — {position.source}: {position.steps.join(' → ')}.
                  Аркан {position.arcana.number}.
                </li>
              ))}
            </ol>
            <p>
              Сумма цифр сводится к числу от 1 до 22 повторным сложением. Один и тот же аркан в
              разных позициях — не ошибка: это приглашение посмотреть на тему с двух сторон.
            </p>
          </details>

          <p className="destiny-disclaimer">
            Матрица работает только с датой рождения: цифры сводятся к числу от 1 до 22 и
            превращаются в арканы и темы.
          </p>
        </div>
      )}
    </div>
  )
}
