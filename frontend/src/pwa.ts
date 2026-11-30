/**
 * PWA plumbing: install prompt, automatic updates and haptic feedback.
 *
 * Updates: the new service worker activates immediately (skipWaiting +
 * clientsClaim) and the page reloads once, so an installed app picks up a new
 * version without reinstalling. If the user is typing, the reload is postponed
 * and the UI offers an explicit "Обновить" button instead.
 */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export const INSTALL_EVENT = 'forma:install-available'
export const UPDATE_EVENT = 'forma:update-ready'

export type InstallState = 'installed' | 'available' | 'ios' | 'none'
export type HapticStyle = 'light' | 'medium' | 'success' | 'warning'

const HAPTIC_PATTERNS: Record<HapticStyle, number | number[]> = {
  light: 8,
  medium: 14,
  success: [10, 40, 14],
  warning: [18, 50, 18],
}

let installEvent: InstallPromptEvent | null = null
let registered = false
let updatePending = false

export function haptic(style: HapticStyle = 'light'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  try {
    navigator.vibrate(HAPTIC_PATTERNS[style])
  } catch {
    /* Vibration is best-effort and unsupported in some browsers. */
  }
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return iosStandalone || window.matchMedia('(display-mode: standalone)').matches
}

function isTouchDevice(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
}

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const touchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  return /iPad|iPhone|iPod/.test(ua) || touchMac
}

export function installState(): InstallState {
  if (typeof window === 'undefined') return 'none'
  if (isStandalone()) return 'installed'
  // The hint is for phones and tablets; on desktop the browser menu already
  // offers installation and a strip above the landing hero would only add noise.
  if (!isTouchDevice() && !isIos()) return 'none'
  if (installEvent) return 'available'
  if (isIos()) return 'ios'
  return 'none'
}

export async function promptInstall(): Promise<boolean> {
  if (!installEvent) return false
  const event = installEvent
  installEvent = null
  try {
    await event.prompt()
    const choice = await event.userChoice
    window.dispatchEvent(new Event(INSTALL_EVENT))
    return choice.outcome === 'accepted'
  } catch {
    window.dispatchEvent(new Event(INSTALL_EVENT))
    return false
  }
}

export function applyUpdate(): void {
  void (async () => {
    try {
      const registration = await navigator.serviceWorker?.getRegistration()
      registration?.waiting?.postMessage({ type: 'SKIP_WAITING' })
    } catch {
      /* Reloading below is enough for an already-activated worker. */
    }
    window.location.reload()
  })()
}

function isTyping(): boolean {
  const element = document.activeElement as HTMLElement | null
  if (!element) return false
  if (element.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)
}

export function registerPwa(): void {
  if (registered || typeof window === 'undefined') return
  registered = true

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    installEvent = event as InstallPromptEvent
    window.dispatchEvent(new Event(INSTALL_EVENT))
  })
  window.addEventListener('appinstalled', () => {
    installEvent = null
    window.dispatchEvent(new Event(INSTALL_EVENT))
  })

  if (!('serviceWorker' in navigator)) return
  // In dev the Vite server rewrites modules on every change; caching would
  // serve stale code, so the worker is registered only in a built app.
  if (!import.meta.env.PROD) return

  let hadController = Boolean(navigator.serviceWorker.controller)
  let reloading = false

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true
      return
    }
    if (reloading) return
    if (isTyping()) {
      updatePending = true
      window.dispatchEvent(new Event(UPDATE_EVENT))
      return
    }
    reloading = true
    window.location.reload()
  })

  // A postponed update must not stay unnoticed: apply it once the app is in the
  // background, where reloading costs the user nothing.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && updatePending && !isTyping()) {
      reloading = true
      window.location.reload()
    }
  })

  void (async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      })
      let lastCheck = 0
      const check = () => {
        if (document.visibilityState !== 'visible') return
        if (Date.now() - lastCheck < 15 * 60_000) return
        lastCheck = Date.now()
        void registration.update().catch(() => {})
      }
      document.addEventListener('visibilitychange', check)
      window.addEventListener('online', check)
      window.addEventListener('focus', check)
      if (registration.waiting) {
        updatePending = true
        window.dispatchEvent(new Event(UPDATE_EVENT))
      }
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            updatePending = true
            window.dispatchEvent(new Event(UPDATE_EVENT))
          }
        })
      })
    } catch {
      /* No service worker: the app still works online. */
    }
  })()
}
