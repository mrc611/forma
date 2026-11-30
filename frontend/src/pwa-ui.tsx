import { useEffect, useState } from 'react'
import { RefreshCw, Share, Smartphone, X } from 'lucide-react'
import {
  applyUpdate,
  INSTALL_EVENT,
  installState,
  promptInstall,
  UPDATE_EVENT,
  type InstallState,
} from './pwa'

const DISMISS_KEY = 'forma.pwa.install.dismissed'
const DISMISS_DAYS = 30

function dismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_KEY)
    if (!raw) return false
    const at = Number(raw)
    return Number.isFinite(at) && Date.now() - at < DISMISS_DAYS * 86_400_000
  } catch {
    return false
  }
}

function rememberDismiss(): void {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()))
  } catch {
    /* Storage may be unavailable. */
  }
}

/**
 * A single unobtrusive strip: install hint for the home screen and, when a
 * postponed update exists, an explicit refresh button. Rendered in normal flow
 * so it never covers content or the bottom navigation.
 */
export function PwaBanner() {
  const [state, setState] = useState<InstallState>(() => installState())
  const [dismissed, setDismissed] = useState(() => dismissedRecently())
  const [updateReady, setUpdateReady] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const sync = () => setState(installState())
    const onUpdate = () => setUpdateReady(true)
    window.addEventListener(INSTALL_EVENT, sync)
    window.addEventListener('appinstalled', sync)
    window.addEventListener(UPDATE_EVENT, onUpdate)
    sync()
    return () => {
      window.removeEventListener(INSTALL_EVENT, sync)
      window.removeEventListener('appinstalled', sync)
      window.removeEventListener(UPDATE_EVENT, onUpdate)
    }
  }, [])

  const hide = () => {
    rememberDismiss()
    setDismissed(true)
  }

  if (updateReady) {
    return (
      <div className="pwa-strip is-update" role="status">
        <span className="pwa-strip-icon" aria-hidden="true">
          <RefreshCw size={16} />
        </span>
        <p className="pwa-strip-copy">
          <strong>Forma обновилась</strong>
          <span>Перезагрузите, чтобы открыть новую версию.</span>
        </p>
        <button type="button" className="pwa-strip-action" onClick={applyUpdate}>
          Обновить
        </button>
      </div>
    )
  }

  if (dismissed || state === 'installed' || state === 'none') return null

  const install = async () => {
    setBusy(true)
    const accepted = await promptInstall()
    setBusy(false)
    if (accepted) {
      setState('installed')
      rememberDismiss()
    }
  }

  return (
    <div className="pwa-strip" role="region" aria-label="Установка приложения">
      <span className="pwa-strip-icon" aria-hidden="true">
        {state === 'ios' ? <Share size={16} /> : <Smartphone size={16} />}
      </span>
      <p className="pwa-strip-copy">
        <strong>Forma как приложение</strong>
        <span>
          {state === 'ios'
            ? 'Поделиться → «На экран Домой»: полноэкранный режим, работа без сети и уведомления.'
            : 'Полноэкранный режим, быстрый запуск и работа без сети.'}
        </span>
      </p>
      {state === 'available' && (
        <button type="button" className="pwa-strip-action" onClick={() => void install()} disabled={busy}>
          {busy ? 'Устанавливаем…' : 'Установить'}
        </button>
      )}
      <button type="button" className="pwa-strip-close" onClick={hide} aria-label="Скрыть предложение">
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  )
}
