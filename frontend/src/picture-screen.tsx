import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, ArrowUpRight, BookOpen, Compass, LineChart } from 'lucide-react'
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
  onOpenBoard,
  onOpenPortrait,
  onOpenExplore,
}: {
  active: boolean
  refreshKey?: number
  portraitLabel?: string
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
        <p className="eyebrow">Накопленный результат</p>
        <h1>Моя картина</h1>
        <p>
          Здесь остаётся то, что вы проверили сами: выводы, наблюдения и повторяющиеся
          темы. Интерпретации не смешиваются с личным опытом — у каждой записи виден источник.
        </p>
      </div>

      {error && (
        <p className="inline-alert" role="alert">
          {error}
        </p>
      )}
      {loading && !loaded && <p className="bw-muted">Собираем картину…</p>}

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

      <section className="picture-portrait">
        <div>
          <p className="eyebrow">Точка отсчёта</p>
          <h2>{portraitLabel ? `Портрет «${portraitLabel}»` : 'Портрет ещё не собран'}</h2>
          <p>
            {portraitLabel
              ? 'Портрет задаёт первые темы. Дальше его авторитет не растёт, а уменьшается: главным источником становится ваш опыт.'
              : 'Портрет — старт, а не финал. Его можно собрать позже: карточки и наблюдения работают и без него.'}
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
            Это не оценка и не диагноз. Это то, что вы проверили и сформулировали сами.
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
        <div className="picture-empty">
          <BookOpen size={20} aria-hidden="true" />
          <h2>Картина начнёт складываться с первого вывода</h2>
          <p>
            Отметьте наблюдение в карточке и завершите проверку. Выводы, а не количество
            открытых экранов, делают картину содержательной.
          </p>
          <div className="picture-empty-actions">
            <button className="btn btn-primary" type="button" onClick={onOpenBoard}>
              Открыть карточки <ArrowRight size={16} aria-hidden="true" />
            </button>
            <button className="btn btn-outline" type="button" onClick={onOpenExplore}>
              <Compass size={16} aria-hidden="true" /> Найти тему
            </button>
          </div>
        </div>
      )}

      {patterns.length > 0 && (
        <section className="picture-section" aria-labelledby="picture-patterns">
          <h2 id="picture-patterns">Личные закономерности</h2>
          <p className="bw-section-note">
            Повторения в ваших записях. Это наблюдения, которые можно перепроверить,
            а не доказательство психологической закономерности.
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

      <section className="picture-section" aria-labelledby="picture-cycles">
        <h2 id="picture-cycles">Долгие циклы</h2>
        <p className="bw-section-note">
          Период открывается, только когда он действительно накоплен. До этого — честный
          счётчик оставшихся дней.
        </p>
        <div className="picture-cycles">
          {dynamics.horizons.map((horizon) => (
            <article key={horizon.days} className={horizon.ready ? 'is-ready' : 'is-locked'}>
              <header>
                <strong>{horizon.label}</strong>
                <small>{horizon.ready ? 'период набран' : `ещё ${horizon.daysLeft} дн.`}</small>
              </header>
              {horizon.ready ? (
                <>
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
                </>
              ) : (
                <p className="picture-locked">
                  <LineChart size={14} aria-hidden="true" /> Откроется через {horizon.daysLeft}{' '}
                  {horizon.daysLeft === 1 ? 'день' : horizon.daysLeft < 5 ? 'дня' : 'дней'}.
                </p>
              )}
            </article>
          ))}
        </div>
      </section>

      <div className="picture-foot">
        <button className="btn btn-quiet" type="button" onClick={onOpenBoard}>
          Все карточки <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}
