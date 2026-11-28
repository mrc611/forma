import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Info, LoaderCircle } from 'lucide-react'
import { PLANS, type Plan } from './plans'
import { PortraitForm } from './portrait-form'
import type { PortraitDraft, PortraitPlan } from './types'

const STEPS = ['Данные', 'Проверка', 'Расчёт'] as const

function formatDate(value: string) {
  const parts = value.split('-').map(Number)
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return value || '—'
  return new Date(parts[0], parts[1] - 1, parts[2], 12).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function timeLabel(draft: PortraitDraft) {
  if (draft.timeAccuracy === 'unknown') return 'Время неизвестно'
  const time = draft.birthTime.slice(0, 5)
  return draft.timeAccuracy === 'approximate' ? time + ' ± 1 час' : time
}

export function OrderFlow({
  initialDraft,
  entitlement = null,
  busy = false,
  error = '',
  onSubmit,
  onCheckout,
}: {
  initialDraft: PortraitDraft | null
  entitlement?: string | null
  busy?: boolean
  error?: string
  onSubmit: (draft: PortraitDraft, plan: PortraitPlan) => Promise<void>
  onCheckout: (draft: PortraitDraft, plan: PortraitPlan) => void
}) {
  const [step, setStep] = useState<'data' | 'review'>('data')
  const [draft, setDraft] = useState<PortraitDraft | null>(initialDraft)
  const [plan, setPlan] = useState<PortraitPlan>('free')
  useEffect(() => {
    if (entitlement === 'extended') setPlan('extended')
  }, [entitlement])
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (initialDraft) setDraft(initialDraft)
  }, [initialDraft])

  const review = (next: PortraitDraft) => {
    setDraft(next)
    setLocalError('')
    setStep('review')
    window.setTimeout(() => {
      document.getElementById('order-progress')?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'center',
      })
    }, 50)
  }

  const submit = async () => {
    if (!draft || busy) return
    setLocalError('')
    const privileged = entitlement === 'extended' && plan === 'extended'
    if (plan !== 'free' && !privileged) {
      onCheckout(draft, plan)
      return
    }
    try {
      await onSubmit(draft, plan)
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : 'Не удалось начать расчёт.')
    }
  }

  const currentStep = step === 'data' ? 0 : busy ? 2 : 1
  const progress = ((currentStep + 1) / STEPS.length) * 100
  const selectedPlan = PLANS.find((item) => item.id === plan) ?? PLANS[0]

  return (
    <section className="order-flow" aria-labelledby="order-title">
      <h2 className="sr-only" id="order-title">Заказ портрета</h2>
      <div className="order-progress" id="order-progress">
        <div className="order-progress-head">
          <p className="eyebrow">Шаг {currentStep + 1} из {STEPS.length}</p>
          <span>{STEPS[currentStep]}</span>
        </div>
        <div
          className="order-progress-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          aria-label="Этапы создания портрета"
        >
          <span style={{ width: progress + '%' }} />
        </div>
        <ol className="order-progress-steps">
          {STEPS.map((label, index) => (
            <li
              key={label}
              className={index === currentStep ? 'is-current' : index < currentStep ? 'is-done' : ''}
              aria-current={index === currentStep ? 'step' : undefined}
            >
              <span>{index < currentStep ? <Check size={13} aria-hidden="true" /> : index + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      </div>

      {step === 'data' ? (
        <PortraitForm
          key={draft ? 'draft-' + draft.birthDate + draft.name : 'empty'}
          initial={draft}
          className="is-plain"
          variant="sentence"
          showLatin={false}
          title="Заявка на разбор"
          intro="Начните с имени — дата, время и место появятся по ходу."
          submitLabel="Проверить данные"
          busyLabel="Проверяем…"
          busy={busy}
          error={localError || error}
          onSubmit={review}
          foot={
            <>
              <Info size={14} aria-hidden="true" />
              На следующем шаге вы проверите данные и выберете формат.
            </>
          }
        />
      ) : (
        <div className="order-review">
          <div className="order-review-head">
            <div>
              <p className="eyebrow">Проверьте перед расчётом</p>
              <h2>Всё верно?</h2>
            </div>
            <button
              className="link-button order-edit"
              type="button"
              onClick={() => setStep('data')}
            >
              <ArrowLeft size={15} aria-hidden="true" /> Изменить данные
            </button>
          </div>

          <dl className="review-facts">
            <div><dt>Имя</dt><dd>{draft?.name || '—'}</dd></div>
            <div><dt>Дата рождения</dt><dd>{formatDate(draft?.birthDate ?? '')}</dd></div>
            <div><dt>Время</dt><dd>{draft ? timeLabel(draft) : '—'}</dd></div>
            <div><dt>Место</dt><dd>{draft?.place?.label ?? 'Не указано'}</dd></div>
          </dl>

          <fieldset className="plan-field">
            <legend>Выберите формат</legend>
            <div className="plan-choice" role="radiogroup" aria-label="Формат портрета">
              {PLANS.map((item: Plan) => (
                <label
                  key={item.id}
                  className={'plan-option' + (plan === item.id ? ' is-active' : '') + (item.featured ? ' is-featured' : '')}
                >
                  <input
                    type="radio"
                    name="plan"
                    value={item.id}
                    checked={plan === item.id}
                    onChange={() => setPlan(item.id)}
                  />
                  <span className="plan-option-top">
                    <strong>{item.name}</strong>
                    <span>{item.price}</span>
                  </span>
                  <small>{item.note}</small>
                  <span className="plan-option-features">
                    {item.features.slice(0, 3).map((feature) => (
                      <span key={feature}><Check size={13} aria-hidden="true" /> {feature}</span>
                    ))}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="order-submit">
            <button className="btn btn-primary btn-block btn-lg" type="button" onClick={() => void submit()} disabled={busy}>
              {busy ? (
                <><LoaderCircle className="spin" size={18} aria-hidden="true" /> Считаем портрет…</>
              ) : (
                <>{selectedPlan.id === 'free' ? 'Начать бесплатный расчёт' : 'Перейти к оплате'} <ArrowRight size={18} aria-hidden="true" /></>
              )}
            </button>
            <p className="form-foot">
              {selectedPlan.id === 'free'
                ? 'Базовый расчёт бесплатный. Регистрация уже пройдена, данные сохранены в кабинете.'
                : 'Оплата откроется на следующем шаге. До оплаты расчёт не запускается.'}
            </p>
          </div>

          {(localError || error) && (
            <p className="inline-alert" role="alert">
              <Info size={16} aria-hidden="true" /> {localError || error}
            </p>
          )}
        </div>
      )}
    </section>
  )
}