import type { PortraitDraft, PortraitPlan } from './types'

export const PENDING_ORDER_KEY = 'forma.order.v1'

export type PendingOrder = {
  draft: PortraitDraft
  plan: Exclude<PortraitPlan, 'free'>
  created_at: string
}

export function readPendingOrder(): PendingOrder | null {
  try {
    const raw = sessionStorage.getItem(PENDING_ORDER_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<PendingOrder>
    if (!value?.draft || typeof value.draft.name !== 'string' || typeof value.draft.birthDate !== 'string') {
      return null
    }
    if (value.plan !== 'full' && value.plan !== 'extended') return null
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
