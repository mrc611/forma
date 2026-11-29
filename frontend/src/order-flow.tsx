import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Info, LoaderCircle } from 'lucide-react'
import { clearSelectedPlan, readSelectedPlan } from './order-storage'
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
  const privileged = entitlement === 'extended'
  const [plan, setPlan] = useState<PortraitPlan>(() =>
    privileged ? 'extended' : readSelectedPlan() ?? 'free',
  )
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (initialDraft) setDraft(initialDraft)
  }, [initialDraft])

  useEffect(() => {
    if (!draft) return
    try {
      localStorage.setItem('forma.request.v2', JSON.stringify(draft))
    } catch {
      // ignore storage failures
    }
  }, [draft])

  const effectivePlan: PortraitPlan = privileged ? 'extended' : plan

  const review = (next: PortraitDraft) => {
    setDraft(next)
    setLocalError('')
    setStep('review')
  }

  const updateDraft = (patch: Partial<PortraitDraft>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current))
  }

  const submit = async () => {
    if (!draft || busy) return
    setLocalError('')
    clearSelectedPlan()
    if (effectivePlan !== 'free' && !privileged) {
      onCheckout(draft, effectivePlan)
      return
    }
    try {
      await onSubmit(draft, effectivePlan)
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : 'Не удалось начать расчёт.')
    }
  }

  const selectedPlan = PLANS.find((item) => item.id === effectivePlan) ?? PLANS[0]
  const availablePlans = privileged ? PLANS.filter((item) => item.id === 'extended') : PLANS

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

          <fieldset className="plan-field name-variant-field">
            <legend>Варианты имени</legend>
            <p className="form-intro">Учитываются все заполненные написания.</p>
            <div className="form-row">
              <label className="field-group" htmlFor="review-name-short">
                <span className="field-label">Короткое имя <em>необязательно</em></span>
                <span className="input-wrap">
                  <input
                    id="review-name-short"
                    value={draft?.nameShort ?? ''}
                    maxLength={120}
                    autoComplete="off"
                    placeholder="Маша"
                    onChange={(event) => {
                      const value = event.target.value
                      const patch: Partial<PortraitDraft> = { nameShort: value }
                      if (!value.trim() && draft?.namePrimary === 'short') patch.namePrimary = 'full'
                      updateDraft(patch)
                    }}
                  />
                </span>
              </label>
              <label className="field-group" htmlFor="review-name-latin">
                <span className="field-label">Латиницей <em>необязательно</em></span>
                <span className="input-wrap">
                  <input
                    id="review-name-latin"
                    value={draft?.nameLatin ?? ''}
                    maxLength={120}
                    autoComplete="off"
                    placeholder="Автоматически из имени"
                    onChange={(event) => {
                      const value = event.target.value
                      const patch: Partial<PortraitDraft> = { nameLatin: value }
                      if (!value.trim() && draft?.namePrimary === 'latin') patch.namePrimary = 'full'
                      updateDraft(patch)
                    }}
                  />
                </span>
              </label>
            </div>
            <div className="variant-options">
              {(
                [
                  ['full', 'Полное'],
                  ...(draft?.nameShort?.trim() ? ([['short', 'Короткое']] as const) : []),
                  ...(draft?.nameLatin?.trim() ? ([['latin', 'Латиница']] as const) : []),
                ] as [string, string][]
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={(draft?.namePrimary ?? 'full') === value ? 'is-active' : ''}
                >
                  <input
                    type="radio"
                    name="name-primary"
                    value={value}
                    checked={(draft?.namePrimary ?? 'full') === value}
                    onChange={() =>
                      updateDraft({ namePrimary: value as PortraitDraft['namePrimary'] })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="plan-field">
            <legend>Выберите формат</legend>
            <div className="plan-choice" role="radiogroup" aria-label="Формат портрета">
              {availablePlans.map((item: Plan) => (
                <label
                  key={item.id}
                  className={'plan-option' + (plan === item.id ? ' is-active' : '') + (item.featured ? ' is-featured' : '')}
                >
                  <input
                    type="radio"
                    name="plan"
                    value={item.id}
                    checked={effectivePlan === item.id}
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
                <>
                  {privileged
                    ? 'Рассчитать портрет'
                    : selectedPlan.id === 'free'
                      ? 'Начать бесплатный расчёт'
                      : 'Перейти к оплате'}{' '}
                  <ArrowRight size={18} aria-hidden="true" />
                </>
              )}
            </button>
            <p className="form-foot">
              {privileged
                ? 'Free Unlimited уже подключён: оплата не требуется.'
                : selectedPlan.id === 'free'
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