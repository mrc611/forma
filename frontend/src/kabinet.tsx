import { useCallback, useEffect, useState } from 'react'
import { ArrowUpRight, Download, FileText, KeyRound, LogOut, Pencil, ScrollText, Settings, ShieldCheck, Trash2, User } from 'lucide-react'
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
import { OrderFlow } from './order-flow'
import { toBirthInput } from './portrait-form'
import { storePendingOrder } from './order-storage'
import type {
  PortraitDraft,
  PortraitPlan,
  PortraitResult,
  PortraitSummary,
  SessionUser,
} from './types'

function formatDate(value: string) {
  try {
    return new Date(value).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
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
  { id: 'profile', label: 'Личные данные', title: 'Личные данные', lede: 'Редактируйте имя, email и настройки профиля.', icon: User },
  { id: 'security', label: 'Безопасность', title: 'Безопасность', lede: 'Смена пароля, двухфакторная аутентификация и управление сессиями.', icon: KeyRound },
  { id: 'settings', label: 'Настройки', title: 'Настройки', lede: 'Настройки уведомлений, темы, языка и экспорта данных.', icon: Settings },
] as const

export function Kabinet({
  refreshKey,
  user,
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
  const [flowKey, setFlowKey] = useState(0)
  const [upgradeDraft, setUpgradeDraft] = useState<PortraitDraft | null>(null)
  const [activeSidebar, setActiveSidebar] = useState<'portrait' | 'profile' | 'security' | 'settings'>('portrait')
  useEffect(() => {
    setProfilePhone(user?.phone ?? '')
    setProfileEmail(user?.email ?? '')
  }, [user])
  const [profilePhone, setProfilePhone] = useState(user?.phone ?? '')
  const [profileEmail, setProfileEmail] = useState(user?.email ?? '')
  const [profileBusy, setProfileBusy] = useState<'phone' | 'email' | 'vk' | null>(null)
  const [editingField, setEditingField] = useState<'phone' | 'email' | null>(null)
  const [profileMessage, setProfileMessage] = useState('')
  const [profileError, setProfileError] = useState('')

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

  const calculate = async (next: PortraitDraft, plan: PortraitPlan) => {
    setCreating(true)
    setError('')
    setMessage('')
    try {
      const result = await createPortrait(toBirthInput(next))
      const withOrder: PortraitResult = {
        ...result,
        order: { plan, created_at: new Date().toISOString() },
      }
      const saved = await savePortrait(withOrder)
      onDraftClear()
      setUpgradeDraft(null)
      onCreated(withOrder, saved.id)
      setLatest(withOrder)
      setLatestId(saved.id)
      setFlowKey((current) => current + 1)
      setMessage('Портрет готов и сохранён в кабинете.')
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

  const checkout = (next: PortraitDraft, plan: PortraitPlan) => {
    if (plan === 'free') return
    storePendingOrder({
      draft: next,
      plan,
      created_at: new Date().toISOString(),
    })
    onCheckout()
  }

  const startUpgrade = () => {
    const subject = latest?.subject
    if (!subject) return
    const place =
      subject.latitude != null && subject.longitude != null && subject.tz_id
        ? {
            label: subject.place_label ?? '',
            lat: subject.latitude,
            lon: subject.longitude,
            tz_id: subject.tz_id,
            place_id: '',
          }
        : null
    setUpgradeDraft({
      name: subject.name,
      nameLatin: subject.name_latin ?? '',
      birthDate: subject.birth_date,
      birthTime: subject.birth_time ?? '',
      place,
      timeAccuracy: subject.time_accuracy,
      consent: true,
    })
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

  const renderPortraitSection = () => (
    <section className="kabinet-section" id="kabinet-panel-portrait" role="tabpanel" aria-labelledby="kabinet-tab-portrait" hidden={activeSidebar !== 'portrait'}>
      <OrderFlow
        key={flowKey}
        initialDraft={upgradeDraft ?? draft}
        entitlement={user?.entitlement}
        busy={creating}
        error={error}
        onSubmit={calculate}
        onCheckout={checkout}
      />

      {message && (
        <p className="inline-alert kabinet-message" role="status">
          <ShieldCheck size={16} aria-hidden="true" /> {message}
        </p>
      )}
      {loading && <p className="kabinet-loading">Загружаем сохранённые портреты…</p>}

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
                <button className="icon-button" type="button" onClick={() => void download({ id: latestId } as PortraitSummary)} aria-label="Скачать PDF">
                  <Download size={18} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <PortraitDocument result={latest} embedded onUpgrade={startUpgrade} />
        </section>
      )}

      {items.length > 1 && (
        <section className="kabinet-history" aria-labelledby="history-title">
          <div className="section-head">
            <div>
              <p className="eyebrow">Архив</p>
              <h2 id="history-title">Другие портреты</h2>
            </div>
          </div>
          <ul className="portrait-list">
            {items.map((item) => (
              <li className="portrait-row" key={item.id}>
                <button className="portrait-open" type="button" onClick={() => void openPortrait(item)} disabled={rowBusy === item.id}>
                  <span className="portrait-date">{formatDate(item.created_at)}</span>
                  <strong>{item.title}</strong>
                  <small>{item.design_type ?? item.sun_sign ?? 'Портрет'}</small>
                </button>
                <div className="portrait-tools">
                  <button className="icon-button" type="button" onClick={() => void download(item)} disabled={rowBusy === item.id} aria-label="Скачать PDF">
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

  const savePhone = async () => {
    setProfileBusy('phone')
    setProfileError('')
    setProfileMessage('')
    try {
      const updated = await updatePhone(profilePhone)
      onUserChange?.(updated)
      setProfileMessage('Номер телефона обновлён.')
    } catch (cause) {
      setProfileError(cause instanceof Error ? cause.message : 'Не удалось обновить номер.')
    } finally {
      setProfileBusy(null)
    }
  }

  const saveEmail = async () => {
    setProfileBusy('email')
    setProfileError('')
    setProfileMessage('')
    try {
      const updated = await updateEmail(profileEmail)
      onUserChange?.(updated)
      setProfileMessage('Email обновлён.')
    } catch (cause) {
      setProfileError(cause instanceof Error ? cause.message : 'Не удалось обновить email.')
    } finally {
      setProfileBusy(null)
    }
  }

  const connectVk = () => {
    window.location.href = '/api/auth/oauth/vk/start?link=1'
  }

  const renderProfileSection = () => (
    <section className="kabinet-section" id="kabinet-panel-profile" role="tabpanel" aria-labelledby="kabinet-tab-profile" hidden={activeSidebar !== 'profile'}>
      {profileMessage && (
        <p className="inline-alert kabinet-message" role="status">{profileMessage}</p>
      )}
      {profileError && (
        <p className="inline-alert" role="alert">{profileError}</p>
      )}

      <div className="profile-card">
        <div className="profile-row">
          <label className="field-group" htmlFor="profile-email">
            <span className="field-label">Email</span>
            <span className="input-wrap profile-input-wrap">
              <input
                id="profile-email"
                type="email"
                value={profileEmail}
                onChange={(event) => setProfileEmail(event.target.value)}
                onBlur={() => { if (editingField === 'email') { void saveEmail(); setEditingField(null) } }}
                readOnly={editingField !== 'email'}
                autoComplete="email"
                maxLength={254}
              />
              <button
                type="button"
                className="profile-edit-btn"
                aria-label="Редактировать email"
                onClick={() => setEditingField('email')}
              >
                <Pencil size={15} aria-hidden="true" />
              </button>
            </span>
          </label>
          {editingField === 'email' && (
            <button className="btn btn-quiet" type="button" onClick={() => { void saveEmail(); setEditingField(null) }} disabled={profileBusy === 'email'}>
              {profileBusy === 'email' ? 'Сохраняем…' : 'Сохранить'}
            </button>
          )}
        </div>

        <div className="profile-row">
          <label className="field-group" htmlFor="profile-phone">
            <span className="field-label">Телефон</span>
            <span className="input-wrap profile-input-wrap">
              <input
                id="profile-phone"
                type="tel"
                value={profilePhone}
                onChange={(event) => setProfilePhone(event.target.value)}
                onBlur={() => { if (editingField === 'phone') { void savePhone(); setEditingField(null) } }}
                readOnly={editingField !== 'phone'}
                autoComplete="tel"
                maxLength={32}
                placeholder="+7 999 123-45-67"
              />
              <button
                type="button"
                className="profile-edit-btn"
                aria-label="Редактировать телефон"
                onClick={() => setEditingField('phone')}
              >
                <Pencil size={15} aria-hidden="true" />
              </button>
            </span>
          </label>
          {editingField === 'phone' && (
            <button className="btn btn-quiet" type="button" onClick={() => { void savePhone(); setEditingField(null) }} disabled={profileBusy === 'phone'}>
              {profileBusy === 'phone' ? 'Сохраняем…' : 'Сохранить'}
            </button>
          )}
        </div>

        <div className="profile-row profile-row--provider">
          <div>
            <span className="field-label">VK</span>
            <p className="field-hint">
              {user?.linked_providers?.includes('vk')
                ? 'VK подключён к аккаунту.'
                : 'Подключите VK, чтобы входить через него.'}
            </p>
          </div>
          {!user?.linked_providers?.includes('vk') && (
            <button className="btn btn-quiet" type="button" onClick={connectVk} disabled={profileBusy === 'vk'}>
              Подключить VK
            </button>
          )}
        </div>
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

  return (
    <main className="kabinet">
      <div className="kabinet-layout">
        <aside className="kabinet-sidebar" aria-label="Навигация кабинета">
          <nav className="kabinet-sidebar-list" role="navigation">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon
              const isActive = activeSidebar === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`kabinet-panel-${item.id}`}
                  tabIndex={isActive ? 0 : -1}
                  className={`kabinet-sidebar-item ${isActive ? 'is-active' : ''}`}
                  onClick={() => setActiveSidebar(item.id as typeof activeSidebar)}
                >
                  <Icon className="kabinet-sidebar-icon" aria-hidden="true" size={22} />
                  <span className="kabinet-sidebar-label">{item.label}</span>
                </button>
              )
            })}
          </nav>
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
