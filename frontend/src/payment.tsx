import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Info, LockKeyhole, ShieldCheck } from 'lucide-react'
import { planById } from './plans'
import type { PendingOrder } from './order-storage'
import type { SessionUser } from './types'

function formatDate(value: string) {
  const parts = value.split('-').map(Number)
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return value || '—'
  return new Date(parts[0], parts[1] - 1, parts[2], 12).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function timeLabel(order: PendingOrder) {
  if (!order.draft) return '—'
  if (order.draft.timeAccuracy === 'unknown') return 'Время неизвестно'
  const time = order.draft.birthTime?.slice(0, 5) || ''
  if (order.draft.timeAccuracy !== 'approximate') return time
  const hours = order.approximateHours ?? 1
  return `${time} ± ${hours} ${hours === 1 ? 'час' : 'ч'}`
}

export function Payment({
  order,
  user,
  onBack,
}: {
  order: PendingOrder | null
  user: SessionUser | null
  onBack: () => void
}) {
  const paymentUrl = (import.meta.env.VITE_PAYMENT_URL as string | undefined)?.trim()
  const plan = order ? planById(order.plan) : null

  if (!order || !plan) {
    return (
      <main className="payment payment-empty">
        <button className="link-button" type="button" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" /> В кабинет
        </button>
        <div className="payment-empty-card">
          <Info size={22} aria-hidden="true" />
          <h1>Заказ не найден</h1>
          <p>Вернитесь в кабинет, проверьте данные и выберите формат ещё раз.</p>
          <button className="btn btn-primary" type="button" onClick={onBack}>
            Вернуться в кабинет
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="payment">
      <div className="payment-bar">
        <button className="icon-button" type="button" onClick={onBack} aria-label="Назад в кабинет">
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <span className="payment-bar-title">Оплата</span>
        <span className="payment-secure"><LockKeyhole size={14} aria-hidden="true" /> Безопасно</span>
      </div>

      <header className="payment-head">
        <p className="eyebrow">
          {order.draft ? 'Шаг 3 из 3 · Оплата и расчёт' : 'Шаг 2 из 3 · Оплата'}
        </p>
        <h1>{order.draft ? 'Проверьте заказ' : 'Тариф выбран'}</h1>
        <p>
          {order.draft
            ? 'Данные уже сохранены в заказе. Оплата запускает расчёт; до оплаты портрет не рассчитывается.'
            : 'Оплатите выбранный формат — данные рождения можно будет указать в кабинете после оплаты.'}
        </p>
      </header>

      <div className="payment-grid">
        <section className="payment-summary" aria-labelledby="payment-order-title">
          {order.draft ? (
            <>
              <h2 id="payment-order-title">Данные рождения</h2>
              <dl className="review-facts">
                <div><dt>Имя</dt><dd>{order.draft.name}</dd></div>
                <div><dt>Дата</dt><dd>{formatDate(order.draft.birthDate)}</dd></div>
                <div><dt>Время</dt><dd>{timeLabel(order)}</dd></div>
                <div><dt>Место</dt><dd>{order.draft.place?.label ?? 'Не указано'}</dd></div>
              </dl>
              <button className="link-button" type="button" onClick={onBack}>
                <ArrowLeft size={15} aria-hidden="true" /> Изменить данные
              </button>
            </>
          ) : (
            <>
              <h2 id="payment-order-title">Что дальше</h2>
              <ol className="payment-next-list">
                <li><span>01</span> Оплатить выбранный формат</li>
                <li><span>02</span> Указать данные рождения в кабинете</li>
                <li><span>03</span> Получить портрет</li>
              </ol>
              <button className="link-button" type="button" onClick={onBack}>
                Указать данные сейчас <ArrowRight size={15} aria-hidden="true" />
              </button>
            </>
          )}
          <div className="payment-note">
            <ShieldCheck size={16} aria-hidden="true" />
            <p>
              Мы не собираем и не храним данные банковских карт. Если оплата подключена,
              она проходит на стороне платёжного провайдера.
            </p>
          </div>
        </section>

        <aside className="payment-card" aria-labelledby="payment-plan-title">
          <p className="eyebrow">{plan.note}</p>
          <h2 id="payment-plan-title">{plan.name}</h2>
          <p className="payment-price">{plan.price}</p>
          <ul className="payment-features">
            {plan.features.map((feature) => (
              <li key={feature}><Check size={14} aria-hidden="true" /> {feature}</li>
            ))}
          </ul>

          {paymentUrl ? (
            <a
              className="btn btn-primary btn-block btn-lg"
              href={paymentUrl}
              rel="noopener noreferrer"
            >
              Перейти к оплате <ArrowUpRight size={17} aria-hidden="true" />
            </a>
          ) : (
            <>
              <div className="payment-unavailable">
                <LockKeyhole size={18} aria-hidden="true" />
                <p>
                  <strong>Онлайн-оплата ещё не подключена.</strong> Заказ сохранён в этой
                  сессии — вернитесь в кабинет, чтобы {order.draft ? 'изменить данные' : 'указать данные'} или
                  выбрать другой формат.
                </p>
              </div>
              <button className="btn btn-block payment-return" type="button" onClick={onBack}>
                Вернуться в кабинет
              </button>
            </>
          )}

          {!user && (
            <p className="payment-note">Войдите в аккаунт, чтобы оплатить заказ.</p>
          )}
        </aside>
      </div>
    </main>
  )
}