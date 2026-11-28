import type { PortraitDraft, PortraitPlan } from './types'

export const PENDING_ORDER_KEY = 'forma.order.v1'
export const SELECTED_PLAN_KEY = 'forma.selected.plan.v1'

export type PaidPlan = Exclude<PortraitPlan, 'free'>

export type PendingOrder = {
  draft: PortraitDraft | null
  plan: PaidPlan
  created_at: string
  approximateHours?: number
}

function isDraft(value: unknown): value is PortraitDraft {
  if (!value || typeof value !== 'object') return false
  const draft = value as Partial<PortraitDraft>
  if (
    typeof draft.name !== 'string' ||
    typeof draft.nameLatin !== 'string' ||
    typeof draft.birthDate !== 'string' ||
    typeof draft.birthTime !== 'string' ||
    typeof draft.consent !== 'boolean' ||
    (draft.timeAccuracy !== 'exact' &&
      draft.timeAccuracy !== 'approximate' &&
      draft.timeAccuracy !== 'unknown')
  ) {
    return false
  }
  if (draft.place != null) {
    const place = draft.place as { label?: unknown; lat?: unknown; lon?: unknown }
    if (
      typeof place.label !== 'string' ||
      typeof place.lat !== 'number' ||
      typeof place.lon !== 'number'
    ) {
      return false
    }
  }
  return true
}

export function readPendingOrder(): PendingOrder | null {
  try {
    const raw = sessionStorage.getItem(PENDING_ORDER_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<PendingOrder>
    if (value.draft !== null && !isDraft(value.draft)) return null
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

export function storePlanIntent(plan: PaidPlan): PendingOrder {
  const order: PendingOrder = {
    draft: null,
    plan,
    created_at: new Date().toISOString(),
  }
  storePendingOrder(order)
  return order
}

export function clearPendingOrder(): void {
  try {
    sessionStorage.removeItem(PENDING_ORDER_KEY)
  } catch {
    // Ignore storage failures.
  }
}

export function readSelectedPlan(): PortraitPlan | null {
  try {
    const value = sessionStorage.getItem(SELECTED_PLAN_KEY)
    return value === 'free' || value === 'full' || value === 'extended' ? value : null
  } catch {
    return null
  }
}

export function storeSelectedPlan(plan: PortraitPlan): void {
  try {
    sessionStorage.setItem(SELECTED_PLAN_KEY, plan)
  } catch {
    // Ignore storage failures.
  }
}

export function clearSelectedPlan(): void {
  try {
    sessionStorage.removeItem(SELECTED_PLAN_KEY)
  } catch {
    // Ignore storage failures.
  }
}
