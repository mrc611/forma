import { useEffect } from 'react'
import { ArrowLeft } from 'lucide-react'

type MarsGameProps = {
  onExit: () => void
}

export function MarsGame({ onExit }: MarsGameProps) {
  useEffect(() => {
    const previous = document.title
    document.title = 'Марс — игра Forma'
    return () => {
      document.title = previous
    }
  }, [])

  return (
    <main className="mars-game" aria-label="Игра Марс">
      <iframe
        className="mars-game__frame"
        src="/mars.html"
        title="Марс — игра Forma"
        allow="gamepad; fullscreen"
      />
      <button className="mars-game__back" type="button" onClick={onExit}>
        <ArrowLeft size={14} aria-hidden="true" />
        Forma
      </button>
    </main>
  )
}
