import { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Download,
  FileText,
  LoaderCircle,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import {
  deleteAccount,
  deletePortrait,
  downloadPortraitPdf,
  exportAccount,
  fetchAccount,
  fetchPortrait,
  listPortraits,
} from './api'
import type { PortraitResult, PortraitSummary, SessionUser } from './types'

const LEVEL_LABEL: Record<string, string> = {
  basic: 'базовый',
  extended: 'расширенный',
}

const TYPE_LABEL: Record<string, string> = {
  generator: 'Генератор',
  manifesting_generator: 'Манифестирующий генератор',
  manifestor: 'Манифестор',
  projector: 'Проектор',
  reflector: 'Рефлектор',
}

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

export function Kabinet({
  user,
  refreshKey,
  onOpen,
  onNew,
  onLogout,
  onDeleted,
}: {
  user: SessionUser
  refreshKey: number
  onOpen: (result: PortraitResult) => void
  onNew: () => void
  onLogout: () => Promise<void>
  onDeleted: () => void
}) {
  const [items, setItems] = useState<PortraitSummary[]>([])
  const [count, setCount] = useState(0)
  const [sessionDays, setSessionDays] = useState(30)
  const [storageReady, setStorageReady] = useState(true)
  const [loading, setLoading] = useState(true)
  const [rowBusy, setRowBusy] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState<'export' | 'delete' | 'logout' | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [account, portraits] = await Promise.all([fetchAccount(), listPortraits()])
      setItems(portraits)
      setCount(account.portraits)
      setSessionDays(account.session_days || 30)
      setStorageReady(account.storage_ready)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось открыть кабинет.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const openPortrait = async (summary: PortraitSummary) => {
    setRowBusy(summary.id)
    setError('')
    try {
      const result = await fetchPortrait(summary.id)
      onOpen(result)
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
      saveBlob(blob, `forma-portrait-${summary.id}.pdf`)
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
      setCount((current) => Math.max(0, current - 1))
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
    const confirmed = window.confirm(
      'Удалить аккаунт вместе со всеми портретами? Это действие нельзя отменить.',
    )
    if (!confirmed) return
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

  return (
    <main className="kabinet">
      <header className="kabinet-head">
        <p className="eyebrow">
          <span className="eyebrow-dot" aria-hidden="true" />
          Личный кабинет
        </p>
        <h1>Ваши портреты</h1>
        <p className="kabinet-email">{user.email}</p>
        <div className="kabinet-stats">
          <div>
            <strong>{count}</strong>
            <span>сохранено</span>
          </div>
          <div>
            <strong>{sessionDays} дн.</strong>
            <span>сессия</span>
          </div>
          <div>
            <strong>{storageReady ? 'шифр' : '—'}</strong>
            <span>хранение</span>
          </div>
        </div>
      </header>

      {loading ? (
        <p className="kabinet-state">
          <LoaderCircle className="spin" size={18} aria-hidden="true" /> Открываем кабинет…
        </p>
      ) : items.length === 0 ? (
        <div className="empty-card">
          <FileText size={22} aria-hidden="true" />
          <h2>Пока пусто</h2>
          <p>Соберите первый портрет — он появится здесь и будет доступен в PDF.</p>
          <button className="btn btn-primary" type="button" onClick={onNew}>
            <Plus size={17} /> Собрать портрет
          </button>
        </div>
      ) : (
        <ul className="portrait-list">
          {items.map((summary) => (
            <li key={summary.id} className="portrait-row">
              <button
                className="portrait-open"
                type="button"
                onClick={() => void openPortrait(summary)}
                disabled={rowBusy === summary.id}
              >
                <span className="portrait-date">{formatDate(summary.created_at)}</span>
                <strong>{summary.name ?? 'Портрет'}</strong>
                <small>
                  {LEVEL_LABEL[summary.level] ?? summary.level}
                  {summary.design_type ? ` · ${TYPE_LABEL[summary.design_type] ?? summary.design_type}` : ''}
                  {summary.sun_sign ? ` · ${summary.sun_sign}` : ''}
                </small>
              </button>
              <div className="portrait-tools">
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Скачать PDF"
                  onClick={() => void download(summary)}
                  disabled={rowBusy === summary.id}
                >
                  {rowBusy === summary.id ? (
                    <LoaderCircle className="spin" size={18} />
                  ) : (
                    <Download size={18} />
                  )}
                </button>
                <button
                  className="icon-button is-danger"
                  type="button"
                  aria-label="Удалить портрет"
                  onClick={() => void remove(summary)}
                  disabled={rowBusy === summary.id}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!loading && items.length > 0 && (
        <button className="btn btn-outline btn-block" type="button" onClick={onNew}>
          <Plus size={17} /> Новый портрет
        </button>
      )}

      {error && (
        <p className="inline-alert" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="inline-note" role="status">
          <ShieldCheck size={16} aria-hidden="true" /> {message}
        </p>
      )}

      <section className="kabinet-data" aria-labelledby="data-title">
        <h2 id="data-title">Данные и доступ</h2>
        <p>
          Портреты зашифрованы на сервере. Выгрузка отдаёт всё содержимое одним JSON, удаление
          аккаунта стирает портреты и закрывает все сессии.
        </p>
        <div className="data-actions">
          <button
            className="btn btn-outline"
            type="button"
            onClick={() => void exportAll()}
            disabled={actionBusy === 'export'}
          >
            {actionBusy === 'export' ? <LoaderCircle className="spin" size={17} /> : <Download size={17} />}
            Выгрузить данные
          </button>
          <button
            className="btn btn-quiet"
            type="button"
            onClick={() => {
              setActionBusy('logout')
              void onLogout().finally(() => setActionBusy(null))
            }}
            disabled={actionBusy === 'logout'}
          >
            <LogOut size={17} /> Выйти
          </button>
        </div>
        <button className="danger-link" type="button" onClick={() => void removeAccount()}>
          <Trash2 size={15} aria-hidden="true" /> Удалить аккаунт и все портреты
        </button>
      </section>

      <section className="kabinet-session" aria-label="Безопасность">
        <ShieldCheck size={18} aria-hidden="true" />
        <div>
          <strong>Сессия и приватность</strong>
          <p>
            Вход открывает cookie-сессию на {sessionDays} дней. Данные рождения не публикуются и не
            передаются третьим лицам.
          </p>
        </div>
        <ArrowRight size={16} aria-hidden="true" />
      </section>

      <p className="kabinet-foot">
        Вы вошли как {user.email}. <button type="button" className="link-button" onClick={onNew}>Собрать новый портрет</button>
      </p>
      <p className="kabinet-foot-muted">
        <ArrowUpRight size={14} aria-hidden="true" /> Портрет доступен только после входа в этот
        аккаунт.
      </p>
    </main>
  )
}
