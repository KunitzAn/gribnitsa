import type { Level } from '../core/ai.ts'
import type { Action, State } from '../core/rules.ts'

/** Компьютер думает в отдельном потоке, чтобы анимация не дёргалась. */
let worker: Worker | null = null
let next = 0
const waiting = new Map<number, (a: Action) => void>()

export function think(state: State, level: Level): Promise<Action> {
  if (!worker) {
    worker = new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; action: Action }>) => {
      waiting.get(e.data.id)?.(e.data.action)
      waiting.delete(e.data.id)
    }
  }
  const id = next++
  return new Promise((ok) => {
    waiting.set(id, ok)
    worker!.postMessage({ id, state, level })
  })
}
