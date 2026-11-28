import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Info, LoaderCircle } from 'lucide-react'
import { PLANS, type Plan } from './plans'
import { PortraitForm } from './portrait-form'
import type { PortraitDraft, PortraitPlan } from './types'

export function OrderFlow({
  initialDraft,
  entitlement = null,
  busy = false,
  error = '',
  namePlaceholder = 'Ваше имя',
  onSubmit,
  onCheckout,
}: {
  initialDraft: PortraitDraft | null
  entitlement?: string | null
  busy?: boolean
  error?: string
  namePlaceholder?: string
  onSubmit: (draft: PortraitDraft, plan: PortraitPlan) => Promise<void>
  onCheckout: (draft: PortraitDraft, plan: PortraitPlan) => void
}) {
  const [step, setStep] = useState<'data' | 'review'>('data')
  const [draft, setDraft] = useState<PortraitDraft | null>(initialDraft)
  const [plan, setPlan] = useState<PortraitPlan>('free')
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (initialDraft) setDraft(initialDraft)
  }, [initialDraft])

  useEffect(() => {
    if (!draft) return
    try {
      localStorage.setItem('forma.request.v1', JSON.stringify(draft))
    } catch {
      // ignore storage failures
    }
  }, [draft])

  useEffect(() => {
    if (entitlement === 'extended') setPlan('extended')
  }, [entitlement])

  const review = (next: PortraitDraft) => {
    setDraft(next)
    setLocalError('')
    setStep('review')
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

  const selectedPlan = PLANS.find((item) => item.id === plan) ?? PLANS[0]

  return (
    <section className="order-flow">
      <PortraitForm
        key={draft ? 'draft-' + draft.birthDate + draft.name : 'empty'}
        initial={draft}
        className="is-plain"
        variant="sentence"
        namePlaceholder={namePlaceholder}
        showLatin={false}
        title=""
        intro=""
        submitLabel="Проверить данные"
        busyLabel="Проверяем…"
        busy={busy}
        error={localError || error}
        onSubmit={review}
      />

      {step === 'review' && (
        <div className="order-review">
          <div className="order-review-head">
            <button
              className="link-button order-edit"
              type="button"
              onClick={() => setStep('data')}
            >
              <ArrowLeft size={15} aria-hidden="true" /> Изменить данные
            </button>
          </div>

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