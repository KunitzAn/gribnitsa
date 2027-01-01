import { CELLS, N, NEIGHBORS, cellRC, distance, flip, mirrorAround, spiralLinks } from './board.ts'
import { rng } from './rng.ts'

export type Player = 0 | 1
/** plain — простой гриб: только очки, без силы */
export type Kind = 'plain' | 'mirror' | 'spiral'
export const KINDS: Kind[] = ['plain', 'mirror', 'spiral']
/** Простая игра или с силами грибов. Выбирается до партии. */
export type Variant = 'simple' | 'magic'
export const PHASES = ['dew', 'whisper', 'bloom', 'one', 'dawn'] as const
export type Phase = (typeof PHASES)[number]

/** Числа баланса. Подобраны прогоном `npm run balance`. */
export const RULES = {
  rounds: 24,
  /** с какого раунда (от 0) начинается каждая фаза */
  phaseStart: [0, 6, 12, 18, 20],
  /** второй получает больше, чтобы первый ход не решал партию */
  startSap: { simple: [1, 4], magic: [2, 3] } as Record<Variant, [number, number]>,
  maxSap: 9,
  cutCost: 3,
  capCost: 5,
  capPoints: 3,
  eatSap: 1,
  /** сколько ходов лежит погасшая клетка */
  deadPlies: 6,
  mirrorTurns: 2,
  /** действий за ход, пока сеть общая */
  oneActions: 2,
  /** сколько грибов на листке у каждого */
  sheet: {
    simple: { plain: 5, mirror: 0, spiral: 0 },
    magic: { plain: 0, mirror: 3, spiral: 2 },
  } as Record<Variant, Record<Kind, number>>,
}

export interface Tree {
  /** клетки корня сверху вниз */
  cells: number[]
}

export interface Cap {
  cell: number
  owner: Player
  kind: Kind
  /** номер хода, когда подняли */
  ply: number
}

export interface State {
  seed: number
  variant: Variant
  trees: Tree[]
  hearts: [number, number]
  /** -1 пусто, иначе игрок */
  owner: number[]
  /** из какой клетки выросла нить */
  from: number[]
  /** сколько ходов ещё лежит погасшая клетка, 0 — её нет */
  dead: number[]
  deadOf: number[]
  caps: Cap[]
  spirals: { center: number; owner: Player }[]
  links: [number, number][]
  sap: [number, number]
  sheet: [Record<Kind, number>, Record<Kind, number>]
  /** сколько ходов игрока ещё отражается */
  mirror: [number, number]
  ply: number
  turn: Player
  actions: number
  over: boolean
}

export type Action =
  | { t: 'grow'; from: number; to: number }
  | { t: 'raise'; kind: Kind; cell: number; center?: number }
  | { t: 'pass' }

export type GameEvent =
  | { t: 'grow'; player: Player; from: number; to: number; ate: boolean }
  | { t: 'cut'; player: Player; from: number; to: number }
  | { t: 'slip'; player: Player; wanted: number; got: number }
  | { t: 'die'; of: Player; cells: number[] }
  | { t: 'capDie'; cap: Cap }
  | { t: 'raise'; cap: Cap; center?: number }
  | { t: 'sap'; player: Player; trees: number[] }
  | { t: 'phase'; phase: Phase }
  | { t: 'over' }

export const other = (p: Player): Player => (p ? 0 : 1)
export const roundOf = (s: State) => Math.min(RULES.rounds - 1, Math.floor(s.ply / 2))

export function phaseIndex(s: State): number {
  const r = roundOf(s)
  let i = 0
  while (i + 1 < RULES.phaseStart.length && r >= RULES.phaseStart[i + 1]) i++
  return i
}
export const phaseOf = (s: State): Phase => PHASES[phaseIndex(s)]
export const isOne = (s: State) => phaseOf(s) === 'one'

/* ---------- начало партии ---------- */

