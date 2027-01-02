import { boardOf } from './board.ts'
import type { Rng } from './rng.ts'
import {
  RULES, applyTo, canAffordCap, canSpiral, capCells, clone, depths, fieldOf, growTargets, isOne, neighbors, netSize,
  other, points, roundOf, treeFeeds, type Action, type Player, type State,
} from './rules.ts'

export type Level = 'sleepy' | 'awake'

/** За сколько ростков игрок доберётся до каждой клетки. */
function reach(s: State, p: Player): number[] {
  const N = s.owner.length
  const d = Array<number>(N).fill(99)
  const buckets: number[][] = [[]]
  for (let i = 0; i < N; i++) {
    if (s.owner[i] === p) {
      d[i] = 0
      buckets[0].push(i)
    }
  }
  for (let k = 0; k < buckets.length; k++) {
    for (const i of buckets[k] ?? []) {
      if (d[i] !== k) continue
      for (const j of neighbors(s, i)) {
        const enemy = s.owner[j] === other(p)
        if (enemy && j === s.hearts[other(p)]) continue
        const nd = k + (enemy ? 2.5 : 1)
        const step = Math.ceil(nd)
        if (step < d[j]) {
          d[j] = step
          ;(buckets[step] ??= []).push(j)
        }
      }
    }
  }
  return d
}

/** Сколько игрок потеряет, если соперник перережет самое слабое место. */
function worstLoss(s: State, p: Player): number {
  const e = other(p)
  const N = s.owner.length
  let worst = 0
  for (let i = 0; i < N; i++) {
    if (s.owner[i] !== p || i === s.hearts[p]) continue
    if (!neighbors(s, i).some((j) => s.owner[j] === e)) continue
    s.owner[i] = e
    const d = depths(s, p)
    let loss = 0.6
    for (let j = 0; j < N; j++) if (s.owner[j] === p && d[j] < 0) loss += 0.6
    for (const c of s.caps) if (c.owner === p && (c.cell === i || d[c.cell] < 0)) loss += 9
    s.owner[i] = p
    if (loss > worst) worst = loss
  }
  return worst
}

function side(s: State, p: Player): number {
  const left = fieldOf(s).rounds - roundOf(s)
  const d = reach(s, p)
  let v = points(s, p) * 4 + netSize(s, p) * 0.25
  v += Math.min(s.sap[p], RULES.capCost + 2) * 0.7 * Math.min(1, left / 3)
  for (const t of s.trees) {
    if (treeFeeds(s, t, p)) v += 2.6 * Math.min(1, left / 8)
    else {
      let near = 99
      for (const c of t.cells) near = Math.min(near, d[c])
      v += (2.2 / (near + 0.6)) * Math.min(1, left / 8)
    }
  }
  // Место для грибов у поверхности
  let top = 99
  for (let i = 0; i < boardOf(s).cols; i++) top = Math.min(top, d[i])
  v += 5 - Math.min(top, 7) * 0.7
  v += Math.min(2, capCells(s, p).length) * 1.4
  return v
}

export function evaluate(s: State, p: Player): number {
  const e = other(p)
  let v = side(s, p) - side(s, e)
  if (s.over) return v + (points(s, p) - points(s, e)) * 20
  // Чужой удар ближе, чем свой, поэтому своя слабость весит больше.
  if (!isOne(s)) {
    const myTurn = s.turn === p
    const hit = (who: Player, w: number) => (s.sap[other(who)] + 1 >= RULES.cutCost ? worstLoss(s, who) * w : 0)
    v -= hit(p, myTurn ? 0.35 : 0.8)
    v += hit(e, myTurn ? 0.8 : 0.35)
  }
  return v
}

function candidates(s: State, rand: Rng): Action[] {
  const p = s.turn
  const out: Action[] = []
  for (const [to, from] of growTargets(s, p)) out.push({ t: 'grow', from, to })
  const spots = capCells(s, p)
  if (spots.length) {
    if (canAffordCap(s, 'plain')) for (const cell of spots) out.push({ t: 'raise', kind: 'plain', cell })
    if (canAffordCap(s, 'mirror')) for (const cell of spots) out.push({ t: 'raise', kind: 'mirror', cell })
    if (canAffordCap(s, 'spiral')) {
      const centers: number[] = []
      for (let i = 0; i < s.owner.length; i++) if (canSpiral(s, i)) centers.push(i)
      for (let k = 0; k < 14 && centers.length; k++) {
        const center = centers.splice(Math.floor(rand() * centers.length), 1)[0]
        out.push({ t: 'raise', kind: 'spiral', cell: spots[Math.floor(rand() * spots.length)], center })
      }
    }
  }
  return out.length ? out : [{ t: 'pass' }]
}

export function chooseAction(s: State, rand: Rng, level: Level = 'awake'): Action {
  const p = s.turn
  // Зеркало сбивает и компьютер: чаще всего он о нём «забывает».
  const fooled = s.mirror[p] > 0 && rand() < 0.65
  const base = fooled ? { ...s, mirror: [0, 0] as [number, number] } : s
  const noise = level === 'sleepy' ? 5 : 0.35

  const scored = candidates(s, rand).map((a) => {
    const next = applyTo(clone(base), a)
    let v = evaluate(next, p)
    if (a.t === 'raise' && a.kind === 'mirror' && s.mirror[other(p)] > 0) v -= 2
    return { a, next, v: v + (rand() - 0.5) * noise }
  })
  scored.sort((x, y) => y.v - x.v)
  if (level === 'sleepy' || scored.length === 1) return scored[0].a

  // Бодрый смотрит ещё и на лучший ответ соперника.
  let best = scored[0]
  let bestV = -Infinity
  for (const c of scored.slice(0, 7)) {
    let v = c.v
    if (!c.next.over && c.next.turn !== p) {
      let reply = Infinity
      for (const r of candidates(c.next, rand)) {
        if (r.t === 'raise' && r.kind === 'spiral') continue
        reply = Math.min(reply, evaluate(applyTo(clone(c.next), r), p))
      }
      v = v * 0.4 + reply * 0.6
    }
    if (v > bestV) {
      bestV = v
      best = c
    }
  }
  return best.a
}
