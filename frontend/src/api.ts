import type { PasskeyRegistrationOptions, PasskeyRequestOptions } from './passkeys'
import type { TarotContext, TarotReading } from './tarot'
import type {
  AiSummary,
  BirthInput,
  BoardItem,
  BoardItemInput,
  BoardItemPatch,
  Chart,
  ChartResult,
  LifecycleSuggestions,
  Passkey,
  Place,
  PortraitResult,
  PortraitSummary,
  Providers,
  Reading,
  SessionUser,
  StaffOverview,
} from './types'

export type RegisterResult = SessionUser & {
  email_sent?: boolean
  email_detail?: string
  activation_url?: string
}

export class ApiError extends Error {
  status: number
  detail: string

  constructor(status: number, detail: string) {
    super(detail)
    this.status = status
    this.detail = detail
  }
}

async function readError(response: Response): Promise<ApiError> {
  let detail = 'Не удалось выполнить запрос. Проверьте соединение и попробуйте ещё раз.'
  try {
    const payload = await response.json()
    if (typeof payload.detail === 'string') detail = payload.detail
  } catch {
    // Keep the safe generic message for non-JSON proxy/server errors.
  }
  return new ApiError(response.status, detail)
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ q: query })
  const response = await fetch(`/api/places?${params}`, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<Place[]>
}

