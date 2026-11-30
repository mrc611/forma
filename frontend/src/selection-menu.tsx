import { useEffect, useRef, useState } from 'react'
import { BookmarkPlus, Check, Copy, FlaskConical } from 'lucide-react'
import type { BoardKind, BoardSelectionMeta, BoardSource } from './types'

type SelectionState = BoardSelectionMeta & {
  text: string
  left: number
  top: number
}

const SOURCES: BoardSource[] = ['portrait', 'ai', 'tarot', 'explore']

export function SelectionMenu({
  onSave,
}: {
  onSave: (text: string, meta: BoardSelectionMeta, kind: BoardKind) => Promise<void>
}) {
  const [selection, setSelection] = useState<SelectionState | null>(null)
  const [copied, setCopied] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const saveRef = useRef(onSave)
  saveRef.current = onSave

  useEffect(() => {
    let timer = 0
    const clear = () => {
      window.clearTimeout(timer)
      setSelection(null)
      setCopied(false)
    }
    const read = () => {
      const current = window.getSelection()
      if (!current || current.isCollapsed || current.rangeCount === 0) {
        clear()
        return
      }
      const text = current.toString().replace(/\s+/g, ' ').trim()
      if (text.length < 3 || text.length > 2000) {
        clear()
        return
      }
      const range = current.getRangeAt(0)
      const anchor =
        range.commonAncestorContainer instanceof Element
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement
      const root = anchor?.closest<HTMLElement>('[data-board-source]')
      const source = root?.dataset.boardSource as BoardSource | undefined
      if (!root || !source || !SOURCES.includes(source)) {
        clear()
        return
      }
      const sectionNode = anchor?.closest<HTMLElement>('[data-board-section]')
      const rect = range.getBoundingClientRect()
      if (!rect.width && !rect.height) {
        clear()
        return
      }
      setSelection({
        text,
        source,
        source_section: sectionNode?.dataset.boardSection ?? root.dataset.boardSection ?? '',
        left: Math.min(window.innerWidth - 130, Math.max(130, rect.left + rect.width / 2)),
        top: Math.max(70, rect.top - 8),
      })
    }
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(read, 0)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') clear()
    }
    document.addEventListener('selectionchange', schedule)
    document.addEventListener('mouseup', schedule)
    document.addEventListener('keyup', schedule)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', clear)
    window.addEventListener('scroll', clear, true)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('selectionchange', schedule)
      document.removeEventListener('mouseup', schedule)
      document.removeEventListener('keyup', schedule)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', clear)
      window.removeEventListener('scroll', clear, true)
    }
  }, [])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1400)
    return () => window.clearTimeout(timer)
  }, [copied])

  if (!selection) return null

  const save = async (kind: BoardKind) => {
    const current = selection
    setSelection(null)
    window.getSelection()?.removeAllRanges()
    await saveRef.current(
      current.text,
      {
        source: current.source,
        source_section: current.source_section,
      },
      kind,
    )
  }

  const copy = async () => {
    const text = selection.text
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    setCopied(true)
    window.getSelection()?.removeAllRanges()
    setSelection(null)
  }

  return (
    <div
      ref={menuRef}
      className="selection-menu"
      style={{ left: selection.left, top: selection.top }}
      role="menu"
      aria-label="Действия с выделенным текстом"
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        role="menuitem"
        className="is-primary"
        onClick={() => void save('thought')}
      >
        <BookmarkPlus size={15} aria-hidden="true" /> В наблюдения
      </button>
      <button type="button" role="menuitem" onClick={() => void save('hypothesis')}>
        <FlaskConical size={15} aria-hidden="true" /> В гипотезы
      </button>
      <button type="button" role="menuitem" onClick={() => void copy()}>
        {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
        {copied ? 'Скопировано' : 'Копировать как текст'}
      </button>
    </div>
  )
}
