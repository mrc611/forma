import { Session } from './session'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  Info,
  LoaderCircle,
  LockKeyhole,
  Save,
} from 'lucide-react'
import { downloadPortraitPdf, fetchAiSummary, savePortrait } from './api'
import { TermHint, type TermKey } from './glossary'
import { Bodygraph, NatalWheel } from './visualizations'
import type {
  AiSummary,
  Astrology,
  Design,
  Portrait,
  PortraitClaim,
  PortraitMethodSystem,
  PortraitResult,
  RangeAnalysis,
  PortraitTheme,
  Reading,
  ReadingBlock,
  SessionUser,
} from './types'

const SYSTEM_LABELS: Record<string, string> = {
  numerology: 'Нумерология',
  astrology: 'Натальная карта',
  design: 'Human Design',
}

const TYPE_LABELS: Record<string, string> = {
  generator: 'Генератор',
  manifesting_generator: 'Манифестирующий генератор',
  manifestor: 'Манифестор',
  projector: 'Проектор',
  reflector: 'Рефлектор',
}

const AUTHORITY_LABELS: Record<string, string> = {
  emotional: 'эмоциональный',
  sacral: 'сакральный',
  splenic: 'селезёночный',
  ego: 'эго',
  ego_manifested: 'эго (проявленное)',
  ego_projected: 'эго (проецируемое)',
  self_projected: 'самопроецируемый',
  mental: 'ментальный',
  lunar: 'лунный',
}

const CENTER_LABELS: Record<string, string> = {
  head: 'Голова',
  ajna: 'Аджна',
  throat: 'Горло',
  g: 'G-центр',
  heart: 'Сердце',
  sacral: 'Сакральный',
  solar_plexus: 'Солнечное сплетение',
  spleen: 'Селезёнка',
  root: 'Корень',
}

const DEFINITION_LABELS: Record<string, string> = {
  single: 'единое',
  split: 'разделённое',
  triple_split: 'тройное разделение',
  quadruple_split: 'четверное разделение',
  no_definition: 'нет определённости',
}

const PLAN_LABELS: Record<string, string> = {
  free: 'Базовый',
  full: 'Полный',
  extended: 'Расширенный',
}

const SOURCE_TERMS: Record<string, TermKey> = {
  numerology: 'source_numerology',
  astrology: 'source_astrology',
  design: 'source_design',
}

const PASSPORT_TERMS: Record<string, TermKey> = {
  Путь: 'life_path',
  День: 'birthday_number',
  'Личный год': 'personal_year',
  Выражение: 'expression',
  'Стремление души': 'soul_urge',
  Личность: 'personality',
  Солнце: 'sun',
  Луна: 'moon',
  Меркурий: 'mercury',
  Венера: 'venus',
  Марс: 'mars',
  Асцендент: 'ascendant',
  Тип: 'type',
  Авторитет: 'authority',
  Профиль: 'profile',
  Определённость: 'definition',
}

const ROLE_TERMS: Record<string, TermKey> = {
  life_path: 'life_path',
  birthday_number: 'birthday_number',
  personal_year: 'personal_year',
  expression: 'expression',
  soul_urge: 'soul_urge',
  personality: 'personality',
}

function readingTerm(key?: string, role?: string): TermKey | null {
  if (role && ROLE_TERMS[role]) return ROLE_TERMS[role]
  if (!key) return null
  if (key.startsWith('sun.')) return 'sun'
  if (key.startsWith('moon.')) return 'moon'
  if (key.startsWith('mercury.')) return 'mercury'
  if (key.startsWith('venus.')) return 'venus'
  if (key.startsWith('mars.')) return 'mars'
  if (key.startsWith('type.')) return 'type'
  if (key.startsWith('strategy.')) return 'strategy'
  if (key.startsWith('authority.')) return 'authority'
  if (key.startsWith('profile.')) return 'profile'
  if (key.startsWith('definition.')) return 'definition'
  if (key.startsWith('center.')) return 'centers'
  if (key.startsWith('channel.')) return 'channels'
  if (key.startsWith('gate.')) return 'gates'
  if (key.startsWith('cross.')) return 'cross'
  return null
}

