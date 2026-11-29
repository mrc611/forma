import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  FlaskConical,
  GripVertical,
  Lightbulb,
  List,
  ListTodo,
  Map as MapIcon,
  Trash2,
} from 'lucide-react'
import { createBoardItem, deleteBoardItem, listBoardItems, updateBoardItem } from './api'
import type {
  BoardItem,
  BoardItemInput,
  BoardItemPatch,
  BoardKind,
  BoardPosition,
  BoardSelectionMeta,
  BoardStatus,
} from './types'

const KINDS: Array<{ id: BoardKind; label: string; hint: string; icon: typeof Lightbulb }> = [
  { id: 'thought', label: 'Мысль', hint: 'Заметить и зафиксировать', icon: Lightbulb },
  { id: 'task', label: 'Дело', hint: 'Одно конкретное действие', icon: ListTodo },
  { id: 'plan', label: 'План', hint: 'Несколько шагов подряд', icon: MapIcon },
  { id: 'experiment', label: 'Эксперимент', hint: 'Проверить в реальности', icon: FlaskConical },
  { id: 'list', label: 'Список', hint: 'Собрать отдельные пункты', icon: List },
  { id: 'result', label: 'Итог', hint: 'Записать, что получилось', icon: CheckCircle2 },
]

const KIND_LABELS: Record<BoardKind, string> = {
  thought: 'Мысль',
  task: 'Дело',
  plan: 'План',
  experiment: 'Эксперимент',
  list: 'Список',
  result: 'Итог',
}

const DEFAULT_TITLES: Record<BoardKind, string> = {
  thought: 'Новая мысль',
  task: 'Новое дело',
  plan: 'Новый план',
  experiment: 'Новый эксперимент',
  list: 'Новый список',
  result: 'Новый итог',
}

const STATUS_LABELS: Record<BoardStatus, string> = {
  new: 'Новое',
  in_progress: 'В работе',
  done: 'Готово',
}

const STATUS_ORDER: BoardStatus[] = ['new', 'in_progress', 'done']

const SURFACE_HOLD_MS = 400
const SURFACE_HOLD_TOLERANCE_PX = 10

export interface BoardScreenHandle {
  saveFromSelection(text: string, meta: BoardSelectionMeta): Promise<void>
}

type DragSnapshot = {
  id: string
  origin: BoardPosition
  positions: Map<string, BoardPosition>
}

type BoardCardProps = {
  item: BoardItem
  childCount: number
  depth: number
  collapsed: boolean
  editing: boolean
  onEdit: (id: string | null) => void
  onDragStart: (id: string, origin: BoardPosition) => void
  onMove: (id: string, position: BoardPosition) => void
  onCommitPosition: (id: string, position: BoardPosition) => void
  onPatch: (id: string, patch: BoardItemPatch) => void
  onDelete: (id: string) => void
  onTransform: (item: BoardItem) => void
  onNest: (item: BoardItem) => void
  onToggleCollapse: (id: string) => void
}

