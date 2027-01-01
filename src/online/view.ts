import { N, flip } from '../core/board.ts'
import type { Action, Cap, GameEvent, Player, State } from '../core/rules.ts'

/**
 * Каждый видит себя розовым и слева. Поле симметрично, поэтому второму игроку
 * показываем ту же партию, отражённую слева направо и с переставленными сторонами.
 * Двойное отражение возвращает исходное.
 */
const cell = (i: number) => (i < 0 ? i : flip(i))
const who = <T extends number>(p: T): T => (p < 0 ? p : 1 - p) as T
const swap = <T>([a, b]: [T, T]): [T, T] => [b, a]
const cells = <T>(a: T[], f: (x: T) => T = (x) => x): T[] => Array.from({ length: N }, (_, i) => f(a[flip(i)]))
const cap = (c: Cap): Cap => ({ ...c, cell: cell(c.cell), owner: who(c.owner) })

export function flipState(s: State): State {
  return {
    ...s,
    trees: s.trees.map((t) => ({ cells: t.cells.map(cell) })),
    hearts: swap([cell(s.hearts[0]), cell(s.hearts[1])]),
    owner: cells(s.owner, who),
    from: cells(s.from, cell),
    dead: cells(s.dead),
    deadOf: cells(s.deadOf, who),
    caps: s.caps.map(cap),
    spirals: s.spirals.map((x) => ({ center: cell(x.center), owner: who(x.owner) })),
    links: s.links.map(([a, b]) => [cell(a), cell(b)]),
    sap: swap(s.sap),
    sheet: swap(s.sheet),
    mirror: swap(s.mirror),
    turn: who(s.turn),
  }
}

export function flipAction(a: Action): Action {
  if (a.t === 'grow') return { t: 'grow', from: cell(a.from), to: cell(a.to) }
  if (a.t === 'raise') return { ...a, cell: cell(a.cell), ...(a.center === undefined ? {} : { center: cell(a.center) }) }
  return a
}

export function flipEvent(e: GameEvent): GameEvent {
  switch (e.t) {
    case 'grow':
    case 'cut':
      return { ...e, player: who(e.player), from: cell(e.from), to: cell(e.to) }
    case 'slip':
      return { ...e, player: who(e.player), wanted: cell(e.wanted), got: cell(e.got) }
    case 'die':
      return { ...e, of: who(e.of), cells: e.cells.map(cell) }
    case 'capDie':
      return { ...e, cap: cap(e.cap) }
    case 'raise':
      return { ...e, cap: cap(e.cap), center: e.center === undefined ? undefined : cell(e.center) }
    case 'sap':
      return { ...e, player: who(e.player) }
    default:
      return e
  }
}

/** Партия глазами игрока `p`. */
export const viewState = (s: State, p: Player) => (p ? flipState(s) : s)
export const viewAction = (a: Action, p: Player) => (p ? flipAction(a) : a)
export const viewEvents = (ev: GameEvent[], p: Player) => (p ? ev.map(flipEvent) : ev)
