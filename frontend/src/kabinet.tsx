import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { ArrowRight, ArrowUpRight, Check, Compass, Download, FileText, KeyRound, LogOut, ScrollText, Settings, ShieldCheck, Trash2, User } from 'lucide-react'
import { IMaskInput } from 'react-imask'
import {
  createPortrait,
  deleteAccount,
  deletePortrait,
  downloadPortraitPdf,
  exportAccount,
  fetchPortrait,
  listPortraits,
  savePortrait,
  updateEmail,
  updatePhone,
} from './api'
import { PortraitDocument } from './portrait-screen'
import { DestinyMatrixTool } from './destiny-matrix-tool'
import { TarotTool } from './tarot-tool'
import { OrderFlow } from './order-flow'
import { toBirthInput } from './portrait-form'
import { storePendingOrder } from './order-storage'
import { isValidEmail, isValidPhone, normalizeEmail } from './validation'
import type {
  PortraitDraft,
  PortraitPlan,
  PortraitResult,
  PortraitSummary,
  SessionUser,
} from './types'

function formatDate(value: string) {
  // Date-only values must stay in the user's calendar day, not shift to UTC.
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value
  try {
    return new Date(normalized).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
  } catch {
    return value
  }
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

const SIDEBAR_ITEMS = [
  { id: 'portrait', label: 'Портрет', title: 'Ваш портрет', lede: 'Заполните данные, проверьте их и выберите формат.', icon: ScrollText },
  { id: 'explore', label: 'Исследовать', title: 'Исследовать себя', lede: 'Дополнительный язык самоисследования — бесплатно, без оплаты и регистрации портрета.', icon: Compass },
  { id: 'profile', label: 'Личные данные', title: 'Личные данные', lede: 'Редактируйте имя, email и настройки профиля.', icon: User },
  { id: 'security', label: 'Безопасность', title: 'Безопасность', lede: 'Смена пароля, двухфакторная аутентификация и управление сессиями.', icon: KeyRound },
  { id: 'settings', label: 'Настройки', title: 'Настройки', lede: 'Настройки уведомлений, темы, языка и экспорта данных.', icon: Settings },
] as const

export function Kabinet({
  refreshKey,
  user,
  initialSection = 'portrait',
  draft,
  onDraftClear,
  onCreated,
  onOpen,
  onCheckout,
  onLogout,
  onDeleted,
  onUserChange,
}: {
  refreshKey: number
  user: SessionUser | null
  initialSection?: 'portrait' | 'explore'
  draft: PortraitDraft | null
  onDraftClear: () => void
  onCreated: (result: PortraitResult, id?: string) => void
  onOpen: (result: PortraitResult, id?: string) => void
  onCheckout: () => void
  onLogout: () => Promise<void>
  onDeleted: () => void
  onUserChange?: (user: SessionUser) => void
}) {
  const [items, setItems] = useState<PortraitSummary[]>([])
  const [latest, setLatest] = useState<PortraitResult | null>(null)
  const [latestId, setLatestId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [rowBusy, setRowBusy] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState<'export' | 'delete' | 'logout' | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [primaryBusy, setPrimaryBusy] = useState(false)
  const [flowKey, setFlowKey] = useState(0)
  const [upgradeDraft, setUpgradeDraft] = useState<PortraitDraft | null>(null)

  // Only the explicit "upgrade" action reuses saved subject data. A new portrait
  // always starts from an empty form, so nothing leaks from an earlier reading.
  const latestDraft = useMemo<PortraitDraft | null>(
    () =>
      latest?.subject
        ? {
            name: latest.numerology?.names?.full?.writing ?? latest.subject.name,
            nameShort: latest.numerology?.names?.short?.writing ?? '',
            nameLatin:
              latest.numerology?.names?.latin?.writing ?? latest.subject.name_latin ?? '',
            namePrimary: (['full', 'short', 'latin'] as const).includes(
              latest.numerology?.primary_name as PortraitDraft['namePrimary'],
            )
              ? (latest.numerology.primary_name as PortraitDraft['namePrimary'])
              : 'full',
            birthDate: latest.subject.birth_date,
            birthTime: latest.subject.birth_time ?? '',
            place:
              latest.subject.latitude != null &&
              latest.subject.longitude != null &&
              latest.subject.tz_id
                ? {
                    label: latest.subject.place_label ?? '',
                    lat: latest.subject.latitude,
                    lon: latest.subject.longitude,
                    tz_id: latest.subject.tz_id,
                    place_id: '',
                  }
                : null,
            timeAccuracy: latest.subject.time_accuracy,
            consent: true,
          }
        : null,
    [latest],
  )
  const [activeSidebar, setActiveSidebar] = useState<'portrait' | 'explore' | 'profile' | 'security' | 'settings'>('portrait')
  const [exploreTool, setExploreTool] = useState<'matrix' | 'tarot'>('matrix')
  useEffect(() => {
    setActiveSidebar(initialSection)
  }, [initialSection])
  useEffect(() => {
    setProfilePhone(user?.phone ?? '')
    setProfileEmail(user?.email ?? '')
  }, [user])
  const [profilePhone, setProfilePhone] = useState(user?.phone ?? '')
  const [profileEmail, setProfileEmail] = useState(user?.email ?? '')
  const [profileBusy, setProfileBusy] = useState<'phone' | 'email' | 'vk' | 'yandex' | null>(null)
  const [profileMessage, setProfileMessage] = useState('')
  const [profileError, setProfileError] = useState('')
  const [emailError, setEmailError] = useState('')
  const [phoneError, setPhoneError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const portraits = await listPortraits()
      setItems(portraits)
      if (portraits[0]) {
        try {
          const result = await fetchPortrait(portraits[0].id)
          setLatest(result)
          setLatestId(portraits[0].id)
        } catch {
          setLatest(null)
          setLatestId(null)
        }
      } else {
        setLatest(null)
        setLatestId(null)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось открыть кабинет.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const calculate = async (
    next: PortraitDraft,
    _plan: PortraitPlan,
    replaceId?: string | null,
  ) => {
    setCreating(true)
    setError('')
    setMessage('')
    try {
      // One portrait per account: unless the account is explicitly exempt,
      // every recalculation overwrites the existing row instead of adding one.
      const targetId =
        replaceId ?? (user?.entitlement === 'extended' ? undefined : latestId ?? undefined)
      const createdAt =
        targetId && latest?.order?.created_at
          ? latest.order.created_at
          : new Date().toISOString()
      const result = await createPortrait(toBirthInput(next))
      // The server decides the paid/free cut; a chosen tier is only a checkout intent.
      const calculatedPlan = result.order?.plan ?? 'free'
      const withOrder: PortraitResult = {
        ...result,
        order: { ...(result.order ?? {}), plan: calculatedPlan, created_at: createdAt },
      }
      const saved = await savePortrait(withOrder, targetId)
      onDraftClear()
      setUpgradeDraft(null)
      onCreated(withOrder, saved.id)
      setLatest(withOrder)
      setLatestId(saved.id)
      setFlowKey((current) => current + 1)
      setMessage(
        targetId
          ? 'Портрет пересчитан и сохранён в кабинете.'
          : 'Портрет готов и сохранён в кабинете.',
      )
      try {
        setItems(await listPortraits())
      } catch {
        // The fresh portrait is already shown; the list can refresh later.
      }
      window.setTimeout(() => {
        document.getElementById('kabinet-portrait')?.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'start',
        })
      }, 120)
    } finally {
      setCreating(false)
    }
  }

  const changePrimary = async (result: PortraitResult, primary: string) => {
    if (primaryBusy || !result.subject) return
    const names = result.numerology?.names ?? {}
    const subject = result.subject
    const value = (['full', 'short', 'latin'] as const).includes(
      primary as PortraitDraft['namePrimary'],
    )
      ? (primary as PortraitDraft['namePrimary'])
      : 'full'
    const draft: PortraitDraft = {
      name: names.full?.writing ?? subject.name,
      nameShort: names.short?.writing ?? '',
      nameLatin: names.latin?.writing ?? subject.name_latin ?? '',
      namePrimary: value,
      birthDate: subject.birth_date,
      birthTime: subject.birth_time ?? '',
      place:
        subject.latitude != null && subject.longitude != null && subject.tz_id
          ? {
              label: subject.place_label ?? '',
              lat: subject.latitude,
              lon: subject.longitude,
              tz_id: subject.tz_id,
              place_id: '',
            }
          : null,
      timeAccuracy: subject.time_accuracy,
      consent: true,
    }
    setPrimaryBusy(true)
    setError('')
    try {
      await calculate(draft, result.order?.plan ?? 'free', latestId)
      setMessage('Основное написание имени изменено. Портрет пересчитан и сохранён.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сменить написание имени.')
    } finally {
      setPrimaryBusy(false)
    }
  }

  const checkout = (next: PortraitDraft, plan: PortraitPlan) => {
    if (plan === 'free') return
    storePendingOrder({
      draft: next,
      plan,
      created_at: new Date().toISOString(),
      approximateHours: latest?.subject?.approximate_hours,
    })
    onCheckout()
  }

  const startUpgrade = () => {
    if (!latestDraft) return
    setUpgradeDraft(latestDraft)
    setFlowKey((current) => current + 1)
    window.setTimeout(() => {
      document.getElementById('order-progress')?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      })
    }, 80)
  }

  const openPortrait = async (summary: PortraitSummary) => {
    setRowBusy(summary.id)
    setError('')
    try {
      const result = await fetchPortrait(summary.id)
      onOpen(result, summary.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось открыть портрет.')
    } finally {
      setRowBusy(null)
    }
  }

  const download = async (summary: PortraitSummary) => {
    setRowBusy(summary.id)
    setError('')
    try {
      const blob = await downloadPortraitPdf(summary.id)
      saveBlob(blob, 'forma-portrait-' + summary.id + '.pdf')
      setMessage('PDF скачан.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось скачать PDF.')
    } finally {
      setRowBusy(null)
    }
  }

  const remove = async (summary: PortraitSummary) => {
    if (!window.confirm('Удалить портрет? Восстановить его будет нельзя.')) return
    setRowBusy(summary.id)
    setError('')
    try {
      await deletePortrait(summary.id)
      setItems((current) => current.filter((item) => item.id !== summary.id))
      if (latestId === summary.id) {
        setLatest(null)
        setLatestId(null)
      }
      setMessage('Портрет удалён.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось удалить портрет.')
    } finally {
      setRowBusy(null)
    }
  }

  const exportAll = async () => {
    setActionBusy('export')
    setError('')
    try {
      const blob = await exportAccount()
      saveBlob(blob, 'forma-data.json')
      setMessage('Выгрузка всех данных скачана.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось выгрузить данные.')
    } finally {
      setActionBusy(null)
    }
  }

  const removeAccount = async () => {
    const first = window.confirm(
      'Удалить аккаунт вместе со всеми портретами? Это действие нельзя отменить.',
    )
    if (!first) return
    const second = window.confirm(
      'Вы уверены? Все портреты и данные будут удалены навсегда. Подтвердите ещё раз.',
    )
    if (!second) return
    setActionBusy('delete')
    setError('')
    try {
      await deleteAccount()
      onDeleted()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось удалить аккаунт.')
      setActionBusy(null)
    }
  }

  const renderPortraitSection = () => {
    const unlimitedAccount = user?.entitlement === 'extended'
    const showOrderFlow =
      !loading && (!latestId || unlimitedAccount || Boolean(upgradeDraft) || Boolean(draft))

    return (
    <section className="kabinet-section" id="kabinet-panel-portrait" role="tabpanel" aria-labelledby="kabinet-tab-portrait" hidden={activeSidebar !== 'portrait'}>
      <div id="order-progress">
        {loading ? (
          <p className="kabinet-loading">Загружаем сохранённые портреты…</p>
        ) : showOrderFlow ? (
          <OrderFlow
            key={flowKey}
            initialDraft={upgradeDraft ?? draft}
            namePlaceholder="Ваше имя"
            entitlement={user?.entitlement}
            busy={creating}
            error={error}
            onSubmit={calculate}
            onCheckout={checkout}
          />
        ) : (
          <div className="single-portrait-panel">
            <p className="eyebrow">Один портрет на аккаунт</p>
            <h2>Создать ещё портрет</h2>
            <p>
              В аккаунте уже сохранён один портрет. Пересчёт обновит его, а не создаст второй.
            </p>
            <button
              className="btn btn-primary"
              type="button"
              disabled={!latestDraft}
              onClick={startUpgrade}
            >
              Пересчитать портрет <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {message && (
        <p className="inline-alert is-success kabinet-message" role="status">
          <ShieldCheck size={16} aria-hidden="true" /> {message}
        </p>
      )}
      {latest && (
        <section className="kabinet-portrait" id="kabinet-portrait" aria-labelledby="saved-portrait-title">
          <div className="kabinet-portrait-head">
            <div>
              <p className="eyebrow">Готовый портрет</p>
              <h2 id="saved-portrait-title">{latest.subject?.name || latest.numerology.primary_writing}</h2>
            </div>
            <div className="kabinet-portrait-actions">
              <button className="btn btn-quiet" type="button" onClick={() => onOpen(latest, latestId ?? undefined)}>
                Открыть полностью <ArrowUpRight size={16} aria-hidden="true" />
              </button>
              {latestId && (
                <>
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => void download({ id: latestId } as PortraitSummary)}
                    disabled={rowBusy === latestId}
                    aria-busy={rowBusy === latestId}
                    aria-label="Скачать PDF"
                  >
                    <Download size={18} aria-hidden="true" />
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => void remove({ id: latestId } as PortraitSummary)}
                    disabled={rowBusy === latestId}
                    aria-label="Удалить портрет"
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>
          <PortraitDocument
            result={latest}
            portraitId={latestId}
            embedded
            onUpgrade={startUpgrade}
            onChangePrimary={(primary) => void changePrimary(latest, primary)}
          />
        </section>
      )}

      {items.length > 0 && (
        <section className="kabinet-history" aria-labelledby="history-title">
          <div className="section-head">
            <div>
              <p className="eyebrow">Архив</p>
              <h2 id="history-title">Все портреты</h2>
            </div>
          </div>
          <ul className="portrait-list">
            {items.map((item) => (
              <li className="portrait-row" key={item.id}>
                <button className="portrait-open" type="button" onClick={() => void openPortrait(item)} disabled={rowBusy === item.id}>
                  <span className="portrait-date">{formatDate(item.created_at)}</span>
                  <strong>{item.title}</strong>
                  <small className="portrait-birth">
                    {item.birth_date ? `Дата рождения: ${formatDate(item.birth_date)}` : 'Дата рождения не указана'}
                  </small>
                  <small>{item.design_type ?? item.sun_sign ?? 'Портрет'}</small>
                </button>
                <div className="portrait-tools">
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => void download(item)}
                    disabled={rowBusy === item.id}
                    aria-busy={rowBusy === item.id}
                    aria-label="Скачать PDF"
                  >
                    <FileText size={17} aria-hidden="true" />
                  </button>
                  <button className="icon-button" type="button" onClick={() => void remove(item)} disabled={rowBusy === item.id} aria-label="Удалить портрет">
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
    )
  }

  // Матрица работает только с датой: подставляем её из уже сохранённых данных
  // кабинета, не отправляя профиль в расчёт и ничего не перезаписывая.
  const profileBirthDate =
    latest?.subject?.birth_date ||
    draft?.birthDate ||
    items.find((item) => item.birth_date)?.birth_date ||
    ''

  const onExploreKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: 'matrix' | 'tarot' | null = null
    if (event.key === 'ArrowRight') next = exploreTool === 'matrix' ? 'tarot' : 'matrix'
    if (event.key === 'ArrowLeft') next = exploreTool === 'matrix' ? 'tarot' : 'matrix'
    if (event.key === 'Home') next = 'matrix'
    if (event.key === 'End') next = 'tarot'
    if (!next) return
    event.preventDefault()
    setExploreTool(next)
    document.querySelector<HTMLButtonElement>(`[data-explore-tab="${next}"]`)?.focus()
  }

  const renderExploreSection = () => (
    <section className="kabinet-section kabinet-explore" id="kabinet-panel-explore" role="tabpanel" aria-labelledby="kabinet-tab-explore" hidden={activeSidebar !== 'explore'}>
      <div className="section-head">
        <p>
          Матрица судьбы читает дату как жизненные темы. Таро работает с вопросом и выпавшими
          картами. Это два отдельных языка: они не участвуют в трёх системах Forma и не меняют
          основной портрет.
        </p>
      </div>
      <div className="explore-switch" role="tablist" aria-label="Инструменты исследования" aria-orientation="horizontal" onKeyDown={onExploreKeyDown}>
        <button
          type="button"
          id="kabinet-explore-tab-matrix"
          role="tab"
          aria-selected={exploreTool === 'matrix'}
          aria-controls="kabinet-explore-panel-matrix"
          data-explore-tab="matrix"
          tabIndex={exploreTool === 'matrix' ? 0 : -1}
          onClick={() => setExploreTool('matrix')}
        >
          Матрица судьбы
        </button>
        <button
          type="button"
          id="kabinet-explore-tab-tarot"
          role="tab"
          aria-selected={exploreTool === 'tarot'}
          aria-controls="kabinet-explore-panel-tarot"
          data-explore-tab="tarot"
          tabIndex={exploreTool === 'tarot' ? 0 : -1}
          onClick={() => setExploreTool('tarot')}
        >
          Таро
        </button>
      </div>
      <div
        id="kabinet-explore-panel-matrix"
        role="tabpanel"
        aria-labelledby="kabinet-explore-tab-matrix"
        hidden={exploreTool !== 'matrix'}
      >
        <DestinyMatrixTool initialDate={profileBirthDate} />
      </div>
      <div
        id="kabinet-explore-panel-tarot"
        role="tabpanel"
        aria-labelledby="kabinet-explore-tab-tarot"
        hidden={exploreTool !== 'tarot'}
      >
        {user ? <TarotTool user={user} /> : null}
      </div>
    </section>
  )

  const savedEmail = user?.email ?? ''
  const savedPhone = user?.phone ?? ''
  const emailDirty = normalizeEmail(profileEmail) !== normalizeEmail(savedEmail)
  const phoneDirty = profilePhone !== savedPhone
  const emailValid = isValidEmail(profileEmail)
  const phoneValid = isValidPhone(profilePhone)

  const savePhone = async () => {
    if (!phoneValid) {
      setPhoneError('Введите номер полностью: +7 (999) 123-45-67.')
      return
    }
    if (!phoneDirty) return
    setProfileBusy('phone')
    setProfileError('')
    setProfileMessage('')
    setPhoneError('')
    try {
      const updated = await updatePhone(profilePhone)
      onUserChange?.(updated)
      setProfileMessage('Номер телефона обновлён.')
    } catch (cause) {
      setPhoneError(cause instanceof Error ? cause.message : 'Не удалось обновить номер.')
    } finally {
      setProfileBusy(null)
    }
  }

  const saveEmail = async () => {
    if (!emailValid) {
      setEmailError('Введите корректный email, например name@example.com.')
      return
    }
    if (!emailDirty) return
    setProfileBusy('email')
    setProfileError('')
    setProfileMessage('')
    setEmailError('')
    try {
      const updated = await updateEmail(normalizeEmail(profileEmail))
      onUserChange?.(updated)
      setProfileMessage('Email обновлён.')
    } catch (cause) {
      setEmailError(cause instanceof Error ? cause.message : 'Не удалось обновить email.')
    } finally {
      setProfileBusy(null)
    }
  }

  const validateEmailOnBlur = () => {
    if (profileEmail.trim() && !emailValid) {
      setEmailError('Введите корректный email, например name@example.com.')
    } else {
      setEmailError('')
    }
  }

  const validatePhoneOnBlur = () => {
    if (profilePhone.trim() && !phoneValid) {
      setPhoneError('Введите номер полностью: +7 (999) 123-45-67.')
    } else {
      setPhoneError('')
    }
  }

  const connectProvider = (provider: 'yandex' | 'vk') => {
    window.location.href = `/api/auth/oauth/${provider}/start?link=1`
  }

  const renderProfileSection = () => (
    <section className="kabinet-section" id="kabinet-panel-profile" role="tabpanel" aria-labelledby="kabinet-tab-profile" hidden={activeSidebar !== 'profile'}>
      {profileMessage && (
        <p className="inline-alert is-success kabinet-message" role="status">{profileMessage}</p>
      )}
      {profileError && (
        <p className="inline-alert" role="alert">{profileError}</p>
      )}

      <div className="profile-card">
        <div className="profile-row">
          <label className="field-group" htmlFor="profile-email">
            <span className="field-label">Email</span>
            <span className={`input-wrap profile-input-wrap ${emailError ? 'has-error' : ''}`}>
              <input
                id="profile-email"
                type="email"
                value={profileEmail}
                onChange={(event) => {
                  setProfileEmail(event.target.value)
                  setEmailError('')
                }}
                onBlur={validateEmailOnBlur}
                autoComplete="off"
                maxLength={254}
                placeholder="email@example.com"
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? 'profile-email-error' : undefined}
              />
              {!emailDirty && emailValid && (
                <span className="profile-check" aria-hidden="true">
                  <Check size={12} strokeWidth={2.6} />
                </span>
              )}
            </span>
            {emailError && (
              <span className="field-error" id="profile-email-error" role="alert">{emailError}</span>
            )}
          </label>
          <button
            className="btn btn-quiet"
            type="button"
            onClick={() => void saveEmail()}
            disabled={!emailDirty || !emailValid || profileBusy !== null}
          >
            {profileBusy === 'email' ? 'Сохраняем…' : 'Сохранить email'}
          </button>
        </div>

        <div className="profile-row">
          <label className="field-group" htmlFor="profile-phone">
            <span className="field-label">Телефон</span>
            <span className={`input-wrap profile-input-wrap ${phoneError ? 'has-error' : ''}`}>
              <IMaskInput
                id="profile-phone"
                mask="+7 (000) 000-00-00"
                value={profilePhone}
                onAccept={(value: string) => {
                  setProfilePhone(value)
                  setPhoneError('')
                }}
                onBlur={validatePhoneOnBlur}
                autoComplete="off"
                placeholder="+7 (999) 123-45-67"
                aria-invalid={phoneError ? true : undefined}
                aria-describedby={phoneError ? 'profile-phone-error' : undefined}
              />
              {!phoneDirty && phoneValid && (
                <span className="profile-check" aria-hidden="true">
                  <Check size={12} strokeWidth={2.6} />
                </span>
              )}
            </span>
            {phoneError && (
              <span className="field-error" id="profile-phone-error" role="alert">{phoneError}</span>
            )}
          </label>
          <button
            className="btn btn-quiet"
            type="button"
            onClick={() => void savePhone()}
            disabled={!phoneDirty || !phoneValid || profileBusy !== null}
          >
            {profileBusy === 'phone' ? 'Сохраняем…' : 'Сохранить телефон'}
          </button>
        </div>

        {(['yandex', 'vk'] as const).map((provider) => (
          <div className="profile-row profile-row--provider" key={provider}>
            <div>
              <span className="field-label">{provider === 'yandex' ? 'Яндекс' : 'VK'}</span>
              <p className="field-hint">
                {user?.linked_providers?.includes(provider)
                  ? `${provider === 'yandex' ? 'Яндекс' : 'VK'} подключён к аккаунту.`
                  : `Подключите ${provider === 'yandex' ? 'Яндекс' : 'VK'}, чтобы входить через него.`}
              </p>
            </div>
            {!user?.linked_providers?.includes(provider) && (
              <button
                className="btn btn-quiet"
                type="button"
                onClick={() => connectProvider(provider)}
                disabled={profileBusy === provider}
              >
                Подключить {provider === 'yandex' ? 'Яндекс' : 'VK'}
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  )

  const renderSecuritySection = () => (
    <section className="kabinet-section" id="kabinet-panel-security" role="tabpanel" aria-labelledby="kabinet-tab-security" hidden={activeSidebar !== 'security'}>
      <div className="empty-card">
        <p>Раздел в разработке. Здесь будет смена пароля, двухфакторная аутентификация и управление сессиями.</p>
      </div>
    </section>
  )

  const renderSettingsSection = () => (
    <section className="kabinet-section" id="kabinet-panel-settings" role="tabpanel" aria-labelledby="kabinet-tab-settings" hidden={activeSidebar !== 'settings'}>
      <div className="empty-card">
        <p>Раздел в разработке. Здесь будут настройки уведомлений, темы и языка.</p>
      </div>

      <div className="settings-actions">
        <div className="settings-action">
          <div>
            <strong>Скачать все данные</strong>
            <p className="field-hint">Выгрузка всех портретов и данных аккаунта в JSON.</p>
          </div>
          <button className="btn btn-quiet" type="button" onClick={() => void exportAll()} disabled={actionBusy === 'export'}>
            {actionBusy === 'export' ? 'Готовим…' : 'Скачать'}
          </button>
        </div>
      </div>

      <div className="danger-zone">
        <div className="danger-zone-head">
          <strong>Опасная зона</strong>
          <p className="field-hint">Удаление аккаунта необратимо: все портреты и данные будут стёрты.</p>
        </div>
        <button className="btn btn-danger btn-block" type="button" onClick={() => void removeAccount()} disabled={actionBusy === 'delete'}>
          {actionBusy === 'delete' ? 'Удаляем…' : 'Удалить аккаунт'}
        </button>
      </div>
    </section>
  )

  const activeItem = SIDEBAR_ITEMS.find(item => item.id === activeSidebar)!

  const onSidebarKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = SIDEBAR_ITEMS.findIndex(item => item.id === activeSidebar)
    let nextIndex: number | null = null
    if (event.key === 'ArrowDown') nextIndex = (index + 1) % SIDEBAR_ITEMS.length
    if (event.key === 'ArrowUp') nextIndex = (index - 1 + SIDEBAR_ITEMS.length) % SIDEBAR_ITEMS.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = SIDEBAR_ITEMS.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    const next = SIDEBAR_ITEMS[nextIndex]
    setActiveSidebar(next.id)
    document.querySelector<HTMLButtonElement>(`[data-sidebar-tab="${next.id}"]`)?.focus()
  }

  return (
    <main className="kabinet kabinet-shell">
      <div className="kabinet-layout">
        <aside className="kabinet-sidebar" aria-label="Навигация кабинета">
          <div className="kabinet-sidebar-list" role="tablist" aria-label="Разделы кабинета" aria-orientation="vertical">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon
              const isActive = activeSidebar === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={`kabinet-tab-${item.id}`}
                  data-sidebar-tab={item.id}
                  aria-label={item.label}
                  aria-selected={isActive}
                  aria-controls={`kabinet-panel-${item.id}`}
                  tabIndex={isActive ? 0 : -1}
                  className={`kabinet-sidebar-item ${isActive ? 'is-active' : ''}`}
                  onClick={() => setActiveSidebar(item.id as typeof activeSidebar)}
                  onKeyDown={onSidebarKeyDown}
                >
                  <Icon className="kabinet-sidebar-icon" aria-hidden="true" size={22} />
                  <span className="kabinet-sidebar-label">{item.label}</span>
                </button>
              )
            })}
          </div>
        </aside>

        <div className="kabinet-main">
          {activeSidebar !== 'portrait' && (
            <header className="kabinet-head">
              <h1>{activeItem.title}</h1>
              <p className="kabinet-lede">
                {activeItem.lede}
              </p>
            </header>
          )}

          {renderPortraitSection()}
          {renderExploreSection()}
          {renderProfileSection()}
          {renderSecuritySection()}
          {renderSettingsSection()}

          <footer className="kabinet-account">
            <button className="btn btn-quiet" type="button" onClick={() => void onLogout()} disabled={actionBusy === 'logout'}>
              <LogOut size={16} aria-hidden="true" /> Выйти
            </button>
          </footer>
        </div>
      </div>
    </main>
  )
}
