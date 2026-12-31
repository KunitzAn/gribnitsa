import { create } from 'zustand'
import type { Level } from '../core/ai.ts'
import {
  RULES, canAffordCap, canSpiral, capCells, growTargets, isLegal, newGame, phaseOf, play,
  type Action, type GameEvent, type Kind, type Phase, type Player, type State,
} from '../core/rules.ts'
import { think } from './brain.ts'
import { LESSONS, fits, lessonField, prepare } from './lessons.ts'

export const ME: Player = 0

export type Mode = { t: 'grow' } | { t: 'cap'; kind: Kind } | { t: 'center'; cell: number }

export interface Settings {
  fx: number
  sound: boolean
  top: boolean
  level: Level
}

interface Store {
  screen: 'menu' | 'game'
  state: State
  /** события последнего хода и его номер: по номеру сцена понимает, что пора играть анимацию */
  events: GameEvent[]
  tick: number
  mode: Mode
  note: { text: string; id: number } | null
  banner: { phase: Phase; id: number } | null
  /** партия закончена и споры уже сложились в узор */
  result: boolean
  saved: boolean
  settings: Settings
  /** номер шага обучения, null — обычная игра */
  lesson: number | null
  /** обучение открыли посреди партии: после него к ней вернёмся */
  parked: State | null
  learn: () => void
  nextLesson: () => void
  leaveLesson: (play: boolean) => void
  start: () => void
  resume: () => void
  menu: () => void
  act: (a: Action) => void
  tapCell: (cell: number) => void
  setMode: (m: Mode) => void
  say: (text: string) => void
  set: (s: Partial<Settings>) => void
}

const SAVE = 'gribnitsa:game'
const PREFS = 'gribnitsa:settings'

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Приватный режим: просто играем без сохранения
  }
}

/** Версия нужна, чтобы партия по старым правилам не сломала новые. */
const VERSION = 1
const load = () => {
  const s = read<{ v: number; state: State }>(SAVE)
  return s?.v === VERSION && !s.state.over ? s.state : null
}

const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const defaults: Settings = { fx: calm ? 0.25 : 0.85, sound: true, top: false, level: 'awake' }
export const randomSeed = () => Math.floor(Math.random() * 2 ** 31)

let session = 0
let ids = 0

