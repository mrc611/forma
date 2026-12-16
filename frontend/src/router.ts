import { useEffect, useState } from 'react'

export type RouteName =
  | 'home'
  | 'portraits'
  | 'kabinet'
  | 'tarot'
  | 'mars'
  | 'vhod'
  | 'payment'
  | 'staff'
  | 'example'
  | 'privacy'
  | 'terms'

export type Route = {
  name: RouteName
  error: string | null
}

const ROUTES: Record<string, RouteName> = {
  '': 'home',
  home: 'home',
  portraits: 'portraits',
  result: 'portraits',
  kabinet: 'kabinet',
  tarot: 'tarot',
  mars: 'mars',
  vhod: 'vhod',
  payment: 'payment',
  staff: 'staff',
  example: 'example',
  privacy: 'privacy',
  terms: 'terms',
}

function cleanPath(path: string): string {
  return path.replace(/^#?\/+/, '')
}

function buildUrl(path: string): string {
  const target = cleanPath(path)
  return target ? `/${target}` : '/'
}

export function parseLocation(pathname: string, search: string): Route {
  const path = pathname.replace(/^\/+|\/+$/g, '').split('/')[0] ?? ''
  const params = new URLSearchParams(search)
  return {
    name: ROUTES[path] ?? 'home',
    error: params.get('error'),
  }
}

/** Старые ссылки вида `/#/kabinet` и `/result` переводим на канонические адреса. */
function migrateLegacyHash(): void {
  const hash = window.location.hash
  if (hash.startsWith('#/')) {
    const [rawPath, query = ''] = hash.slice(1).split('?')
    window.history.replaceState(null, '', buildUrl(query ? `${rawPath}?${query}` : rawPath))
  }
  const path = window.location.pathname.replace(/\/+$/, '')
  if (path === '/result') {
    window.history.replaceState(
      null,
      '',
      `/portraits${window.location.search}${window.location.hash}`,
    )
  }
}

function currentRoute(): Route {
  const { pathname, search } = window.location
  return parseLocation(pathname, search)
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => {
    migrateLegacyHash()
    return currentRoute()
  })

  useEffect(() => {
    const onChange = () => setRoute(currentRoute())
    window.addEventListener('popstate', onChange)
    return () => {
      window.removeEventListener('popstate', onChange)
    }
  }, [])

  return route
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  const target = buildUrl(path)
  if (`${window.location.pathname}${window.location.search}` === target) return
  if (options.replace) window.history.replaceState(null, '', target)
  else window.history.pushState(null, '', target)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function goBack(fallback: string = ''): void {
  if (window.history.length > 1) {
    window.history.back()
    window.setTimeout(() => {
      if (window.location.pathname.replace(/\/+$/, '') === '/vhod') {
        navigate(fallback, { replace: true })
      }
    }, 120)
    return
  }
  navigate(fallback, { replace: true })
}