function growRoot(rand: () => number, col: number, depth: number, taken: Set<number>, bias: number, limit: (i: number) => boolean) {
  const cells = [cellRC(0, col)]
  while (cells.length < depth) {
    const last = cells[cells.length - 1]
    const down = NEIGHBORS[last].filter(
      (i) => CELLS[i].row === CELLS[last].row + 1 && !taken.has(i) && limit(i),
    )
    if (!down.length) break
    down.sort((a, b) => (CELLS[a].x - CELLS[b].x) * bias)
    cells.push(down[rand() < 0.68 ? 0 : down.length - 1])
  }
  return cells
}

export function newGame(seed: number, variant: Variant = 'magic'): State {
  const rand = rng(seed)
  const hearts: [number, number] = [cellRC(6, 1), cellRC(6, 7)]
  const taken = new Set<number>()
  const trees: Tree[] = []
  const left = (i: number) => CELLS[i].x < 4 && distance(i, hearts[0]) > 1

  // Поле зеркальное, чтобы никому не досталась лучшая половина.
  const outer = rand() < 0.5 ? 0 : 1
  for (const [col, depth] of [
    [outer, 3 + Math.floor(rand() * 2)],
    [outer + 2, 4 + Math.floor(rand() * 3)],
  ]) {
    const cells = growRoot(rand, col, depth, taken, rand() < 0.5 ? 1 : -1, left)
    for (const c of cells) {
      taken.add(c)
      taken.add(flip(c))
    }
    trees.push({ cells }, { cells: cells.map(flip) })
  }
  // Среднее дерево уходит глубже всех: за него и начинается спор.
  const mid = growRoot(rand, 4, 6 + Math.floor(rand() * 3), taken, rand() < 0.5 ? 1 : -1, (i) => Math.abs(CELLS[i].x - 4) < 1)
  trees.push({ cells: mid })

  const owner = Array<number>(N).fill(-1)
  owner[hearts[0]] = 0
  owner[hearts[1]] = 1
  const s: State = {
    seed,
    variant,
    trees,
    hearts,
    owner,
    from: Array<number>(N).fill(-1),
    dead: Array<number>(N).fill(0),
    deadOf: Array<number>(N).fill(-1),
    caps: [],
    spirals: [],
    links: [],
    sap: [...RULES.startSap[variant]],
    sheet: [{ ...RULES.sheet[variant] }, { ...RULES.sheet[variant] }],
    mirror: [0, 0],
    ply: 0,
    turn: 0,
    actions: 1,
    over: false,
  }
  return s
}

export function clone(s: State): State {
  return {
    ...s,
    owner: s.owner.slice(),
    from: s.from.slice(),
    dead: s.dead.slice(),
    deadOf: s.deadOf.slice(),
    caps: s.caps.slice(),
    spirals: s.spirals.slice(),
    links: s.links.slice(),
    sap: [s.sap[0], s.sap[1]],
    sheet: [{ ...s.sheet[0] }, { ...s.sheet[1] }],
    mirror: [s.mirror[0], s.mirror[1]],
  }
}

/* ---------- запросы ---------- */

/** Соседи с учётом закрученных участков. */
export function neighbors(s: State, i: number): number[] {
  if (!s.links.length) return NEIGHBORS[i]
  let out = NEIGHBORS[i]
  for (const [a, b] of s.links) {
    if (a === i) out = out === NEIGHBORS[i] ? [...out, b] : (out.push(b), out)
    else if (b === i) out = out === NEIGHBORS[i] ? [...out, a] : (out.push(a), out)
  }
  return out
}

/** Расстояние от сердца по своей сети, -1 — связи нет. */
export function depths(s: State, p: Player): number[] {
  const d = Array<number>(N).fill(-1)
  const queue = [s.hearts[p]]
  d[s.hearts[p]] = 0
  for (let k = 0; k < queue.length; k++) {
    for (const j of neighbors(s, queue[k])) {
      if (d[j] < 0 && s.owner[j] === p) {
        d[j] = d[queue[k]] + 1
        queue.push(j)
      }
    }
  }
  return d
}

/** Кого поит дерево: у кого больше его корней. Поровну — обоих. */
export function treeFeeds(s: State, t: Tree, p: Player): boolean {
  let mine = 0
  let theirs = 0
  for (const c of t.cells) {
    if (s.owner[c] === p) mine++
    else if (s.owner[c] >= 0) theirs++
  }
  if (isOne(s)) return mine + theirs > 0
  return mine > 0 && mine >= theirs
}