function formatBirthDate(value?: string | null) {
  if (!value) return 'Дата не указана'
  const parts = value.split('-').map(Number)
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return value
  return new Date(parts[0], parts[1] - 1, parts[2], 12).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function accuracyOf(result: PortraitResult) {
  const fromSubject = result.subject?.time_accuracy
  if (fromSubject) return fromSubject
  if (result.range?.kind === 'exact') return 'exact'
  if (result.range?.kind === 'approximate_time') return 'approximate'
  return 'unknown'
}

function timeText(result: PortraitResult) {
  const accuracy = accuracyOf(result)
  if (accuracy === 'unknown' || !result.subject?.birth_time) return 'Время не указано'
  const time = result.subject.birth_time.slice(0, 5)
  if (accuracy !== 'approximate') return time
  const hours = result.subject.approximate_hours ?? 1
  return `${time} ± ${hours} ${hours === 1 ? 'час' : 'ч'}`
}

function sourceLabel(system?: string) {
  if (!system) return ''
  return SYSTEM_LABELS[system] ?? system
}

function SourceTag({ system, label }: { system?: string; label?: string }) {
  const value = label || sourceLabel(system)
  const term = system ? SOURCE_TERMS[system] : undefined
  return (
    <span className={'source-tag source-' + (system ?? 'neutral')}>
      {term ? <TermHint term={term}>{value}</TermHint> : value}
    </span>
  )
}

const SOURCE_ORDER = ['numerology', 'astrology', 'design']

/** Old saved portraits can miss whole blocks; render what exists instead of crashing. */
function normalizePortrait(source: PortraitResult['portrait'] | undefined): Portrait {
  const raw = (source ?? {}) as Partial<Portrait>
  return {
    calc_version: raw.calc_version ?? '',
    content_version: raw.content_version ?? '',
    title: raw.title ?? '',
    intro: raw.intro ?? '',
    level: raw.level ?? 'basic',
    missing: raw.missing ?? [],
    sections: raw.sections ?? [],
    themes: raw.themes ?? [],
    details: raw.details ?? [],
    numerology_reading: raw.numerology_reading ?? [],
    natal_reading: raw.natal_reading ?? [],
    method: raw.method ?? {},
    word_count: raw.word_count ?? 0,
    free_preview: raw.free_preview ?? {},
  }
}

function systemsOf(items: { system?: string }[]): string[] {
  return SOURCE_ORDER.filter((system) => items.some((item) => item.system === system))
}

const aiSummaryCache = new Map<string, AiSummary>()

// Вывод сохраняется и в браузере: повторное открытие портрета не должно
// запускать модель заново, даже если запись на сервере потеряла текст.
const AI_SUMMARY_STORE = 'forma.ai-summaries.v1'

type StoredAiSummary = { key: string; summary?: AiSummary; failed?: boolean }

function readAiSummaryStore(): Record<string, StoredAiSummary> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(AI_SUMMARY_STORE) ?? 'null')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredAiSummary>) : {}
  } catch {
    return {}
  }
}

function writeAiSummaryEntry(portraitId: string, entry: StoredAiSummary) {
  try {
    const store = readAiSummaryStore()
    store[portraitId] = entry
    const ids = Object.keys(store).slice(-3)
    localStorage.setItem(
      AI_SUMMARY_STORE,
      JSON.stringify(Object.fromEntries(ids.map((id) => [id, store[id]]))),
    )
  } catch {
    // Приватный режим или переполненное хранилище не должны ломать экран.
  }
}

function aiCacheKey(portrait: PortraitResult['portrait']): string {
  return JSON.stringify([
    portrait.calc_version,
    portrait.content_version,
    'ru',
    portrait.level,
    portrait.missing,
    portrait.sections,
    portrait.themes,
  ])
}

function SourceLine({ systems }: { systems: string[] }) {
  if (!systems.length) return null
  return (
    <p className="source-line">
      <span>Источники</span>
      {systems.map((system) => <SourceTag system={system} key={system} />)}
    </p>
  )
}

function ClaimList({ claims, allowAI }: { claims: PortraitClaim[]; allowAI: boolean }) {
  if (!claims.length) return null
  return (
    <>
      <SourceLine systems={systemsOf(claims)} />
      <ul className="claim-list">
        {claims.map((claim, index) => (
          <li key={(claim.key ?? claim.text.slice(0, 24)) + '-' + index}>
            <p>{claim.text}</p>
            {claim.explanation && !claim.text.includes(claim.explanation.replace(/\.$/, '')) && (
              <p className="claim-explanation">{claim.explanation}</p>
            )}
            {claim.practice && <p className="reading-practice"><strong>Попробуйте.</strong> {claim.practice}</p>}
            <Session topic={claim.text} allowAI={allowAI} />
          </li>
        ))}
      </ul>
    </>
  )
}

type PassportRow = { label: string; value: string }

function passportRows(result: PortraitResult): PassportRow[] {
  const rows: PassportRow[] = []
  const { numerology, astrology, design } = result
  rows.push({ label: 'Путь', value: String(numerology.life_path.value ?? '—') })
  rows.push({ label: 'День', value: String(numerology.birthday_number.value ?? '—') })
  if (numerology.personal_year.value) {
    rows.push({
      label: 'Личный год',
      value:
        String(numerology.personal_year.value) +
        (numerology.personal_year.year ? ` · ${numerology.personal_year.year}` : ''),
    })
  }
  const primary = numerology.names[numerology.primary_name]
  if (primary) {
    for (const [label, value] of [
      ['Выражение', primary.expression.value],
      ['Стремление души', primary.soul_urge.value],
      ['Личность', primary.personality.value],
    ] as const) {
      if (value != null) rows.push({ label, value: String(value) })
    }
  }
  const planet = (body: string) =>
    astrology?.planets?.find((item) => item.body.toLowerCase() === body)
  for (const [label, body] of [
    ['Солнце', 'sun'],
    ['Луна', 'moon'],
    ['Меркурий', 'mercury'],
    ['Венера', 'venus'],
    ['Марс', 'mars'],
  ] as const) {
    const found = planet(body)
    if (found) {
      rows.push({ label, value: found.sign_name || found.sign })
    } else if (
      (body === 'sun' && needsTime(result.range, 'sun_sign')) ||
      (body === 'moon' && needsTime(result.range, 'moon_sign'))
    ) {
      rows.push({ label, value: 'Нужно время рождения' })
    }
  }
  const ascendant = astrology?.angles?.ascendant
  if (ascendant?.formatted || ascendant?.sign_name) {
    rows.push({ label: 'Асцендент', value: ascendant.formatted || ascendant.sign_name || '—' })
  } else if (result.subject?.time_accuracy !== 'exact') {
    rows.push({ label: 'Асцендент', value: 'Нужно время рождения' })
  }
  if (design?.type) {
    rows.push({ label: 'Тип', value: TYPE_LABELS[design.type] ?? design.type })
  } else if (needsTime(result.range, 'type')) {
    rows.push({ label: 'Тип', value: 'Нужно время рождения' })
  }
  if (design?.authority_label_ru || design?.authority) {
    rows.push({
      label: 'Авторитет',
      value:
        design.authority_label_ru ||
        AUTHORITY_LABELS[design.authority ?? ''] ||
        design.authority ||
        '—',
    })
  } else if (needsTime(result.range, 'authority')) {
    rows.push({ label: 'Авторитет', value: 'Нужно время рождения' })
  }
  if (design?.profile) rows.push({ label: 'Профиль', value: design.profile })
  if (design?.definition) {
    rows.push({
      label: 'Определённость',
      value: DEFINITION_LABELS[design.definition] ?? design.definition,
    })
  }
  return rows
}

