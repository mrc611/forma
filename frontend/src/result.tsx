import { useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Compass,
  Download,
  Info,
  LoaderCircle,
  LogIn,
  Save,
  Sparkles,
} from 'lucide-react'
import { downloadPortraitPdf, savePortrait } from './api'
import type { PortraitResult, SessionUser } from './types'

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

const BODY_LABELS: Record<string, string> = {
  sun: 'Солнце',
  earth: 'Земля',
  moon: 'Луна',
  north_node: 'Северный узел',
  south_node: 'Южный узел',
  mercury: 'Меркурий',
  venus: 'Венера',
  mars: 'Марс',
  jupiter: 'Юпитер',
  saturn: 'Сатурн',
  uranus: 'Уран',
  neptune: 'Нептун',
  pluto: 'Плутон',
}

const TABS = ['Портрет', 'Числа', 'Небо и тело'] as const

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

export function ResultView({
  result,
  user,
  savedId,
  onSaved,
  onBack,
  onNeedLogin,
  onCabinet,
}: {
  result: PortraitResult
  user: SessionUser | null
  savedId: string | null
  onSaved: (id: string) => void
  onBack: () => void
  onNeedLogin: () => void
  onCabinet: () => void
}) {
  const [tab, setTab] = useState(0)
  const [busy, setBusy] = useState<'pdf' | 'save' | null>(null)
  const [message, setMessage] = useState('')
  const trackRef = useRef<HTMLDivElement>(null)

  const { portrait, numerology, astrology, design } = result
  const name = numerology.primary_writing || 'Ваш портрет'

  const jumpTo = (index: number) => {
    setTab(index)
    const track = trackRef.current
    if (!track) return
    track.scrollTo({
      left: track.clientWidth * index,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }

  const onScroll = () => {
    const track = trackRef.current
    if (!track || !track.clientWidth) return
    const index = Math.round(track.scrollLeft / track.clientWidth)
    if (index !== tab && index >= 0 && index < TABS.length) setTab(index)
  }

  const ensureSaved = async (): Promise<string | null> => {
    if (!user) {
      setMessage('Войдите в аккаунт, чтобы портрет сохранился и открывался с любого устройства.')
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
      saveBlob(blob, `forma-portrait-${id}.pdf`)
      setMessage('PDF скачан. Файл собран на сервере из сохранённого портрета.')
    } catch (cause) {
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
      setMessage('Портрет в кабинете. Он хранится в зашифрованном виде и доступен после входа.')
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Не удалось сохранить портрет.')
    } finally {
      setBusy(null)
    }
  }

  const designType = design ? TYPE_LABELS[design.type] ?? design.type : null
  const sun = astrology?.planets.find((planet) => planet.body === 'sun')

  return (
    <main className="result">
      <div className="result-bar">
        <button className="icon-button" type="button" onClick={onBack} aria-label="Назад">
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <span className="result-bar-title">Портрет</span>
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

      <header className="result-head">
        <p className="eyebrow">
          <span className="eyebrow-dot" aria-hidden="true" />
          {portrait.level === 'extended' ? 'Расширенный портрет' : 'Базовый портрет'} ·{' '}
          {portrait.content_version ?? 'v1'}
        </p>
        <h1>{name}</h1>
        <p className="result-intro">{portrait.intro}</p>
        <div className="result-chips">
          {numerology.life_path && (
            <span className="chip">
              Путь <strong>{numerology.life_path.value}</strong>
            </span>
          )}
          {designType && <span className="chip">{designType}</span>}
          {design?.profile && <span className="chip">Профиль {design.profile}</span>}
          {sun && <span className="chip">{sun.sign_name}</span>}
        </div>
      </header>

      <div className="segmented" role="tablist" aria-label="Разделы портрета">
        {TABS.map((label, index) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={tab === index}
            className={tab === index ? 'is-active' : ''}
            onClick={() => jumpTo(index)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="swipe-track" ref={trackRef} onScroll={onScroll}>
        <section className="swipe-panel" role="tabpanel" aria-label="Портрет">
          {portrait.sections.map((section) => (
            <article className="reading-block" key={section.id}>
              <h2>{section.title}</h2>
              {section.claims.map((claim, index) => (
                <p key={index}>{claim.text}</p>
              ))}
            </article>
          ))}
          {portrait.missing.length > 0 && (
            <p className="inline-note">
              <Info size={16} aria-hidden="true" />
              {portrait.missing.join(' ')}
            </p>
          )}
          <div className="method-note inline-note">
            <Sparkles size={16} aria-hidden="true" />
            {portrait.method?.text ?? 'Расчёт выполнен детерминированно по данным рождения.'}
          </div>
          <p className="disclaimer">
            Системы самопознания не имеют научного подтверждения. Это инструмент рефлексии, а не
            характеристика, диагноз или рекомендация.
          </p>
        </section>

        <section className="swipe-panel" role="tabpanel" aria-label="Числа">
          <div className="numbers-grid">
            <div className="number-card is-accent">
              <span>Жизненный путь</span>
              <strong>{numerology.life_path.value}</strong>
              <small>
                {numerology.life_path.parts
                  ? `день ${numerology.life_path.parts.day} · месяц ${numerology.life_path.parts.month} · год ${numerology.life_path.parts.year}`
                  : 'из полной даты'}
              </small>
            </div>
            <div className="number-card">
              <span>День рождения</span>
              <strong>{numerology.birthday_number.value}</strong>
              <small>врождённый ресурс</small>
            </div>
            <div className="number-card">
              <span>Личный год</span>
              <strong>{numerology.personal_year.value}</strong>
              <small>{numerology.personal_year.year ?? 'текущий цикл'}</small>
            </div>
          </div>

          {Object.entries(numerology.names).map(([key, value]) => (
            <article className="reading-block" key={key}>
              <h2>
                {value.writing}
                <span className="reading-tag">{value.script_label}</span>
              </h2>
              <dl className="number-rows">
                <div>
                  <dt>Выражение</dt>
                  <dd>{value.expression.value}</dd>
                </div>
                <div>
                  <dt>Стремление души</dt>
                  <dd>{value.soul_urge.value}</dd>
                </div>
                <div>
                  <dt>Число личности</dt>
                  <dd>{value.personality.value}</dd>
                </div>
                <div>
                  <dt>Букв в написании</dt>
                  <dd>{value.letters_count}</dd>
                </div>
              </dl>
            </article>
          ))}
          <p className="inline-note">
            <Info size={16} aria-hidden="true" />
            Числа считаются по написанию имени. Если указать имя латиницей, появится сравнение двух
            написаний.
          </p>
        </section>

        <section className="swipe-panel" role="tabpanel" aria-label="Небо и тело">
          {astrology ? (
            <article className="reading-block">
              <h2>Планеты</h2>
              <ul className="planet-list">
                {astrology.planets.map((planet) => (
                  <li key={planet.body}>
                    <span>{BODY_LABELS[planet.body] ?? planet.body}</span>
                    <strong>{planet.formatted}</strong>
                  </li>
                ))}
              </ul>
              <dl className="number-rows">
                {astrology.angles.ascendant?.formatted && (
                  <div>
                    <dt>Асцендент</dt>
                    <dd>{astrology.angles.ascendant.formatted}</dd>
                  </div>
                )}
                {astrology.angles.mc?.formatted && (
                  <div>
                    <dt>MC</dt>
                    <dd>{astrology.angles.mc.formatted}</dd>
                  </div>
                )}
                <div>
                  <dt>Дома</dt>
                  <dd>{astrology.houses.system === 'placidus' ? 'Плацидус' : 'Whole Sign'}</dd>
                </div>
              </dl>
            </article>
          ) : (
            <p className="inline-note">
              <Compass size={16} aria-hidden="true" />
              Натальная карта не рассчитана: для неё нужно точное время рождения.
            </p>
          )}

          {design ? (
            <article className="reading-block">
              <h2>Human Design</h2>
              <dl className="number-rows">
                <div>
                  <dt>Тип</dt>
                  <dd>{designType}</dd>
                </div>
                <div>
                  <dt>Авторитет</dt>
                  <dd>{design.authority_label_ru || AUTHORITY_LABELS[design.authority] || design.authority}</dd>
                </div>
                <div>
                  <dt>Профиль</dt>
                  <dd>{design.profile}</dd>
                </div>
                <div>
                  <dt>Определённость</dt>
                  <dd>{DEFINITION_LABELS[design.definition] ?? design.definition}</dd>
                </div>
              </dl>
              <ul className="center-chips">
                {Object.entries(design.centers).map(([key, state]) => (
                  <li key={key} className={state === 'defined' ? 'is-defined' : ''}>
                    {CENTER_LABELS[key] ?? key}
                  </li>
                ))}
              </ul>
              {design.channels.length > 0 && (
                <p className="channels-line">Каналы: {design.channels.join(' · ')}</p>
              )}
            </article>
          ) : (
            <p className="inline-note">
              <Compass size={16} aria-hidden="true" />
              Human Design не рассчитан: для него нужно точное время рождения.
            </p>
          )}

          {portrait.details?.length > 0 && (
            <article className="reading-block">
              <h2>
                Ворота и каналы
                <span className="reading-tag">{portrait.details.length}</span>
              </h2>
              <p className="inline-note">
                <Info size={16} aria-hidden="true" />
                Тексты раскрываются по одному: ворота — с указанием стороны активации, каналы —
                только когда активны оба ворот.
              </p>
              <ul className="detail-list">
                {portrait.details.map((item) => (
                  <li key={item.key}>
                    <details>
                      <summary>
                        <span className="detail-title">{item.title || item.key}</span>
                        {item.side_note && <span className="detail-note">{item.side_note}</span>}
                        <span className="detail-tags">{item.tags.join(' · ')}</span>
                      </summary>
                      <dl className="number-rows">
                        <div>
                          <dt>Суть</dt>
                          <dd>{item.summary}</dd>
                        </div>
                        <div>
                          <dt>Сильная сторона</dt>
                          <dd>{item.strength}</dd>
                        </div>
                        <div>
                          <dt>Зона роста</dt>
                          <dd>{item.growth}</dd>
                        </div>
                        <div>
                          <dt>Эксперимент</dt>
                          <dd>{item.experiment}</dd>
                        </div>
                      </dl>
                    </details>
                  </li>
                ))}
              </ul>
            </article>
          )}
        </section>
      </div>

      <div className="result-actions">
        <button className="btn btn-primary" type="button" onClick={handlePdf} disabled={busy === 'pdf'}>
          {busy === 'pdf' ? <LoaderCircle className="spin" size={17} /> : <Download size={17} />}
          Скачать PDF
        </button>
        {user ? (
          <button className="btn btn-outline" type="button" onClick={handleSave} disabled={busy === 'save'}>
            {busy === 'save' ? <LoaderCircle className="spin" size={17} /> : <Save size={17} />}
            {savedId ? 'В кабинете' : 'В кабинет'}
          </button>
        ) : (
          <button className="btn btn-outline" type="button" onClick={onNeedLogin}>
            <LogIn size={17} /> Войти
          </button>
        )}
        {savedId && (
          <button className="btn btn-quiet" type="button" onClick={onCabinet}>
            Кабинет <ArrowUpRight size={16} />
          </button>
        )}
      </div>

      {message && (
        <p className="inline-alert result-message" role="status">
          <Check size={16} aria-hidden="true" /> {message}
        </p>
      )}

      <p className="result-swipe-hint">
        Свайп влево — следующий раздел <ArrowRight size={14} aria-hidden="true" />
      </p>
    </main>
  )
}
