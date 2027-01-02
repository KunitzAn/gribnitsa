import { create } from 'zustand'
import type { Level } from '../core/ai.ts'
import type { Size } from '../core/board.ts'
import {
  KINDS, RULES, canAffordCap, canSpiral, capCells, growTargets, isLegal, newGame, phaseOf, play,
  type Action, type GameEvent, type Kind, type Phase, type Player, type State, type Variant,
} from '../core/rules.ts'
import { think } from './brain.ts'
import { playerOf, type Snapshot } from '../online/protocol.ts'
import { viewAction, viewEvents, viewState } from '../online/view.ts'
import { fits, lessonField, lessonsFor, prepare } from './lessons.ts'
import { Link, createRoom, forget, joinRoom, type Trouble } from './link.ts'

export const ME: Player = 0

export type Mode = { t: 'grow' } | { t: 'cap'; kind: Kind } | { t: 'center'; cell: number }

export interface Settings {
  fx: number
  sound: boolean
  top: boolean
  level: Level
  /** простые грибы или с силами, действует с новой партии */
  variant: Variant
  /** размер поля, тоже с новой партии */
  size: Size
}

/** Игра с другом. null — играем с компьютером. */
export interface Online {
  code: string
  /** есть ли связь с сервером */
  live: boolean
  /** друг сейчас в игре */
  friend: boolean
  /** второй ещё не пришёл */
  waiting: boolean
  /** побед: мои и друга */
  wins: [number, number]
  /** кто предлагает начать заново */
  asked: 'me' | 'friend' | null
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
  /** почему закрылась комната, показать в меню */
  trouble: Trouble | null
  online: Online | null
  /** открыть комнату с новым кодом */
  host: () => Promise<Trouble | null>
  /** войти по коду или вернуться на своё место */
  join: (code: string) => Promise<Trouble | null>
  /** закрыть комнату, в которую никто не пришёл */
  closeRoom: () => void
  /** позвать сыграть заново или согласиться */
  again: () => void
  decline: () => void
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

export function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}
export function write(key: string, value: unknown) {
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
  if (s?.v !== VERSION || s.state.over) return null
  // Партии, начатые до появления простой игры, были с силами
  if (!s.state.variant) {
    s.state.variant = 'magic'
    for (const sheet of s.state.sheet) sheet.plain = 0
  }
  s.state.size ??= 'small'
  return s.state
}

const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const defaults: Settings = { fx: calm ? 0.25 : 0.85, sound: true, top: false, level: 'awake', variant: 'simple', size: 'small' }
export const randomSeed = () => Math.floor(Math.random() * 2 ** 31)

let session = 0
let ids = 0

