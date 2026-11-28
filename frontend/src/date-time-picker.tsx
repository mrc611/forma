import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { createPortal } from "react-dom"
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock3, X } from "lucide-react"

const MONTHS = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
]

const MONTHS_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
]

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
const MIN_YEAR = 1900
const WHEEL_ITEM = 44
const WHEEL_HEIGHT = 204
const WHEEL_OFFSET = 110 - WHEEL_HEIGHT / 2

function pad(value: number) {
  return String(value).padStart(2, "0")
}

function parseIso(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2]) - 1
  const day = Number(match[3])
  const date = new Date(year, month, day, 12)
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return null
  return date
}

function toIso(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1, 12)
}

function addDays(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount, 12)
}

function daysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0, 12).getDate()
}

function formatDate(date: Date) {
  return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]} ${date.getFullYear()}`
}

function parseTime(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}

function formatTime(hour: number, minute: number) {
  return `${pad(hour)}:${pad(minute)}`
}

function formatDateInput(date: Date) {
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`
}

function formatDateDigits(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`
}

function parseDateDigits(raw: string) {
  const digits = raw.replace(/\D/g, "")
  if (digits.length !== 8) return null
  const day = Number(digits.slice(0, 2))
  const month = Number(digits.slice(2, 4))
  const year = Number(digits.slice(4))
  const date = new Date(year, month - 1, day, 12)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return toIso(date)
}

function parseTimeDigits(raw: string): { hour: number; minute: number; text: string } | null {
  const digits = raw.replace(/\D/g, "")
  if (!digits) return null

  let hour: number
  let minute: number
  let text: string

  if (digits.length === 1) {
    hour = Number(digits)
    minute = 0
    text = digits
  } else if (digits.length === 2) {
    const hours = Number(digits)
    if (hours <= 23) {
      hour = hours
      minute = 0
      text = digits
    } else {
      hour = Number(digits[0])
      minute = Number(digits[1]) * 10
      text = `${pad(hour)}:${digits[1]}`
    }
  } else if (digits.length === 3) {
    const hours = Number(digits.slice(0, 2))
    if (hours <= 23) {
      hour = hours
      minute = Number(digits[2]) * 10
      text = `${digits.slice(0, 2)}:${digits[2]}`
    } else {
      hour = Number(digits[0])
      minute = Number(digits.slice(1))
      text = formatTime(hour, minute)
    }
  } else {
    hour = Number(digits.slice(0, 2))
    minute = Number(digits.slice(2))
    text = formatTime(hour, minute)
  }

  if (hour > 23 || minute > 59) return null
  return { hour, minute, text }
}

function usePointerIntent() {
  const lastPointer = useRef(Number.NEGATIVE_INFINITY)

  useEffect(() => {
    const mark = () => {
      lastPointer.current = performance.now()
    }
    document.addEventListener("pointerdown", mark, true)
    return () => document.removeEventListener("pointerdown", mark, true)
  }, [])

  return () => performance.now() - lastPointer.current < 400
}

function focusableIn(node: HTMLElement) {
  return Array.from(
    node.querySelectorAll<HTMLElement>(
      "button:not([disabled]), select:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex=\"-1\"])",
    ),
  ).filter((element) => element.offsetParent !== null && element.tabIndex >= 0)
}

function PickerLayer({
  open,
  anchorRef,
  panelRef,
  dialogId,
  label,
  pointerOpened,
  onClose,
  children,
}: {
  open: boolean
  anchorRef: RefObject<HTMLElement | null>
  panelRef: RefObject<HTMLDivElement | null>
  dialogId: string
  label: string
  pointerOpened: boolean
  onClose: () => void
  children: ReactNode
}) {
  const [mobile, setMobile] = useState(false)
  const [position, setPosition] = useState({
    ready: false,
    top: 12,
    left: 12,
    originX: 24,
    originY: "0%",
    side: "below" as "below" | "above",
  })

  useLayoutEffect(() => {
    if (!open) return
    const update = () => {
      const anchor = anchorRef.current
      const panel = panelRef.current
      if (!anchor || !panel) return
      const nextMobile =
        window.matchMedia("(max-width: 620px)").matches ||
        window.matchMedia("(max-height: 520px)").matches
      setMobile(nextMobile)
      if (nextMobile) {
        setPosition((current) => ({ ...current, ready: true }))
        return
      }
      const rect = anchor.getBoundingClientRect()
      const width = panel.offsetWidth
      const height = panel.offsetHeight
      const margin = 12
      const safeTop = 74
      const left = Math.min(Math.max(rect.left, margin), Math.max(margin, window.innerWidth - width - margin))
      const belowSpace = window.innerHeight - rect.bottom - 8 - margin
      const aboveSpace = rect.top - safeTop - 8
      const openBelow = belowSpace >= height || belowSpace >= aboveSpace
      const top = openBelow ? rect.bottom + 8 : Math.max(safeTop, rect.top - height - 8)
      const originX = Math.min(Math.max(rect.left + rect.width / 2 - left, 24), Math.max(24, width - 24))
      setPosition({
        ready: true,
        top,
        left,
        originX,
        originY: openBelow ? "0%" : "100%",
        side: openBelow ? "below" : "above",
      })
    }
    update()
    const onScroll = (event: Event) => {
      if (panelRef.current?.contains(event.target as Node)) return
      update()
    }
    window.addEventListener("resize", update)
    window.addEventListener("scroll", onScroll, true)
    return () => {
      window.removeEventListener("resize", update)
      window.removeEventListener("scroll", onScroll, true)
    }
  }, [anchorRef, open, panelRef])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return
      onClose()
    }
    document.addEventListener("pointerdown", onPointer)
    return () => document.removeEventListener("pointerdown", onPointer)
  }, [anchorRef, onClose, open, panelRef])

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const returnTo = anchorRef.current ?? (previous !== document.body ? previous : null)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== "Tab") return
      const panel = panelRef.current
      if (!panel) return
      const focusable = focusableIn(panel)
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("keydown", onKey)
      const active = document.activeElement as HTMLElement | null
      if (!active || active === document.body || panelRef.current?.contains(active)) {
        if (returnTo?.isConnected) returnTo.focus({ preventScroll: true })
      }
    }
  }, [anchorRef, onClose, open, panelRef])

  useEffect(() => {
    if (!open || !mobile) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    document.body.classList.add("picker-open")
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.classList.remove("picker-open")
    }
  }, [mobile, open])

  if (!open) return null

  return createPortal(
    <div className={`picker-layer${mobile ? " is-mobile" : ""}`}>
      {mobile && <div className="picker-backdrop" aria-hidden="true" onPointerDown={() => onClose()} />}
      <div
        ref={panelRef}
        id={dialogId}
        className="picker-panel"
        role="dialog"
        aria-modal={mobile ? true : undefined}
        aria-label={label}
        data-ready={position.ready}
        data-side={mobile ? undefined : position.side}
        data-pointer={pointerOpened ? "true" : undefined}
        style={
          mobile
            ? undefined
            : {
                top: position.top,
                left: position.left,
                transformOrigin: `${position.originX}px ${position.originY}`,
              }
        }
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function DatePicker({
  id,
  labelledBy,
  value,
  max,
  placeholder = "дд.мм.гггг",
  variant = "default",
  onChange,
}: {
  id: string
  labelledBy: string
  value: string
  max: string
  placeholder?: string
  variant?: "default" | "bare"
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [pointerOpened, setPointerOpened] = useState(false)
  const wasPointer = usePointerIntent()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const dialogId = `${id}-dialog`
  const maxDate = parseIso(max) ?? new Date()
  const selectedDate = parseIso(value)
  const maxIso = toIso(maxDate)
  const minIso = `${Math.min(MIN_YEAR, selectedDate?.getFullYear() ?? MIN_YEAR)}-01-01`
  const todaysIso = toIso(new Date())
  const [view, setView] = useState(() => startOfMonth(selectedDate ?? maxDate))
  const [focused, setFocused] = useState(() => value || toIso(maxDate))
  const [draft, setDraft] = useState(() => (selectedDate ? formatDateInput(selectedDate) : ""))
  const [editing, setEditing] = useState(false)
  const previewRef = useRef<HTMLInputElement>(null)
  const openedValueRef = useRef(value)

  const close = useCallback(() => setOpen(false), [])

  const openCalendar = () => {
    const base = selectedDate ?? maxDate
    const nextFocused = selectedDate ? toIso(selectedDate) : toIso(maxDate)
    openedValueRef.current = value
    setView(startOfMonth(base))
    setFocused(nextFocused)
    setDraft(selectedDate ? formatDateInput(selectedDate) : "")
    setEditing(false)
    setOpen(true)
  }

  const cancel = () => {
    if (value !== openedValueRef.current) onChange(openedValueRef.current)
    setEditing(false)
    setOpen(false)
  }

  const confirm = () => {
    const next = parseDateDigits(draft)
    const valid = next && next <= maxIso && next >= minIso ? next : null
    if (valid) onChange(valid)
    const normalized = valid ? parseIso(valid) : selectedDate
    setDraft(normalized ? formatDateInput(normalized) : "")
    setEditing(false)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => {
      previewRef.current?.focus({ preventScroll: true })
      previewRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  const parsedDraftDate = parseDateDigits(draft)
  const draftInvalid =
    Boolean(draft) &&
    draft.replace(/\D/g, "").length === 8 &&
    (!parsedDraftDate || parsedDraftDate > maxIso || parsedDraftDate < minIso)

  const onDraftChange = (raw: string) => {
    const nextDraft = formatDateDigits(raw)
    setDraft(nextDraft)
    const next = parseDateDigits(nextDraft)
    if (!next || next > maxIso || next < minIso) return
    onChange(next)
    const date = parseIso(next)
    if (!date) return
    setFocused(next)
    setView(startOfMonth(date))
  }

  const onDraftBlur = () => {
    const next = parseDateDigits(draft)
    if (next && next <= maxIso && next >= minIso) {
      const date = parseIso(next)
      if (date) {
        onChange(next)
        setDraft(formatDateInput(date))
      }
    } else {
      setDraft(selectedDate ? formatDateInput(selectedDate) : "")
    }
    setEditing(false)
  }

  const viewYear = view.getFullYear()
  const viewMonth = view.getMonth()
  const minYear = Math.min(MIN_YEAR, selectedDate?.getFullYear() ?? MIN_YEAR)
  const maxYear = maxDate.getFullYear()
  const years: number[] = []
  for (let year = maxYear; year >= minYear; year -= 1) years.push(year)

  const first = new Date(viewYear, viewMonth, 1, 12)
  const leading = (first.getDay() + 6) % 7
  const gridStart = addDays(first, -leading)
  const days = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index))

  const goToMonth = (year: number, month: number) => {
    const next = new Date(year, month, 1, 12)
    setView(next)
    setFocused(toIso(next))
  }

  const shiftMonth = (amount: number) => {
    goToMonth(viewYear, viewMonth + amount)
  }

  const focusDate = (next: Date) => {
    const nextIso = toIso(next)
    if (nextIso > maxIso || nextIso < minIso) return
    setFocused(nextIso)
    const nextView = startOfMonth(next)
    if (nextView.getFullYear() !== viewYear || nextView.getMonth() !== viewMonth) setView(nextView)
    window.requestAnimationFrame(() => {
      panelRef.current
        ?.querySelector<HTMLButtonElement>(`[data-date="${nextIso}"]`)
        ?.focus({ preventScroll: true })
    })
  }

  const onGridKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const iso = (event.target as HTMLElement).dataset.date
    if (!iso) return
    const current = parseIso(iso)
    if (!current) return
    let next: Date | null = null
    if (event.key === "ArrowLeft") next = addDays(current, -1)
    if (event.key === "ArrowRight") next = addDays(current, 1)
    if (event.key === "ArrowUp") next = addDays(current, -7)
    if (event.key === "ArrowDown") next = addDays(current, 7)
    if (event.key === "Home") next = addDays(current, -((current.getDay() + 6) % 7))
    if (event.key === "End") next = addDays(current, 6 - ((current.getDay() + 6) % 7))
    if (event.key === "PageUp" || event.key === "PageDown") {
      const amount = event.key === "PageUp" ? -1 : 1
      const months = event.shiftKey ? amount * 12 : amount
      const targetMonth = new Date(current.getFullYear(), current.getMonth() + months, 1, 12)
      const targetDay = Math.min(current.getDate(), daysInMonth(targetMonth.getFullYear(), targetMonth.getMonth()))
      next = new Date(targetMonth.getFullYear(), targetMonth.getMonth(), targetDay, 12)
    }
    if (!next) return
    event.preventDefault()
    focusDate(next)
  }

  const selectDate = (next: string) => {
    onChange(next)
    setOpen(false)
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`picker-trigger${selectedDate ? "" : " is-empty"}${open ? " is-open" : ""}${variant === "bare" ? " is-bare" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-labelledby={labelledBy}
        onClick={(event) => {
          setPointerOpened(event.detail > 0 || wasPointer())
          if (open) setOpen(false)
          else openCalendar()
        }}
      >
        <span>{selectedDate ? formatDate(selectedDate) : placeholder}</span>
        <CalendarDays size={17} aria-hidden="true" />
      </button>
      <PickerLayer
        open={open}
        anchorRef={triggerRef}
        panelRef={panelRef}
        dialogId={dialogId}
        label="Выбор даты рождения"
        pointerOpened={pointerOpened}
        onClose={close}
      >
        <div className="picker-head">
          <div className="picker-heading">
            <p className="picker-kicker" id={`${id}-preview-label`}>Дата рождения</p>
            <input
              ref={previewRef}
              id={`${id}-preview`}
              className={`picker-title picker-title-input is-date${editing ? " is-editing" : ""}`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              placeholder="дд.мм.гггг"
              value={draft}
              aria-labelledby={`${id}-preview-label`}
              aria-invalid={draftInvalid || undefined}
              maxLength={10}
              onChange={(event) => onDraftChange(event.target.value)}
              onFocus={(event) => {
                setEditing(true)
                const input = event.currentTarget
                window.requestAnimationFrame(() => input.select())
              }}
              onBlur={onDraftBlur}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  confirm()
                }
                if (event.key === "ArrowDown") {
                  event.preventDefault()
                  panelRef.current
                    ?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)
                    ?.focus({ preventScroll: true })
                }
              }}
            />
          </div>
          <button className="picker-close" type="button" aria-label="Закрыть выбор даты" onClick={close}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="calendar-nav">
          <button
            className="calendar-arrow"
            type="button"
            aria-label="Предыдущий месяц"
            disabled={viewYear <= minYear && viewMonth === 0}
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <div className="calendar-title">
            <span className="calendar-select">
              <select
                aria-label="Месяц"
                value={viewMonth}
                onChange={(event) => goToMonth(viewYear, Number(event.target.value))}
              >
                {MONTHS.map((month, index) => (
                  <option key={month} value={index} disabled={viewYear === maxYear && index > maxDate.getMonth()}>
                    {month}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </span>
            <span className="calendar-select calendar-year">
              <select
                aria-label="Год"
                value={viewYear}
                onChange={(event) => {
                  const nextYear = Number(event.target.value)
                  const maxMonth = nextYear === maxYear ? maxDate.getMonth() : 11
                  goToMonth(nextYear, Math.min(viewMonth, maxMonth))
                }}
              >
                {years.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </span>
          </div>
          <button
            className="calendar-arrow"
            type="button"
            aria-label="Следующий месяц"
            disabled={viewYear >= maxYear && viewMonth >= maxDate.getMonth()}
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="calendar-weekdays" aria-hidden="true">
          {WEEKDAYS.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="calendar-grid" onKeyDown={onGridKeyDown}>
          {days.map((day) => {
            const iso = toIso(day)
            const outside = day.getMonth() !== viewMonth
            const disabled = iso > maxIso || iso < minIso
            const selected = iso === value
            return (
              <button
                key={iso}
                type="button"
                className={`calendar-day${outside ? " is-outside" : ""}${selected ? " is-selected" : ""}${iso === todaysIso ? " is-today" : ""}`}
                data-date={iso}
                tabIndex={iso === focused ? 0 : -1}
                aria-label={formatDate(day)}
                aria-pressed={selected}
                aria-current={iso === todaysIso ? "date" : undefined}
                disabled={disabled}
                onClick={() => selectDate(iso)}
              >
                {day.getDate()}
              </button>
            )
          })}
        </div>
        <div className="picker-actions">
          <button className="picker-cancel" type="button" onClick={cancel}>
            Отмена
          </button>
          <button className="btn btn-primary picker-confirm" type="button" onClick={confirm}>
            Готово
          </button>
        </div>
      </PickerLayer>
    </>
  )
}

function TimeWheel({
  label,
  max,
  value,
  onChange,
  autoFocus = false,
}: {
  label: string
  max: number
  value: number
  onChange: (value: number) => void
  autoFocus?: boolean
}) {
  const wheelRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<number | null>(null)
  const targetRef = useRef<number | null>(null)
  const lastValueRef = useRef(value)
  const uid = useId().replace(/:/g, "")
  const values = Array.from({ length: max + 1 }, (_, index) => index)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const wheel = wheelRef.current
      if (!wheel) return
      wheel.scrollTop = value * WHEEL_ITEM + WHEEL_OFFSET
      if (autoFocus) wheel.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
    // The wheel mounts when the picker opens, so the initial value is enough here.
  }, [])

  useEffect(() => {
    if (lastValueRef.current === value) return
    lastValueRef.current = value
    const wheel = wheelRef.current
    if (!wheel) return
    const target = value * WHEEL_ITEM + WHEEL_OFFSET
    if (Math.abs(wheel.scrollTop - target) < 2) return
    if (timerRef.current) window.clearTimeout(timerRef.current)
    targetRef.current = target
    wheel.scrollTo({ top: target, behavior: "auto" })
  }, [value])

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [])

  const scrollToValue = (next: number, smooth = true) => {
    targetRef.current = next * WHEEL_ITEM + WHEEL_OFFSET
    if (timerRef.current) window.clearTimeout(timerRef.current)
    wheelRef.current?.scrollTo({
      top: next * WHEEL_ITEM + WHEEL_OFFSET,
      behavior: smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto",
    })
  }

  const choose = (next: number, smooth = true) => {
    const clamped = Math.max(0, Math.min(max, next))
    onChange(clamped)
    scrollToValue(clamped, smooth)
  }

  const onScroll = () => {
    const wheel = wheelRef.current
    if (!wheel) return
    if (targetRef.current !== null) {
      if (Math.abs(wheel.scrollTop - targetRef.current) < 2) targetRef.current = null
      return
    }
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      const current = wheelRef.current
      if (!current) return
      const next = Math.round((current.scrollTop - WHEEL_OFFSET) / WHEEL_ITEM)
      onChange(Math.max(0, Math.min(max, next)))
    }, 70)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    let next = value
    if (event.key === "ArrowUp") next -= 1
    else if (event.key === "ArrowDown") next += 1
    else if (event.key === "PageUp") next -= 5
    else if (event.key === "PageDown") next += 5
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = max
    else return
    event.preventDefault()
    choose(next, false)
  }

  return (
    <div className="time-wheel-wrap">
      <span className="time-wheel-label">{label}</span>
      <div className="time-wheel-shell">
        <div
          ref={wheelRef}
          className="time-wheel"
          role="listbox"
          aria-label={label}
          aria-activedescendant={`${uid}-option-${value}`}
          tabIndex={0}
          onScroll={onScroll}
          onKeyDown={onKeyDown}
          onPointerDown={() => { targetRef.current = null }}
          onWheel={() => { targetRef.current = null }}
        >
          <div className="time-wheel-track">
            {values.map((item) => (
              <div
                key={item}
                id={`${uid}-option-${item}`}
                role="option"
                aria-selected={item === value}
                className={`time-wheel-item${item === value ? " is-selected" : ""}`}
                onClick={() => choose(item)}
              >
                {pad(item)}
              </div>
            ))}
          </div>
        </div>
        <span className="time-wheel-highlight" aria-hidden="true" />
      </div>
    </div>
  )
}

