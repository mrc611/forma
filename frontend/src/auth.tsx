import { useEffect, useRef, useState, type FormEvent } from 'react'
import { IMaskInput } from 'react-imask'
import { ArrowRight, Fingerprint, Info, LoaderCircle, LockKeyhole, Mail, X } from 'lucide-react'
import {
  ApiError,
  fetchProviders,
  login,
  oauthStartUrl,
  passkeyAuthenticationOptions,
  register,
  requestEmailLogin,
  sendSmsCode,
  verifyPasskey,
  verifySmsCode,
} from './api'
import { getPasskey, supportsPasskeys } from './passkeys'
import type { Providers, SessionUser } from './types'
import { isValidEmail } from './validation'

type AuthSheetProps = {
  open: boolean
  user: SessionUser | null
  initialIntent?: AuthIntent
  error: string | null
  onClose: () => void
  onLogin: (user: SessionUser) => void
  onLogout: () => Promise<void>
  onAccount: () => void
  draftSaved?: boolean
}

const PROVIDER_LABEL: Record<'yandex' | 'vk', string> = {
  yandex: 'Яндекс',
  vk: 'VK',
}

function YandexMark() {
  return (
    <svg className="provider-logo is-yandex" viewBox="0 0 64 64" aria-hidden="true">
      <path
        fill="currentColor"
        d="M49.07 0c.524.405.262.88.095 1.333l-6.643 18.095-8.047 22.12a4.21 4.21 0 0 0-.262 1.429v19.81c0 1.2-.024 1.2-1.214 1.2-1.238 0-2.476-.048-3.714.024-.786.024-1.07-.238-1.048-1.024l.024-7.333V42.928c0-.5-.07-1.048-.262-1.524L14.976 7.333c-.095-.262-.238-.476-.357-.714v-.5c.38-.12.762-.3 1.143-.3l4.12-.024s1.357 0 1.81 1.286l9.7 27.31.405.976.333-1.095 1.905-6.976 8.5-26.31c.12-.333.405-.62.62-.93L49.07 0z"
      />
    </svg>
  )
}

function VkMark() {
  return (
    <svg className="provider-logo is-vk" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="m9.489.004.729-.003h3.564l.73.003.914.01.433.007.418.011.403.014.388.016.374.021.36.025.345.03.333.033c1.74.196 2.933.616 3.833 1.516.9.9 1.32 2.092 1.516 3.833l.034.333.029.346.025.36.02.373.025.588.012.41.013.644.009.915.004.98-.001 3.313-.003.73-.01.914-.007.433-.011.418-.014.403-.016.388-.021.374-.025.36-.03.345-.033.333c-.196 1.74-.616 2.933-1.516 3.833-.9.9-2.092 1.32-3.833 1.516l-.333.034-.346.029-.36.025-.373.02-.588.025-.41.012-.644.013-.915.009-.98.004-3.313-.001-.73-.003-.914-.01-.433-.007-.418-.011-.403-.014-.388-.016-.374-.021-.36-.025-.345-.03-.333-.033c-1.74-.196-2.933-.616-3.833-1.516-.9-.9-1.32-2.092-1.516-3.833l-.034-.333-.029-.346-.025-.36-.02-.373-.025-.588-.012-.41-.013-.644-.009-.915-.004-.98.001-3.313.003-.73.01-.914.007-.433.011-.418.014-.403.016-.388.021-.374.025-.36.03-.345.033-.333c.196-1.74.616-2.933 1.516-3.833.9-.9 2.092-1.32 3.833-1.516l.333-.034.346-.029.36-.025.373-.02.588-.025.41-.012.644-.013.915-.009ZM6.79 7.3H4.05c.13 6.24 3.25 9.99 8.72 9.99h.31v-3.57c2.01.2 3.53 1.67 4.14 3.57h2.84c-.78-2.84-2.83-4.41-4.11-5.01 1.28-.74 3.08-2.54 3.51-4.98h-2.58c-.56 1.98-2.22 3.78-3.8 3.95V7.3H10.5v6.92c-1.6-.4-3.62-2.34-3.71-6.92Z"
      />
    </svg>
  )
}