function Sphere({
  theme,
  defaultOpen = false,
  id,
}: {
  theme: PortraitTheme
  defaultOpen?: boolean
  id?: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <details
      className="sphere-item"
      id={id}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{theme.title}</summary>
      <SourceLine systems={systemsOf(theme.blocks)} />
      <ul className="sphere-claims">
        {theme.blocks.map((block) => (
          <li className="sphere-claim" key={block.key}>
            <p>{block.text}</p>
          </li>
        ))}
      </ul>
      {theme.connection && (
        <p className="sphere-connection"><strong>Связь.</strong> {theme.connection}</p>
      )}
    </details>
  )
}

type ReadingItem = {
  key?: string
  role?: string
  title: string
  summary: string
  strength: string
  growth: string
  experiment: string
}

function ReadingEntry({ item }: { item: ReadingItem }) {
  const term = readingTerm(item.key, item.role)
  return (
    <article className="reading-entry">
      <h4>{term ? <TermHint term={term}>{item.title}</TermHint> : item.title}</h4>
      <p>{item.summary}</p>
      <p><strong>Сильная сторона.</strong> {item.strength}</p>
      <p><strong>Зона роста.</strong> {item.growth}</p>
      <p className="reading-practice"><strong>Эксперимент.</strong> {item.experiment}</p>
    </article>
  )
}

function IndexLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <a
      href={`#${id}`}
      onClick={(event) => {
        event.preventDefault()
        const target = document.getElementById(id)
        if (target instanceof HTMLDetailsElement) target.open = true
        event.currentTarget.closest('details')?.removeAttribute('open')
        target?.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'auto'
            : 'smooth',
          block: 'start',
        })
      }}
    >
      {children}
    </a>
  )
}

function Fold({
  id,
  title,
  kicker,
  source,
  children,
  defaultOpen = false,
}: {
  id?: string
  title: string
  kicker: string
  source?: string
  children: ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <details
      className="fold"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary id={id}>
        <span className="fold-title">
          <span className="fold-kicker">{kicker}</span>
          <strong>{title}</strong>
        </span>
        <span className="fold-side">
          {source && <SourceTag system={source} />}
          <ChevronDown className="fold-chevron" size={18} aria-hidden="true" />
        </span>
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  )
}

function MethodFold({
  method,
  source,
}: {
  method?: PortraitMethodSystem
  source?: string
}) {
  if (!method?.text) return null
  return (
    <Fold title={method.title || 'Как посчитано'} kicker="Метод" source={source}>
      <p className="fold-note">{method.text}</p>
      {method.calc_version && <p className="fold-note">Версия расчёта: {method.calc_version}</p>}
    </Fold>
  )
}