export function income(s: State, p: Player): number {
  let n = 0
  for (const t of s.trees) if (treeFeeds(s, t, p)) n++
  return n
}

export function points(s: State, p: Player): number {
  let n = 0
  for (const c of s.caps) if (c.owner === p) n += RULES.capPoints
  return n
}

export function netSize(s: State, p: Player): number {
  let n = 0
  for (const o of s.owner) if (o === p) n++
  return n
}

/** Победитель: очки, при равенстве — размер живой сети. null — ничья. */
export function winner(s: State): Player | null {
  const d = points(s, 0) - points(s, 1) || netSize(s, 0) - netSize(s, 1)
  return d > 0 ? 0 : d < 0 ? 1 : null
}

const canStart = (s: State, i: number, p: Player) => (isOne(s) ? s.owner[i] >= 0 : s.owner[i] === p)

function canEnter(s: State, to: number, p: Player): boolean {
  const o = s.owner[to]
  if (o === -1) return true
  if (o === p || isOne(s)) return false
  return to !== s.hearts[other(p)] && s.sap[p] >= RULES.cutCost
}

/** Откуда потянется нить в эту клетку: из ближайшей к сердцу точки. */
export function sourceFor(s: State, to: number, p: Player = s.turn): number {
  if (!canEnter(s, to, p)) return -1
  const own = depths(s, p)
  const their = isOne(s) ? depths(s, other(p)) : null
  let best = -1
  let bestD = Infinity
  for (const j of neighbors(s, to)) {
    if (!canStart(s, j, p)) continue
    const d = s.owner[j] === p ? own[j] : 100 + (their?.[j] ?? 0)
    if (d < bestD) {
      bestD = d
      best = j
    }
  }
  return best
}

/** Все клетки, куда можно прорасти, с клеткой-источником. */
export function growTargets(s: State, p: Player = s.turn): Map<number, number> {
  const own = depths(s, p)
  const their = isOne(s) ? depths(s, other(p)) : null
  const out = new Map<number, number>()
  const best = new Map<number, number>()
  for (let i = 0; i < N; i++) {
    if (!canStart(s, i, p)) continue
    const d = s.owner[i] === p ? own[i] : 100 + (their?.[i] ?? 0)
    for (const j of neighbors(s, i)) {
      if (d < (best.get(j) ?? Infinity) && canEnter(s, j, p)) {
        best.set(j, d)
        out.set(j, i)
      }
    }
  }
  return out
}

export function canAffordCap(s: State, kind: Kind, p: Player = s.turn): boolean {
  return s.sap[p] >= RULES.capCost && s.sheet[p][kind] > 0
}

/** Клетки у поверхности, где игрок может поднять гриб. */
export function capCells(s: State, p: Player = s.turn): number[] {
  const out: number[] = []
  for (let i = 0; i < N && CELLS[i].row === 0; i++) {
    if (s.owner[i] === p && !s.caps.some((c) => c.cell === i)) out.push(i)
  }
  return out
}

export function canSpiral(s: State, center: number): boolean {
  if (s.spirals.some((x) => distance(x.center, center) < 2)) return false
  return spiralLinks(center).length >= 2
}

export function isLegal(s: State, a: Action): boolean {
  if (s.over) return false
  const p = s.turn
  switch (a.t) {
    case 'grow':
      return (
        a.from >= 0 && a.from < N && a.to >= 0 && a.to < N &&
        canStart(s, a.from, p) &&
        neighbors(s, a.from).includes(a.to) &&
        canEnter(s, a.to, p)
      )
    case 'raise':
      return (
        canAffordCap(s, a.kind, p) &&
        capCells(s, p).includes(a.cell) &&
        (a.kind !== 'spiral' || (a.center !== undefined && a.center >= 0 && a.center < N && canSpiral(s, a.center)))
      )
    case 'pass':
      return growTargets(s, p).size === 0
  }
}

/* ---------- ход ---------- */

