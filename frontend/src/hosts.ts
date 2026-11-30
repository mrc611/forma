/**
 * Два хоста одного SPA: лендинг на 611.su и кабинет на app.611.su.
 *
 * Лендинг видит только гость: авторизованного человека он сразу отправляет в
 * кабинет. В кабинете лендинга нет — там рабочие экраны, а не маркетинг.
 * Локально (`app.localhost`) режим кабинета можно проверить без DNS, но
 * переходы между доменами включаются только на настоящей паре хостов:
 * dev-cookie живёт на одном хосте и при прыжке потерялась бы.
 */

const APP_HOST = 'app.611.su'
const LANDING_HOST = '611.su'
const WWW_HOST = `www.${LANDING_HOST}`

export const APP_ORIGIN = `https://${APP_HOST}`
export const LANDING_ORIGIN = `https://${LANDING_HOST}`

function hostname(): string {
  return window.location.hostname.toLowerCase()
}

/** `app.611.su`, а также `app.localhost` для локальной проверки. */
export function isAppHost(): boolean {
  const host = hostname()
  return host === APP_HOST || host.startsWith('app.')
}

export function isLandingHost(): boolean {
  const host = hostname()
  return host === LANDING_HOST || host === WWW_HOST
}

/** Переходы между доменами имеют смысл только на боевых адресах. */
export function crossHostEnabled(): boolean {
  const host = hostname()
  return host === APP_HOST || isLandingHost()
}

export function redirectToApp(path: string = '/'): void {
  const target = `${APP_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`
  if (window.location.href === target) return
  window.location.replace(target)
}

export function redirectToLanding(): void {
  window.location.replace(`${LANDING_ORIGIN}/`)
}

/** `?plan=` переживает переход между доменами: хранилище у них своё. */
export function takePlanParam(): string | null {
  const url = new URL(window.location.href)
  const plan = url.searchParams.get('plan')
  if (!plan) return null
  url.searchParams.delete('plan')
  window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  return plan
}
