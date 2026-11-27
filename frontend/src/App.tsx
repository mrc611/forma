import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, FileText, House, LogIn, UserRound } from 'lucide-react'
import { fetchSession, logout } from './api'
import { AuthSheet } from './auth'
import { Kabinet } from './kabinet'
import { Landing } from './landing'
import { ResultView } from './result'
import { goBack, navigate, useRoute } from './router'
import type { PortraitResult, SessionUser } from './types'

const PORTRAIT_KEY = 'forma.portrait.v2'
const SAVED_KEY = 'forma.portrait.saved.v2'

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

export default function App() {
  const route = useRoute()
  const [user, setUser] = useState<SessionUser | null>(null)
  const [sessionChecked, setSessionChecked] = useState(false)
  const [result, setResult] = useState<PortraitResult | null>(() => readStored<PortraitResult>(PORTRAIT_KEY))
  const [savedId, setSavedId] = useState<string | null>(() => readStored<string>(SAVED_KEY))
  const [refreshKey, setRefreshKey] = useState(0)
  const baseRoute = useRef<'home' | 'result' | 'kabinet'>('home')
  const authOpen = route.name === 'vhod'

  useEffect(() => {
    let cancelled = false
    void fetchSession()
      .then((session) => {
        if (!cancelled) setUser(session)
      })
      .catch(() => {
        if (!cancelled) setUser(null)
      })
      .finally(() => {
        if (!cancelled) setSessionChecked(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (route.name === 'vhod') return
    baseRoute.current = route.name === 'result' ? 'result' : route.name === 'kabinet' ? 'kabinet' : 'home'
  }, [route.name])

  useEffect(() => {
    if (route.name === 'result' && !result) navigate('', { replace: true })
    if (route.name !== 'vhod') window.scrollTo({ top: 0, behavior: 'auto' })
  }, [route.name, result])

  const showResult = useCallback((next: PortraitResult) => {
    setResult(next)
    setSavedId(null)
    store(PORTRAIT_KEY, next)
    try {
      sessionStorage.removeItem(SAVED_KEY)
    } catch {
      // Ignore storage failures.
    }
    navigate('result')
  }, [])

  const openSaved = useCallback((next: PortraitResult, id?: string) => {
    setResult(next)
    store(PORTRAIT_KEY, next)
    if (id) {
      setSavedId(id)
      store(SAVED_KEY, id)
    }
    navigate('result')
  }, [])

  const markSaved = useCallback((id: string) => {
    setSavedId(id)
    store(SAVED_KEY, id)
  }, [])

  const handleLogin = useCallback((session: SessionUser) => {
    setUser(session)
    setRefreshKey((key) => key + 1)
    const target = baseRoute.current === 'home' ? 'kabinet' : baseRoute.current
    navigate(target, { replace: true })
  }, [])

  const signOut = useCallback(async () => {
    try {
      await logout()
    } finally {
      setUser(null)
      setSavedId(null)
      try {
        sessionStorage.removeItem(SAVED_KEY)
      } catch {
        // Ignore storage failures.
      }
      navigate('', { replace: true })
    }
  }, [])

  const startNew = useCallback(() => {
    navigate('')
    window.setTimeout(() => {
      document.getElementById('create')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 120)
  }, [])

  const openLogin = useCallback(() => navigate('vhod'), [])
  const closeLogin = useCallback(() => goBack(baseRoute.current === 'home' ? '' : baseRoute.current), [])

  const goSection = useCallback(
    (id: string) => {
      const scroll = () =>
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      if (route.name !== 'home' && route.name !== 'vhod') {
        navigate('')
        window.setTimeout(scroll, 140)
        return
      }
      scroll()
    },
    [route.name],
  )

  let page
  if (authOpen) {
    if (baseRoute.current === 'result' && result) {
      page = (
        <ResultView
          result={result}
          user={user}
          savedId={savedId}
          onSaved={markSaved}
          onBack={() => navigate('')}
          onNeedLogin={openLogin}
          onCabinet={() => navigate('kabinet')}
        />
      )
    } else if (baseRoute.current === 'kabinet' && user) {
      page = (
        <Kabinet
          user={user}
          refreshKey={refreshKey}
          onOpen={(next) => openSaved(next)}
          onNew={startNew}
          onLogout={signOut}
          onDeleted={() => {
            setUser(null)
            navigate('', { replace: true })
          }}
        />
      )
    } else {
      page = <Landing onResult={showResult} />
    }
  } else if (route.name === 'result' && result) {
    page = (
      <ResultView
        result={result}
        user={user}
        savedId={savedId}
        onSaved={markSaved}
        onBack={() => navigate('')}
        onNeedLogin={openLogin}
        onCabinet={() => navigate('kabinet')}
      />
    )
  } else if (route.name === 'kabinet') {
    page = user ? (
      <Kabinet
        user={user}
        refreshKey={refreshKey}
        onOpen={(next) => openSaved(next)}
        onNew={startNew}
        onLogout={signOut}
        onDeleted={() => {
          setUser(null)
          navigate('', { replace: true })
        }}
      />
    ) : (
      <main className="kabinet kabinet-guest">
        <p className="eyebrow">
          <span className="eyebrow-dot" aria-hidden="true" />
          Личный кабинет
        </p>
        <h1>Войдите, чтобы открыть портреты</h1>
        <p className="kabinet-lede">
          Портреты хранятся в аккаунте: их можно открыть с любого устройства и скачать в PDF.
        </p>
        {sessionChecked ? (
          <button className="btn btn-primary btn-lg" type="button" onClick={openLogin}>
            <LogIn size={18} /> Войти
          </button>
        ) : (
          <p className="kabinet-state">Проверяем сессию…</p>
        )}
        <p className="kabinet-foot-muted">
          <FileText size={14} aria-hidden="true" /> Без аккаунта портрет доступен только до закрытия
          вкладки.
        </p>
      </main>
    )
  } else {
    page = <Landing onResult={showResult} />
  }

  return (
    <div className="app-shell">
      {route.name !== 'result' ? (
      <header className="topbar">
        <button className="brand" type="button" onClick={() => navigate('')} aria-label="Forma — на главную">
          <span className="brand-mark" aria-hidden="true">
            f
          </span>
          <span className="brand-name">forma</span>
        </button>
        <nav className="topnav" aria-label="Основная навигация">
          <button type="button" onClick={() => goSection('inside')}>Что внутри</button>
          <button type="button" onClick={() => goSection('method')}>Метод</button>
          {result && <button type="button" onClick={() => navigate('result')}>Мой портрет</button>}
        </nav>
        <div className="topbar-actions">
          <button
            className={`account-button ${user ? 'is-authed' : ''}`}
            type="button"
            onClick={() => (user ? navigate('kabinet') : openLogin())}
            aria-label={user ? `Кабинет ${user.email}` : 'Войти'}
          >
            <span className="account-icon">
              <UserRound size={16} aria-hidden="true" />
            </span>
            <span className="account-label">{user ? 'Кабинет' : 'Войти'}</span>
          </button>
          <button className="topbar-cta" type="button" onClick={startNew}>
            Собрать портрет
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </header>
      ) : null}

      {page}

      {route.name !== 'result' ? (
        <footer className="footer">
          <div className="footer-top">
            <div className="footer-brand">
              <span className="brand-mark" aria-hidden="true">
                f
              </span>
              <p>Портрет, в котором три системы говорят об одном человеке.</p>
            </div>
            <nav className="footer-nav" aria-label="Ссылки в подвале">
              <div>
                <span>Продукт</span>
                <button type="button" onClick={startNew}>Собрать портрет</button>
                <button type="button" onClick={() => goSection('inside')}>Что внутри</button>
                <button type="button" onClick={() => goSection('method')}>Метод</button>
              </div>
              <div>
                <span>Аккаунт</span>
                <button type="button" onClick={() => (user ? navigate('kabinet') : openLogin())}>
                  {user ? 'Кабинет' : 'Войти'}
                </button>
                <button type="button" onClick={() => navigate('')}>Наверх</button>
              </div>
            </nav>
          </div>
          <div className="footer-bottom">
            <span>© 2026 Forma</span>
            <span>Нумерология · Натальная карта · Human Design</span>
          </div>
        </footer>
      ) : null}

      {route.name !== 'result' ? (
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
            onClick={() => (result ? navigate('result') : startNew())}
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
        error={route.error}
        onClose={closeLogin}
        onLogin={handleLogin}
        onLogout={signOut}
        onAccount={() => navigate('kabinet')}
      />
    </div>
  )
}
