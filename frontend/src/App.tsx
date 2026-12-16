import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, Compass, FileText, House, LogIn, LogOut, Sparkles, UserRound } from 'lucide-react'
import { activateEmail, ApiError, exchangeOAuthCode, fetchExamplePortrait, fetchSession, logout, resendActivation, setPassword, verifyEmailLogin } from './api'
import { AuthSheet } from './auth'
import { FooterTitle } from './footer-title'
import { FooterSpider } from './footer-spider'
import { Kabinet } from './kabinet'
import { Landing } from './landing'
import { MarsDoor } from './mars-door'
import { MarsGame } from './mars-game'
import { LANDING_ORIGIN, crossHostEnabled, isAppHost, isLandingHost, redirectToApp, redirectToLanding } from './hosts'
import { useSmoothScroll } from './smooth-scroll'
import { Payment } from './payment'
import { PortraitView } from './portrait-screen'
import { isStandalone } from './pwa'
import { PwaBanner } from './pwa-ui'
import { Staff } from './staff'
import { PrivacyPage, TermsPage } from './legal'
import { TarotTool } from './tarot-tool'
import {
  clearPendingOrder,
  clearSelectedPlan,
  readPendingOrder,
  readSelectedPlan,
  storePlanIntent,
  storeSelectedPlan,
  type PendingOrder,
} from './order-storage'
import { goBack, navigate, useRoute } from './router'
import type { PortraitDraft, PortraitPlan, PortraitResult, SessionUser } from './types'

const PORTRAIT_KEY = 'forma.portrait.v2'
const SAVED_KEY = 'forma.portrait.saved.v2'
const DRAFT_KEY = 'forma.request.v2'
const LEGACY_DRAFT_KEY = 'forma.request.v1'

type BaseRoute =
  | 'home'
  | 'portraits'
  | 'kabinet'
  | 'tarot'
  | 'mars'
  | 'payment'
  | 'staff'
  | 'example'
  | 'privacy'
  | 'terms'
type AuthIntent = 'login' | 'register'

type OAuthCallback =
  | { provider: 'yandex' | 'vk'; code: string; state: string; deviceId: string }
  | { error: true }
  | null

function readOAuthCallback(): OAuthCallback {
  const params = new URLSearchParams(window.location.search)
  const code = params.get('code') ?? ''
  const state = params.get('state') ?? ''
  if (!code || !state || state.split('.').length !== 3) {
    return params.has('error') ? { error: true } : null
  }
  const deviceId = params.get('device_id') ?? ''
  return { provider: deviceId ? 'vk' : 'yandex', code, state, deviceId }
}

function readActivationToken(): string | null {
  return new URLSearchParams(window.location.search).get('activate')
}

function readEmailLoginToken(): string | null {
  return new URLSearchParams(window.location.search).get('email_login')
}

function registrationActivationUrl(session: SessionUser): string {
  const url = (session as { activation_url?: unknown }).activation_url
  return typeof url === 'string' && url ? url : ''
}

function clearOAuthQuery(): void {
  const url = new URL(window.location.href)
  for (const key of ['code', 'state', 'device_id', 'error', 'error_description', 'activate', 'email_login']) {
    url.searchParams.delete(key)
  }
  window.history.replaceState(null, '', url.pathname + url.search + url.hash)
}

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

function readStored<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function store(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage may be unavailable; the portrait still lives in memory.
  }
}

function readDraft(): PortraitDraft | null {
  try {
    // Old drafts could be prefilled from a previous portrait; drop them once.
    localStorage.removeItem(LEGACY_DRAFT_KEY)
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<PortraitDraft> & { approximate?: boolean }
    if (
      typeof value?.name !== 'string' ||
      !value.name.trim()
    ) {
      return null
    }
    const birthDate = typeof value.birthDate === 'string' ? value.birthDate : ''
    const place = value.place
    const validPlace =
      place &&
      typeof place.label === 'string' &&
      typeof place.lat === 'number' &&
      Number.isFinite(place.lat) &&
      typeof place.lon === 'number' &&
      Number.isFinite(place.lon) &&
      typeof place.tz_id === 'string' &&
      typeof place.place_id === 'string'
        ? place
        : null
    const timeAccuracy =
      value.timeAccuracy === 'exact' ||
      value.timeAccuracy === 'approximate' ||
      value.timeAccuracy === 'unknown'
        ? value.timeAccuracy
        : value.approximate === true
          ? 'approximate'
          : 'exact'
    return {
      name: value.name,
      nameShort: typeof value.nameShort === 'string' ? value.nameShort : '',
      nameLatin: typeof value.nameLatin === 'string' ? value.nameLatin : '',
      namePrimary:
        value.namePrimary === 'short' || value.namePrimary === 'latin'
          ? value.namePrimary
          : 'full',
      birthDate: birthDate,
      birthTime: typeof value.birthTime === 'string' ? value.birthTime : '',
      place: validPlace,
      timeAccuracy,
      consent: value.consent === true,
    }
  } catch {
    return null
  }
}