export const useGame = create<Store>()((set, get) => {
  /** Ход компьютера: пауза, чтобы успеть рассмотреть прошлую анимацию. */
  async function rival() {
    const mine = session
    const { state, settings, online } = get()
    if (online || state.over || state.turn === ME) return
    const [action] = await Promise.all([think(state, settings.level), new Promise((r) => setTimeout(r, 1150))])
    if (mine !== session || get().state !== state) return
    apply(action)
  }

  function apply(a: Action) {
    const { state, events } = play(get().state, a)
    if (get().online) {
      // Показываем свой ход сразу, сервер подтвердит его следом
      link?.act(round, rev, viewAction(a, side, state))
      rev++
    } else {
      write(SAVE, state.over ? null : { v: VERSION, state })
      set({ saved: !state.over })
    }
    land(state, events)
  }

  /** Ход сделан, свой или чужой: показать его и решить, что дальше. */
  function land(state: State, events: GameEvent[]) {
    set({ state, events, tick: get().tick + 1, mode: { t: 'grow' } })
    describe(events)
    if (state.over) {
      const mine = session
      setTimeout(() => mine === session && set({ result: true }), 6200)
    } else if (state.turn !== ME) void rival()
    else skip(state)
  }

  /** Расти некуда и гриб не поднять: ход пропускается сам. */
  function skip(state: State) {
    if (isLegal(state, { t: 'pass' }) && !capReady(state)) apply({ t: 'pass' })
  }

  const capReady = (s: State) => capCells(s).length > 0 && KINDS.some((k) => canAffordCap(s, k))

  function describe(events: GameEvent[]) {
    const { say, online } = get()
    const they = online ? 'Друг' : 'Соперник'
    for (const e of events) {
      if (e.t === 'phase') set({ banner: { phase: e.phase, id: ++ids } })
      else if (e.t === 'slip') say(e.player === ME ? 'Зеркало увело нить в другую сторону' : `${they} запутался в зеркале`)
      else if (e.t === 'die' && !events.some((x) => x.t === 'phase')) say(e.of === ME ? `Связь потеряна, погасло: ${e.cells.length}` : `Отрезано у ${online ? 'друга' : 'соперника'}: ${e.cells.length}`)
      else if (e.t === 'raise' && e.cap.owner !== ME) say({ plain: `${they} поднимает гриб`, mirror: 'Зеркальник: два твоих хода отразятся', spiral: 'Спиральник закрутил землю' }[e.cap.kind])
    }
  }

  function begin(state: State) {
    session++
    // Возвращаемся посреди партии — название фазы уже видели
    const banner = state.over ? null : { phase: phaseOf(state), id: ++ids }
    set({ screen: 'game', lesson: null, parked: null, state, events: [], tick: 0, mode: { t: 'grow' }, result: state.over, note: null, banner, trouble: null })
    if (!get().online) set({ saved: true })
    if (state.turn !== ME) void rival()
    else skip(state)
  }

  /* ---------- игра с другом ---------- */

  let link: Link | null = null
  // Что из комнаты уже показано: номер партии, число ходов и за кого играем
  let round = -1
  let rev = 0
  let side: Player = 0

  const deal = () => newGame(randomSeed(), get().settings.variant, get().settings.size)

  function hangUp() {
    link?.close()
    link = null
    round = -1
    set({ online: null })
  }

  function connect(code: string, token: string) {
    hangUp()
    set({ online: { code, live: false, friend: false, waiting: true, wins: [0, 0], asked: null } })
    link = new Link(code, token, {
      room: receive,
      live: (live) => {
        const { online } = get()
        if (online && online.live !== live) set({ online: { ...online, live } })
      },
      gone: (why) => {
        if (why === 'gone') forget(code)
        get().menu()
        set({ trouble: why })
      },
    })
  }

  /** Комната пришла с сервера: сравниваем с тем, что на экране. */
  function receive(r: Snapshot) {
    const other = r.seat ? 0 : 1
    set({
      online: {
        code: r.code, live: true, friend: r.online[other], waiting: !r.game,
        wins: [r.wins[r.seat], r.wins[other]],
        asked: r.asked === null ? null : r.asked === r.seat ? 'me' : 'friend',
      },
    })
    if (!r.game) return
    const fresh = r.round !== round
    // Свой ход уже показан, а сервер его ещё не видел: ждём
    if (!fresh && !r.reject && r.rev <= rev) return
    const next = !fresh && !r.reject && r.rev === rev + 1
    side = playerOf(r.seat, r.round)
    round = r.round
    rev = r.rev
    const state = viewState(r.game, side)
    // Партия подождёт, пока открыто обучение
    if (get().lesson !== null) set({ parked: state })
    else if (next) land(state, viewEvents(r.last, side, state))
    else begin(state)
  }

  /** Ставит шаг обучения. Сохранённую партию обучение не трогает. */
  function lesson(n: number, from: State) {
    const { state, events } = prepare(from, n)
    set({ lesson: n, state, events, tick: get().tick + 1, mode: { t: 'grow' } })
  }

  function study(a: Action) {
    const n = get().lesson!
    if (!fits(lessonsFor(get().state)[n].goal, a)) return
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
    online: null,
    trouble: null,

    host: async () => {
      set({ trouble: null })
      const r = await createRoom(get().settings.variant, get().settings.size)
      if (typeof r === 'string') return r
      connect(r.code, r.token)
      return null
    },
    join: async (code) => {
      set({ trouble: null })
      const r = await joinRoom(code)
      if (typeof r === 'string') return r
      connect(code, r.token)
      return null
    },
    closeRoom: () => {
      const { online } = get()
      if (online) forget(online.code)
      link?.send({ t: 'close' })
      hangUp()
    },
    again: () => link?.send({ t: 'again', round }),
    decline: () => link?.send({ t: 'decline', round }),

    learn: () => {
      session++
      const { screen, state, settings } = get()
      const parked = screen === 'game' && !state.over ? state : null
      // Посреди партии учим тому, во что сейчас играют
      const variant = parked?.variant ?? settings.variant
      set({ screen: 'game', parked, lesson: 0, state: prepare(lessonField(variant), 0).state, events: [], tick: 0, mode: { t: 'grow' }, result: false, note: null, banner: null })
    },
    nextLesson: () => {
      const { lesson: n, state } = get()
      if (n !== null && lessonsFor(state)[n].goal.t === 'read' && n + 1 < lessonsFor(state).length) lesson(n + 1, state)
    },
    leaveLesson: (go) => {
      const { parked, menu } = get()
      if (parked) begin(parked)
      else if (go) begin(deal())
      else menu()
    },

    start: () => {
      hangUp()
      begin(deal())
    },
    resume: () => {
      hangUp()
      begin(load() ?? deal())
    },
    menu: () => {
      session++
      hangUp()
      set({ screen: 'menu', lesson: null, parked: null, saved: load() !== null, result: false, banner: null })
    },
    act: (a) => {
      const { state } = get()
      if (state.turn !== ME || !isLegal(state, a)) return
      if (get().online?.live === false && get().lesson === null) return get().say('Нет связи, подключаюсь')
      if (get().lesson === null) apply(a)
      else study(a)
    },
    tapCell: (cell) => {
      const { state, mode, act, say, lesson: n } = get()
      if (state.over || state.turn !== ME || cell < 0) return
      if (n !== null) {
        // В обучении нажимается только то, о чём говорит текст
        const goal = lessonsFor(state)[n].goal
        if (goal.t === 'read' || cell !== (mode.t === 'center' && goal.t === 'spiral' ? goal.center : goal.cell)) return
      }
      if (mode.t === 'grow') {
        const from = growTargets(state).get(cell)
        if (from !== undefined) act({ t: 'grow', from, to: cell })
        else if (state.owner[cell] === 1 - ME && state.sap[ME] < RULES.cutCost) say(`Чтобы перерезать, нужно ${RULES.cutCost} сока`)
      } else if (mode.t === 'cap') {
        if (!capCells(state).includes(cell)) set({ mode: { t: 'grow' } })
        else if (mode.kind !== 'spiral') act({ t: 'raise', kind: mode.kind, cell })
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
