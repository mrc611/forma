import { useId, useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { calculateDestinyMatrix, DESTINY_ARCANA, type DestinyReading } from './destiny-matrix'

/**
 * A small optional tool: one date, three arcana, three questions.
 * It deliberately asks for less data than the main portrait and never asks
 * for an account — the point is to explore, not to add another required step.
 */
export function DestinyMatrixTool() {
  const [date, setDate] = useState('')
  const [reading, setReading] = useState<DestinyReading | null>(null)
  const [error, setError] = useState('')
  const inputId = useId()
  const errorId = useId()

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
            onChange={(event) => setDate(event.target.value)}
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
        <div className="destiny-result" key={reading.date} aria-live="polite">
          <p className="destiny-result-lead">
            Три аркана как три вопроса к себе. Это не прогноз: посмотрите, какой из них откликается
            сейчас, а какой — нет.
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
            Матрица судьбы — ещё один язык описания, а не четвёртый «точный» расчёт. Она не знает о
            вас больше, чем вы сами. Если текст не откликается, доверьтесь своему опыту.
          </p>
        </div>
      )}
    </div>
  )
}