function NumerologySystem({
  numerology,
  reading = [],
  method,
  onChangePrimary,
}: {
  numerology: PortraitResult['numerology']
  reading?: PortraitResult['portrait']['numerology_reading']
  method?: PortraitMethodSystem
  onChangePrimary?: (primary: string) => void
}) {
  const primary = numerology.names[numerology.primary_name]
  const numbers = [
    ['Жизненный путь', numerology.life_path.value, numerology.life_path.is_master],
    ['День рождения', numerology.birthday_number.value, numerology.birthday_number.is_master],
    ['Личный год', numerology.personal_year.value, numerology.personal_year.is_master],
    ['Выражение', primary?.expression.value, primary?.expression.is_master],
    ['Стремление души', primary?.soul_urge.value, primary?.soul_urge.is_master],
    ['Личность', primary?.personality.value, primary?.personality.is_master],
  ] as const
  return (
    <>
      <div className="numbers-grid">
        {numbers.map(([label, value, master]) => (
          <div className={'number-card' + (master ? ' is-accent' : '')} key={label}>
            <span>{label}</span>
            <strong>{value ?? '—'}</strong>
            {master && <small>мастер-число</small>}
          </div>
        ))}
      </div>
      <p className="fold-note">
        Имя: {numerology.primary_writing} · {numerology.primary_script_label}
      </p>
      {Object.keys(numerology.names ?? {}).length > 1 && (
        <div className="name-variants">
          <p className="fold-note">Все учтённые написания имени</p>
          <ul>
            {Object.entries(numerology.names ?? {}).map(([key, item]) => (
              <li key={key} className={key === numerology.primary_name ? 'is-primary' : ''}>
                <span>{item.writing}</span>
                <small>
                  {key === 'full' ? 'полное' : key === 'short' ? 'короткое' : item.script_label}
                  {key === numerology.primary_name ? ' · основное' : ''}
                </small>
                {onChangePrimary && key !== numerology.primary_name && (
                  <button
                    className="link-button"
                    type="button"
                    onClick={() => onChangePrimary(key)}
                  >
                    Сделать основным
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {reading.map((item) => <ReadingEntry item={item} key={item.key + item.role} />)}
      <MethodFold method={method} source="numerology" />
    </>
  )
}

function needsTime(range: RangeAnalysis | null | undefined, code: string): boolean {
  return Boolean(range?.unstable?.includes(code))
}

function AstrologySystem({
  astrology,
  reading = [],
  method,
  range,
}: {
  astrology: Astrology
  reading?: PortraitResult['portrait']['natal_reading']
  method?: PortraitMethodSystem
  range?: RangeAnalysis | null
}) {
  const angles = astrology.angles
  const hasBody = (body: string) => astrology.planets?.some((item) => item.body === body)
  return (
    <>
      {astrology.partial && (
        <p className="fold-note is-warning">
          <Info size={15} aria-hidden="true" />
          Без точного времени показаны только знаки, одинаковые для всего окна.
          Асцендент и дома требуют точного времени.
        </p>
      )}
      <NatalWheel astrology={astrology} range={range} />
      <ul className="planet-list">
        {(astrology.planets ?? []).map((planet) => (
          <li key={planet.body}>
            <span>{planet.body === 'sun' ? 'Солнце' : planet.body === 'moon' ? 'Луна' : planet.body}</span>
            <strong>{planet.sign_name}</strong>
          </li>
        ))}
        {(
          [
            ['sun', 'sun_sign', 'Солнце'],
            ['moon', 'moon_sign', 'Луна'],
          ] as const
        ).map(([body, code, label]) =>
          !hasBody(body) && needsTime(range, code) ? (
            <li className="is-placeholder" key={code}>
              <span>{label}</span>
              <strong>Нужно время рождения</strong>
            </li>
          ) : null,
        )}
      </ul>
      {!angles && (
        <p className="fold-note is-warning">
          Асцендент и дома: нужно время рождения.
        </p>
      )}
      {angles && (
        <dl className="number-rows">
          {angles.ascendant?.formatted && (
            <div>
              <dt><TermHint term="ascendant">Асцендент</TermHint></dt>
              <dd>{angles.ascendant.formatted}</dd>
            </div>
          )}
          {angles.mc?.formatted && (
            <div><dt><TermHint term="mc">MC</TermHint></dt><dd>{angles.mc.formatted}</dd></div>
          )}
          {astrology.houses?.system && (
            <div>
              <dt><TermHint term="houses">Дома</TermHint></dt>
              <dd>{astrology.houses.system === 'placidus' ? 'Плацидус' : 'Целые знаки'}</dd>
            </div>
          )}
        </dl>
      )}
      {astrology.aspects.length > 0 && (
        <p className="fold-note">
          <TermHint term="aspects">Аспекты</TermHint>: {astrology.aspects.slice(0, 8).map((aspect) => aspect.aspect_name).join(' · ')}
        </p>
      )}
      {reading.map((item) => <ReadingEntry item={item} key={item.key + item.body} />)}
      <MethodFold method={method} source="astrology" />
    </>
  )
}

function DesignSystem({
  design,
  reading,
  details = [],
  plan,
  method,
  range,
}: {
  design: Design
  reading?: Reading | null
  details?: PortraitResult['portrait']['details']
  plan: string
  method?: PortraitMethodSystem
  range?: RangeAnalysis | null
}) {
  const centers = design.centers ?? {}
  const readingSections = reading?.sections?.filter(
    (section) => section.id !== 'method' && (plan === 'extended' || (section.id !== 'gates' && section.id !== 'channels')),
  )
  return (
    <>
      <div className="design-facts">
        <div><span><TermHint term="type">Тип</TermHint></span><strong>{design.type ? (TYPE_LABELS[design.type] ?? design.type) : needsTime(range, 'type') ? 'Нужно время рождения' : '—'}</strong></div>
        <div><span><TermHint term="authority">Авторитет</TermHint></span><strong>{design.authority_label_ru ?? (design.authority ? (AUTHORITY_LABELS[design.authority] ?? design.authority) : needsTime(range, 'authority') ? 'Нужно время рождения' : '—')}</strong></div>
        <div><span><TermHint term="profile">Профиль</TermHint></span><strong>{design.profile ?? '—'}</strong></div>
        <div><span><TermHint term="definition">Определённость</TermHint></span><strong>{design.definition ? (DEFINITION_LABELS[design.definition] ?? design.definition) : '—'}</strong></div>
      </div>
      {design.partial && (
        <p className="fold-note is-warning">
          <Info size={15} aria-hidden="true" />
          Время неизвестно: показаны только элементы, одинаковые для всего окна времени.
        </p>
      )}
      {(needsTime(range, 'centers') || needsTime(range, 'channels')) && (
        <p className="fold-note is-warning">
          Центры и каналы: нужно время рождения. Остальное оставлено только устойчивым.
        </p>
      )}
      {Object.keys(centers).length > 0 && <Bodygraph design={design} range={range} />}
      {Object.keys(centers).length > 0 && (
        <ul className="center-chips" aria-label="Центры">
          {Object.entries(centers).map(([center, state]) => (
            <li className={state === 'defined' ? 'is-defined' : ''} key={center}>
              <TermHint term={state === 'defined' ? 'defined_center' : 'open_center'}>
                {CENTER_LABELS[center] ?? center}
              </TermHint>
            </li>
          ))}
        </ul>
      )}
      {readingSections?.map((section) => (
        <section className="reading-chapter" key={section.id}>
          <h4>{section.title}</h4>
          <p className="reading-lead">{section.lead}</p>
          {section.blocks.map((block: ReadingBlock, index: number) => {
            const term = readingTerm(block.key)
            return (
              <article className="reading-entry" key={block.key + '-' + index}>
                <h5>{term ? <TermHint term={term}>{block.title}</TermHint> : block.title}</h5>
                <p>{block.body}</p>
                {block.personal && <p className="reading-personal">{block.personal}</p>}
                {block.practice && (
                  <p className="reading-practice"><strong>Практика.</strong> {block.practice}</p>
                )}
              </article>
            )
          })}
        </section>
      ))}
      {details.length > 0 && (
        <div className="design-activations">
          <h4>Ворота и каналы</h4>
          <SourceLine systems={systemsOf(details)} />
          {([
            ['gate', 'Ворота', 'gates'],
            ['channel', 'Каналы', 'channels'],
          ] as const).map(([kind, label, term]) => {
            const items = details.filter((detail) => detail.kind === kind)
            if (!items.length) return null
            return (
              <section className="activation-group" key={kind}>
                <h5><TermHint term={term}>{label}</TermHint></h5>
                <dl className="activation-grid">
                  {items.map((detail) => (
                    <div className="activation-row" key={detail.key}>
                      <dt><TermHint term={term}>{detail.title}</TermHint></dt>
                      <dd>
                        {detail.summary}
                        {(detail.strength || detail.growth || detail.experiment) && (
                          <details className="portrait-deeper">
                            <summary>Как это проявляется</summary>
                            {detail.strength && <p><strong>Сильная сторона.</strong> {detail.strength}</p>}
                            {detail.growth && <p><strong>Зона роста.</strong> {detail.growth}</p>}
                            {detail.experiment && <p><strong>Практика.</strong> {detail.experiment}</p>}
                          </details>
                        )}
                        {detail.side_note && <span className="activation-note">{detail.side_note}</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )
          })}
        </div>
      )}
      <MethodFold method={method} source="design" />
    </>
  )
}

export function PortraitDocument({
  result,
  portraitId = null,
  embedded = false,
  allowAI = false,
  summaryOnly = false,
  onUpgrade,
  onChangePrimary,
}: {
  result: PortraitResult
  portraitId?: string | null
  embedded?: boolean
  allowAI?: boolean
  summaryOnly?: boolean
  onUpgrade?: () => void
  onChangePrimary?: (primary: string) => void
}) {
  const { numerology, astrology, design, reading } = result
  const portrait = normalizePortrait(result.portrait)
  const subject = result.subject
  const name = subject?.name || numerology.primary_writing || 'Ваш портрет'
  const plan = result.order?.plan ?? 'free'
  const isFree = plan === 'free'
  const accuracy = accuracyOf(result)
  const approximateHours = subject?.approximate_hours ?? 1
  const city = subject?.place_label
  const preview = portrait.free_preview
  const previewSections = [
    { id: 'essence', title: 'Суть', claims: preview.essence ?? [] },
    { id: 'strengths', title: 'Сильные стороны', claims: preview.strengths ?? [] },
    { id: 'growth', title: 'Зоны роста', claims: preview.growth ?? [] },
    { id: 'week', title: 'Рекомендации на неделю', claims: preview.week ?? [] },
  ].filter((section) => section.claims.length > 0)
  const sections = (isFree ? previewSections : portrait.sections).filter(
    (section) => section.claims.length > 0,
  )
  const NameTag = embedded ? 'h2' : 'h1'
  const ChapterTag = embedded ? 'h3' : 'h2'
  const SubTag = embedded ? 'h4' : 'h3'
  const missingLabels = (portrait.method.missing ?? portrait.missing).map((item) =>
    item === 'birth_time' ? 'время рождения' : item === 'birth_place' ? 'город рождения' : item,
  )
  const systems = [
    {
      id: 'numerology',
      label: 'Числа',
      title: 'Нумерология',
      source: 'numerology',
      node: (
        <NumerologySystem
          numerology={numerology}
          reading={portrait.numerology_reading}
          method={portrait.method?.systems?.numerology}
          onChangePrimary={onChangePrimary}
        />
      ),
    },
    ...(astrology
      ? [
          {
            id: 'astrology',
            label: 'Небо',
            title: 'Натальная карта',
            source: 'astrology',
            node: (
              <AstrologySystem
                astrology={astrology}
                reading={portrait.natal_reading}
                method={portrait.method?.systems?.astrology}
                range={result.range}
              />
            ),
          },
        ]
      : []),
    ...(design
      ? [
          {
            id: 'design',
            label: 'Дизайн',
            title: 'Human Design',
            source: 'design',
            node: (
              <DesignSystem
                design={design}
                reading={reading}
                details={portrait.details}
                plan={plan}
                method={portrait.method?.systems?.design}
                range={result.range}
              />
            ),
          },
        ]
      : []),
  ]
  const [activeSystem, setActiveSystem] = useState(systems[0].id)
  const currentSystem = systems.find((item) => item.id === activeSystem) ?? systems[0]
  const passport = passportRows(result)

  const aiKey = aiCacheKey(portrait)
  const [aiState, setAiState] = useState<{
    key: string
    summary: AiSummary | null
    status: 'idle' | 'loading' | 'ready' | 'error'
  }>(() => ({
    key: aiKey,
    summary: result.ai_summary ?? null,
    status: result.ai_summary ? 'ready' : 'idle',
  }))
  const [aiRetry, setAiRetry] = useState(0)
  const aiAttemptRef = useRef<{ id: string; promise: Promise<AiSummary> } | null>(null)
  const aiSummary = aiState.key === aiKey ? aiState.summary : null
  const aiStatus = aiState.key === aiKey ? aiState.status : 'idle'

  useEffect(() => {
    if (aiState.key === aiKey) return
    aiAttemptRef.current = null
    setAiState({
      key: aiKey,
      summary: result.ai_summary ?? null,
      status: result.ai_summary ? 'ready' : 'idle',
    })
  }, [aiKey, aiState.key, result.ai_summary])

  useEffect(() => {
    const attemptId = `${aiKey}:${aiRetry}`
    if (summaryOnly || isFree || !portraitId || aiSummary || aiStatus === 'loading' || aiStatus === 'error') return
    if (aiAttemptRef.current?.id === attemptId) return
    const cached = aiSummaryCache.get(aiKey)
    if (cached) {
      setAiState({ key: aiKey, summary: cached, status: 'ready' })
      return
    }
    const stored = readAiSummaryStore()[portraitId]
    if (stored?.key === aiKey) {
      if (stored.summary) {
        aiSummaryCache.set(aiKey, stored.summary)
        setAiState({ key: aiKey, summary: stored.summary, status: 'ready' })
      } else if (stored.failed && aiRetry === 0) {
        // Уже пробовали и не получилось: повторно модель не зовём, ждём кнопку.
        setAiState({ key: aiKey, summary: null, status: 'error' })
      }
      if (stored.summary || (stored.failed && aiRetry === 0)) return
    }
    setAiState({ key: aiKey, summary: null, status: 'loading' })
    const request = { id: attemptId, promise: fetchAiSummary(portraitId) }
    aiAttemptRef.current = request
    request.promise
      .then((summary) => {
        aiSummaryCache.set(aiKey, summary)
        writeAiSummaryEntry(portraitId, { key: aiKey, summary })
        setAiState({ key: aiKey, summary, status: 'ready' })
      })
      .catch(() => {
        writeAiSummaryEntry(portraitId, { key: aiKey, failed: true })
        if (aiAttemptRef.current === request) {
          setAiState({ key: aiKey, summary: null, status: 'error' })
        }
      })
  }, [aiKey, aiRetry, aiStatus, aiSummary, isFree, portraitId, result, summaryOnly])

  const retryAiSummary = () => {
    aiAttemptRef.current = null
    setAiState((current) => ({ ...current, status: 'idle' }))
    setAiRetry((value) => value + 1)
  }

  const onSystemKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = systems.findIndex(item => item.id === currentSystem.id)
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % systems.length
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + systems.length) % systems.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = systems.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    const next = systems[nextIndex]
    setActiveSystem(next.id)
    document.getElementById(`system-tab-${next.id}`)?.focus()
  }

  return (
    <article
      className={'portrait-document' + (embedded ? ' is-embedded' : '')}
      data-board-source="portrait"
    >
      <header className="portrait-identity">
        <p className="eyebrow">
          {PLAN_LABELS[plan] ?? plan} · {portrait.content_version ?? 'v1'}
        </p>
        <NameTag>{name}</NameTag>
        <dl className="identity-facts">
          <div><dt>Дата рождения</dt><dd>{formatBirthDate(subject?.birth_date)}</dd></div>
          <div><dt>Время</dt><dd>{timeText(result)}</dd></div>
          {city && <div><dt>Город</dt><dd>{city}</dd></div>}
        </dl>
        {passport.length > 0 && (
          <details className="portrait-deeper" open={summaryOnly}>
            <summary>Данные расчёта · {passport.length}</summary>
          <dl className="passport-compact" aria-label="Паспорт портрета">
            {passport.map((row) => (
              <div className="passport-compact-row" key={row.label}>
                <dt>
                  {PASSPORT_TERMS[row.label]
                    ? <TermHint term={PASSPORT_TERMS[row.label]}>{row.label}</TermHint>
                    : row.label}
                </dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          </details>
        )}
        {accuracy === 'unknown' && (
          <div className="portrait-unknown" role="note">
            <Info size={17} aria-hidden="true" />
            <p>
              <strong>Время рождения не указано.</strong> В портрете оставлено только то, что
              устойчиво для всего дня: асцендент, дома и часть карты не рассчитываются.
              {subject?.place_label ? '' : ' Город тоже не указан, поэтому проверены все часовые пояса даты.'}
            </p>
          </div>
        )}
        {accuracy === 'approximate' && (
          <p className="portrait-note">
            <Info size={15} aria-hidden="true" /> Время указано приблизительно: показаны элементы,
            одинаковые для окна ±{approximateHours} {approximateHours === 1 ? 'час' : 'ч'}.
          </p>
        )}
      </header>

      {!summaryOnly && (
        <>
          <div className="portrait-layout">
        <div className="portrait-body">
          <nav className="portrait-index" aria-label="Навигация по портрету">
            <span className="portrait-index-label">Разделы</span>
            <ul className="portrait-index-links">
              {isFree ? sections.map(section => (
                <li key={section.id}><IndexLink id={`portrait-block-${section.id}`}>
                  {section.id === 'week' ? 'Практика' : section.title}
                </IndexLink></li>
              )) : <li><IndexLink id="portrait-summary">Обзор</IndexLink></li>}
              {!isFree && <li><IndexLink id="portrait-ai">Общий вывод</IndexLink></li>}
              {!isFree && <li><IndexLink id="portrait-spheres">Сферы жизни</IndexLink></li>}
              {!isFree && <li><IndexLink id="portrait-systems">По системам</IndexLink></li>}
              <li><IndexLink id="portrait-method">Как посчитано</IndexLink></li>
            </ul>
            {!isFree && (sections.length > 0 || portrait.themes.length > 0) && (
              <details className="portrait-index-topics">
                <summary>Темы разбора</summary>
                <ul>
                  {sections.map((section) => (
                    <li key={section.id}>
                      <IndexLink id={`portrait-block-${section.id}`}>{section.title}</IndexLink>
                    </li>
                  ))}
                  {!isFree &&
                    portrait.themes.map((theme) => (
                      <li key={theme.id}>
                        <IndexLink id={`portrait-theme-${theme.id}`}>{theme.title}</IndexLink>
                      </li>
                    ))}
                </ul>
              </details>
            )}
          </nav>

          <section className="portrait-synthesis" id="portrait-summary" aria-labelledby="synthesis-title">
            <ChapterTag id="synthesis-title">Ваш разбор</ChapterTag>
            <p className="portrait-intro">Выберите мысль, которая вас зацепила. Сравните её с недавним событием или обсудите в коротком сеансе.</p>
            {sections.map((section) => (
              <section className="reading-block" id={`portrait-block-${section.id}`} key={section.id}>
                <SubTag>{section.title}</SubTag>
                <ClaimList claims={section.claims} allowAI={allowAI} />
                {(section as { connection?: string }).connection && (
                  <p className="claim-connection">{(section as { connection?: string }).connection}</p>
                )}
              </section>
            ))}
            {isFree && (
              <aside className="portrait-locked">
                <LockKeyhole size={20} aria-hidden="true" />
                <div>
                  <h3>В полном портрете больше</h3>
                  <p>
                    Добавятся все сильные стороны, зоны роста, напряжения, темы и
                    рекомендации, а также разборы по трём системам и PDF.
                  </p>
                </div>
                {onUpgrade && (
                  <button className="btn btn-outline" type="button" onClick={onUpgrade}>
                    Выбрать формат <ArrowUpRight size={16} aria-hidden="true" />
                  </button>
                )}
              </aside>
            )}
          </section>

          {!isFree && (
            <section
              className="portrait-ai"
              id="portrait-ai"
              aria-labelledby="ai-title"
              data-board-source="ai"
              data-board-section="Общий вывод"
            >
              <ChapterTag id="ai-title">Общий вывод</ChapterTag>
              {aiSummary ? (
                <>
                  <p className="ai-lead">{aiSummary.lead}</p>
                  <div className="ai-systems">
                    {aiSummary.systems.map((item) => (
                      <article className="ai-system" key={item.system}>
                        <h4>{SYSTEM_LABELS[item.system] ?? item.title}</h4>
                        <p>{item.text}</p>
                      </article>
                    ))}
                  </div>
                  <p className="ai-synthesis">{aiSummary.synthesis}</p>
                  <div className="ai-experiments">
                    <h4>Что попробовать</h4>
                    <ol>
                      {aiSummary.experiments.map((item, index) => (
                        <li key={index}>{item}</li>
                      ))}
                    </ol>
                  </div>
                  <p className="ai-note">
                    Текст собран моделью из перечисленных выше утверждений. Он не добавляет новых
                    фактов и не заменяет разбор по системам.
                  </p>
                </>
              ) : aiStatus === 'loading' ? (
                <p className="ai-pending">
                  <LoaderCircle size={16} aria-hidden="true" /> Собираем общий вывод…
                </p>
              ) : (
                <div className="ai-error">
                  <p className="ai-note">
                    Общий вывод временно недоступен. Полный разбор по системам ниже.
                  </p>
                  <button className="btn btn-quiet" type="button" onClick={retryAiSummary}>
                    Повторить
                  </button>
                </div>
              )}
            </section>
          )}

          {!isFree && <>
          <section className="portrait-spheres" id="portrait-spheres" aria-labelledby="spheres-title">
            <ChapterTag id="spheres-title">Сферы жизни</ChapterTag>
            <p className="portrait-section-lead">
              Те же темы, но в конкретных ситуациях: как вы действуете, решаете и общаетесь.
            </p>
              <div className="sphere-list">
                {portrait.themes.map((theme, index) => (
                  <Sphere
                    theme={theme}
                    id={`portrait-theme-${theme.id}`}
                    defaultOpen={index === 0}
                    key={theme.id}
                  />
                ))}
              </div>
          </section>

          <section className="portrait-systems" id="portrait-systems" aria-labelledby="systems-title">
            <ChapterTag id="systems-title">По системам</ChapterTag>
            <p className="portrait-section-lead">
              Откуда взялись выводы. Переключайтесь между системами — вкладки остаются под рукой
              при прокрутке.
            </p>
              <>
                <div className="portrait-segmented" role="tablist" aria-label="Системы портрета">
                  {systems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      id={`system-tab-${item.id}`}
                      aria-selected={currentSystem.id === item.id}
                      aria-controls={`system-panel-${item.id}`}
                      tabIndex={currentSystem.id === item.id ? 0 : -1}
                      onClick={() => setActiveSystem(item.id)}
                      onKeyDown={onSystemKeyDown}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                {systems.map((item) => (
                  <div
                    className="portrait-panel"
                    role="tabpanel"
                    id={`system-panel-${item.id}`}
                    aria-labelledby={`system-tab-${item.id}`}
                    hidden={currentSystem.id !== item.id}
                    key={item.id}
                  >
                    {item.node}
                  </div>
                ))}
              </>
          </section>
          </>}
        </div>
      </div>

      <section className="portrait-method" id="portrait-method" aria-labelledby="method-title">
        <Fold id="method-title" title="Как посчитано" kicker="Метод и точность" defaultOpen={false}>
          {portrait.intro && <p className="method-text">{portrait.intro}</p>}
          <p className="method-text">{portrait.method.text}</p>
          <dl className="method-facts">
            <div><dt>Версия расчёта</dt><dd>{portrait.method.calc_version ?? portrait.calc_version}</dd></div>
            <div><dt>Версия контента</dt><dd>{portrait.method.content_version ?? portrait.content_version}</dd></div>
            <div><dt>Точность</dt><dd>{accuracy === 'exact' ? 'точное время' : accuracy === 'approximate' ? 'примерное время' : 'время неизвестно'}</dd></div>
          </dl>
          {missingLabels.length > 0 && (
            <p className="fold-note">
              Не рассчитано: {missingLabels.join(', ')}.
            </p>
          )}
          {result.range?.hint && <p className="fold-note">{result.range.hint}</p>}
          {result.range?.window?.samples && (
            <p className="fold-note">
              Проверено отсчётов: {result.range.window.samples}
              {result.range.window.step_minutes ? ', шаг ' + result.range.window.step_minutes + ' минут' : ''}.
            </p>
          )}
          </Fold>
        </section>
        </>
      )}
    </article>
  )
}

export function PortraitView({
  result,
  user,
  savedId,
  onSaved,
  onBack,
  onCabinet,
  onNeedLogin,
  onUpgrade,
  onExplore,
  onChangePrimary,
}: {
  result: PortraitResult
  user: SessionUser | null
  savedId: string | null
  onSaved: (id: string) => void
  onBack: () => void
  onCabinet: () => void
  onNeedLogin: () => void
  onUpgrade: () => void
  onExplore: () => void
  onChangePrimary?: (primary: string) => void
}) {
  const [busy, setBusy] = useState<'pdf' | 'save' | null>(null)
  const [message, setMessage] = useState('')
  const [messageTone, setMessageTone] = useState<'success' | 'error'>('error')

  const ensureSaved = async (): Promise<string | null> => {
    if (!user) {
      setMessageTone('error')
      setMessage('Войдите в аккаунт, чтобы сохранить портрет и скачать PDF.')
      onNeedLogin()
      return null
    }
    if (savedId) return savedId
    const summary = await savePortrait(result)
    onSaved(summary.id)
    return summary.id
  }

  const handlePdf = async () => {
    if (busy) return
    setBusy('pdf')
    setMessage('')
    try {
      const id = await ensureSaved()
      if (!id) return
      const blob = await downloadPortraitPdf(id)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'forma-portrait-' + id + '.pdf'
      link.rel = 'noopener'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 4000)
      setMessageTone('success')
      setMessage('PDF скачан.')
    } catch (cause) {
      setMessageTone('error')
      setMessage(cause instanceof Error ? cause.message : 'Не удалось собрать PDF.')
    } finally {
      setBusy(null)
    }
  }

  const handleSave = async () => {
    if (busy) return
    setBusy('save')
    setMessage('')
    try {
      const id = await ensureSaved()
      if (!id) return
      setMessageTone('success')
      setMessage('Портрет сохранён в кабинете.')
    } catch (cause) {
      setMessageTone('error')
      setMessage(cause instanceof Error ? cause.message : 'Не удалось сохранить портрет.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="result portrait-screen">
      <div className="result-bar">
        <button className="icon-button" type="button" onClick={onBack} aria-label="Назад в кабинет">
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <span className="result-bar-title">Единый портрет</span>
        <button
          className="icon-button"
          type="button"
          onClick={handlePdf}
          aria-label="Скачать PDF"
          disabled={busy === 'pdf'}
        >
          {busy === 'pdf' ? <LoaderCircle className="spin" size={19} /> : <Download size={19} />}
        </button>
      </div>

      <PortraitDocument
        result={result}
        portraitId={savedId}
        allowAI={Boolean(user)}
        onUpgrade={onUpgrade}
        onChangePrimary={onChangePrimary}
      />

      <div className="result-actions">
        <button className="btn btn-primary" type="button" onClick={handleSave} disabled={busy === 'save'}>
          {busy === 'save' ? <LoaderCircle className="spin" size={17} /> : <Save size={17} />}
          {savedId ? 'В кабинете' : 'Сохранить в кабинет'}
        </button>
        {savedId && (
          <button className="btn btn-quiet" type="button" onClick={onCabinet}>
            Кабинет <ArrowUpRight size={16} />
          </button>
        )}
      </div>

      <button className="destiny-teaser" type="button" onClick={onExplore}>
        <span>Исследовать себя дальше</span>
        <span className="destiny-teaser-note">
          Отдельные инструменты в кабинете
        </span>
        <ArrowUpRight size={17} aria-hidden="true" />
      </button>

      {message && (
        <p
          className={`inline-alert result-message${messageTone === 'success' ? ' is-success' : ''}`}
          role={messageTone === 'success' ? 'status' : 'alert'}
        >
          {messageTone === 'success' ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <Info size={16} aria-hidden="true" />
          )}{' '}
          {message}
        </p>
      )}
    </main>
  )
}
