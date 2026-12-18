import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { CircleHelp } from 'lucide-react'

const GLOSSARY = {
  life_path:
    'Число жизненного пути складывается из полной даты рождения. В портрете оно задаёт тему повторяющегося ритма, а не готовый сценарий.',
  birthday_number:
    'Число дня рождения — день месяца, приведённый к одной цифре. Показывает качества, которые чаще всего всплывают в повседневных делах.',
  personal_year:
    'Личный год считается из даты рождения и текущего года. Описывает тему периода, на которую можно опираться в планах.',
  expression:
    'Число выражения считается по имени. Описывает способ действовать и то, как другие чаще всего видят ваши усилия.',
  soul_urge:
    'Число стремления души считается по гласным имени. Описывает внутренние мотивы и то, что приносит ощущение смысла.',
  personality:
    'Число личности считается по согласным имени. Описывает первую манеру держаться, заметную при знакомстве.',
  sun: 'Солнце показывает основную тему самовыражения и то, где вы учитесь быть собой.',
  moon: 'Луна показывает привычные реакции, чувствительность и то, как вы ищете ощущение безопасности.',
  mercury: 'Меркурий отвечает за речь, обмен информацией и способ обучения.',
  venus: 'Венера показывает вкус, симпатии и способ строить близость.',
  mars: 'Марс показывает импульс к действию, напор и то, как вы отстаиваете своё.',
  ascendant:
    'Асцендент — знак на восточном горизонте в момент рождения. Зависит от точного времени и описывает манеру входить в новые ситуации.',
  mc: 'MC (Medium Coeli) — высшая точка карты. Связана с видимыми результатами и ролью в обществе.',
  houses:
    'Дома — 12 секторов карты. Показывают, в каких сферах жизни проявляются планеты; зависят от времени и места рождения.',
  aspects:
    'Аспекты — углы между планетами. Показывают, как темы карты сочетаются: легко, напряжённо или смешанно.',
  type: 'Тип в Human Design — базовая модель энергии и действия. Его стратегия помогает выбирать без лишнего сопротивления.',
  strategy:
    'Стратегия — короткое правило типа в Human Design. Это ориентир для наблюдений, а не жёсткое требование.',
  authority:
    'Авторитет — способ, которым Human Design предлагает проверять решение: через эмоции, тело, интуицию или разговор.',
  profile:
    'Профиль — пара линий: Личность и Дизайн. Описывает, как вы учитесь, общаетесь и занимаете место в окружении.',
  definition:
    'Определённость показывает, связаны ли центры карты в устойчивые группы. От этого зависит, насколько постоянны внутренние сигналы.',
  centers:
    'Центры — девять областей Bodygraph. Определённые дают устойчивую тему, открытые сильнее реагируют на среду и людей.',
  defined_center:
    'Определённый центр работает устойчиво: его тема почти не меняется в зависимости от настроения и окружения.',
  open_center:
    'Открытый центр сильнее считывает то, что приходит из окружения. Его тему полезно замечать, не принимая за постоянное состояние.',
  gates:
    'Ворота — 64 сектора Bodygraph, пронумерованные по гексаграммам. Активация показывает тему, через которую проявляется центр.',
  channels:
    'Канал возникает, когда активированы ворота на обоих концах связи. Он показывает устойчивую связь между двумя центрами.',
  cross: 'Крест — сочетание четырёх ворот, задающее общую тему карты в Human Design.',
  personality_design:
    'Личность — осознаваемая сторона, Дизайн — телесная и часто незаметная вам. Вместе они дают две разные оптики.',
  source_numerology: 'Числа из даты рождения и имени.',
  source_astrology: 'Положения планет и углы карты на момент рождения.',
  source_design: 'Тип, авторитет, центры и ворота по дате, времени и месту рождения.',
} as const

export type TermKey = keyof typeof GLOSSARY

export function TermHint({ term, children }: { term: TermKey; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement>(null)
  const id = useId().replace(/:/g, '')
  function showHint() {
    const root = rootRef.current
    if (root && window.matchMedia('(max-width: 640px)').matches) {
      const room = document.documentElement.clientWidth - root.getBoundingClientRect().left - 16
      root.style.setProperty('--hint-room', room + 'px')
    }
    setOpen(true)
  }
  const label = typeof children === 'string' ? children : 'термину'

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <span
      ref={rootRef}
      className={'term-hint' + (open ? ' is-open' : '')}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)
      }}
    >
      <button
        type="button"
        className="term-hint-trigger"
        aria-label={`Пояснение: ${label}`}
        aria-expanded={open}
        aria-describedby={id}
        onFocus={showHint}
        onClick={showHint}
      >
        {children}
        <CircleHelp size={12} aria-hidden="true" />
      </button>
      <span id={id} className="term-hint-popover" role="tooltip">
        {GLOSSARY[term]}
      </span>
    </span>
  )
}