type LoginMode = 'phone' | 'email'
type AuthIntent = 'login' | 'register'

export function AuthSheet({
  open,
  user,
  initialIntent = 'login',
  error,
  onClose,
  onLogin,
  onLogout,
  onAccount,
  draftSaved = false,
}: AuthSheetProps) {
  const [providers, setProviders] = useState<Providers | null>(null)
  const [intent, setIntent] = useState<AuthIntent>(initialIntent)
  const [mode, setMode] = useState<LoginMode>('phone')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [smsStage, setSmsStage] = useState<'phone' | 'code'>('phone')
  const [smsCode, setSmsCode] = useState('')
  const [smsDevCode, setSmsDevCode] = useState<string | null>(null)
  const [smsCountdown, setSmsCountdown] = useState(0)
  const [emailMethod, setEmailMethod] = useState<'password' | 'link'>('password')
  const [emailLinkSent, setEmailLinkSent] = useState(false)
  const [passkeyPrompt, setPasskeyPrompt] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [messageTone, setMessageTone] = useState<'success' | 'error'>('error')
  const [emailError, setEmailError] = useState('')
  const sheetRef = useRef<HTMLDivElement>(null)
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
    script.setAttribute('data-size', 'medium')
    script.setAttribute('data-radius', '10')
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
    const previous = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.body.classList.add('sheet-open')
    const sheet = sheetRef.current
    const focusTimer = window.setTimeout(() => {
      const selector = user ? '.sheet-body .btn-primary' : '#auth-identifier'
      sheet?.querySelector<HTMLElement>(selector)?.focus()
    }, 0)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab' || !sheet) return
      const focusables = Array.from(
        sheet.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.tagName === 'IFRAME' || element.offsetParent !== null)
      if (!focusables.length) {
        event.preventDefault()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || !sheet.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(focusTimer)
      document.body.style.overflow = previousOverflow
      document.body.classList.remove('sheet-open')
      window.removeEventListener('keydown', onKey)
      if (previous?.isConnected) previous.focus()
    }
  }, [onClose, open, user])

  useEffect(() => {
    if (open) {
      setIntent(initialIntent)
      setPassword('')
      setConfirm('')
      setMessage('')
      setSmsStage('phone')
      setSmsCode('')
      setSmsDevCode(null)
      setEmailMethod('password')
      setEmailLinkSent(false)
      setPasskeyPrompt(false)
    }
  }, [initialIntent, open])

  const isPhoneLogin = intent === 'login' && mode === 'phone'

  const requestCode = async () => {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const result = await sendSmsCode(identifier.trim())
      setSmsDevCode(result.dev_code ?? null)
      setSmsStage('code')
      setSmsCode('')
      setSmsCountdown(60)
      setMessageTone('success')
      setMessage(result.dev_code ? `Код (dev): ${result.dev_code}` : 'Код отправлен на номер.')
    } catch (cause) {
      setMessageTone('error')
      setMessage(cause instanceof ApiError ? cause.detail : 'Не удалось отправить код.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (smsStage !== 'code' || smsCountdown <= 0) return
    const timer = window.setInterval(() => {
      setSmsCountdown((current) => (current > 0 ? current - 1 : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [smsStage, smsCountdown])

  useEffect(() => {
    if (isPhoneLogin && smsStage === 'code' && smsCode.length === 4 && !busy) {
      void verifyCode()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smsCode])

  const verifyingRef = useRef(false)
  const verifyCode = async () => {
    if (busy || verifyingRef.current) return
    verifyingRef.current = true
    setBusy(true)
    setMessage('')
    try {
      const session = await verifySmsCode(identifier.trim(), smsCode.trim())
      onLogin(session)
    } catch (cause) {
      setMessageTone('error')
      setMessage(cause instanceof ApiError ? cause.detail : 'Не удалось войти. Попробуйте ещё раз.')
      setSmsCode('')
    } finally {
      verifyingRef.current = false
      setBusy(false)
    }
  }

  const submitAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (isPhoneLogin) {
      if (smsStage === 'phone') {
        await requestCode()
        return
      }
      await verifyCode()
      return
    }
    if (!isValidEmail(identifier)) {
      setEmailError('Введите корректный email, например name@example.com.')
      setMessage('')
      return
    }
    if (intent === 'register' && password !== confirm) {
      setMessageTone('error')
      setMessage('Пароли не совпадают.')
      return
    }
    if (intent === 'login' && mode === 'email' && emailMethod === 'link') {
      setBusy(true)
      setMessage('')
      try {
        const result = await requestEmailLogin(identifier.trim())
        setEmailLinkSent(true)
        if (result.email_detail) {
          setMessageTone('error')
          setMessage(`Письмо не отправлено. ${result.email_detail}`)
        } else {
          setMessageTone('success')
          setMessage('Ссылка отправлена на почту. Откройте её в этом браузере, чтобы войти.')
        }
      } catch (cause) {
        setMessageTone('error')
        setMessage(cause instanceof ApiError ? cause.detail : 'Не удалось отправить ссылку.')
      } finally {
        setBusy(false)
      }
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const session =
        intent === 'register'
          ? await register(identifier.trim(), password)
          : await login(identifier.trim(), password)
      onLogin(session)
    } catch (cause) {
      setMessageTone('error')
      setMessage(
        cause instanceof ApiError
          ? cause.detail
          : intent === 'register'
            ? 'Не удалось создать аккаунт. Попробуйте ещё раз.'
            : 'Не удалось войти. Попробуйте ещё раз.',
      )
    } finally {
      setBusy(false)
    }
  }

  const handlePasskeyLogin = async () => {
    if (busy || !supportsPasskeys()) return
    setBusy(true)
    setMessage('')
    try {
      const options = await passkeyAuthenticationOptions()
      const response = await getPasskey(options)
      const session = await verifyPasskey(response.challenge, response.credential)
      setPasskeyPrompt(false)
      onLogin(session)
    } catch (cause) {
      setMessageTone('error')
      setMessage(
        cause instanceof ApiError
          ? cause.detail
          : cause instanceof Error
            ? cause.message
            : 'Не удалось войти по ключу доступа.',
      )
    } finally {
      setBusy(false)
    }
  }

  const switchMode = (next: LoginMode) => {
    setMode(next)
    setIdentifier('')
    setEmailError('')
    setMessage('')
    setSmsStage('phone')
    setSmsCode('')
    setSmsDevCode(null)
    setEmailMethod('password')
    setEmailLinkSent(false)
    setPasskeyPrompt(false)
  }

  const switchIntent = (next: AuthIntent) => {
    setIntent(next)
    setIdentifier('')
    setEmailError('')
    setPassword('')
    setConfirm('')
    setMessage('')
    setSmsStage('phone')
    setSmsCode('')
    setSmsDevCode(null)
    setEmailMethod('password')
    setEmailLinkSent(false)
    setPasskeyPrompt(false)
  }

  const yandexEnabled = providers?.yandex ?? false
  const vkEnabled = providers?.vk ?? false
  const telegramEnabled = Boolean(providers?.telegram && providers.telegram_bot)
  const hasProviders = yandexEnabled || vkEnabled || telegramEnabled

  if (!open) return null

  return (
    <div className="sheet-layer" role="presentation" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        aria-describedby={user ? undefined : 'auth-lead'}
        ref={sheetRef}
        onClick={(event) => event.stopPropagation()}
      >
        <button className="sheet-close" type="button" onClick={onClose} aria-label="Закрыть">
          <X size={20} aria-hidden="true" />
        </button>

        {user ? (
          <div className="sheet-body">
            <h2 id="auth-title" className="sheet-title">
              Ваш аккаунт
            </h2>
            <p className="sheet-account">{user.email}</p>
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
            <h2 id="auth-title" className="sheet-title">
              {intent === 'login' ? 'Войти в аккаунт' : 'Создать аккаунт'}
            </h2>
            <p className="sheet-lead" id="auth-lead">
              {intent === 'login'
                ? draftSaved
                  ? 'Войдите или создайте аккаунт, чтобы открыть заявку в кабинете.'
                  : 'Портрет останется под рукой, откроется на любом устройстве и скачается в PDF.'
                : 'Аккаунт — первый шаг. После регистрации откроется форма заказа: вы проверите данные и выберете формат.'}
            </p>

            {draftSaved && (
              <p className="sheet-draft-note">
                Данные рождения сохранены в этом браузере и появятся в заявке кабинета.
              </p>
            )}

            {error === 'provider' && (
              <p className="inline-alert" role="alert">
                Вход через сервис не завершился. Попробуйте снова.
              </p>
            )}
            {error === 'conflict' && (
              <p className="inline-alert" role="alert">
                Этот вход уже связан с другим аккаунтом. Войдите в свой аккаунт и подключите сервис в личных данных.
              </p>
            )}
            {error === 'storage' && (
              <p className="inline-alert" role="alert">
                Хранилище аккаунтов временно недоступно. Попробуйте позже.
              </p>
            )}
            {error === 'activation' && (
              <p className="inline-alert" role="alert">
                Ссылка подтверждения недействительна или истекла. Войдите и запросите новое письмо в кабинете.
              </p>
            )}
            {error === 'email_login' && (
              <p className="inline-alert" role="alert">
                Ссылка для входа недействительна или истекла. Запросите новую на этой странице.
              </p>
            )}

            <form className="sheet-form" onSubmit={submitAuth} aria-busy={busy}>
              {intent === 'login' && (
                <fieldset className="auth-method">
                  <legend className="sr-only">Способ входа</legend>
                  <label className={mode === 'phone' ? 'is-active' : ''}>
                    <input
                      type="radio"
                      name="auth-method"
                      value="phone"
                      checked={mode === 'phone'}
                      onChange={() => switchMode('phone')}
                    />
                    Телефон
                  </label>
                  <label className={mode === 'email' ? 'is-active' : ''}>
                    <input
                      type="radio"
                      name="auth-method"
                      value="email"
                      checked={mode === 'email'}
                      onChange={() => switchMode('email')}
                    />
                    Почта
                  </label>
                </fieldset>
              )}
              {intent === 'login' && mode === 'email' && (
                <fieldset className="auth-method auth-method--sub">
                  <legend className="sr-only">Вход по почте</legend>
                  <label className={emailMethod === 'password' ? 'is-active' : ''}>
                    <input
                      type="radio"
                      name="email-method"
                      value="password"
                      checked={emailMethod === 'password'}
                      onChange={() => {
                        setEmailMethod('password')
                        setEmailLinkSent(false)
                        setMessage('')
                      }}
                    />
                    Пароль
                  </label>
                  <label className={emailMethod === 'link' ? 'is-active' : ''}>
                    <input
                      type="radio"
                      name="email-method"
                      value="link"
                      checked={emailMethod === 'link'}
                      onChange={() => {
                        setEmailMethod('link')
                        setEmailLinkSent(false)
                        setMessage('')
                      }}
                    />
                    Ссылка на почту
                  </label>
                </fieldset>
              )}
              {!(isPhoneLogin && smsStage === 'code') && (
              <label className="field-group">
                <span className="field-label">
                  {intent === 'register' || mode === 'email' ? 'Почта' : 'Телефон'}
                </span>
                <span className={`input-wrap ${emailError ? 'has-error' : ''}`}>
                  {intent === 'register' || mode === 'email' ? (
                    <input
                      id="auth-identifier"
                      type="email"
                      value={identifier}
                      onChange={(event) => {
                        setIdentifier(event.target.value)
                        setEmailError('')
                        setEmailLinkSent(false)
                      }}
                      onBlur={() => {
                        if (identifier.trim() && !isValidEmail(identifier)) {
                          setEmailError('Введите корректный email, например name@example.com.')
                        }
                      }}
                      aria-invalid={emailError ? true : undefined}
                      aria-describedby={emailError ? 'auth-email-error' : undefined}
                      autoComplete={intent === 'register' ? 'email' : 'username'}
                      inputMode="email"
                      placeholder="you@example.com"
                      required
                      disabled={isPhoneLogin && smsStage === 'code'}
                    />
                  ) : (
                    <IMaskInput
                      id="auth-identifier"
                      mask="+7 (000) 000-00-00"
                      value={identifier}
                      onAccept={(value: string) => setIdentifier(value)}
                      autoComplete="off"
                      inputMode="tel"
                      placeholder="+7 (999) 123-45-67"
                      required
                      disabled={isPhoneLogin && smsStage === 'code'}
                    />
                  )}
                </span>
                {emailError && (
                  <span className="field-error" id="auth-email-error" role="alert">{emailError}</span>
                )}
              </label>
              )} 

              {isPhoneLogin && smsStage === 'code' && (
                <>
                  {smsDevCode && import.meta.env.DEV && (
                    <span className="field-hint">Dev-код: {smsDevCode}</span>
                  )}
                  <div className="sms-code-group" role="group" aria-label="Код из SMS">
                    {[0, 1, 2, 3].map((index) => (
                      <input
                        key={index}
                        id={`auth-sms-code-${index}`}
                        className="sms-code-input"
                        aria-label={`Цифра ${index + 1} из 4`}
                        type="text"
                        inputMode="numeric"
                        autoComplete={index === 0 ? 'one-time-code' : 'off'}
                        maxLength={1}
                        value={smsCode[index] ?? ''}
                        onChange={(event) => {
                          const digit = event.target.value.replace(/\D/g, '').slice(-1)
                          const next = smsCode.split('')
                          if (digit) {
                            next[index] = digit
                            setSmsCode(next.join('').slice(0, 4))
                            const nxt = document.getElementById(`auth-sms-code-${index + 1}`)
                            nxt?.focus()
                          } else {
                            next[index] = ''
                            setSmsCode(next.join(''))
                          }
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Backspace' && !smsCode[index] && index > 0) {
                            const prev = document.getElementById(`auth-sms-code-${index - 1}`)
                            prev?.focus()
                          }
                          if (event.key === 'Enter' && smsCode.length === 4 && !busy) {
                            event.preventDefault()
                            void verifyCode()
                          }
                        }}
                        onPaste={(event) => {
                          const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4)
                          if (pasted) {
                            event.preventDefault()
                            setSmsCode(pasted)
                            const target = document.getElementById(`auth-sms-code-${Math.min(pasted.length, 3)}`)
                            target?.focus()
                          }
                        }}
                      />
                    ))}
                  </div>
                  <div className="sms-resend">
                    {smsCountdown > 0 ? (
                      <span className="field-hint">Запросить новый код через {smsCountdown} с</span>
                    ) : (
                      <button type="button" className="link-button" onClick={() => void requestCode()}>
                        Отправить код ещё раз
                      </button>
                    )}
                  </div>
                </>
              )}
              {!(intent === 'login' && (mode === 'phone' || (mode === 'email' && emailMethod === 'link'))) && (
                <label className="field-group">
                  <span className="field-label">
                    {intent === 'register' ? 'Придумайте пароль' : 'Пароль'}
                  </span>
                  <span className="input-wrap">
                    <input
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete={intent === 'register' ? 'new-password' : 'current-password'}
                      placeholder={intent === 'register' ? 'Не короче 8 символов' : 'Пароль от аккаунта'}
                      minLength={intent === 'register' ? 8 : undefined}
                      required
                    />
                  </span>
                </label>
              )}
              {intent === 'register' && (
                <label className="field-group">
                  <span className="field-label">Повторите пароль</span>
                  <span className="input-wrap">
                    <input
                      type="password"
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      autoComplete="new-password"
                      placeholder="Ещё раз"
                      minLength={8}
                      required
                    />
                  </span>
                </label>
              )}
              {message && (
                <p
                  className={`inline-alert${messageTone === 'success' ? ' is-success' : ''}`}
                  role={messageTone === 'success' ? 'status' : 'alert'}
                >
                  <Info size={16} aria-hidden="true" /> {message}
                </p>
              )}
              <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
                {busy ? (
                  <LoaderCircle className="spin" size={17} aria-hidden="true" />
                ) : intent === 'login' && mode === 'email' && emailMethod === 'link' ? (
                  <Mail size={17} aria-hidden="true" />
                ) : (
                  <LockKeyhole size={17} aria-hidden="true" />
                )}
                {isPhoneLogin && smsStage === 'phone'
                  ? 'Получить код'
                  : isPhoneLogin && smsStage === 'code'
                    ? 'Войти по коду'
                    : intent === 'login' && mode === 'email' && emailMethod === 'link'
                      ? emailLinkSent
                        ? 'Отправить ссылку ещё раз'
                        : 'Отправить ссылку на почту'
                      : intent === 'login'
                        ? 'Войти'
                        : 'Создать аккаунт'}
              </button>
              <button
                className="auth-switch"
                type="button"
                onClick={() => switchIntent(intent === 'login' ? 'register' : 'login')}
              >
                {intent === 'login' ? 'Нет аккаунта? Создать' : 'Уже есть аккаунт? Войти'}
              </button>
            </form>

            {intent === 'login' && supportsPasskeys() && (
              <div className="passkey-login">
                {passkeyPrompt ? (
                  <div className="passkey-prompt" role="group" aria-label="Вход по ключу доступа">
                    <p>
                      Ключ доступа хранится на этом устройстве. Вход по нему заменит пароль и код из SMS.
                      Продолжить?
                    </p>
                    <div className="passkey-prompt-actions">
                      <button
                        className="btn btn-quiet"
                        type="button"
                        onClick={() => setPasskeyPrompt(false)}
                        disabled={busy}
                      >
                        Отмена
                      </button>
                      <button
                        className="btn btn-quiet"
                        type="button"
                        onClick={() => void handlePasskeyLogin()}
                        disabled={busy}
                      >
                        {busy ? (
                          <LoaderCircle className="spin" size={16} aria-hidden="true" />
                        ) : (
                          <Fingerprint size={16} aria-hidden="true" />
                        )}
                        Продолжить
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    className="passkey-login-button"
                    type="button"
                    onClick={() => setPasskeyPrompt(true)}
                  >
                    <Fingerprint size={17} aria-hidden="true" />
                    Войти по ключу доступа
                  </button>
                )}
              </div>
            )}

            {hasProviders && (
              <>
                <p className="sheet-divider">
                  <span>или</span>
                </p>
                <div className="provider-list" role="group" aria-label="Продолжить через сервисы">
                  {yandexEnabled && (
                    <a
                      className="provider-row"
                      href={oauthStartUrl('yandex')}
                      aria-label="Продолжить через Яндекс"
                    >
                      <span className="provider-logo-slot">
                        <YandexMark />
                      </span>
                      <strong>{PROVIDER_LABEL.yandex}</strong>
                      <ArrowRight size={17} aria-hidden="true" />
                    </a>
                  )}
                  {vkEnabled && (
                    <a
                      className="provider-row"
                      href={oauthStartUrl('vk')}
                      aria-label="Продолжить через VK"
                    >
                      <span className="provider-logo-slot">
                        <VkMark />
                      </span>
                      <strong>{PROVIDER_LABEL.vk}</strong>
                      <ArrowRight size={17} aria-hidden="true" />
                    </a>
                  )}
                  {telegramEnabled && (
                    <div className="provider-row provider-telegram">
                      <span className="provider-badge is-telegram" aria-hidden="true">
                        TG
                      </span>
                      <strong>Telegram</strong>
                      <span className="provider-widget" ref={telegramRef} />
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