export async function fetchSession(): Promise<SessionUser | null | undefined> {
  try {
    const response = await fetch('/api/auth/me', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
    if (response.status === 401) return null
    if (!response.ok) return undefined
    const payload = (await response.json()) as { user: SessionUser }
    return payload.user
  } catch {
    // Сеть или сервер временно недоступны: сессия остаётся неизвестной.
    return undefined
  }
}

export async function login(identifier: string, password: string): Promise<SessionUser> {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ identifier, password }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export interface RegisterConsents {
  age_18_confirmed: boolean
  personal_data_consent: boolean
  marketing_consent?: boolean
  subject_for?: 'self' | 'other'
  third_party_consent?: boolean
}

export async function register(
  email: string,
  password: string,
  consents?: RegisterConsents,
): Promise<RegisterResult> {
  const response = await fetch('/api/auth/register', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      email,
      password,
      age_18_confirmed: consents?.age_18_confirmed ?? false,
      personal_data_consent: consents?.personal_data_consent ?? false,
      marketing_consent: consents?.marketing_consent ?? false,
      subject_for: consents?.subject_for ?? 'self',
      third_party_consent: consents?.third_party_consent ?? false,
    }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as {
    user: SessionUser
    email_sent?: boolean
    email_detail?: string
    activation_url?: string
  }
  return {
    ...payload.user,
    email_sent: payload.email_sent,
    email_detail: payload.email_detail,
    activation_url: payload.activation_url,
  }
}

export async function activateEmail(token: string): Promise<SessionUser> {
  const response = await fetch('/api/auth/activate', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ token }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export async function resendActivation(): Promise<{
  sent: boolean
  detail: string
  activation_url?: string
}> {
  const response = await fetch('/api/auth/activation/resend', {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  return (await response.json()) as { sent: boolean; detail: string; activation_url?: string }
}

export type EmailLoginResult = {
  ok: boolean
  email_detail?: string
  login_url?: string
}

export async function requestEmailLogin(email: string): Promise<EmailLoginResult> {
  const response = await fetch('/api/auth/email/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email }),
  })
  if (!response.ok) throw await readError(response)
  return (await response.json()) as EmailLoginResult
}

export async function verifyEmailLogin(token: string): Promise<SessionUser> {
  const response = await fetch('/api/auth/email/verify', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ token }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export async function setPassword(password: string): Promise<SessionUser> {
  const response = await fetch('/api/me/password', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ password }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export async function listPasskeys(): Promise<Passkey[]> {
  const response = await fetch('/api/me/passkeys', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { passkeys: Passkey[] }
  return payload.passkeys
}

export async function passkeyRegistrationOptions(): Promise<PasskeyRegistrationOptions> {
  const response = await fetch('/api/me/passkeys/options', {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  return (await response.json()) as PasskeyRegistrationOptions
}

export async function registerPasskey(
  challenge: string,
  credential: Record<string, unknown>,
  name: string,
): Promise<Passkey[]> {
  const response = await fetch('/api/me/passkeys/register', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ challenge, credential, name }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { passkeys: Passkey[] }
  return payload.passkeys
}

export async function removePasskey(credentialId: string): Promise<void> {
  const response = await fetch(`/api/me/passkeys/${encodeURIComponent(credentialId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
}

export async function passkeyAuthenticationOptions(): Promise<PasskeyRequestOptions> {
  const response = await fetch('/api/auth/passkey/options', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  return (await response.json()) as PasskeyRequestOptions
}

export async function verifyPasskey(
  challenge: string,
  credential: Record<string, unknown>,
): Promise<SessionUser> {
  const response = await fetch('/api/auth/passkey/verify', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ challenge, credential }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export async function logout(): Promise<void> {
  const response = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
}

export async function createChart(payload: {
  birth_date: string
  birth_time: string
  consent: true
  tz_id: string
  latitude: number
  longitude: number
  place_label: string
  time_accuracy: 'exact' | 'approximate'
  fold?: 0 | 1
}): Promise<ChartResult> {
  const response = await fetch('/api/charts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw await readError(response)
  const result = (await response.json()) as { chart: Chart; reading?: Reading }
  return { chart: result.chart, reading: result.reading ?? null }
}

export async function fetchInterpretation(id: string, token: string): Promise<Reading> {
  const response = await fetch('/api/charts/saved/' + encodeURIComponent(id) + '/interpretation', {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  const result = (await response.json()) as { reading: Reading }
  return result.reading
}

export async function saveChart(chart: Chart, consent: boolean): Promise<{ id: string; access_token: string; expires_at: string }> {
  const response = await fetch('/api/charts/saved', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ chart, consent, consent_version: '2026-11-25-v1' }),
  })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<{ id: string; access_token: string; expires_at: string }>
}

export async function exportChart(id: string, token: string): Promise<Blob> {
  const response = await fetch(`/api/charts/saved/${encodeURIComponent(id)}/export`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  return response.blob()
}

export async function deleteChart(id: string, token: string): Promise<void> {
  const response = await fetch(`/api/charts/saved/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw await readError(response)
}

export async function createPortrait(input: BirthInput): Promise<PortraitResult> {
  const response = await fetch('/api/portraits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<PortraitResult>
}

export async function fetchExamplePortrait(): Promise<PortraitResult> {
  const response = await fetch('/api/example/portrait', {
    credentials: 'omit',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  return (await response.json()) as PortraitResult
}

export async function fetchAiSummary(portraitId: string): Promise<AiSummary> {
  const response = await fetch('/api/portraits/ai-summary', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ portrait_id: portraitId }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { summary: AiSummary }
  return payload.summary
}

export async function suggestLifecycleSteps(text: string): Promise<LifecycleSuggestions> {
  const response = await fetch('/api/me/suggestions', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ text }),
  })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<LifecycleSuggestions>
}

export async function fetchTarotReading(context: TarotContext): Promise<TarotReading> {
  const response = await fetch('/api/tarot/reading', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ context }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { reading: TarotReading }
  return payload.reading
}

export async function fetchProviders(): Promise<Providers> {
  const response = await fetch('/api/auth/providers', { headers: { Accept: 'application/json' } })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<Providers>
}

export async function loginWithTelegram(data: Record<string, string>): Promise<SessionUser> {
  const response = await fetch('/api/auth/telegram', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(data),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export async function fetchAccount(): Promise<{
  user: SessionUser
  portraits: number
  storage_ready: boolean
  session_days: number
}> {
  const response = await fetch('/api/me', { credentials: 'include', headers: { Accept: 'application/json' } })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<{
    user: SessionUser
    portraits: number
    storage_ready: boolean
    session_days: number
  }>
}

export async function listPortraits(): Promise<PortraitSummary[]> {
  const response = await fetch('/api/me/portraits', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { items: PortraitSummary[] }
  return payload.items
}

export async function listBoardItems(): Promise<BoardItem[]> {
  const response = await fetch('/api/me/board', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { items: BoardItem[] }
  return payload.items
}

export async function createBoardItem(item: BoardItemInput): Promise<BoardItem> {
  const response = await fetch('/api/me/board', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(item),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { item: BoardItem }
  return payload.item
}

export async function updateBoardItem(
  id: string,
  patch: BoardItemPatch,
): Promise<BoardItem> {
  const response = await fetch(`/api/me/board/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { item: BoardItem }
  return payload.item
}

export async function deleteBoardItem(id: string): Promise<void> {
  const response = await fetch(`/api/me/board/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
}

export async function savePortrait(
  portrait: PortraitResult,
  replaceId?: string | null,
): Promise<PortraitSummary> {
  const body: Record<string, unknown> = {
    portrait,
    consent: true,
    consent_version: '2026-11-27-v1',
  }
  if (replaceId) body.replace_id = replaceId
  const response = await fetch('/api/me/portraits', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { portrait: PortraitSummary }
  return payload.portrait
}

export async function fetchStaffMe(): Promise<{ user: SessionUser; is_staff: boolean }> {
  const response = await fetch('/api/staff/me', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<{ user: SessionUser; is_staff: boolean }>
}

export async function redeemStaffInvite(code: string): Promise<SessionUser> {
  const response = await fetch('/api/staff/invites/redeem', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export async function fetchStaffOverview(): Promise<StaffOverview> {
  const response = await fetch('/api/staff/overview', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<StaffOverview>
}

export async function staffAddUnlimited(identifier: string): Promise<string[]> {
  const response = await fetch('/api/staff/unlimited', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ identifier }),
  })
  if (!response.ok) throw await readError(response)
  return ((await response.json()) as { items: string[] }).items
}

export async function staffRemoveUnlimited(identifier: string): Promise<string[]> {
  const response = await fetch('/api/staff/unlimited/remove', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ identifier }),
  })
  if (!response.ok) throw await readError(response)
  return ((await response.json()) as { items: string[] }).items
}

export async function staffGrantFreeUnlimited(identifier: string): Promise<SessionUser> {
  const response = await fetch('/api/staff/roles', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ identifier }),
  })
  if (!response.ok) throw await readError(response)
  return ((await response.json()) as { user: SessionUser }).user
}

export async function staffCreateInvite(target: string): Promise<{ code: string; url: string }> {
  const response = await fetch('/api/staff/invites', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ target }),
  })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<{ code: string; url: string }>
}

export async function staffSendInvite(email: string): Promise<{
  code: string
  url: string
  sent: boolean
  detail: string
}> {
  const response = await fetch('/api/staff/invites/send', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email }),
  })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<{ code: string; url: string; sent: boolean; detail: string }>
}

export async function fetchPortrait(id: string): Promise<PortraitResult> {
  const response = await fetch(`/api/me/portraits/${encodeURIComponent(id)}`, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<PortraitResult>
}

export async function downloadPortraitPdf(id: string): Promise<Blob> {
  const response = await fetch(`/api/me/portraits/${encodeURIComponent(id)}/pdf`, {
    credentials: 'include',
    headers: { Accept: 'application/pdf' },
  })
  if (!response.ok) throw await readError(response)
  return response.blob()
}

export async function deletePortrait(id: string): Promise<void> {
  const response = await fetch(`/api/me/portraits/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
}

export async function exportAccount(): Promise<Blob> {
  const response = await fetch('/api/me/export', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
  return response.blob()
}

export async function updatePhone(phone: string): Promise<SessionUser> {
  const response = await fetch('/api/me/phone', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ phone }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export async function updateEmail(email: string): Promise<SessionUser> {
  const response = await fetch('/api/me/email', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export async function sendSmsCode(phone: string): Promise<{ ok: boolean; dev_code?: string }> {
  const response = await fetch('/api/auth/sms/send', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ phone }),
  })
  if (!response.ok) throw await readError(response)
  return response.json() as Promise<{ ok: boolean; dev_code?: string }>
}

export async function verifySmsCode(phone: string, code: string): Promise<SessionUser> {
  const response = await fetch('/api/auth/sms/verify', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ phone, code }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export async function deleteAccount(): Promise<void> {
  const response = await fetch('/api/me', {
    method: 'DELETE',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw await readError(response)
}

export function oauthStartUrl(provider: 'yandex' | 'vk'): string {
  return `/api/auth/oauth/${provider}/start`
}

export async function exchangeOAuthCode(
  provider: 'yandex' | 'vk',
  code: string,
  state: string,
  deviceId = '',
): Promise<SessionUser> {
  const response = await fetch(`/api/auth/oauth/${provider}/exchange`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ code, state, device_id: deviceId }),
  })
  if (!response.ok) throw await readError(response)
  const payload = (await response.json()) as { user: SessionUser }
  return payload.user
}

export type SessionTurn = { question: string; answer: string }
export type SessionPrompt = { message: string; choices: string[] }

export async function reflect(topic: string, turns: SessionTurn[], signal: AbortSignal) {
  const response = await fetch('/api/me/reflection', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic, turns: turns.slice(-6), consent: true }),
    signal,
  })
  if (!response.ok) throw await readError(response)
  const data = await response.json()
  if (!data || data.unavailable || typeof data.message !== 'string' || !data.message.trim()
    || data.message.length > 400 || !Array.isArray(data.choices)
    || ![0, 2, 3].includes(data.choices.length)
    || data.choices.some((choice: unknown) => typeof choice !== 'string' || !choice.trim())) {
    return null
  }
  return { message: data.message, choices: data.choices } as SessionPrompt
}