function clearDraftStorage() {
  try {
    localStorage.removeItem(DRAFT_KEY)
    localStorage.removeItem(LEGACY_DRAFT_KEY)
  } catch {
    // Ignore storage failures.
  }
}

export default function App() {
  useSmoothScroll()
  const route = useRoute()
  const appHost = isAppHost()
  const landingHost = isLandingHost()
  // Установленное PWA закреплено за доменом установки: там кабинет
  // показывается на месте, а не уводит в другое приложение.
  const installed = isStandalone()
  const crossHost = crossHostEnabled() && !installed
  const appShell = appHost || (installed && landingHost)
  const cameFromLanding = useRef(document.referrer.startsWith(LANDING_ORIGIN)).current
  const [user, setUser] = useState<SessionUser | null>(null)
  const [sessionChecked, setSessionChecked] = useState(false)
  const [sessionKnown, setSessionKnown] = useState(false)
  const [result, setResult] = useState<PortraitResult | null>(() => readStored<PortraitResult>(PORTRAIT_KEY))
  const [example, setExample] = useState<{ result: PortraitResult | null; error: string | null }>({
    result: null,
    error: null,
  })
  const [savedId, setSavedId] = useState<string | null>(() => readStored<string>(SAVED_KEY))
  const [draft, setDraft] = useState<PortraitDraft | null>(() => readDraft())
  const [pendingOrder, setPendingOrder] = useState<PendingOrder | null>(() => readPendingOrder())
  const [refreshKey, setRefreshKey] = useState(0)
  const [authIntent, setAuthIntent] = useState<AuthIntent>('login')
  const [cabinetSection, setCabinetSection] = useState<
    'today' | 'picture' | 'board' | 'portrait' | 'explore'
  >('today')
  const [accountOpen, setAccountOpen] = useState(false)
  const [activeSection, setActiveSection] = useState('')
  const accountWrapRef = useRef<HTMLDivElement>(null)
  const accountButtonRef = useRef<HTMLButtonElement>(null)
  const accountMenuRef = useRef<HTMLDivElement>(null)
  const oauthCallback = useRef<OAuthCallback>(readOAuthCallback()).current
  const activationToken = useRef<string | null>(readActivationToken()).current
  const activationRef = useRef<{ token: string; promise: Promise<SessionUser> } | null>(null)
  const emailLoginToken = useRef<string | null>(readEmailLoginToken()).current
  const emailLoginRef = useRef<{ token: string; promise: Promise<SessionUser> } | null>(null)
  const [oauthPending, setOAuthPending] = useState(Boolean(oauthCallback))
  const [activationNotice, setActivationNotice] = useState('')
  const [activationTone, setActivationTone] = useState<'success' | 'error'>('success')
  const [activationBusy, setActivationBusy] = useState(false)
  const [mustChangePassword, setMustChangePassword] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [newPasswordBusy, setNewPasswordBusy] = useState(false)
  const [newPasswordError, setNewPasswordError] = useState<string | null>(null)
  const authPending = oauthPending || Boolean(activationToken) || Boolean(emailLoginToken)
  const baseRoute = useRef<BaseRoute>('home')
  const authOpen = route.name === 'vhod'
  const viewRoute = authOpen ? baseRoute.current : route.name
  const inCabinet = viewRoute === 'kabinet'

  useEffect(() => {
    setAccountOpen(false)
  }, [route.name])

  useEffect(() => {
    if (viewRoute !== 'home') {
      setActiveSection('')
      return
    }
    const update = () => {
      const headerHeight = document.querySelector('.topbar')?.getBoundingClientRect().height ?? 66
      const marker = window.scrollY + headerHeight + 120
      let current = ''
      for (const id of ['inside', 'create', 'plans', 'method']) {
        const element = document.getElementById(id)
        if (!element) continue
        if (element.getBoundingClientRect().top + window.scrollY <= marker) {
          current = id === 'create' ? '' : id
        }
      }
      setActiveSection(current)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [viewRoute])

  useEffect(() => {
    if (!accountOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!accountWrapRef.current?.contains(event.target as Node)) setAccountOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setAccountOpen(false)
        accountButtonRef.current?.focus()
        return
      }
      if (!accountMenuRef.current?.contains(document.activeElement)) return
      const items = Array.from(
        accountMenuRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      )
      if (!items.length) return
      const index = items.indexOf(document.activeElement as HTMLElement)
      let next: number | null = null
      if (event.key === 'ArrowDown') next = (index + 1) % items.length
      if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
      if (event.key === 'Home') next = 0
      if (event.key === 'End') next = items.length - 1
      if (next === null) return
      event.preventDefault()
      items[next].focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    accountMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [accountOpen])

  useEffect(() => {
    if (authPending) return
    let cancelled = false
    void fetchSession()
      .then((session) => {
        if (cancelled || session === undefined) return
        setUser(session)
        setSessionKnown(true)
        if (session?.must_change_password) {
          setMustChangePassword(true)
        }
      })
      .finally(() => {
        if (!cancelled) setSessionChecked(true)
      })
    return () => {
      cancelled = true
    }
  }, [authPending])

  // Лендинг живёт только для гостя: авторизованного человека сразу
  // отправляем в кабинет, а кабинет без сессии — обратно на лендинг.
  useEffect(() => {
    if (!crossHost || !sessionChecked || authPending) return
    if (appHost && !user) {
      // Если человека только что вернуло с лендинга, а сессии нет, cookie
      // не расшарена: остаёмся в кабинете со входом вместо петли переходов.
      if (!cameFromLanding) redirectToLanding()
      return
    }
    if (landingHost && user) {
      const plan = readSelectedPlan()
      redirectToApp(plan && plan !== 'free' ? `/?plan=${plan}` : '/')
    }
  }, [appHost, authPending, cameFromLanding, crossHost, landingHost, sessionChecked, user])

  useEffect(() => {
    if (!activationToken) return
    if (!activationRef.current || activationRef.current.token !== activationToken) {
      activationRef.current = {
        token: activationToken,
        promise: activateEmail(activationToken),
      }
    }
    let cancelled = false
    void activationRef.current.promise
      .then((session) => {
        if (cancelled) return
        setUser(session)
        setSessionKnown(true)
        setActivationNotice('Email подтверждён.')
        navigate('kabinet', { replace: true })
      })
      .catch(() => {
        if (cancelled) return
        setUser(null)
        navigate('vhod?error=activation', { replace: true })
      })
      .finally(() => {
        if (!cancelled) setSessionChecked(true)
      })
    return () => {
      cancelled = true
    }
  }, [activationToken])

  useEffect(() => {
    if (!emailLoginToken) return
    if (!emailLoginRef.current || emailLoginRef.current.token !== emailLoginToken) {
      emailLoginRef.current = {
        token: emailLoginToken,
        promise: verifyEmailLogin(emailLoginToken),
      }
    }
    let cancelled = false
    void emailLoginRef.current.promise
      .then((session) => {
        if (cancelled) return
        setUser(session)
        setSessionKnown(true)
        setActivationNotice('Вы вошли по ссылке из письма.')
        setActivationTone('success')
        navigate('kabinet', { replace: true })
      })
      .catch(() => {
        if (cancelled) return
        setUser(null)
        setActivationTone('error')
        navigate('vhod?error=email_login', { replace: true })
      })
      .finally(() => {
        if (!cancelled) setSessionChecked(true)
      })
    return () => {
      cancelled = true
    }
  }, [emailLoginToken])

  useEffect(() => {
    if (!oauthCallback) return
    clearOAuthQuery()
    if ('error' in oauthCallback) {
      setOAuthPending(false)
      setSessionChecked(true)
      navigate('vhod?error=provider', { replace: true })
      return
    }
    let cancelled = false
    void exchangeOAuthCode(
      oauthCallback.provider,
      oauthCallback.code,
      oauthCallback.state,
      oauthCallback.deviceId,
    )
      .then((session) => {
        if (cancelled) return
        setUser(session)
        setRefreshKey((key) => key + 1)
        setOAuthPending(false)
        setSessionChecked(true)
        setSessionKnown(true)
        const plan = readSelectedPlan()
        if (plan && plan !== 'free' && session.entitlement !== 'extended') {
          const order = storePlanIntent(plan)
          setPendingOrder(order)
          navigate('payment', { replace: true })
          return
        }
        if (plan === 'free') {
          clearPendingOrder()
          setPendingOrder(null)
        }
        let target: BaseRoute = baseRoute.current === 'home' ? 'kabinet' : baseRoute.current
        if (target === 'portraits') target = 'kabinet'
        if (target === 'payment' && !readPendingOrder()) target = 'kabinet'
        navigate(target, { replace: true })
      })
      .catch((cause: unknown) => {
        if (cancelled) return
        setUser(null)
        setOAuthPending(false)
        setSessionChecked(true)
        const conflict = cause instanceof ApiError && cause.status === 409
        navigate(conflict ? 'vhod?error=conflict' : 'vhod?error=provider', { replace: true })
      })
    return () => {
      cancelled = true
    }
  }, [oauthCallback])

  useEffect(() => {
    if (route.name === 'vhod') return
    baseRoute.current = route.name
  }, [route.name])

  useEffect(() => {
    if (route.name !== 'example') return
    let cancelled = false
    fetchExamplePortrait()
      .then((next) => {
        if (!cancelled) setExample({ result: next, error: null })
      })
      .catch((cause: unknown) => {
        if (cancelled) return
        setExample({
          result: null,
          error: cause instanceof Error ? cause.message : 'Не удалось открыть пример портрета.',
        })
      })
    return () => {
      cancelled = true
    }
  }, [route.name])

  useEffect(() => {
    if (!sessionChecked) return
    if (route.name === 'portraits' && !result) {
      navigate(user ? 'kabinet' : '', { replace: true })
      return
    }
    if (route.name === 'payment' && !pendingOrder) {
      navigate('kabinet', { replace: true })
      return
    }
    if (route.name !== 'vhod') window.scrollTo({ top: 0, behavior: 'auto' })
  }, [route.name, result, user, pendingOrder, sessionChecked])

  useEffect(() => {
    if (route.name !== 'payment' || !sessionChecked || user || !pendingOrder) return
    setAuthIntent('login')
    navigate('vhod')
  }, [route.name, sessionChecked, user, pendingOrder])

  const openSaved = useCallback((next: PortraitResult, id?: string) => {
    setResult(next)
    store(PORTRAIT_KEY, next)
    if (id) {
      setSavedId(id)
      store(SAVED_KEY, id)
    }
    navigate('portraits')
  }, [])

  const markCreated = useCallback((next: PortraitResult, id?: string) => {
    setResult(next)
    store(PORTRAIT_KEY, next)
    if (id) {
      setSavedId(id)
      store(SAVED_KEY, id)
    }
  }, [])

  const markSaved = useCallback((id: string) => {
    setSavedId(id)
    store(SAVED_KEY, id)
  }, [])

  const clearDraft = useCallback(() => {
    setDraft(null)
    clearDraftStorage()
  }, [])

  const clearPortraitSession = useCallback(() => {
    setResult(null)
    setSavedId(null)
    try {
      sessionStorage.removeItem(PORTRAIT_KEY)
      sessionStorage.removeItem(SAVED_KEY)
    } catch {
      // Ignore storage failures.
    }
  }, [])

  useEffect(() => {
    if (!sessionChecked || !sessionKnown || user || (!result && !savedId)) return
    clearPortraitSession()
  }, [clearPortraitSession, result, savedId, sessionChecked, sessionKnown, user])

  const showActivationFallback = useCallback((session: SessionUser) => {
    const manualUrl = registrationActivationUrl(session)
    if (manualUrl) {
      setActivationTone('error')
      setActivationNotice(`Письмо не отправлено. Ссылка для подтверждения: ${manualUrl}`)
    }
  }, [])

  const handleLogin = useCallback(
    (session: SessionUser) => {
      setUser(session)
      setSessionKnown(true)
      setRefreshKey((key) => key + 1)
      showActivationFallback(session)
      if (session.must_change_password) {
        setMustChangePassword(true)
        setNewPassword('')
        setNewPasswordError(null)
      }
      const plan = readSelectedPlan()
      // С лендинга человек уходит в кабинет сразу после входа: тариф
      // передаём адресом, сессия уже общая для 611.su и app.611.su.
      if (crossHost && landingHost) {
        redirectToApp(plan && plan !== 'free' ? `/?plan=${plan}` : '/')
        return
      }
      if (plan && plan !== 'free' && session.entitlement !== 'extended') {
        const order = storePlanIntent(plan)
        setPendingOrder(order)
        navigate('payment')
        return
      }
      if (plan === 'free') {
        clearPendingOrder()
        setPendingOrder(null)
      }
      let target: BaseRoute = baseRoute.current === 'home' ? 'kabinet' : baseRoute.current
      if (target === 'portraits' && !result) target = 'kabinet'
      if (target === 'payment' && !pendingOrder) target = 'kabinet'
      navigate(target, { replace: true })
    },
    [crossHost, landingHost, pendingOrder, result, showActivationFallback],
  )

  const signOut = useCallback(async () => {
    try {
      await logout()
    } finally {
      setAccountOpen(false)
      setUser(null)
      setPendingOrder(null)
      clearPortraitSession()
      clearDraft()
      clearPendingOrder()
      clearSelectedPlan()
      setActivationNotice('')
      setMustChangePassword(false)
      setNewPassword('')
      setNewPasswordError(null)
      navigate('', { replace: true })
    }
  }, [clearDraft, clearPortraitSession])

  const resendActivationEmail = useCallback(async () => {
    setActivationBusy(true)
    try {
      const result = await resendActivation()
      setActivationTone(result.sent ? 'success' : 'error')
      setActivationNotice(
        result.sent
          ? 'Письмо отправлено. Проверьте почту.'
          : result.activation_url
            ? `Письмо не отправлено. Ссылка для подтверждения: ${result.activation_url}`
            : result.detail || 'Не удалось отправить письмо.',
      )
    } catch {
      setActivationTone('error')
      setActivationNotice('Не удалось отправить письмо. Попробуйте позже.')
    } finally {
      setActivationBusy(false)
    }
  }, [])

  const openLogin = useCallback((plan?: PortraitPlan) => {
    if (plan) storeSelectedPlan(plan)
    else clearSelectedPlan()
    setAuthIntent('login')
    navigate('vhod')
  }, [])

  const openRegister = useCallback(() => {
    setAuthIntent('register')
    navigate('vhod')
  }, [])

  /** Заказ нового разбора — раздел кабинета, а не тарифы на лендинге. */
  const goOrder = useCallback(() => {
    setCabinetSection('portrait')
    navigate('kabinet')
    window.setTimeout(() => {
      document.getElementById('order-progress')?.scrollIntoView({
        behavior: scrollBehavior(),
        block: 'start',
      })
    }, 180)
  }, [])

  const startNew = useCallback(() => {
    if (!user) {
      openRegister()
      return
    }
    if (appShell) {
      goOrder()
      return
    }
    navigate('kabinet')
    window.setTimeout(() => {
      document.getElementById('order-progress')?.scrollIntoView({
        behavior: scrollBehavior(),
        block: 'start',
      })
    }, 180)
  }, [appShell, goOrder, openRegister, user])

  const startWithPlan = useCallback((session: SessionUser, plan: PortraitPlan) => {
    const privileged = session.entitlement === 'extended'
    const effectivePlan: PortraitPlan = privileged ? 'extended' : plan
    setUser(session)
    setSessionKnown(true)
    setRefreshKey((key) => key + 1)
    showActivationFallback(session)
    storeSelectedPlan(effectivePlan)
    if (effectivePlan === 'free' || privileged) {
      clearPendingOrder()
      setPendingOrder(null)
      navigate('kabinet')
      window.setTimeout(() => {
        document.getElementById('order-progress')?.scrollIntoView({
          behavior: scrollBehavior(),
          block: 'start',
        })
      }, 180)
      return
    }
    const order = storePlanIntent(effectivePlan)
    setPendingOrder(order)
    navigate('payment')
  }, [showActivationFallback])

  const handleCheckout = useCallback(() => {
    const order = readPendingOrder()
    setPendingOrder(order)
    if (order) navigate('payment')
  }, [])

  const handlePaymentBack = useCallback(() => {
    const order = readPendingOrder()
    if (order?.draft) setDraft(order.draft)
    if (order) {
      storeSelectedPlan(order.plan)
      clearPendingOrder()
      setPendingOrder(null)
    }
    setCabinetSection('portrait')
    navigate('kabinet')
  }, [])

  const closeLogin = useCallback(
    () => goBack(baseRoute.current === 'home' ? '' : baseRoute.current),
    [],
  )

  const goSection = useCallback(
    (id: string) => {
      const scroll = () =>
        document.getElementById(id)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
      if (route.name !== 'home' && route.name !== 'vhod') {
        navigate('')
        window.setTimeout(scroll, 140)
        return
      }
      scroll()
    },
    [route.name],
  )

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: scrollBehavior() })
  }, [])

  const goCabinet = useCallback(() => {
    setAccountOpen(false)
    setCabinetSection('today')
    navigate('kabinet')
  }, [])

  const goExplore = useCallback(() => {
    setAccountOpen(false)
    setCabinetSection('explore')
    if (!user) {
      baseRoute.current = 'kabinet'
      openLogin()
      return
    }
    navigate('kabinet')
  }, [openLogin, user])

  const goTarot = useCallback(() => {
    setAccountOpen(false)
    setCabinetSection('explore')
    baseRoute.current = 'tarot'
    if (!user) {
      openLogin()
      return
    }
    navigate('tarot')
  }, [openLogin, user])

  const closeTarot = useCallback(() => {
    setCabinetSection('explore')
    navigate('kabinet')
  }, [])

  const openPlans = useCallback(() => {
    if (appShell) {
      goOrder()
      return
    }
    navigate('')
    window.setTimeout(() => {
      document.getElementById('plans')?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
    }, 140)
  }, [appShell, goOrder, navigate])

  const kabinetPage = user ? (
    <Kabinet
      refreshKey={refreshKey}
      user={user}
      initialSection={cabinetSection}
      draft={draft}
      onDraftClear={clearDraft}
      onCreated={markCreated}
      onOpen={openSaved}
      onCheckout={handleCheckout}
      onUserChange={setUser}
      onOpenTarot={goTarot}
      onDeleted={() => {
        setUser(null)
        setPendingOrder(null)
        clearPortraitSession()
        clearDraft()
        clearPendingOrder()
        clearSelectedPlan()
        navigate('', { replace: true })
      }}
    />
  ) : (
    <main className="kabinet kabinet-guest">
      <p className="eyebrow">Личный кабинет</p>
      <h1>Сначала аккаунт</h1>
      <p className="kabinet-lede">
        Даже бесплатный расчёт доступен только после регистрации. Аккаунт сохранит
        данные рождения и готовый портрет, его можно открыть с любого устройства.
      </p>
      {sessionChecked ? (
        <div className="guest-actions">
          <button className="btn btn-primary btn-lg" type="button" onClick={openRegister}>
            Создать аккаунт <ArrowRight size={18} aria-hidden="true" />
          </button>
          <button className="link-button" type="button" onClick={() => openLogin()}>
            <LogIn size={15} aria-hidden="true" /> Уже есть аккаунт
          </button>
        </div>
      ) : (
        <p className="kabinet-state">Проверяем сессию…</p>
      )}
      <p className="kabinet-foot-muted">
        <FileText size={14} aria-hidden="true" /> Форма заказа откроется в кабинете после входа.
      </p>
    </main>
  )

  let page
  if (viewRoute === 'mars') {
    page = (
      <MarsGame
        onExit={() => {
          navigate('')
          window.scrollTo({ top: 0, behavior: 'auto' })
        }}
      />
    )
  } else if (viewRoute === 'example') {
    page = example.result ? (
      <PortraitView
        result={example.result}
        user={null}
        savedId={null}
        onSaved={() => {}}
        onBack={() => navigate('')}
        onCabinet={() => navigate('')}
        onNeedLogin={openLogin}
        onUpgrade={() => navigate('')}
        onExplore={() => navigate('')}
      />
    ) : (
      <main className="result portrait-screen">
        <p className="kabinet-state">{example.error ?? 'Открываем пример портрета…'}</p>
      </main>
    )
  } else if (viewRoute === 'portraits' && result) {
    page = (
      <PortraitView
        result={result}
        user={user}
        savedId={savedId}
        onSaved={markSaved}
        onBack={() => navigate(user ? 'kabinet' : '')}
        onCabinet={goCabinet}
        onNeedLogin={openLogin}
        onUpgrade={openPlans}
        onExplore={goExplore}
      />
    )
  } else if (viewRoute === 'staff') {
    page = (
      <Staff
        user={user}
        onUserChange={setUser}
        onLogin={openLogin}
        onBack={goCabinet}
      />
    )
  } else if (viewRoute === 'tarot') {
    page = user ? (
      <TarotTool user={user} onClose={closeTarot} onUpgrade={openPlans} />
    ) : (
      <main className="tarot-gate">
        <p className="eyebrow">Таро</p>
        <h1>Отдельный инструмент для вопроса и карт</h1>
        <p>
          {sessionChecked
            ? 'Войдите, чтобы перемешать колоду, собрать расклад и сохранить разбор в дневник этого браузера.'
            : 'Проверяем сессию…'}
        </p>
        {sessionChecked && (
          <div className="tarot-gate-actions">
            <button className="btn btn-primary" type="button" onClick={() => openLogin()}>
              Войти
            </button>
            <button className="btn btn-outline" type="button" onClick={() => navigate('')}>
              На главную
            </button>
          </div>
        )}
      </main>
    )
  } else if (viewRoute === 'privacy') {
    page = <PrivacyPage />
  } else if (viewRoute === 'terms') {
    page = <TermsPage />
  } else if (viewRoute === 'kabinet') {
    page = kabinetPage
  } else if (viewRoute === 'payment') {
    page = pendingOrder ? (
      <Payment
        order={pendingOrder}
        user={user}
        onBack={handlePaymentBack}
      />
    ) : appShell ? (
      kabinetPage
    ) : (
      <Landing
        user={user}
        onStart={startNew}
        onStarted={startWithPlan}
        onLogin={openLogin}
      />
    )
  } else if (appShell) {
    // Кабинет не показывает лендинг: любой путь без своего экрана — рабочий.
    page = kabinetPage
  } else {
    page = (
      <Landing
        user={user}
        onStart={startNew}
        onStarted={startWithPlan}
        onLogin={openLogin}
      />
    )
  }

  const immersive = viewRoute === 'tarot' || viewRoute === 'mars'
  const focused =
    immersive || viewRoute === 'portraits' || viewRoute === 'payment' || viewRoute === 'example'
  const navActive = viewRoute === 'home' ? activeSection : cabinetSection
  const accountName = user ? (result?.subject?.name || user.email.split('@')[0]) : ''

  const accountControl = user ? (
    <div className="account-wrap" ref={accountWrapRef}>
      <button
        ref={accountButtonRef}
        className="account-button is-authed"
        type="button"
        onClick={() => setAccountOpen((open) => !open)}
        aria-label={`Меню аккаунта: ${accountName}`}
        aria-haspopup="menu"
        aria-expanded={accountOpen}
        aria-controls="account-menu"
      >
        <span className="account-icon"><UserRound size={16} aria-hidden="true" /></span>
        <span className="account-label">{accountName}</span>
        <ChevronDown className={'account-chevron' + (accountOpen ? ' is-open' : '')} size={14} aria-hidden="true" />
      </button>
      {accountOpen && (
        <div
          className="account-menu"
          id="account-menu"
          role="menu"
          aria-label="Меню аккаунта"
          ref={accountMenuRef}
        >
          <div className="account-menu-head">
            <strong>{accountName}</strong>
            <span>{user.email}</span>
          </div>
          <button className="account-menu-item" role="menuitem" type="button" onClick={goCabinet}>
            <UserRound size={16} aria-hidden="true" />
            Кабинет
          </button>
          {result && (
            <button
              className="account-menu-item"
              role="menuitem"
              type="button"
              onClick={() => {
                setAccountOpen(false)
                navigate('portraits')
              }}
            >
              <FileText size={16} aria-hidden="true" />
              Мой портрет
            </button>
          )}
          <button className="account-menu-item" role="menuitem" type="button" onClick={goExplore}>
            <Compass size={16} aria-hidden="true" />
            Исследовать
          </button>
          <button className="account-menu-item" role="menuitem" type="button" onClick={goTarot}>
            <Sparkles size={16} aria-hidden="true" />
            Таро
          </button>
          <div className="account-menu-divider" role="separator" />
          <button
            className="account-menu-item is-danger"
            role="menuitem"
            type="button"
            onClick={() => void signOut()}
          >
            <LogOut size={16} aria-hidden="true" />
            Выйти
          </button>
        </div>
      )}
    </div>
  ) : (
    <button className="account-button" type="button" onClick={() => openLogin()} aria-label="Войти">
      <span className="account-icon"><UserRound size={16} aria-hidden="true" /></span>
      <span className="account-label">Войти</span>
    </button>
  )

  return (
    <div className={'app-shell' + (immersive ? ' is-immersive' : '')}>
      <a className="skip-link" href="#main-content">Перейти к содержимому</a>
      {!immersive && (
        <header className={'topbar' + (focused ? ' is-compact' : '')}>
          <button
            className="brand"
            type="button"
            onClick={() => (appShell ? goCabinet() : navigate(''))}
            aria-label={appShell ? 'Forma — в кабинет' : 'Forma — на главную'}
          >
            <img className="brand-mark" src="/logo.png" alt="" aria-hidden="true" />
            <span className="brand-name">Forma</span>
          </button>
          {!focused && !appShell && !inCabinet && (
            <nav className="topnav" aria-label="Основная навигация">
              <button
                type="button"
                className={navActive === 'inside' ? 'is-active' : ''}
                aria-current={navActive === 'inside' ? 'location' : undefined}
                onClick={() => goSection('inside')}
              >
                Что внутри
              </button>
              <button
                type="button"
                className={navActive === 'plans' ? 'is-active' : ''}
                aria-current={navActive === 'plans' ? 'location' : undefined}
                onClick={() => goSection('plans')}
              >
                Форматы
              </button>
              <button
                type="button"
                className={navActive === 'method' ? 'is-active' : ''}
                aria-current={navActive === 'method' ? 'location' : undefined}
                onClick={() => goSection('method')}
              >
                Метод
              </button>
              <button
                type="button"
                className={navActive === 'explore' ? 'is-active' : ''}
                aria-current={navActive === 'explore' ? 'location' : undefined}
                onClick={goExplore}
              >
                Исследовать
              </button>
            </nav>
          )}
          <div className="topbar-actions">
            {accountControl}
            {!focused && !appShell && !inCabinet && (
              <button className="topbar-cta" type="button" onClick={startNew}>
                <span className="topbar-cta-full">Собрать портрет</span>
                <span className="topbar-cta-short">Собрать</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>
      )}

      {!focused && activationNotice && (
        <p
          className={`inline-alert activation-notice${activationTone === 'success' ? ' is-success' : ''}`}
          role={activationTone === 'success' ? 'status' : 'alert'}
        >
          {activationNotice}
        </p>
      )}

      {!focused && <PwaBanner />}

      {!focused && user && user.email_verified === false && (
        <div className="activation-banner" role="status">
          <span>Подтвердите email, чтобы завершить активацию аккаунта.</span>
          <button
            className="btn btn-quiet"
            type="button"
            disabled={activationBusy}
            onClick={() => void resendActivationEmail()}
          >
            {activationBusy ? 'Отправляем…' : 'Отправить письмо ещё раз'}
          </button>
        </div>
      )}

      <div id="main-content" tabIndex={-1}>
        {page}
      </div>

      {!focused && !appShell && !inCabinet ? (
        <footer className="footer">
          <FooterSpider />
          <div className="footer-inner">
            <div className="footer-top">
              <p className="footer-eyebrow">
                Пространство для понимания себя и осознанного развития.
              </p>
              <FooterTitle />
              <div className="footer-actions">
                <button className="btn btn-primary" type="button" onClick={startNew}>
                  Собрать портрет
                </button>
                <button className="btn btn-outline" type="button" onClick={goExplore}>
                  Исследовать себя
                </button>
              </div>
            </div>

            <div className="footer-bottom">
              <div className="footer-brand">
                <img className="brand-mark" src="/logo.png" alt="" aria-hidden="true" />
                <div>
                  <strong>Forma</strong>
                  <p>Портрет, в котором три системы говорят об одном человеке.</p>
                </div>
              </div>
              <nav className="footer-nav" aria-label="Ссылки в подвале">
                <div>
                  <span>Продукт</span>
                  <button type="button" onClick={startNew}>Собрать портрет</button>
                  <button type="button" onClick={() => goSection('inside')}>Что внутри</button>
                  <button type="button" onClick={() => goSection('plans')}>Форматы</button>
                  <button type="button" onClick={() => goSection('method')}>Метод</button>
                </div>
                <div>
                  <span>Разделы</span>
                  <button type="button" onClick={() => goSection('inside')}>Подходы</button>
                  <button type="button" onClick={() => goSection('connections')}>Connections</button>
                  <button type="button" onClick={goExplore}>Исследовать себя</button>
                </div>
                <div>
                  <span>Аккаунт</span>
                  <button type="button" onClick={() => (user ? navigate('kabinet') : openLogin())}>
                    {user ? 'Кабинет' : 'Войти'}
                  </button>
                </div>
              </nav>
            </div>

            <div className="footer-end">
              <span className="footer-legal">
                <span>© 2026 Forma</span>
                {viewRoute === 'home' && <MarsDoor onEnter={() => navigate('mars')} />}
              </span>
              <span>Числовой профиль · Карта рождения · Индивидуальная механика</span>
              <button type="button" onClick={scrollToTop}>Наверх</button>
            </div>
          </div>
        </footer>
      ) : null}

      {!focused && !appShell && !inCabinet && viewRoute !== 'home' ? (
        <nav className="tabbar" aria-label="Разделы">
          <button
            type="button"
            className={route.name === 'home' ? 'is-active' : ''}
            onClick={() => navigate('')}
            aria-current={route.name === 'home' ? 'page' : undefined}
          >
            <House size={21} aria-hidden="true" />
            <span>Главная</span>
          </button>
          <button
            type="button"
            onClick={() => (result ? navigate('portraits') : startNew())}
            aria-label={result ? 'Открыть портрет' : 'Собрать портрет'}
          >
            <FileText size={21} aria-hidden="true" />
            <span>Портрет</span>
          </button>
          <button
            type="button"
            className={route.name === 'kabinet' ? 'is-active' : ''}
            onClick={() => (user ? navigate('kabinet') : openLogin())}
            aria-current={route.name === 'kabinet' ? 'page' : undefined}
          >
            <UserRound size={21} aria-hidden="true" />
            <span>Кабинет</span>
          </button>
        </nav>
      ) : null}

      <AuthSheet
        open={authOpen}
        user={user}
        initialIntent={authIntent}
        error={route.error}
        onClose={closeLogin}
        onLogin={handleLogin}
        onLogout={signOut}
        onAccount={goCabinet}
        draftSaved={false}
      />

      {mustChangePassword && user && (
        <div className="sheet-scrim is-open" role="dialog" aria-modal="true" aria-label="Смена пароля">
          <div className="sheet" style={{ maxWidth: 480, margin: '10vh auto' }}>
            <div className="sheet-body">
              <p className="eyebrow">Безопасность</p>
              <h2 className="sheet-title">Смените пароль</h2>
              <p className="sheet-lead">
                Вы вошли с временным паролем. Задайте новый пароль, чтобы продолжить.
              </p>
              <form
                className="sheet-form"
                onSubmit={async (event) => {
                  event.preventDefault()
                  if (newPasswordBusy) return
                  if (newPassword.trim().length < 8) {
                    setNewPasswordError('Пароль должен быть не короче 8 символов.')
                    return
                  }
                  setNewPasswordBusy(true)
                  setNewPasswordError(null)
                  try {
                    const updated = await setPassword(newPassword)
                    setUser(updated)
                    setMustChangePassword(false)
                    setNewPassword('')
                  } catch (cause) {
                    setNewPasswordError(
                      cause instanceof ApiError ? cause.detail : 'Не удалось сменить пароль.',
                    )
                  } finally {
                    setNewPasswordBusy(false)
                  }
                }}
              >
                <label className="field-group">
                  <span className="field-label">Новый пароль</span>
                  <span className="input-wrap">
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      autoComplete="new-password"
                      placeholder="Не короче 8 символов"
                      minLength={8}
                      required
                    />
                  </span>
                </label>
                {newPasswordError && <p className="inline-alert" role="alert">{newPasswordError}</p>}
                <button className="btn btn-primary btn-block" type="submit" disabled={newPasswordBusy}>
                  {newPasswordBusy ? 'Сохраняю…' : 'Сохранить новый пароль'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}