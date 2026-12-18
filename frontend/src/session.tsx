import { useEffect, useRef, useState } from 'react'
import { ArrowUp, AudioLines, Mic, Music2, Square, Volume2, X } from 'lucide-react'
import { reflect, type SessionTurn, type SessionPrompt } from './api'
import { recognition, playAmbient, type Dictation } from './session-audio'
import './session.css'

const opening = { message: 'Что сейчас занимает ваши мысли?', choices: ['Важное решение', 'Отношения', 'Не хватает сил'] }
const portraitOpening = { message: 'Насколько это похоже на ваш опыт?', choices: ['Узнаю себя', 'Только иногда', 'У меня иначе'] }
const steps = [
  { message: 'В какой ситуации вы заметили это в последний раз?', choices: ['За работой', 'Дома', 'В разговоре с близкими'] },
  { message: 'Что для вас сейчас особенно важно?', choices: ['Чтобы меня услышали', 'Время на себя', 'Ясность'] },
  { message: 'Что вы хотели бы попробовать?', choices: ['Взять паузу', 'Попросить о помощи', 'Сказать о своих желаниях'] },
  { message: 'К чему из этого разговора вам хочется вернуться позже?', choices: ['К тому, что для меня важно', 'К возможному первому шагу', 'Пока хочу понаблюдать'] },
]
function localPrompt(turns: SessionTurn[]) {
  const last = turns.at(-1)?.answer
  if (turns.length === 1) {
    if (last === 'Важное решение') return { message: 'Чего вам пока не хватает для выбора?', choices: ['Больше информации', 'Времени подумать', 'Возможности попробовать оба варианта'] }
    if (last === 'Отношения') return { message: 'Какого разговора вам сейчас не хватает?', choices: ['О близости', 'О границах', 'О поддержке'] }
    if (last === 'Не хватает сил') return { message: 'Что сегодня отняло больше всего сил?', choices: ['Дела', 'Общение', 'Ожидание'] }
    if (last === 'У меня иначе') return { message: 'Где вы особенно заметили это расхождение?', choices: ['В работе', 'С близкими', 'Наедине с собой'] }
  }
  const asked = new Set(turns.map(turn => turn.question.trim().toLowerCase()))
  return steps.slice(turns.length - 1).find(step => !asked.has(step.message.toLowerCase())) ?? {
    message: 'На этом можно остановиться. Ваши ответы собраны выше.',
    choices: [],
  }
}

type SessionProps = { topic?: string; allowAI: boolean; onDraft?: (text: string) => boolean }

export function Session({ topic = '', allowAI, onDraft }: SessionProps) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="session-launch" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <AudioLines size={20} aria-hidden />{topic ? 'Обсудить эту мысль' : 'Начать сеанс'}
    </button>
    {open && <Conversation topic={topic.slice(0, 600)} allowAI={allowAI} onClose={() => setOpen(false)} onDraft={onDraft} />}
  </>
}