export const useGame = create<Store>()((set, get) => {
  /** Ход компьютера: пауза, чтобы успеть рассмотреть прошлую анимацию. */
  async function rival() {
    const mine = session
    const { state, settings } = get()
    if (state.over || state.turn === ME) return
    const [action] = await Promise.all([think(state, settings.level), new Promise((r) => setTimeout(r, 1150))])
    if (mine !== session || get().state !== state) return
    apply(action)
  }

  function apply(a: Action) {
    const { state, events } = play(get().state, a)
    set({ state, events, tick: get().tick + 1, mode: { t: 'grow' } })
    write(SAVE, state.over ? null : { v: VERSION, state })
    set({ saved: !state.over })
    describe(events)
    if (state.over) {
      const mine = session
      setTimeout(() => mine === session && set({ result: true }), 6200)
    } else if (state.turn !== ME) void rival()
    else if (isLegal(state, { t: 'pass' }) && !capReady(state)) apply({ t: 'pass' })
  }

  const capReady = (s: State) => capCells(s).length > 0 && (canAffordCap(s, 'mirror') || canAffordCap(s, 'spiral'))

  function describe(events: GameEvent[]) {
    const { say } = get()
    for (const e of events) {
      if (e.t === 'phase') set({ banner: { phase: e.phase, id: ++ids } })
      else if (e.t === 'slip') say(e.player === ME ? 'Зеркало увело нить в другую сторону' : 'Соперник запутался в зеркале')
      else if (e.t === 'die' && !events.some((x) => x.t === 'phase')) say(e.of === ME ? `Связь потеряна, погасло: ${e.cells.length}` : `Отрезано у соперника: ${e.cells.length}`)
      else if (e.t === 'raise' && e.cap.owner !== ME) say(e.cap.kind === 'mirror' ? 'Зеркальник: два твоих хода отразятся' : 'Спиральник закрутил землю')
    }
  }

  function begin(state: State) {
    session++
    set({ screen: 'game', lesson: null, parked: null, state, events: [], tick: 0, mode: { t: 'grow' }, result: false, note: null, saved: true, banner: { phase: phaseOf(state), id: ++ids } })
    if (state.turn !== ME) void rival()
  }

  /** Ставит шаг обучения. Сохранённую партию обучение не трогает. */
  function lesson(n: number, from: State) {
    const { state, events } = prepare(from, n)
    set({ lesson: n, state, events, tick: get().tick + 1, mode: { t: 'grow' } })
  }

  function study(a: Action) {
    const n = get().lesson!
    if (!fits(LESSONS[n].goal, a)) return
    const mine = session
    const { state, events } = play(get().state, a)
    set({ state, events, tick: get().tick + 1, mode: { t: 'grow' } })
    // Даём досмотреть, что изменилось, и только потом меняем текст
    setTimeout(() => mine === session && lesson(n + 1, state), a.t === 'raise' ? 2300 : 1700)
  }

  return {
    screen: 'menu',
    state: newGame(419),
    events: [],
    tick: 0,
    mode: { t: 'grow' },
    note: null,
    banner: null,
    result: false,
    saved: load() !== null,
    settings: { ...defaults, ...read<Partial<Settings>>(PREFS) },
    lesson: null,
    parked: null,

    learn: () => {
      session++
      const { screen, state } = get()
      const parked = screen === 'game' && !state.over ? state : null
      set({ screen: 'game', parked, lesson: 0, state: prepare(lessonField(), 0).state, events: [], tick: 0, mode: { t: 'grow' }, result: false, note: null, banner: null })
    },
    nextLesson: () => {
      const { lesson: n, state } = get()
      if (n !== null && LESSONS[n].goal.t === 'read' && n + 1 < LESSONS.length) lesson(n + 1, state)
    },
    leaveLesson: (go) => {
      const { parked, menu } = get()
      if (parked) begin(parked)
      else if (go) begin(newGame(randomSeed()))
      else menu()
    },

    start: () => begin(newGame(randomSeed())),
    resume: () => begin(load() ?? newGame(randomSeed())),
    menu: () => {
      session++
      set({ screen: 'menu', lesson: null, parked: null, saved: load() !== null, result: false, banner: null })
    },
    act: (a) => {
      const { state } = get()
      if (state.turn !== ME || !isLegal(state, a)) return
      if (get().lesson === null) apply(a)
      else study(a)
    },
    tapCell: (cell) => {
      const { state, mode, act, say, lesson: n } = get()
      if (state.over || state.turn !== ME || cell < 0) return
      if (n !== null) {
        // В обучении нажимается только то, о чём говорит текст
        const goal = LESSONS[n].goal
        if (goal.t === 'read' || cell !== (mode.t === 'center' && goal.t === 'spiral' ? goal.center : goal.cell)) return
      }
      if (mode.t === 'grow') {
        const from = growTargets(state).get(cell)
        if (from !== undefined) act({ t: 'grow', from, to: cell })
        else if (state.owner[cell] === 1 - ME && state.sap[ME] < RULES.cutCost) say(`Чтобы перерезать, нужно ${RULES.cutCost} сока`)
      } else if (mode.t === 'cap') {
        if (!capCells(state).includes(cell)) set({ mode: { t: 'grow' } })
        else if (mode.kind === 'mirror') act({ t: 'raise', kind: 'mirror', cell })
        else set({ mode: { t: 'center', cell } })
      } else if (canSpiral(state, cell)) act({ t: 'raise', kind: 'spiral', cell: mode.cell, center: cell })
      else say('Здесь землю не закрутить')
    },
    setMode: (mode) => set({ mode }),
    say: (text) => set({ note: { text, id: ++ids } }),
    set: (s) => {
      const settings = { ...get().settings, ...s }
      write(PREFS, settings)
      set({ settings })
    },
  }
})
