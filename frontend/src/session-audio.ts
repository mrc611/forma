// A slow pentatonic arpeggio with overlapping, softly detuned voices.
export async function playAmbient() {
  const ctx = new AudioContext()
  try {
    await ctx.resume()
  } catch (error) {
    void ctx.close()
    throw error
  }
  const master = ctx.createGain()
  master.gain.value = 0.045
  master.connect(ctx.destination)
  const sequence = [146.83, 220, 329.63, 440, 293.66, 369.99, 220, 329.63,
    110, 220, 293.66, 493.88, 440, 329.63, 220, 293.66]
  let next = ctx.currentTime
  let index = 0
  function schedule() {
    while (next < ctx.currentTime + 2.5) {
      const frequency = sequence[index++ % sequence.length]
      for (const detune of [-3, 3]) {
        const osc = ctx.createOscillator()
        osc.frequency.value = frequency
        osc.detune.value = detune
        const env = ctx.createGain()
        env.gain.setValueAtTime(0, next)
        env.gain.linearRampToValueAtTime(0.55, next + 1.1)
        env.gain.exponentialRampToValueAtTime(0.0001, next + 7)
        osc.connect(env).connect(master)
        osc.start(next)
        osc.stop(next + 7.1)
      }
      next += 1.65
    }
  }
  schedule()
  const timer = window.setInterval(schedule, 1000)
  return () => {
    window.clearInterval(timer)
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.04)
    window.setTimeout(() => void ctx.close(), 250)
  }
}

export type Dictation = {
  lang: string
  start(): void
  abort(): void
  stop(): void
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void
  onerror: () => void
  onend: () => void
}

export function recognition() {
  type SpeechWindow = Window & {
    SpeechRecognition?: new () => Dictation
    webkitSpeechRecognition?: new () => Dictation
  }
  const browser = window as SpeechWindow
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition
}
