import type { VkWidgetConfig } from './types'

export type VkLoginPayload = {
  code: string
  device_id: string
  state: string
}

type OneTapWidget = {
  render: (options: Record<string, unknown>) => OneTapWidget
  on: (event: string, handler: (payload: unknown) => void) => OneTapWidget
}

type VkSdk = {
  Config: { init: (options: Record<string, unknown>) => void }
  ConfigResponseMode: { Callback: string }
  OneTap: new () => OneTapWidget
  WidgetEvents: { ERROR: string }
  OneTapInternalEvents: { LOGIN_SUCCESS: string }
}

declare global {
  interface Window {
    VKID?: VkSdk
    VKIDSDK?: VkSdk
  }
}

/** SDK 2.x публикует window.VKIDSDK, сторонние лоадеры — window.VKID. */
function sdkGlobal(): VkSdk | undefined {
  return window.VKID ?? window.VKIDSDK
}

// SDK подключается скриптом: версия зафиксирована, latest использовать нельзя.
const SDK_URL = 'https://unpkg.com/@vkid/sdk@2.6.10/dist-sdk/umd/index.js'
const MAX_BUTTON_WIDTH = 475

let loading: Promise<VkSdk> | null = null

function loadVkSdk(): Promise<VkSdk> {
  const ready = sdkGlobal()
  if (ready) return Promise.resolve(ready)
  if (loading) return loading
  loading = new Promise<VkSdk>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SDK_URL
    script.async = true
    script.onload = () => {
      const sdk = sdkGlobal()
      if (sdk) resolve(sdk)
      else reject(new Error('VK ID SDK не загрузился.'))
    }
    script.onerror = () => reject(new Error('VK ID SDK не загрузился.'))
    document.head.appendChild(script)
  }).catch((error: unknown) => {
    loading = null
    throw error
  })
  return loading
}

export type VkOneTapHandlers = {
  onLogin: (payload: VkLoginPayload) => void
  onError: () => void
}

/** Нарисовать кнопку One Tap; вернуть функцию очистки контейнера. */
export async function renderVkOneTap(
  container: HTMLElement,
  config: VkWidgetConfig,
  handlers: VkOneTapHandlers,
): Promise<() => void> {
  const sdk = await loadVkSdk()
  sdk.Config.init({
    app: Number(config.app),
    redirectUrl: config.redirect_uri,
    state: config.state,
    codeChallenge: config.code_challenge,
    scope: config.scope,
    responseMode: sdk.ConfigResponseMode.Callback,
  })
  // У SDK нет destroy(): рисуем в свой узел, чтобы cleanup не сносил чужой виджет.
  const host = document.createElement('div')
  host.className = 'provider-vk-widget-host'
  container.replaceChildren(host)
  const width = Math.min(MAX_BUTTON_WIDTH, Math.round(container.clientWidth) || MAX_BUTTON_WIDTH)
  const oneTap = new sdk.OneTap()
  oneTap
    .render({
      container: host,
      showAlternativeLogin: true,
      styles: { borderRadius: 10, width },
    })
    .on(sdk.WidgetEvents.ERROR, () => {
      handlers.onError()
    })
    .on(sdk.OneTapInternalEvents.LOGIN_SUCCESS, (payload) => {
      const data = payload as Partial<VkLoginPayload> | null
      if (!data?.code || !data.device_id) {
        handlers.onError()
        return
      }
      handlers.onLogin({
        code: data.code,
        device_id: data.device_id,
        state: data.state || config.state,
      })
    })
  return () => {
    host.remove()
  }
}
