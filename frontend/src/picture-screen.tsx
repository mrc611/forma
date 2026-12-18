import { Reflection } from './reflection'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { listBoardItems } from './api'
import {
  buildDynamics,
  buildPatterns,
  cardStateLabel,
  checkinCount,
  formatDay,
  normalizeItems,
  outcomeLabel,
} from './board-model'
import type { BoardItem } from './types'

export function PictureScreen({
  active,
  refreshKey = 0,
  portraitLabel,
  onWrite,
  onOpenBoard,
  onOpenPortrait,
  onOpenExplore,
}: {
  active: boolean
  refreshKey?: number
  portraitLabel?: string
  onWrite: () => void
  onOpenBoard: () => void
  onOpenPortrait: () => void
  onOpenExplore: () => void
}) {
  const [items, setItems] = useState<BoardItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setItems(normalizeItems(await listBoardItems()))
      setLoaded(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось собрать картину.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (active) void load()
  }, [active, load])

  useEffect(() => {
    if (active && refreshKey > 0) void load()
  }, [active, refreshKey, load])

  const dynamics = useMemo(() => buildDynamics(items), [items])
  const patterns = useMemo(() => buildPatterns(items), [items])
  const conclusions = useMemo(
    () =>
      items
        .filter((item) => item.outcome !== '')
        .sort((left, right) =>
          (right.outcome_at || right.updated_at).localeCompare(
            left.outcome_at || left.updated_at,
          ),
        ),
    [items],
  )
  const observations = items.filter(
    (item) => item.kind === 'thought' || item.checkin_log.length > 0,
  ).length
  const checkinTotal = items.reduce((total, item) => total + checkinCount(item), 0)
  const activeDirections = dynamics.directions.filter((direction) => direction.items > 0)

  return (
    <section
      className="kabinet-section picture-screen"
      id="kabinet-panel-picture"
      role="tabpanel"
      aria-labelledby="kabinet-tab-picture"
      hidden={!active}
    >
      <div className="picture-head">
        <h1>Моя картина</h1>
        <p>Наблюдения, итоги проверок и темы, к которым вы возвращаетесь.</p>
      </div>

      {error && (
        <p className="inline-alert" role="alert">
          {error}
        </p>
      )}
      {loading && !loaded && <p className="bw-muted">Собираем картину…</p>}

      {active && loaded && !error && <Reflection items={items} onWrite={onWrite} />}

      {items.length > 0 && (
        <div className="picture-stats">
          <div>
            <strong>{conclusions.length}</strong>
            <span>выводов по карточкам</span>
          </div>
          <div>
            <strong>{observations}</strong>
            <span>личных наблюдений</span>
          </div>
          <div>
            <strong>{checkinTotal}</strong>
            <span>отметок практики</span>
          </div>
          <div>
            <strong>{dynamics.totals.horizonDays}</strong>
            <span>дней истории</span>
          </div>
        </div>
      )}

      <section className="picture-portrait">
        <div>
          <p className="eyebrow">Точка отсчёта</p>
          <h2>{portraitLabel ? `Портрет «${portraitLabel}»` : 'Портрет ещё не собран'}</h2>
          <p>
            {portraitLabel
              ? 'Портрет задаёт первые темы. Дальше главный источник — ваш опыт.'
              : 'Необязателен: карточки и наблюдения работают и без него.'}
          </p>
        </div>
        <button className="btn btn-quiet" type="button" onClick={onOpenPortrait}>
          {portraitLabel ? 'Открыть портрет' : 'Собрать портрет'}{' '}
          <ArrowUpRight size={15} aria-hidden="true" />
        </button>
      </section>

      {conclusions.length > 0 ? (
        <section className="picture-section" aria-labelledby="picture-conclusions">
          <h2 id="picture-conclusions">Собственные выводы</h2>
          <p className="bw-section-note">
            То, что вы проверили и сформулировали сами. Не оценка и не диагноз.
          </p>
          <ul className="picture-conclusions">
            {conclusions.map((item) => (
              <li key={item.id}>
                <div className="picture-conclusion-head">
                  <span className="bw-chip bw-chip--outcome" data-outcome={item.outcome}>
                    {outcomeLabel(item.outcome)}
                  </span>
                  <span className="picture-state">{cardStateLabel(item)}</span>
                  <time dateTime={item.outcome_at || item.updated_at}>
                    {formatDay(item.outcome_at || item.updated_at)}
                  </time>
                </div>
                <strong>{item.title}</strong>
                {(item.note || item.quote) && <p>{item.note || item.quote}</p>}
                <small>
                  {item.evidence === 'explore'
                    ? 'Источник: Explore'
                    : item.evidence === 'practice'
                      ? 'Источник: практика'
                      : item.evidence === 'connections'
                        ? 'Источник: Connections'
                        : 'Источник: личный опыт'}
                  {item.source_section ? ` · ${item.source_section}` : ''}
                </small>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="picture-empty picture-empty--compact">
          <p>
            Здесь появятся собственные выводы. Отметьте на карточке, что подтвердилось, а что
            нет — или выберите «Пока не могу определить».
          </p>
          <div className="picture-empty-actions">
            <button className="btn btn-quiet" type="button" onClick={onOpenBoard}>
              Открыть Board <ArrowRight size={15} aria-hidden="true" />
            </button>
            <button className="btn btn-quiet" type="button" onClick={onOpenExplore}>
              Найти тему в Explore
            </button>
          </div>
        </div>
      )}

      {patterns.length > 0 && (
        <section className="picture-section" aria-labelledby="picture-patterns">
          <h2 id="picture-patterns">Личные закономерности</h2>
          <p className="bw-section-note">
            Повторения в ваших записях — повод присмотреться, а не доказательство.
          </p>
          <ul className="picture-patterns">
            {patterns.map((pattern) => (
              <li key={pattern.id} data-tone={pattern.tone}>
                <strong>{pattern.title}</strong>
                <span>{pattern.note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {activeDirections.length > 0 && (
        <section className="picture-section" aria-labelledby="picture-directions">
          <h2 id="picture-directions">Где накопился опыт</h2>
          <div className="picture-directions">
            {activeDirections.map((direction) => (
              <div key={direction.id}>
                <strong>{direction.label}</strong>
                <span>
                  {direction.items} записей · {direction.hypotheses} гипотез
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {dynamics.horizons.some((horizon) => horizon.ready) && (
        <section className="picture-section" aria-labelledby="picture-cycles">
          <h2 id="picture-cycles">Долгие циклы</h2>
          <div className="picture-cycles">
            {dynamics.horizons
              .filter((horizon) => horizon.ready)
              .map((horizon) => (
                <article key={horizon.days} className="is-ready">
                  <header>
                    <strong>{horizon.label}</strong>
                    <small>период набран</small>
                  </header>
                  <p>{horizon.summary}</p>
                  <dl>
                    <div>
                      <dt>записей</dt>
                      <dd>{horizon.items}</dd>
                    </div>
                    <div>
                      <dt>итогов</dt>
                      <dd>{horizon.outcomes}</dd>
                    </div>
                    <div>
                      <dt>отметок</dt>
                      <dd>{horizon.checkins}</dd>
                    </div>
                  </dl>
                </article>
              ))}
          </div>
        </section>
      )}
    </section>
  )
}
