import { useId, useState } from 'react'
import { formatDay, outcomeLabel } from './board-model'
import type { BoardItem } from './types'
import './reflection.css'

function Mask() {
  const id = useId()
  return (
    <svg viewBox="-150 -110 300 220" aria-hidden="true" fill="none">
      <defs>
        <radialGradient id={id + 'sun'}>
          <stop stopColor="var(--paper)" />
          <stop offset=".18" stopColor="var(--signal)" />
          <stop offset="1" stopColor="var(--signal)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + 'shell'} x2="1" y2=".45">
          <stop stopColor="var(--pine)" />
          <stop offset=".24" stopColor="var(--paper)" stopOpacity=".78" />
          <stop offset=".72" stopColor="var(--paper-raised)" />
          <stop offset="1" stopColor="var(--paper)" stopOpacity=".82" />
        </linearGradient>
      </defs>
      <g stroke="currentColor" strokeWidth=".55">
        <circle r="88" cy="-6" opacity=".34" />
        <circle r="78" cy="-6" strokeDasharray="1 5" />
        <path d="M-145 -6H145M0 -110V102" opacity=".28" />
        <ellipse rx="120" ry="31" cy="-6" transform="rotate(-24)" opacity=".42" />
      </g>
      <g className="reflection-core">
        <circle cy="-9" r="73" fill={'url(#' + id + 'sun)'} />
        {Array.from({ length: 19 }, (_, i) => (
          <ellipse key={i} cy="-9" rx="26" ry="56" transform={'rotate(' + i * 10 + ' 0 -9)'}
            stroke="currentColor" strokeWidth=".65" opacity=".68" />
        ))}
        <path fill="currentColor" d="M0 -43Q2 -11 19 -9Q2 -7 0 25Q-2 -7 -19 -9Q-2 -11 0 -43" />
      </g>
      {[-1, 1].map(side => (
        <g key={side} transform={'scale(' + side + ' 1)'}>
          <circle cx="88" cy="-6" r="2.6" fill="var(--signal)" />
          {Array.from({ length: 13 }, (_, i) => (
            <path key={i} d={`M-20 23 Q${-17-i} ${62+i*2} ${-46-i*6} 85 L${-62-i*7} 111`}
              stroke="currentColor" strokeWidth=".7" opacity=".48" />
          ))}
          <g className="reflection-shell">
            <path d="M0 -72 C-43 -72 -53 -40 -46 -3 S-21 56 0 56Z"
              fill={'url(#' + id + 'shell)'} stroke="currentColor" strokeWidth=".7" />
            <g stroke="var(--pine)" strokeWidth=".55" opacity=".58">
              {Array.from({ length: 10 }, (_, i) => (
                <path key={i} d={`M0 ${-71+i*3} C${-61+i*4} -66 ${-43+i*3} ${33-i*2} 0 ${55-i*2}`} />
              ))}
              <path d="M-38 -18Q-9 -30 -7 -10L-4 9L0 11M-10 26Q-4 25 0 27" />
            </g>
            <path d="M-36 -12Q-24 -1 -11 -10Q-24 3 -36 -12" fill="var(--pine)" />
          </g>
        </g>
      ))}
    </svg>
  )
}

export function Reflection({ items, onWrite }: { items: BoardItem[]; onWrite: () => void }) {
  const [open, setOpen] = useState(false)
  const panel = useId()
  const date = (item: BoardItem) => item.outcome_at || item.updated_at
  const latest = items
    .filter(item => item.outcome || (item.kind === 'thought' && item.source === 'manual'))
    .sort((a, b) => date(b).localeCompare(date(a)))[0]
  return (
    <div className="reflection">
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>
        <Mask />
        <span>
          <strong>Моё отражение</strong>
          <span>{open ? 'Закрыть маску' : latest ? 'Открыть последнюю запись' : 'Открыть вопрос для себя'}</span>
        </span>
      </button>
      <div id={panel} hidden={!open}>
        {latest ? (
          <>
            <small>{latest.outcome ? outcomeLabel(latest.outcome) : 'Наблюдение'} · {formatDay(date(latest).slice(0, 10))}</small>
            <p>{latest.outcome ? latest.title : latest.note || latest.title}</p>
            {latest.outcome && latest.note && <p>{latest.note}</p>}
          </>
        ) : <p>В какой момент сегодня вы почувствовали, что можете быть собой?</p>}
        <button type="button" className="btn btn-quiet" onClick={onWrite}>Записать мысль</button>
      </div>
    </div>
  )
}