/** Гасит всё, что потеряло связь с сердцем. */
function prune(s: State, p: Player, ev: GameEvent[] | null) {
  const d = depths(s, p)
  const gone: number[] = []
  for (let i = 0; i < N; i++) if (s.owner[i] === p && d[i] < 0) gone.push(i)
  if (!gone.length) return
  for (const i of gone) {
    s.owner[i] = -1
    s.dead[i] = RULES.deadPlies
    s.deadOf[i] = p
    dropCap(s, i, ev)
  }
  ev?.push({ t: 'die', of: p, cells: gone })
}

function dropCap(s: State, cell: number, ev: GameEvent[] | null) {
  const cap = s.caps.find((c) => c.cell === cell)
  if (!cap) return
  s.caps = s.caps.filter((c) => c !== cap)
  ev?.push({ t: 'capDie', cap })
}

export function applyTo(s: State, a: Action, ev: GameEvent[] | null = null): State {
  const p = s.turn
  if (a.t === 'grow') {
    let to = a.to
    if (s.mirror[p] > 0) {
      // Под зеркалом нить уходит в другую сторону, если там можно расти.
      const m = mirrorAround(a.from, a.to)
      if (m >= 0 && m !== to && neighbors(s, a.from).includes(m) && canEnter(s, m, p)) {
        ev?.push({ t: 'slip', player: p, wanted: to, got: m })
        to = m
      }
    }
    const cut = s.owner[to] >= 0
    if (cut) {
      s.sap[p] -= RULES.cutCost
      dropCap(s, to, ev)
    }
    const ate = s.dead[to] > 0
    if (ate) s.sap[p] = Math.min(RULES.maxSap, s.sap[p] + RULES.eatSap)
    s.dead[to] = 0
    s.deadOf[to] = -1
    s.owner[to] = p
    s.from[to] = a.from
    ev?.push(cut ? { t: 'cut', player: p, from: a.from, to } : { t: 'grow', player: p, from: a.from, to, ate })
    if (cut) prune(s, other(p), ev)
  } else if (a.t === 'raise') {
    s.sap[p] -= RULES.capCost
    s.sheet[p][a.kind]--
    const cap: Cap = { cell: a.cell, owner: p, kind: a.kind, ply: s.ply }
    s.caps.push(cap)
    if (a.kind === 'mirror') {
      s.mirror[other(p)] = RULES.mirrorTurns
    } else if (a.kind === 'spiral') {
      s.spirals.push({ center: a.center!, owner: p })
      s.links.push(...spiralLinks(a.center!))
    }
    ev?.push({ t: 'raise', cap, center: a.center })
  }
  if (a.t === 'pass') s.actions = 1
  if (--s.actions <= 0) endTurn(s, ev)
  return s
}

function endTurn(s: State, ev: GameEvent[] | null) {
  const p = s.turn
  if (s.mirror[p] > 0) s.mirror[p]--
  for (let i = 0; i < N; i++) if (s.dead[i] > 0 && --s.dead[i] === 0) s.deadOf[i] = -1

  if (s.ply + 1 >= RULES.rounds * 2) {
    s.over = true
    ev?.push({ t: 'over' })
    return
  }
  const before = phaseIndex(s)
  s.ply++
  s.turn = other(p)
  const now = phaseIndex(s)
  if (now !== before) {
    ev?.push({ t: 'phase', phase: PHASES[now] })
    // Общая сеть рвётся: каждому остаётся то, что он вырастил сам.
    if (PHASES[before] === 'one') {
      prune(s, 0, ev)
      prune(s, 1, ev)
    }
  }
  s.actions = isOne(s) ? RULES.oneActions : 1

  const fed: number[] = []
  s.trees.forEach((t, i) => treeFeeds(s, t, s.turn) && fed.push(i))
  if (fed.length) {
    s.sap[s.turn] = Math.min(RULES.maxSap, s.sap[s.turn] + fed.length)
    ev?.push({ t: 'sap', player: s.turn, trees: fed })
  }
}

/** Чистый ход: исходное состояние не меняется. */
export function play(s: State, a: Action): { state: State; events: GameEvent[] } {
  if (!isLegal(s, a)) throw new Error('Так сходить нельзя')
  const events: GameEvent[] = []
  return { state: applyTo(clone(s), a, events), events }
}
