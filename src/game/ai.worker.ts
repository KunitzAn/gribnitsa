import { chooseAction, type Level } from '../core/ai.ts'
import type { State } from '../core/rules.ts'

self.onmessage = (e: MessageEvent<{ id: number; state: State; level: Level }>) => {
  const { id, state, level } = e.data
  self.postMessage({ id, action: chooseAction(state, Math.random, level) })
}
