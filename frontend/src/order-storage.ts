import type { PortraitDraft, PortraitPlan } from './types'

export const PENDING_ORDER_KEY = 'forma.order.v1'

export type PendingOrder = {
  draft: PortraitDraft
  plan: Exclude<PortraitPlan, 'free'>
  created_at: string
  approximateHours?: number
}

export function readPendingOrder(): PendingOrder | null {
  try {
    const raw = sessionStorage.getItem(PENDING_ORDER_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<PendingOrder>
    const draft = value?.draft
    if (!draft) return null
    if (
      typeof draft.name !== 'string' ||
      typeof draft.nameLatin !== 'string' ||
      typeof draft.birthDate !== 'string' ||
      typeof draft.birthTime !== 'string' ||
      typeof draft.consent !== 'boolean' ||
      (draft.timeAccuracy !== 'exact' &&
        draft.timeAccuracy !== 'approximate' &&
        draft.timeAccuracy !== 'unknown') ||
      (draft.place !== null &&
        (!draft.place ||
          typeof draft.place.label !== 'string' ||
          typeof draft.place.lat !== 'number' ||
          typeof draft.place.lon !== 'number'))
    ) {
      return null
    }
    if (value.plan !== 'full' && value.plan !== 'extended') return null
    if (typeof value.created_at !== 'string') return null
    if (
      value.approximateHours !== undefined &&
      (typeof value.approximateHours !== 'number' ||
        !Number.isInteger(value.approximateHours) ||
        value.approximateHours < 1 ||
        value.approximateHours > 6)
    ) {
      return null
    }
    return value as PendingOrder
  } catch {
    return null
  }
}

export function storePendingOrder(order: PendingOrder): void {
  try {
    sessionStorage.setItem(PENDING_ORDER_KEY, JSON.stringify(order))
  } catch {
    // Checkout still works for this page; the order is not persisted.
  }
}

export function clearPendingOrder(): void {
  try {
    sessionStorage.removeItem(PENDING_ORDER_KEY)
  } catch {
    // Ignore storage failures.
  }
}