function Conversation({ topic = '', allowAI, onDraft, onClose }: SessionProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [prompt, setPrompt] = useState<SessionPrompt>(topic ? portraitOpening : opening)
  const [turns, setTurns] = useState<SessionTurn[]>([])
  const [draft, setDraft] = useState('')
  const [remote, setRemote] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [draftFull, setDraftFull] = useState(false)
  const [listening, setListening] = useState(false)
  const [music, setMusic] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const stopMusic = useRef<ReturnType<typeof playAmbient> | null>(null)
  const mic = useRef<Dictation | null>(null)
  const controller = useRef<AbortController | null>(null)
  const speech = useRef<SpeechSynthesisUtterance | null>(null)
  const Recognition = recognition()
  function silence() {
    if (speech.current) {
      speech.current = null
      setSpeaking(false)
      try { window.speechSynthesis.cancel() } catch { /* Playback may have ended. */ }
    }
  }
  function stopAudio() {
    const input = mic.current
    mic.current = null
    setListening(false)
    try { input?.abort() } catch { /* The browser may have stopped capture already. */ }
    silence()
    void stopMusic.current?.then(stop => stop(), () => {})
    stopMusic.current = null
    setMusic(false)
  }
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    const hide = () => { if (document.hidden) stopAudio() }
    document.addEventListener('visibilitychange', hide)
    return () => {
      controller.current?.abort()
      document.removeEventListener('visibilitychange', hide)
      stopAudio()
      node.close()
    }
  }, [])

  async function send(answer: string) {
    if (busy || listening || !prompt.choices.length || !answer.trim()) return
    silence()
    const next = [...turns, { question: prompt.message, answer: answer.trim() }]
    setTurns(next)
    setDraft('')
    setDraftFull(false)
    setNotice('')
    let response: SessionPrompt | null = null
    if (allowAI && remote) {
      setBusy(true)
      const request = new AbortController()
      controller.current = request
      const timer = window.setTimeout(() => request.abort(), 18000)
      try {
        response = await reflect(topic, next, request.signal)
      } catch {
        // Keep the guided session available when offline.
      } finally {
        window.clearTimeout(timer)
        setBusy(false)
      }
      if (!response) {
        setRemote(false)
        setNotice('Не удалось подобрать вопрос по ответу. Подбор с ИИ выключен.')
      }
    }
    setPrompt(response ?? localPrompt(next))
    dialog.current?.scrollTo(0, 0)
  }

  function dictate() {
    if (!Recognition) return
    function cancelDictation() {
      const input = mic.current
      mic.current = null
      setListening(false)
      try { input?.abort() } catch { /* Capture may already have ended. */ }
      setNotice('Диктовка недоступна. Выберите ответ или используйте клавиатуру.')
    }
    try {
      if (mic.current) {
        const active = mic.current
        active.stop()
        // Allow the final transcript to arrive, even if the browser omits the end event.
        window.setTimeout(() => { if (mic.current === active) cancelDictation() }, 4000)
        return
      }
      silence()
      setNotice('')
      const input = new Recognition()
      mic.current = input
      input.lang = 'ru-RU'
      input.onresult = e => {
        if (mic.current !== input) return
        const transcript = e.results[0]?.[0]?.transcript?.trim()
        if (transcript) setDraft(text => (text + ' ' + transcript).trim().slice(0, 600))
      }
      function finish(error = false) {
        if (mic.current !== input) return
        mic.current = null
        setListening(false)
        if (error) setNotice('Не удалось распознать речь. Проверьте доступ к микрофону или выберите ответ.')
      }
      input.onerror = () => finish(true)
      input.onend = () => finish()
      setListening(true)
      input.start()
    } catch {
      cancelDictation()
    }
  }

  function speak() {
    if (speech.current) { silence(); return }
    const failure = 'Не удалось озвучить текст. Попробуйте ещё раз.'
    if (notice === failure) setNotice('')
    try {
      const utterance = new SpeechSynthesisUtterance(prompt.message)
      utterance.lang = 'ru-RU'
      utterance.rate = 0.92
      speech.current = utterance
      function finish(error = false) {
        if (speech.current !== utterance) return
        speech.current = null
        setSpeaking(false)
        if (error) setNotice(failure)
      }
      utterance.onend = () => finish()
      utterance.onerror = () => finish(true)
      setSpeaking(true)
      window.speechSynthesis.speak(utterance)
    } catch {
      speech.current = null
      setSpeaking(false)
      setNotice(failure)
    }
  }

  function sound() {
    if (stopMusic.current) {
      void stopMusic.current.then(stop => stop(), () => {})
      stopMusic.current = null
      setMusic(false)
      return
    }
    const pending = playAmbient()
    stopMusic.current = pending
    setMusic(true)
    void pending.catch(() => {
      if (stopMusic.current !== pending) return
      stopMusic.current = null
      setMusic(false)
      setNotice('Не удалось включить музыку.')
    })
  }

  const last = turns.at(-1)
  const finished = !prompt.choices.length
  async function copyAnswer() {
    if (!last) return
    try {
      await navigator.clipboard.writeText(last.question + '\n' + last.answer)
      setNotice('Последний ответ скопирован вместе с вопросом.')
    } catch {
      setNotice('Откройте «Ваши ответы» и выделите текст для копирования.')
    }
  }
  return <dialog className="session-sheet" ref={dialog} aria-label="Сеанс саморефлексии" onCancel={onClose}>
    <header>
      <span className="eyebrow">Время для себя</span>
      <button type="button" aria-label="Завершить сеанс" onClick={onClose}><X size={20}/></button>
    </header>
    <div className="session-audio">
      <button type="button" aria-pressed={music} onClick={sound}><Music2 size={17}/>Музыка</button>
      {typeof window.speechSynthesis?.speak === 'function' && typeof SpeechSynthesisUtterance === 'function' && <button type="button" disabled={busy || listening} aria-pressed={speaking} onClick={speak}>
        <Volume2 size={17}/>{speaking ? 'Остановить' : 'Озвучить'}
      </button>}
    </div>
    {allowAI && !finished && <label className="session-ai"><input type="checkbox" checked={remote} disabled={busy} onChange={e => setRemote(e.target.checked)} />
      <span><strong>Подбирать вопросы с ИИ</strong><br/><small>Разрешаю передать внешней модели {topic && 'выбранную цитату и '}до шести последних вопросов и ответов. Не указывайте личные данные.</small></span>
    </label>}
    {topic && !last && <blockquote>{topic}</blockquote>}
    {last && <details>
      <summary>Ваши ответы · {turns.length}</summary>
      {turns.map((t, i) => <p key={i}>{t.question}<br/><b>{t.answer}</b></p>)}
    </details>}
    <div aria-live="polite">
      {last && <p className="session-last">{last.answer}</p>}
      <h2>{busy ? 'Подбираю вопрос…' : prompt.message}</h2>
      {notice && <p>{notice}</p>}
    </div>
    <div className="session-answers" key={turns.length}>
      {!busy && prompt.choices.map((choice, i) => <button type="button" key={i} disabled={listening || !!draft.trim()} onClick={() => void send(choice)}>{choice}</button>)}
    </div>
    {!finished && <form onSubmit={e => { e.preventDefault(); void send(draft) }}>
      {Recognition && <button type="button" aria-label={listening ? 'Завершить диктовку' : 'Продиктовать ответ'} aria-pressed={listening} disabled={busy} onClick={dictate}>
        {listening ? <Square size={18}/> : <Mic size={20}/>}
      </button>}
      <textarea aria-label="Свой ответ" rows={2} placeholder={listening ? 'Слушаю…' : 'Свой ответ'} maxLength={600} value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} />
      <button type="submit" disabled={!draft.trim() || busy || listening} aria-label="Отправить ответ"><ArrowUp size={21}/></button>
    </form>}
    {!finished && !allowAI && <small>Здесь доступны готовые вопросы. Подбор с ИИ доступен в личном кабинете.</small>}
    <small>{Recognition ? 'Речь может обрабатывать голосовой сервис браузера. Проверьте текст перед отправкой.' : 'Для голоса используйте диктовку клавиатуры.'} После закрытия история сеанса исчезнет.</small>
    {last && (!onDraft || draftFull) && <button type="button" className="session-keep" disabled={busy} onClick={() => void copyAnswer()}>Скопировать последний ответ</button>}
    {last && onDraft && !draftFull && <button type="button" className="session-keep" disabled={busy} onClick={() => {
      if (onDraft(last.question + '\n' + last.answer)) onClose()
      else {
        setDraftFull(true)
        setNotice('В «Сегодня» не хватает места для всего ответа. Скопируйте его перед закрытием сеанса.')
      }
    }}>Перенести последний ответ в «Сегодня»</button>}
  </dialog>
}