export function TimePicker({
  id,
  labelledBy,
  value,
  placeholder = "чч:мм",
  variant = "default",
  onChange,
  invalid = false,
  disabled = false,
}: {
  id: string
  labelledBy: string
  value: string
  placeholder?: string
  variant?: "default" | "bare"
  onChange: (value: string) => void
  invalid?: boolean
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [pointerOpened, setPointerOpened] = useState(false)
  const wasPointer = usePointerIntent()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const dialogId = `${id}-dialog`
  const parsed = parseTime(value)
  const [hour, setHour] = useState(parsed?.hour ?? 12)
  const [minute, setMinute] = useState(parsed?.minute ?? 0)
  const [draft, setDraft] = useState(() =>
    parsed ? formatTime(parsed.hour, parsed.minute) : "",
  )
  const [editing, setEditing] = useState(false)
  const previewRef = useRef<HTMLInputElement>(null)
  const openedValueRef = useRef(value)

  const close = useCallback(() => setOpen(false), [])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  useEffect(() => {
    if (!editing) setDraft(formatTime(hour, minute))
  }, [editing, hour, minute])

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => {
      previewRef.current?.focus({ preventScroll: true })
      previewRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  const openClock = () => {
    if (disabled) return
    const next = parseTime(value)
    const nextHour = next?.hour ?? 12
    const nextMinute = next?.minute ?? 0
    openedValueRef.current = value
    setHour(nextHour)
    setMinute(nextMinute)
    setDraft(formatTime(nextHour, nextMinute))
    setEditing(false)
    setOpen(true)
  }

  const cancel = () => {
    if (value !== openedValueRef.current) onChange(openedValueRef.current)
    setEditing(false)
    setOpen(false)
  }

  const confirm = () => {
    const next = parseTimeDigits(draft)
    if (next) {
      setHour(next.hour)
      setMinute(next.minute)
      setDraft(formatTime(next.hour, next.minute))
      onChange(formatTime(next.hour, next.minute))
    } else {
      setDraft(formatTime(hour, minute))
    }
    setEditing(false)
    setOpen(false)
  }

  const draftInvalid =
    draft.replace(/\D/g, "").length >= 2 && !parseTimeDigits(draft)

  const onDraftChange = (raw: string) => {
    const next = parseTimeDigits(raw)
    if (!next) {
      setDraft(raw.replace(/[^\d:]/g, "").slice(0, 5))
      return
    }
    setDraft(next.text)
    setHour(next.hour)
    setMinute(next.minute)
    onChange(formatTime(next.hour, next.minute))
  }

  const onDraftBlur = () => {
    const next = parseTimeDigits(draft)
    if (next) {
      setHour(next.hour)
      setMinute(next.minute)
      setDraft(formatTime(next.hour, next.minute))
      onChange(formatTime(next.hour, next.minute))
    } else {
      setDraft(formatTime(hour, minute))
    }
    setEditing(false)
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`picker-trigger${parsed ? "" : " is-empty"}${open ? " is-open" : ""}${invalid ? " has-error" : ""}${disabled ? " is-disabled" : ""}${variant === "bare" ? " is-bare" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-labelledby={labelledBy}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={(event) => {
          if (disabled) return
          setPointerOpened(event.detail > 0 || wasPointer())
          if (open) setOpen(false)
          else openClock()
        }}
      >
        <span>{parsed ? formatTime(parsed.hour, parsed.minute) : value || placeholder}</span>
        <Clock3 size={17} aria-hidden="true" />
      </button>
      <PickerLayer
        open={open}
        anchorRef={triggerRef}
        panelRef={panelRef}
        dialogId={dialogId}
        label="Выбор времени рождения"
        pointerOpened={pointerOpened}
        onClose={close}
      >
        <div className="picker-head">
          <div className="picker-heading">
            <p className="picker-kicker" id={`${id}-preview-label`}>Время рождения</p>
            <input
              ref={previewRef}
              id={`${id}-preview`}
              className={`picker-title picker-title-input is-time${editing ? " is-editing" : ""}`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              placeholder="чч:мм"
              value={draft}
              aria-labelledby={`${id}-preview-label`}
              aria-invalid={draftInvalid || undefined}
              maxLength={5}
              onChange={(event) => onDraftChange(event.target.value)}
              onFocus={(event) => {
                setEditing(true)
                const input = event.currentTarget
                window.requestAnimationFrame(() => input.select())
              }}
              onBlur={onDraftBlur}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  confirm()
                }
                if (event.key === "ArrowDown") {
                  event.preventDefault()
                  panelRef.current
                    ?.querySelector<HTMLDivElement>(".time-wheel")
                    ?.focus({ preventScroll: true })
                }
              }}
            />
          </div>
          <button className="picker-close" type="button" aria-label="Закрыть выбор времени" onClick={close}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="time-wheels">
          <TimeWheel label="Часы" max={23} value={hour} onChange={setHour} />
          <TimeWheel label="Минуты" max={59} value={minute} onChange={setMinute} />
        </div>
        <div className="picker-actions">
          <button className="picker-cancel" type="button" onClick={cancel}>
            Отмена
          </button>
          <button className="btn btn-primary picker-confirm" type="button" onClick={confirm}>
            Готово
          </button>
        </div>
      </PickerLayer>
    </>
  )
}
export function DateTimePicker({
  id,
  labelledBy,
  dateValue,
  timeValue,
  max,
  accuracy = "exact",
  onChangeDate,
  onChangeTime,
  onChangeAccuracy,
}: {
  id: string
  labelledBy: string
  dateValue: string
  timeValue: string
  max: string
  accuracy?: "exact" | "approximate" | "unknown"
  onChangeDate: (value: string) => void
  onChangeTime: (value: string) => void
  onChangeAccuracy: (value: "exact" | "approximate" | "unknown") => void
}) {
  const [open, setOpen] = useState(false)
  const [pointerOpened, setPointerOpened] = useState(false)
  const wasPointer = usePointerIntent()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const dialogId = `${id}-dialog`
  const maxDate = parseIso(max) ?? new Date()
  const selectedDate = parseIso(dateValue)
  const maxIso = toIso(maxDate)
  const minIso = `${Math.min(MIN_YEAR, selectedDate?.getFullYear() ?? MIN_YEAR)}-01-01`
  const [view, setView] = useState(() => startOfMonth(selectedDate ?? maxDate))
  const [focused, setFocused] = useState(() => dateValue || toIso(maxDate))
  const [hour, setHour] = useState(() => {
    const parsed = parseTime(timeValue)
    return parsed?.hour ?? 12
  })
  const [minute, setMinute] = useState(() => {
    const parsed = parseTime(timeValue)
    return parsed?.minute ?? 0
  })
  const [draftDate, setDraftDate] = useState(dateValue)
  const [draftAccuracy, setDraftAccuracy] = useState(accuracy)

  const close = useCallback(() => setOpen(false), [])

  const openPicker = () => {
    const base = selectedDate ?? maxDate
    setView(startOfMonth(base))
    setFocused(selectedDate ? toIso(selectedDate) : toIso(maxDate))
    const parsed = parseTime(timeValue)
    setHour(parsed?.hour ?? 12)
    setMinute(parsed?.minute ?? 0)
    setDraftDate(dateValue)
    setDraftAccuracy(accuracy)
    setOpen(true)
  }

  const selectDate = (next: string) => {
    setDraftDate(next)
    setFocused(next)
  }

  const confirm = () => {
    if (draftDate) onChangeDate(draftDate)
    onChangeAccuracy(draftAccuracy)
    if (draftAccuracy !== "unknown") {
      onChangeTime(`${pad(hour)}:${pad(minute)}`)
    }
    setOpen(false)
  }

  const cancel = () => {
    setOpen(false)
  }

  const viewYear = view.getFullYear()
  const viewMonth = view.getMonth()
  const minYear = Math.min(MIN_YEAR, selectedDate?.getFullYear() ?? MIN_YEAR)
  const maxYear = maxDate.getFullYear()
  const years: number[] = []
  for (let year = maxYear; year >= minYear; year -= 1) years.push(year)

  const first = new Date(viewYear, viewMonth, 1, 12)
  const leading = (first.getDay() + 6) % 7
  const gridStart = addDays(first, -leading)
  const days = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index))

  const goToMonth = (year: number, month: number) => {
    const next = new Date(year, month, 1, 12)
    setView(next)
    setFocused(toIso(next))
  }

  const shiftMonth = (amount: number) => {
    goToMonth(viewYear, viewMonth + amount)
  }

  const focusDate = (next: Date) => {
    const nextIso = toIso(next)
    if (nextIso > maxIso || nextIso < minIso) return
    setFocused(nextIso)
    const nextView = startOfMonth(next)
    if (nextView.getFullYear() !== viewYear || nextView.getMonth() !== viewMonth) setView(nextView)
    window.requestAnimationFrame(() => {
      panelRef.current
        ?.querySelector<HTMLButtonElement>(`[data-date="${nextIso}"]`)
        ?.focus({ preventScroll: true })
    })
  }

  const onGridKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const iso = (event.target as HTMLElement).dataset.date
    if (!iso) return
    const current = parseIso(iso)
    if (!current) return
    let next: Date | null = null
    if (event.key === "ArrowLeft") next = addDays(current, -1)
    if (event.key === "ArrowRight") next = addDays(current, 1)
    if (event.key === "ArrowUp") next = addDays(current, -7)
    if (event.key === "ArrowDown") next = addDays(current, 7)
    if (!next) return
    event.preventDefault()
    focusDate(next)
  }

  const activeDateIso = open ? draftDate : dateValue
  const activeDate = parseIso(activeDateIso)
  const activeAccuracy = open ? draftAccuracy : accuracy
  const activeTime = open && activeAccuracy !== "unknown" ? `${pad(hour)}:${pad(minute)}` : timeValue
  const combinedLabel = activeDate
    ? `${formatDate(activeDate)}${activeAccuracy !== "unknown" ? ", " + (activeTime || `${pad(hour)}:${pad(minute)}`) : ""}`
    : "дата и время"

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`picker-trigger${activeDate ? "" : " is-empty"}${open ? " is-open" : ""} is-bare`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-labelledby={labelledBy}
        onClick={(event) => {
          setPointerOpened(event.detail > 0 || wasPointer())
          if (open) setOpen(false)
          else openPicker()
        }}
      >
        <span>{combinedLabel}</span>
      </button>
      <PickerLayer
        open={open}
        anchorRef={triggerRef}
        panelRef={panelRef}
        dialogId={dialogId}
        label="Выбор даты и времени рождения"
        pointerOpened={pointerOpened}
        onClose={close}
      >
        <div className="picker-head">
          <div className="picker-heading">
            <p className="picker-kicker">Дата и время рождения</p>
          </div>
          <button className="picker-close" type="button" aria-label="Закрыть" onClick={close}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="picker-combined-grid">
          <div className="picker-combined-date">
            <div className="calendar-nav">
              <button className="calendar-arrow" type="button" aria-label="Предыдущий месяц" onClick={() => shiftMonth(-1)}>
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <div className="calendar-title">
                <span className="calendar-select">
                  <select aria-label="Месяц" value={viewMonth} onChange={(e) => goToMonth(viewYear, Number(e.target.value))}>
                    {MONTHS.map((month, index) => (
                      <option key={month} value={index}>{month}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} aria-hidden="true" />
                </span>
                <span className="calendar-select calendar-year">
                  <select aria-label="Год" value={viewYear} onChange={(e) => goToMonth(Number(e.target.value), viewMonth)}>
                    {years.map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} aria-hidden="true" />
                </span>
              </div>
              <button className="calendar-arrow" type="button" aria-label="Следующий месяц" onClick={() => shiftMonth(1)}>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="calendar-weekdays" aria-hidden="true">
              {WEEKDAYS.map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>
            <div className="calendar-grid" onKeyDown={onGridKeyDown}>
              {days.map((day) => {
                const iso = toIso(day)
                const outside = day.getMonth() !== viewMonth
                const disabled = iso > maxIso || iso < minIso
                const selected = iso === activeDateIso
                return (
                  <button
                    key={iso}
                    type="button"
                    className={`calendar-day${outside ? " is-outside" : ""}${selected ? " is-selected" : ""}`}
                    data-date={iso}
                    tabIndex={iso === focused ? 0 : -1}
                    aria-label={formatDate(day)}
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => selectDate(iso)}
                  >
                    {day.getDate()}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="picker-combined-time">
            <div className="time-wheels">
              <TimeWheel label="Часы" max={23} value={hour} onChange={setHour} />
              <TimeWheel label="Минуты" max={59} value={minute} onChange={setMinute} />
            </div>
            <div className="sentence-accuracy" role="radiogroup" aria-label="Точность времени рождения">
              <span>точность</span>
              {(["exact", "approximate", "unknown"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={activeAccuracy === value}
                  className={activeAccuracy === value ? "is-active" : ""}
                  onClick={() => setDraftAccuracy(value)}
                >
                  {value === "exact" ? "точное" : value === "approximate" ? "± час" : "не знаю"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="picker-actions">
          <button className="picker-cancel" type="button" onClick={cancel}>
            Отмена
          </button>
          <button className="btn btn-primary picker-confirm" type="button" onClick={confirm}>
            Готово
          </button>
        </div>
      </PickerLayer>
    </>
  )
}
