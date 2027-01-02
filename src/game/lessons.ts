import { BOARDS } from '../core/board.ts'
import { RULES, applyTo, clone, fieldOf, newGame, type Action, type GameEvent, type State, type Variant } from '../core/rules.ts'

/** Учимся всегда на маленьком поле: оно видно целиком. */
const { rc: at, flip } = BOARDS.small

/** Что нужно сделать на этом шаге. Остальное поле в обучении не нажимается. */
export type Goal =
  | { t: 'grow'; cell: number }
  | { t: 'plain' | 'mirror'; cell: number }
  | { t: 'spiral'; cell: number; center: number }
  | { t: 'read' }

export interface Lesson {
  title: string
  text: string
  goal: Goal
  /** подготовка поля: чужие ходы и перемотка времени */
  setup: (s: State, ev: GameEvent[]) => void
}

const own = (s: State, p: 0 | 1, cells: [number, number][]) => {
  for (const [r, c] of cells) {
    const i = at(r, c)
    s.owner[i] = p
    s.dead[i] = 0
    s.deadOf[i] = -1
  }
}

const ROOT = [at(0, 2), at(1, 2), at(2, 2), at(3, 2), at(4, 2)]
const SIDE = [at(0, 0), at(1, 0), at(2, 0)]

/** Перемотка: сеть доросла до верхнего ряда, сока хватает на гриб. */
function surface(s: State, ev: GameEvent[]) {
  own(s, 0, [[2, 2], [1, 2], [0, 1], [0, 2], [0, 3]])
  s.sap[0] = RULES.capCost
  ev.push({ t: 'sap', player: 0, trees: [0] })
}

const ALL: (Lesson & { only?: Variant })[] = [
  {
    title: 'Прорасти',
    text: 'Розовое сердце — это ты. Коснись светящейся клетки, и туда вырастет нить. За ход одно действие.',
    goal: { t: 'grow', cell: at(5, 1) },
    setup: () => {},
  },
  {
    title: 'Найди корень',
    text: 'Теперь дотянись до корня дерева. Из корней капает сок, он нужен для всего остального.',
    goal: { t: 'grow', cell: at(4, 2) },
    setup: () => {},
  },
  {
    title: 'Перережь',
    text: `Дерево тебя поит, сок в капле внизу. А соперник уже поднял гриб. Перережь его нить, это стоит ${RULES.cutCost}\u00a0сока.`,
    goal: { t: 'grow', cell: at(4, 3) },
    setup: (s, ev) => {
      own(s, 1, [[6, 6], [5, 5], [5, 4], [4, 4], [4, 3], [3, 2], [2, 3], [1, 3], [0, 4]])
      const kind = s.variant === 'simple' ? 'plain' : 'mirror'
      const cap = { cell: at(0, 4), owner: 1 as const, kind: kind as 'plain' | 'mirror', ply: 0 }
      s.caps = [cap]
      s.sheet[1][kind]--
      s.sap[0] = 4
      ev.push({ t: 'sap', player: 0, trees: [0] }, { t: 'raise', cap })
    },
  },
  {
    title: 'Съешь остатки',
    text: 'Всё, что потеряло связь с сердцем, погасло, и гриб погиб вместе с очками. Съешь погасшую клетку: это ещё и сок.',
    goal: { t: 'grow', cell: at(3, 2) },
    setup: (s) => {
      s.dead = s.dead.map((d) => (d ? RULES.deadPlies : 0))
    },
  },
  {
    only: 'simple',
    title: 'Подними гриб',
    text: `Сеть доросла до поверхности. Нажми кнопку «Поднять гриб» внизу, потом клетку в верхнем ряду. Гриб стоит ${RULES.capCost}\u00a0сока и даёт ${RULES.capPoints}\u00a0очка.`,
    goal: { t: 'plain', cell: at(0, 1) },
    setup: surface,
  },
  {
    only: 'magic',
    title: 'Подними гриб',
    text: `Сеть доросла до поверхности. Нажми на Зеркальник внизу, потом на клетку в верхнем ряду. Гриб стоит ${RULES.capCost}\u00a0сока и даёт ${RULES.capPoints}\u00a0очка.`,
    goal: { t: 'mirror', cell: at(0, 1) },
    setup: surface,
  },
  {
    only: 'magic',
    title: 'Закрути землю',
    text: 'Соперник целился влево, а вырос вправо: так работает Зеркальник. Теперь подними Спиральник и выбери, где закрутить землю.',
    goal: { t: 'spiral', cell: at(0, 3), center: at(4, 4) },
    setup: (s, ev) => {
      s.turn = 1
      s.actions = 1
      applyTo(s, { t: 'grow', from: at(5, 4), to: at(6, 4) }, ev)
      s.mirror[1] = 0
      s.sap[0] = RULES.capCost
    },
  },
  {
    only: 'magic',
    title: 'Прыгни сквозь спираль',
    text: 'Клетки с колечками одного цвета теперь соседи. Прорасти на другую сторону, прямо к чужому дереву.',
    goal: { t: 'grow', cell: at(4, 6) },
    setup: () => {},
  },
  {
    title: 'Одно целое',
    text: 'Ближе к утру сети срастутся на два раунда: расти можно от любой нити, резать нельзя. Потом каждому останется своё.',
    goal: { t: 'read' },
    setup: (s) => {
      s.ply = fieldOf(s).phaseStart[3] * 2
    },
  },
  {
    title: 'Дождись рассвета',
    text: 'Партия идёт с 4:19 до рассвета. Победит тот, у кого больше очков за живые грибы, поэтому береги их связь с сердцем.',
    goal: { t: 'read' },
    setup: (s) => {
      s.ply = fieldOf(s).phaseStart[4] * 2
    },
  },
]

/** В простой игре шагов про силы нет. */
const SETS: Record<Variant, Lesson[]> = {
  simple: ALL.filter((l) => l.only !== 'magic'),
  magic: ALL.filter((l) => l.only !== 'simple'),
}
export const lessonsFor = (s: State) => SETS[s.variant]

/** Учебное поле: одно и то же для всех, деревья стоят так, как нужно шагам. */
export function lessonField(variant: Variant): State {
  const s = newGame(1943, variant)
  s.trees = [ROOT, ROOT.map(flip), SIDE, SIDE.map(flip)].map((cells) => ({ cells }))
  s.sap = [0, 0]
  return s
}

/** Поле для шага `n` из того, что осталось после прошлого. Ход всегда у ученика. */
export function prepare(prev: State, n: number): { state: State; events: GameEvent[] } {
  const state = clone(prev)
  const events: GameEvent[] = []
  state.ply = 0
  lessonsFor(state)[n].setup(state, events)
  state.turn = 0
  state.actions = 1
  return { state, events: events.filter((e) => e.t !== 'phase') }
}

/** Подходит ли ход к заданию шага. */
export function fits(goal: Goal, a: Action): boolean {
  if (goal.t === 'read') return false
  if (goal.t === 'grow') return a.t === 'grow' && a.to === goal.cell
  return a.t === 'raise' && a.kind === goal.t && a.cell === goal.cell && (goal.t !== 'spiral' || a.center === goal.center)
}
