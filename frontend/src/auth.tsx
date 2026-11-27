import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowRight, Check, Info, LoaderCircle, LockKeyhole, X } from 'lucide-react'
import { ApiError, fetchProviders, login, oauthStartUrl } from './api'
import type { Providers, SessionUser } from './types'

type AuthSheetProps = {
  open: boolean
  user: SessionUser | null
  error: string | null
  onClose: () => void
  onLogin: (user: SessionUser) => void
  onLogout: () => Promise<void>
  onAccount: () => void
}

const PROVIDER_LABEL: Record<'yandex' | 'vk' | 'telegram', string> = {
  yandex: 'Яндекс',
  vk: 'VK',
  telegram: 'Telegram',
}

const PROVIDER_HINT: Record<'yandex' | 'vk' | 'telegram', string> = {
  yandex: 'Почта и имя из Яндекса',
  vk: 'Почта из профиля VK',
  telegram: 'Подтверждение через Telegram',
}

export function AuthSheet({ open, user, error, onClose, onLogin, onLogout, onAccount }: AuthSheetProps) {
  const [providers, setProviders] = useState<Providers | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'providers' | 'email'>('providers')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [drag, setDrag] = useState(0)
  const sheetRef = useRef<HTMLDivElement>(null)
  const dragStart = useRef<number | null>(null)
  const telegramRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    void fetchProviders()
      .then((value) => {
        if (!cancelled) setProviders(value)
      })
      .catch(() => {
        if (!cancelled) setProviders(null)
      })
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => {
    if (!open || !providers?.telegram || !providers.telegram_bot || !telegramRef.current) return
    const container = telegramRef.current
    container.innerHTML = ''
    const script = document.createElement('script')
    script.src = 'https://telegram.org/js/telegram-widget.js?22'
    script.async = true
    script.setAttribute('data-telegram-login', providers.telegram_bot)
    script.setAttribute('data-size', 'large')
    script.setAttribute('data-radius', '14')
    script.setAttribute('data-userpic', 'false')
    script.setAttribute('data-request-access', 'write')
    script.setAttribute('data-auth-url', `${window.location.origin}/api/auth/telegram`)
    container.appendChild(script)
    return () => {
      container.innerHTML = ''
    }
  }, [open, providers])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.body.classList.add('sheet-open')
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      document.body.classList.remove('sheet-open')
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  useEffect(() => {
    if (open) {
      setMessage('')
      setDrag(0)
    }
  }, [open])

  if (!open) return null

  const handleEmailLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const session = await login(email.trim(), password)
      onLogin(session)
    } catch (cause) {
      setMessage(cause instanceof ApiError ? cause.detail : 'Не удалось войти. Попробуйте ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  const onHandleDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragStart.current = event.clientY
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onHandleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStart.current === null) return
    setDrag(Math.max(0, event.clientY - dragStart.current))
  }

  const onHandleUp = () => {
    if (dragStart.current !== null && drag > 96) onClose()
    dragStart.current = null
    setDrag(0)
  }

  const providerRows = (['yandex', 'vk'] as const).map((provider) => {
    const enabled = providers?.[provider] ?? false
    return (
      <a
        key={provider}
        className={`provider-row ${enabled ? '' : 'is-disabled'}`}
        href={enabled ? oauthStartUrl(provider) : undefined}
        aria-disabled={!enabled}
        onClick={(event) => {
          if (!enabled) event.preventDefault()
        }}
      >
        <span className={`provider-badge is-${provider}`} aria-hidden="true">
          {provider === 'yandex' ? 'Я' : 'VK'}
        </span>
        <span className="provider-copy">
          <strong>{PROVIDER_LABEL[provider]}</strong>
          <small>{enabled ? PROVIDER_HINT[provider] : 'Не настроен на этом сервере'}</small>
        </span>
        <ArrowRight size={17} aria-hidden="true" />
      </a>
    )
  })

  return (
    <div className="sheet-layer" role="presentation" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        ref={sheetRef}
        style={{ transform: drag ? `translateY(${drag}px)` : undefined }}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className="sheet-drag"
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={onHandleUp}
          aria-hidden="true"
        >
          <i />
        </div>
        <button className="sheet-close" type="button" onClick={onClose} aria-label="Закрыть">
          <X size={20} aria-hidden="true" />
        </button>

        {user ? (
          <div className="sheet-body">
            <p className="eyebrow">Аккаунт</p>
            <h2 id="auth-title" className="sheet-title">
              {user.email}
            </h2>
            <p className="sheet-lead">
              Портреты хранятся в вашем кабинете в зашифрованном виде. Сессия держится 30 дней,
              выход доступен в любой момент.
            </p>
            <button className="btn btn-primary btn-block" type="button" onClick={onAccount}>
              Открыть кабинет
              <ArrowRight size={17} aria-hidden="true" />
            </button>
            <button
              className="btn btn-quiet btn-block"
              type="button"
              onClick={() => {
                void onLogout()
              }}
            >
              Выйти из аккаунта
            </button>
          </div>
        ) : (
          <div className="sheet-body">
            <p className="eyebrow">Вход</p>
            <h2 id="auth-title" className="sheet-title">
              Сохранить портрет
            </h2>
            <p className="sheet-lead">
              Войдите, чтобы портрет оставался под рукой, открывался на любом устройстве и
              скачивался в PDF.
            </p>

            {error === 'provider' && (
              <p className="inline-alert" role="alert">
                Провайдер не завершил вход. Попробуйте ещё раз или войдите по почте.
              </p>
            )}
            {error === 'storage' && (
              <p className="inline-alert" role="alert">
                Хранилище аккаунтов временно недоступно. Попробуйте позже.
              </p>
            )}

            <div className="provider-list">
              {providerRows}
              <div className={`provider-row provider-telegram ${providers?.telegram ? '' : 'is-disabled'}`}>
                <span className="provider-badge is-telegram" aria-hidden="true">
                  ✈
                </span>
                <span className="provider-copy">
                  <strong>Telegram</strong>
                  <small>
                    {providers?.telegram ? 'Подтвердите вход в окне Telegram' : 'Не настроен на этом сервере'}
                  </small>
                </span>
                <span className="provider-widget" ref={telegramRef} />
              </div>
            </div>

            <div className="sheet-divider">
              <span>или</span>
            </div>

            {mode === 'providers' ? (
              <button className="btn btn-outline btn-block" type="button" onClick={() => setMode('email')}>
                Войти по почте
              </button>
            ) : (
              <form className="sheet-form" onSubmit={handleEmailLogin}>
                <label className="field-group">
                  <span className="field-label">Почта</span>
                  <span className="input-wrap">
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="email"
                      inputMode="email"
                      placeholder="you@example.com"
                      required
                    />
                  </span>
                </label>
                <label className="field-group">
                  <span className="field-label">Пароль</span>
                  <span className="input-wrap">
                    <input
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      placeholder="Не короче 8 символов"
                      minLength={8}
                      required
                    />
                  </span>
                </label>
                <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
                  {busy ? <LoaderCircle className="spin" size={17} /> : <LockKeyhole size={17} />}
                  Войти
                </button>
              </form>
            )}

            {message && (
              <p className="inline-alert" role="alert">
                <Info size={16} aria-hidden="true" /> {message}
              </p>
            )}

            <p className="sheet-foot">
              <Check size={14} aria-hidden="true" />
              Мы не публикуем данные рождения и не передаём их третьим лицам.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
