import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Check, Info, LoaderCircle, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import {
  fetchStaffMe,
  fetchStaffOverview,
  redeemStaffInvite,
  staffAddUnlimited,
  staffCreateInvite,
  staffGrantFreeUnlimited,
  staffRemoveUnlimited,
  staffSendInvite,
} from './api'
import { isValidEmail } from './validation'
import type { SessionUser, StaffOverview } from './types'

const STAFF_INVITE_KEY = 'forma.staff.invite'

let fallbackInviteCode = ''

function readInviteCode(): string {
  const fromUrl = new URLSearchParams(window.location.search).get('invite')
  if (fromUrl) return fromUrl
  try {
    return sessionStorage.getItem(STAFF_INVITE_KEY) ?? fallbackInviteCode
  } catch {
    return fallbackInviteCode
  }
}

function saveInviteCode(code: string): boolean {
  fallbackInviteCode = code
  try {
    sessionStorage.setItem(STAFF_INVITE_KEY, code)
    return true
  } catch {
    return false
  }
}

function clearInviteCode(): void {
  fallbackInviteCode = ''
  try {
    sessionStorage.removeItem(STAFF_INVITE_KEY)
  } catch {
    // Storage may be unavailable.
  }
  const url = new URL(window.location.href)
  if (url.searchParams.has('invite')) {
    url.searchParams.delete('invite')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback
}

function formatDate(value: string): string {
  const normalized = /^\d{4}-\d{2}-\d{2}/.test(value) ? value : value.slice(0, 10)
  const parts = normalized.split('-').map(Number)
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return value
  return new Date(parts[0], parts[1] - 1, parts[2], 12).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

export function Staff({
  user,
  onUserChange,
  onLogin,
  onBack,
}: {
  user: SessionUser | null
  onUserChange?: (user: SessionUser) => void
  onLogin: () => void
  onBack: () => void
}) {
  const [me, setMe] = useState<{ user: SessionUser; is_staff: boolean } | null>(null)
  const [overview, setOverview] = useState<StaffOverview | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [inviteTarget, setInviteTarget] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [roleTarget, setRoleTarget] = useState('')
  const [lastInvite, setLastInvite] = useState('')
  const [freeUnlocked, setFreeUnlocked] = useState(false)
  const autoRedeemed = useRef(false)

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('invite')
    if (!code) return
    if (saveInviteCode(code)) window.history.replaceState(null, '', '/staff')
  }, [])

  const refresh = useCallback(async () => {
    if (!user) {
      setMe(null)
      setOverview(null)
      return
    }
    const current = await fetchStaffMe()
    setMe(current)
    setOverview(current.is_staff ? await fetchStaffOverview() : null)
  }, [user?.id])

  useEffect(() => {
    void refresh().catch((cause: unknown) => {
      setError(errorMessage(cause, 'Не удалось открыть админку.'))
    })
  }, [refresh])

  useEffect(() => {
    if (!user || me?.is_staff || autoRedeemed.current) return
    const code = readInviteCode()
    if (!code) return
    autoRedeemed.current = true
    setBusy('redeem')
    void redeemStaffInvite(code)
      .then((updated) => {
        onUserChange?.(updated)
        setFreeUnlocked(true)
        setNotice('Free Unlimited подключён.')
        clearInviteCode()
        return refresh()
      })
      .catch((cause: unknown) => {
        setError(errorMessage(cause, 'Не удалось применить приглашение.'))
        clearInviteCode()
      })
      .finally(() => setBusy(null))
  }, [user, me?.is_staff, onUserChange, refresh])

  useEffect(() => {
    if (!user || !me || me.is_staff || busy === 'redeem') return
    if (freeUnlocked || user.role === 'free_unlimited') return
    onBack()
  }, [busy, freeUnlocked, me, onBack, user])

  const run = async (
    key: string,
    task: () => Promise<{ message: string; tone?: 'success' | 'error' } | void>,
    success: string,
  ) => {
    setBusy(key)
    setError('')
    setNotice('')
    try {
      const outcome = await task()
      await refresh()
      if (outcome?.tone === 'error') setError(outcome.message)
      else setNotice(outcome?.message ?? success)
    } catch (cause) {
      setError(errorMessage(cause, 'Действие не выполнено.'))
    } finally {
      setBusy(null)
    }
  }

  const login = () => {
    const code = readInviteCode()
    if (code) saveInviteCode(code)
    onLogin()
  }

  if (!user) {
    return (
      <main className="kabinet staff">
        <div className="staff-guest">
          <p className="eyebrow">Служебная зона</p>
          <h1>Админка Forma</h1>
          <p>Войдите в аккаунт, чтобы продолжить.</p>
          <button className="btn btn-primary" type="button" onClick={login}>
            Войти <ArrowUpRight size={16} aria-hidden="true" />
          </button>
          <button className="link-button" type="button" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" /> На главную
          </button>
        </div>
      </main>
    )
  }

  if (!me?.is_staff) {
    if (freeUnlocked || user.role === 'free_unlimited') {
      return (
        <main className="kabinet staff">
          <div className="staff-guest">
            <p className="eyebrow">Доступ активирован</p>
            <h1>Free Unlimited подключён</h1>
            <p>
              Полный портрет и несколько сохранённых портретов доступны в кабинете.
            </p>
            {notice && (
              <p className="inline-alert is-success" role="status"><ShieldCheck size={16} aria-hidden="true" /> {notice}</p>
            )}
            <button className="btn btn-primary" type="button" onClick={onBack}>
              В кабинет <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </div>
        </main>
      )
    }
    return (
      <main className="kabinet staff">
        <div className="staff-guest">
          <p className="eyebrow">Кабинет</p>
          <h1>Возвращаем в кабинет</h1>
          {error && (
            <p className="inline-alert" role="alert"><Info size={16} aria-hidden="true" /> {error}</p>
          )}
          <button className="link-button" type="button" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" /> В кабинет
          </button>
        </div>
      </main>
    )
  }

  const unlimited = overview?.unlimited ?? []
  const freeUnlimited = overview?.free_unlimited ?? []
  const invites = overview?.invites ?? []

  return (
    <main className="kabinet staff">
      <header className="staff-head">
        <div>
          <p className="eyebrow">Суперпользователь · 611.su/staff</p>
          <h1>Управление доступом</h1>
          <p>Безлимит, Free Unlimited и приглашения. Изменения применяются к живым сессиям сразу.</p>
        </div>
        <button className="btn btn-quiet" type="button" onClick={onBack}>
          В кабинет <ArrowUpRight size={16} aria-hidden="true" />
        </button>
      </header>

      {error && (
        <p className="inline-alert" role="alert"><Info size={16} aria-hidden="true" /> {error}</p>
      )}
      {notice && (
        <p className="inline-alert is-success" role="status"><ShieldCheck size={16} aria-hidden="true" /> {notice}</p>
      )}

      <div className="staff-grid">
        <section className="staff-card" aria-labelledby="staff-unlimited-title">
          <div className="staff-card-head">
            <ShieldCheck size={18} aria-hidden="true" />
            <h2 id="staff-unlimited-title">Безлимитный доступ</h2>
          </div>
          <p className="staff-card-lede">
            Email или телефон. Пользователь получает полный портрет и может хранить несколько
            портретов; остальные аккаунты — только один.
          </p>
          <form
            className="staff-form"
            onSubmit={(event) => {
              event.preventDefault()
              const value = identifier.trim()
              if (!value) return
              void run(
                'add-unlimited',
                async () => {
                  await staffAddUnlimited(value)
                  setIdentifier('')
                },
                `Безлимит выдан: ${value}`,
              )
            }}
          >
            <label className="field-group" htmlFor="staff-identifier">
              <span className="field-label">Email или телефон</span>
              <span className="input-wrap">
                <input
                  id="staff-identifier"
                  value={identifier}
                  maxLength={254}
                  autoComplete="off"
                  placeholder="+7 (999) 123-45-67 или name@example.com"
                  onChange={(event) => setIdentifier(event.target.value)}
                />
              </span>
            </label>
            <button className="btn btn-primary" type="submit" disabled={busy !== null || !identifier.trim()}>
              {busy === 'add-unlimited' ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
              Выдать
            </button>
          </form>
          <ul className="staff-list">
            {unlimited.map((item) => (
              <li key={item}>
                <span>{item}</span>
                <button
                  className="icon-button"
                  type="button"
                  disabled={busy !== null}
                  aria-label={`Убрать безлимит: ${item}`}
                  onClick={() =>
                    void run(
                      `remove-${item}`,
                      async () => {
                        await staffRemoveUnlimited(item)
                      },
                      `Безлимит убран: ${item}`,
                    )
                  }
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="staff-card" aria-labelledby="staff-invite-title">
          <div className="staff-card-head">
            <UserRound size={18} aria-hidden="true" />
            <h2 id="staff-invite-title">Приглашение Free Unlimited</h2>
          </div>
          <p className="staff-card-lede">
            Полный доступ к портрету без админки. Код одноразовый и действует 7 дней;
            в хранилище лежит только хэш, саму ссылку нужно передать получателю.
          </p>
          <div className="staff-form">
            <label className="field-group" htmlFor="staff-invite-target">
              <span className="field-label">Кому выдать Free Unlimited</span>
              <span className="input-wrap">
                <input
                  id="staff-invite-target"
                  value={inviteTarget}
                  maxLength={254}
                  autoComplete="off"
                  placeholder="new@example.com или +7 (999) 123-45-67"
                  onChange={(event) => setInviteTarget(event.target.value)}
                />
              </span>
            </label>
            <button
              className="btn btn-quiet"
              type="button"
              disabled={busy !== null || !inviteTarget.trim()}
              onClick={() =>
                void run(
                  'create-invite',
                  async () => {
                    const result = await staffCreateInvite(inviteTarget.trim())
                    setLastInvite(result.url)
                  },
                  'Ссылка создана.',
                )
              }
            >
              Создать ссылку
            </button>
          </div>
          <div className="staff-form staff-form-split">
            <label className="field-group" htmlFor="staff-invite-email">
              <span className="field-label">Отправить на email</span>
              <span className="input-wrap">
                <input
                  id="staff-invite-email"
                  type="email"
                  value={inviteEmail}
                  maxLength={254}
                  autoComplete="off"
                  placeholder="name@example.com"
                  onChange={(event) => setInviteEmail(event.target.value)}
                />
              </span>
            </label>
            <button
              className="btn btn-quiet"
              type="button"
              disabled={busy !== null || !isValidEmail(inviteEmail)}
              onClick={() =>
                void run(
                  'send-invite',
                  async () => {
                    const result = await staffSendInvite(inviteEmail.trim())
                    setLastInvite(result.url)
                    return {
                      message: result.sent
                        ? 'Письмо с приглашением отправлено.'
                        : `Письмо не отправлено. ${result.detail} Ссылка создана.`,
                      tone: result.sent ? 'success' : 'error',
                    }
                  },
                  'Приглашение подготовлено.',
                )
              }
            >
              Отправить
            </button>
          </div>
          {lastInvite && (
            <p className="staff-invite-link">
              <a href={lastInvite} rel="noopener noreferrer">{lastInvite}</a>
            </p>
          )}
          {invites.length > 0 && (
            <ul className="staff-list staff-list-wide">
              {invites.map((item) => (
                <li key={item.id}>
                  <span>
                    {item.target}
                    <small>
                      Free Unlimited · {item.used_by ? 'использовано' : `до ${formatDate(item.expires_at)}`}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="staff-card" aria-labelledby="staff-role-title">
          <div className="staff-card-head">
            <UserRound size={18} aria-hidden="true" />
            <h2 id="staff-role-title">Free Unlimited по контакту</h2>
          </div>
          <p className="staff-card-lede">
            Назначить Free Unlimited существующему аккаунту по телефону или email — без
            приглашения. Доступ к админке не выдаётся.
          </p>
          <form
            className="staff-form"
            onSubmit={(event) => {
              event.preventDefault()
              const value = roleTarget.trim()
              if (!value) return
              void run(
                'grant-role',
                async () => {
                  await staffGrantFreeUnlimited(value)
                  setRoleTarget('')
                },
                'Free Unlimited назначен.',
              )
            }}
          >
            <label className="field-group" htmlFor="staff-role-target">
              <span className="field-label">Телефон или email</span>
              <span className="input-wrap">
                <input
                  id="staff-role-target"
                  value={roleTarget}
                  maxLength={254}
                  autoComplete="off"
                  placeholder="+7 (999) 123-45-67"
                  onChange={(event) => setRoleTarget(event.target.value)}
                />
              </span>
            </label>
            <button className="btn btn-quiet" type="submit" disabled={busy !== null || !roleTarget.trim()}>
              Назначить
            </button>
          </form>
          <ul className="staff-list">
            {freeUnlimited.map((item) => (
              <li key={item.id}>
                <span>{item.phone ?? item.email}</span>
              </li>
            ))}
          </ul>
          <p className="staff-footnote">Пользователей в базе: {overview?.users.length ?? 0}</p>
        </section>
      </div>
    </main>
  )
}
