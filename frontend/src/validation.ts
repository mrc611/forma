const EMAIL_RE =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~_-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~_-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(normalizeEmail(value))
}

export function isValidPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '')
  return digits.length === 11 && digits.startsWith('7')
}