function BoardCard({
  item,
  childCount,
  depth,
  collapsed,
  editing,
  onEdit,
  onDragStart,
  onMove,
  onCommitPosition,
  onPatch,
  onDelete,
  onTransform,
  onNest,
  onToggleCollapse,
}: BoardCardProps) {
  const [text, setText] = useState(
    item.note ? `${item.title}\n${item.note}` : item.title,
  )
  const [dragging, setDragging] = useState(false)
  const pointerRef = useRef<{
    pointerId: number
    pointerType: string
    startX: number
    startY: number
    origin: BoardPosition
    position: BoardPosition
    active: boolean
    cancelled: boolean
    timer: number | null
  } | null>(null)
  const suppressClickRef = useRef(false)

  useEffect(() => {
    if (!editing) setText(item.note ? `${item.title}\n${item.note}` : item.title)
  }, [editing, item.title, item.note])

  useEffect(() => {
    if (!dragging) return
    const prevent = (event: TouchEvent) => event.preventDefault()
    document.addEventListener('touchmove', prevent, { passive: false })
    return () => document.removeEventListener('touchmove', prevent)
  }, [dragging])

  const commitText = () => {
    const lines = text.split('\n')
    const nextTitle = (lines.shift() ?? '').trim() || item.title
    const nextNote = lines.join('\n').trim()
    const patch: BoardItemPatch = {}
    if (nextTitle !== item.title) patch.title = nextTitle
    if (nextNote !== item.note) patch.note = nextNote
    if (Object.keys(patch).length) onPatch(item.id, patch)
  }

  const activateDrag = () => {
    const state = pointerRef.current
    if (!state || state.active) return
    state.active = true
    onDragStart(item.id, state.origin)
    setDragging(true)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (editing || event.button !== 0) return
    if ((event.target as HTMLElement).closest('button, input, textarea, select, a')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const origin = { ...item.position }
    pointerRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      origin,
      position: origin,
      active: false,
      cancelled: false,
      timer: event.pointerType === 'touch' ? window.setTimeout(activateDrag, 220) : null,
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = pointerRef.current
    if (!state || state.pointerId !== event.pointerId || state.cancelled) return
    const dx = event.clientX - state.startX
    const dy = event.clientY - state.startY
    if (!state.active) {
      if (Math.hypot(dx, dy) > 6) {
        if (state.pointerType === 'touch') {
          if (state.timer !== null) window.clearTimeout(state.timer)
          state.timer = null
          state.cancelled = true
          return
        }
        activateDrag()
      } else {
        return
      }
    }
    const next = { x: state.origin.x + dx, y: state.origin.y + dy }
    state.position = next
    onMove(item.id, next)
  }

  const finishDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const state = pointerRef.current
    if (!state || state.pointerId !== event.pointerId) return
    if (state.timer !== null) window.clearTimeout(state.timer)
    if (state.active) {
      suppressClickRef.current = true
      onCommitPosition(item.id, state.position)
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
      setDragging(false)
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    pointerRef.current = null
  }

  const onCardClick = (event: ReactMouseEvent<HTMLElement>) => {
    event.stopPropagation()
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    if (!editing) onEdit(item.id)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' && !editing) {
      event.preventDefault()
      onEdit(item.id)
    }
    if (event.key === 'Escape' && editing) {
      event.preventDefault()
      onEdit(null)
    }
  }

  const cycleStatus = () => {
    const next = STATUS_ORDER[(STATUS_ORDER.indexOf(item.status) + 1) % STATUS_ORDER.length]
    onPatch(item.id, { status: next })
  }

  const KindIcon = KINDS.find((kind) => kind.id === item.kind)?.icon ?? Lightbulb

  return (
    <article
      className={`board-card ${dragging ? 'is-dragging' : ''} ${editing ? 'is-editing' : ''}`}
      data-kind={item.kind}
      data-depth={Math.min(depth, 3)}
      style={{ left: item.position.x, top: item.position.y }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClick={onCardClick}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      tabIndex={0}
      role="group"
      aria-label={`${KIND_LABELS[item.kind]}: ${item.title}${childCount ? `, вложено ${childCount}` : ''}`}
    >
      <div className="board-card-top">
        <GripVertical size={13} aria-hidden="true" className="board-grip" />
        <KindIcon size={13} aria-hidden="true" />
        <span className="board-kind">{KIND_LABELS[item.kind]}</span>
        {childCount > 0 && (
          <button
            type="button"
            className="board-child-count"
            title={collapsed ? 'Показать вложенные' : 'Скрыть вложенные'}
            aria-label={collapsed ? 'Показать вложенные карточки' : 'Скрыть вложенные карточки'}
            aria-expanded={!collapsed}
            onClick={(event) => {
              event.stopPropagation()
              onToggleCollapse(item.id)
            }}
          >
            {collapsed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
            {childCount}
          </button>
        )}
        <button
          type="button"
          className="board-status"
          data-status={item.status}
          title={STATUS_LABELS[item.status]}
          aria-label={`Состояние: ${STATUS_LABELS[item.status]}. Нажмите, чтобы сменить.`}
          onClick={(event) => {
            event.stopPropagation()
            cycleStatus()
          }}
        />
      </div>

      {editing ? (
        <textarea
          className="board-edit"
          value={text}
          autoFocus
          rows={4}
          maxLength={2200}
          aria-label="Название и заметка"
          placeholder="Название — первой строкой, детали — ниже"
          onChange={(event) => setText(event.target.value)}
          onBlur={commitText}
          onPointerDown={(event) => event.stopPropagation()}
        />
      ) : (
        <>
          <h4 className="board-card-title">{item.title}</h4>
          {item.note && <p className="board-card-note">{item.note}</p>}
        </>
      )}

      {item.quote && !editing && (
        <div className="board-quote">
          <span className="board-source-chip">
            {item.source === 'manual'
              ? 'Своя мысль'
              : `Из ${item.source === 'ai' ? 'общего вывода' : item.source === 'tarot' ? 'расклада' : 'разбора'}`}
          </span>
          <p title={item.quote}>“{item.quote}”</p>
          {item.source_section && <small>{item.source_section}</small>}
        </div>
      )}

      <div className="board-card-actions">
        {editing ? (
          <button
            type="button"
            className="board-action is-primary"
            onClick={(event) => {
              event.stopPropagation()
              commitText()
              onEdit(null)
            }}
          >
            Готово
          </button>
        ) : (
          <>
            <button
              type="button"
              className="board-action"
              title="Вложить карточку"
              aria-label={`Вложить карточку в «${item.title}»`}
              onClick={(event) => {
                event.stopPropagation()
                onNest(item)
              }}
            >
              <CornerDownRight size={13} aria-hidden="true" /> Вложить
            </button>
            <button
              type="button"
              className="board-action is-icon"
              title="В эксперимент"
              aria-label={`Превратить «${item.title}» в эксперимент`}
              onClick={(event) => {
                event.stopPropagation()
                onTransform(item)
              }}
            >
              <FlaskConical size={13} aria-hidden="true" />
            </button>
          </>
        )}
        <button
          type="button"
          className="board-action is-icon is-danger"
          aria-label={`Удалить «${item.title}»`}
          onClick={(event) => {
            event.stopPropagation()
            onDelete(item.id)
          }}
        >
          <Trash2 size={13} aria-hidden="true" />
        </button>
      </div>
    </article>
  )
}

export const BoardScreen = forwardRef<
  BoardScreenHandle,
  { active: boolean; notice?: string; onSaved?: () => void }
>(
  function BoardScreen({ active, notice = '', onSaved }, ref) {
    const [items, setItems] = useState<BoardItem[]>([])
    const [loaded, setLoaded] = useState(false)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [editingId, setEditingId] = useState<string | null>(null)
    const [createAt, setCreateAt] = useState<BoardPosition | null>(null)
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
    const surfaceRef = useRef<HTMLDivElement>(null)
    const itemsRef = useRef<BoardItem[]>([])
    const dragRef = useRef<DragSnapshot | null>(null)
    const surfaceHoldRef = useRef<{
      pointerId: number
      x: number
      y: number
      timer: number
    } | null>(null)

    useEffect(() => {
      itemsRef.current = items
    }, [items])

    const cancelSurfaceHold = useCallback(() => {
      const hold = surfaceHoldRef.current
      if (hold) {
        window.clearTimeout(hold.timer)
        surfaceHoldRef.current = null
      }
    }, [])

    useEffect(() => cancelSurfaceHold, [cancelSurfaceHold])

    const load = useCallback(async () => {
      setLoading(true)
      setError('')
      try {
        const loadedItems = await listBoardItems()
        setItems(loadedItems)
        setLoaded(true)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось загрузить доску.')
      } finally {
        setLoading(false)
      }
    }, [])

    useEffect(() => {
      if (active && !loaded && !loading) void load()
    }, [active, loaded, loading, load])

    useEffect(() => {
      if (!createAt) return
      const onDown = (event: PointerEvent) => {
        if (!(event.target as HTMLElement).closest('.board-create-menu')) setCreateAt(null)
      }
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') setCreateAt(null)
      }
      document.addEventListener('pointerdown', onDown)
      document.addEventListener('keydown', onKey)
      return () => {
        document.removeEventListener('pointerdown', onDown)
        document.removeEventListener('keydown', onKey)
      }
    }, [createAt])

    const patchMany = useCallback((updates: Array<{ id: string; patch: BoardItemPatch }>) => {
      const previous = itemsRef.current
      setItems((current) =>
        current.map((item) => {
          const update = updates.find((entry) => entry.id === item.id)
          return update ? { ...item, ...update.patch } : item
        }),
      )
      void Promise.all(updates.map((entry) => updateBoardItem(entry.id, entry.patch))).catch(
        (cause: unknown) => {
          setItems(previous)
          setError(cause instanceof Error ? cause.message : 'Не удалось сохранить карточку.')
        },
      )
    }, [])

    const patchItem = useCallback(
      (id: string, patch: BoardItemPatch) => patchMany([{ id, patch }]),
      [patchMany],
    )

    const childrenByParent = useMemo(() => {
      const map = new Map<string, BoardItem[]>()
      for (const item of items) {
        if (!item.parent_id) continue
        const list = map.get(item.parent_id) ?? []
        list.push(item)
        map.set(item.parent_id, list)
      }
      return map
    }, [items])

    const visibleItems = useMemo(() => {
      const ids = new Set(items.map((item) => item.id))
      const result: BoardItem[] = []
      const walk = (item: BoardItem, depth: number) => {
        result.push(item)
        if (collapsed.has(item.id)) return
        for (const child of childrenByParent.get(item.id) ?? []) walk(child, depth + 1)
      }
      for (const item of items) {
        if (item.parent_id && ids.has(item.parent_id)) continue
        walk(item, 0)
      }
      return result
    }, [items, childrenByParent, collapsed])

    const depthById = useMemo(() => {
      const depths = new Map<string, number>()
      const walk = (item: BoardItem, depth: number) => {
        depths.set(item.id, depth)
        for (const child of childrenByParent.get(item.id) ?? []) walk(child, depth + 1)
      }
      const ids = new Set(items.map((item) => item.id))
      for (const item of items) {
        if (item.parent_id && ids.has(item.parent_id)) continue
        walk(item, 0)
      }
      return depths
    }, [items, childrenByParent])

    useImperativeHandle(ref, () => ({
      async saveFromSelection(text, meta) {
        if (!loaded) await load()
        const clean = text.replace(/\s+/g, ' ').trim()
        if (!clean) return
        const index = itemsRef.current.length
        const width = surfaceRef.current?.clientWidth ?? 800
        const input: BoardItemInput = {
          kind: 'thought',
          title: clean.slice(0, 70),
          note: '',
          status: 'new',
          source: meta.source,
          source_section: meta.source_section.slice(0, 120),
          quote: clean.slice(0, 2000),
          parent_id: null,
          position: {
            x: 32 + (index % 2) * Math.min(290, Math.max(24, width / 2)),
            y: 32 + Math.floor(index / 2) * 168,
          },
        }
        try {
          const created = await createBoardItem(input)
          setItems((current) => [...current, created])
          setEditingId(created.id)
          setError('')
          onSaved?.()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'Не удалось сохранить мысль.')
        }
      },
    }))

    const addCard = async (kind: BoardKind, position: BoardPosition, parentId: string | null = null) => {
      const width = surfaceRef.current?.clientWidth ?? 800
      const input: BoardItemInput = {
        kind,
        title: parentId ? 'Новый подпункт' : DEFAULT_TITLES[kind],
        note: '',
        status: 'new',
        source: 'manual',
        source_section: '',
        quote: '',
        parent_id: parentId,
        position: parentId
          ? { x: Math.min(position.x + 24, width - 240), y: position.y + 112 }
          : { x: Math.min(position.x, Math.max(8, width - 258)), y: position.y },
      }
      try {
        const created = await createBoardItem(input)
        setItems((current) => [...current, created])
        setCreateAt(null)
        setEditingId(created.id)
        setError('')
        if (parentId) {
          setCollapsed((current) => {
            const next = new Set(current)
            next.delete(parentId)
            return next
          })
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось создать карточку.')
      }
    }

    const transformCard = async (item: BoardItem) => {
      const width = surfaceRef.current?.clientWidth ?? 800
      const input: BoardItemInput = {
        kind: 'experiment',
        title: `Проверить: ${item.title.slice(0, 42)}`,
        note: 'Что хочу заметить?: ',
        status: 'new',
        source: item.source,
        source_section: item.source_section,
        quote: item.quote,
        parent_id: item.parent_id ?? null,
        position: {
          x: Math.min(item.position.x + 30, Math.max(8, width - 258)),
          y: item.position.y + 174,
        },
      }
      try {
        const created = await createBoardItem(input)
        setItems((current) => [...current, created])
        setEditingId(created.id)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось создать эксперимент.')
      }
    }

    const removeCard = async (id: string) => {
      const previous = itemsRef.current
      setItems((current) =>
        current
          .filter((item) => item.id !== id)
          .map((item) => (item.parent_id === id ? { ...item, parent_id: null } : item)),
      )
      if (editingId === id) setEditingId(null)
      try {
        await deleteBoardItem(id)
      } catch (cause) {
        setItems(previous)
        setError(cause instanceof Error ? cause.message : 'Не удалось удалить карточку.')
      }
    }

    const startDrag = (id: string, origin: BoardPosition) => {
      dragRef.current = {
        id,
        origin,
        positions: new Map(itemsRef.current.map((item) => [item.id, { ...item.position }])),
      }
    }

    const subtreeIds = (id: string) => {
      const ids = new Set<string>([id])
      let changed = true
      while (changed) {
        changed = false
        for (const item of itemsRef.current) {
          if (item.parent_id && ids.has(item.parent_id) && !ids.has(item.id)) {
            ids.add(item.id)
            changed = true
          }
        }
      }
      return ids
    }

    const dragTo = (id: string, position: BoardPosition) => {
      const snapshot = dragRef.current
      if (!snapshot || snapshot.id !== id) return
      const dx = position.x - snapshot.origin.x
      const dy = position.y - snapshot.origin.y
      const ids = subtreeIds(id)
      setItems((current) =>
        current.map((item) => {
          if (!ids.has(item.id)) return item
          const origin = snapshot.positions.get(item.id)
          return origin ? { ...item, position: { x: origin.x + dx, y: origin.y + dy } } : item
        }),
      )
    }

    const commitDrag = (id: string, position: BoardPosition) => {
      const snapshot = dragRef.current
      dragRef.current = null
      if (!snapshot || snapshot.id !== id) return
      const dx = position.x - snapshot.origin.x
      const dy = position.y - snapshot.origin.y
      const updates: Array<{ id: string; patch: BoardItemPatch }> = []
      for (const itemId of subtreeIds(id)) {
        const origin = snapshot.positions.get(itemId)
        if (!origin) continue
        updates.push({
          id: itemId,
          patch: { position: { x: origin.x + dx, y: origin.y + dy } },
        })
      }
      if (updates.length) patchMany(updates)
    }

    const onSurfacePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      if ((event.target as HTMLElement).closest('.board-card, .board-create-menu')) return
      cancelSurfaceHold()
      setEditingId(null)
      const rect = surfaceRef.current?.getBoundingClientRect()
      if (!rect) return
      const x = Math.max(12, event.clientX - rect.left)
      const y = Math.max(12, event.clientY - rect.top)
      const timer = window.setTimeout(() => {
        surfaceHoldRef.current = null
        setCreateAt({ x, y })
      }, SURFACE_HOLD_MS)
      surfaceHoldRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, timer }
    }

    const onSurfacePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
      const hold = surfaceHoldRef.current
      if (!hold || hold.pointerId !== event.pointerId) return
      if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > SURFACE_HOLD_TOLERANCE_PX) {
        cancelSurfaceHold()
      }
    }

    const onSurfacePointerLeave = () => cancelSurfaceHold()

    const openCreateMenu = () => {
      setEditingId(null)
      setCreateAt({ x: 48, y: 48 })
    }

    const menuWidth = surfaceRef.current?.clientWidth ?? 800
    const menuHeight = surfaceRef.current?.clientHeight ?? 980

    return (
      <section
        className="board-screen"
        id="kabinet-panel-board"
        role="tabpanel"
        aria-labelledby="kabinet-tab-board"
        hidden={!active}
      >
        <div className="board-toolbar">
          <p className="board-intro">
            Заметили закономерность — зафиксируйте. Хотите проверить — превратите в эксперимент.
          </p>
          <button className="btn btn-outline" type="button" onClick={openCreateMenu}>
            Добавить карточку
          </button>
        </div>

        {notice && (
          <p className="inline-alert is-success" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="inline-alert" role="alert">
            {error}
          </p>
        )}

        <div className="board-scroll">
          <div
            className="board-surface"
            ref={surfaceRef}
            onPointerDown={onSurfacePointerDown}
            onPointerMove={onSurfacePointerMove}
            onPointerUp={cancelSurfaceHold}
            onPointerCancel={cancelSurfaceHold}
            onPointerLeave={onSurfacePointerLeave}
            onContextMenu={(event) => event.preventDefault()}
            aria-label="Личная доска роста. Удерживайте, чтобы добавить карточку."
          >
            {loading && !loaded && <p className="board-empty">Загружаем доску…</p>}
            {loaded && items.length === 0 && !createAt && (
              <div className="board-empty">
                <p>Пустое место — это начало.</p>
                <small>Удерживайте где угодно, чтобы добавить мысль, дело или эксперимент.</small>
              </div>
            )}
            {visibleItems.map((item) => (
              <BoardCard
                key={item.id}
                item={item}
                childCount={childrenByParent.get(item.id)?.length ?? 0}
                depth={depthById.get(item.id) ?? 0}
                collapsed={collapsed.has(item.id)}
                editing={editingId === item.id}
                onEdit={setEditingId}
                onDragStart={startDrag}
                onMove={dragTo}
                onCommitPosition={commitDrag}
                onPatch={patchItem}
                onDelete={(id) => void removeCard(id)}
                onTransform={(entry) => void transformCard(entry)}
                onNest={(entry) => void addCard('thought', entry.position, entry.id)}
                onToggleCollapse={(id) =>
                  setCollapsed((current) => {
                    const next = new Set(current)
                    if (next.has(id)) next.delete(id)
                    else next.add(id)
                    return next
                  })
                }
              />
            ))}
            {createAt && (
              <div
                className="board-create-menu"
                style={{
                  left: Math.min(createAt.x, Math.max(12, menuWidth - 250)),
                  top: Math.min(createAt.y, Math.max(12, menuHeight - 210)),
                }}
                onClick={(event) => event.stopPropagation()}
                role="menu"
                aria-label="Что добавить на доску"
              >
                {KINDS.map((kind) => {
                  const Icon = kind.icon
                  return (
                    <button
                      key={kind.id}
                      type="button"
                      role="menuitem"
                      title={kind.hint}
                      onClick={() => void addCard(kind.id, createAt)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      <span>{kind.label}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    )
  },
)
