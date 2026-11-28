import { useEffect, useState } from 'react'

export type RouteName = 'home' | 'portraits' | 'kabinet' | 'vhod' | 'payment'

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
  vhod: 'vhod',
  payment: 'payment',
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '')
  const [path, query = ''] = raw.split('?')
  const params = new URLSearchParams(query)
  return {
    name: ROUTES[path] ?? 'home',
    error: params.get('error'),
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash))

  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', onChange)
    window.addEventListener('popstate', onChange)
    return () => {
      window.removeEventListener('hashchange', onChange)
      window.removeEventListener('popstate', onChange)
    }
  }, [])

  return route
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  const target = `#/${path.replace(/^#?\/?/, '')}`
  if (window.location.hash === target) return
  if (options.replace) {
    window.history.replaceState(null, '', target)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    return
  }
  window.location.hash = target
}

export function goBack(fallback: string = ''): void {
  if (window.history.length > 1) {
    window.history.back()
    window.setTimeout(() => {
      if (window.location.hash.startsWith('#/vhod')) navigate(fallback, { replace: true })
    }, 120)
    return
  }
  navigate(fallback, { replace: true })
}
