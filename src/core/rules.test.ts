import { describe, expect, it } from 'vitest'
import { chooseAction } from './ai.ts'
import { BOARDS, SIZES } from './board.ts'
import { rng } from './rng.ts'
import {
  RULES, depths, fieldOf, growTargets, isLegal, newGame, phaseOf, play, points, sourceFor, treeFeeds, winner,
  type Player, type State,
} from './rules.ts'

const { cells: CELLS, neighbors: NEIGHBORS, rc: cellRC, distance, mirrorAround, spiralLinks } = BOARDS.small

/** Пустая партия без деревьев, чтобы ничего не мешало. */
function bare(own: [number, number][][] = [[], []]): State {
  const s = newGame(1)
  s.trees = []
  own.forEach((cells, p) => cells.forEach(([r, c]) => (s.owner[cellRC(r, c)] = p)))
  return s
}
const at = cellRC

describe('поле', () => {
  it.each(SIZES)('зеркально и связно: %s', (size) => {
    const b = BOARDS[size]
    expect(b.n).toBe({ small: 85, medium: 150 }[size])
    for (let i = 0; i < b.n; i++) {
      expect(b.flip(b.flip(i))).toBe(i)
      expect(b.cells[b.flip(i)].x).toBeCloseTo(b.cols - 1 - b.cells[i].x)
      for (const j of b.neighbors[i]) expect(b.neighbors[j]).toContain(i)
    }
  })
  it.each(SIZES)('одно зерно даёт одно поле, стороны равны: %s', (size) => {
    const b = BOARDS[size]
    for (let seed = 0; seed < 200; seed++) {
      const s = newGame(seed, 'magic', size)
      expect(newGame(seed, 'magic', size)).toEqual(s)
      expect(b.flip(s.hearts[0])).toBe(s.hearts[1])
      const outer = s.trees.slice(0, -1)
      expect(s.trees.length).toBe(5)
      const all = s.trees.flatMap((t) => t.cells)
      expect(new Set(all).size).toBe(all.length)
      for (const t of s.trees) {
        expect(b.cells[t.cells[0]].row).toBe(0)
        for (let k = 1; k < t.cells.length; k++) expect(b.distance(t.cells[k - 1], t.cells[k])).toBe(1)
      }
      for (const t of outer) for (const c of t.cells) expect(all).toContain(b.flip(c))
    }
  })
  it('отражение вокруг клетки меняет лево и право', () => {
    expect(mirrorAround(at(4, 4), at(4, 5))).toBe(at(4, 3))
    expect(mirrorAround(at(4, 4), at(3, 3))).toBe(at(3, 4))
  })
})

describe('ход', () => {
  it('прорасти можно только к соседу', () => {
    const s = bare()
    const h = s.hearts[0]
    expect(isLegal(s, { t: 'grow', from: h, to: NEIGHBORS[h][0] })).toBe(true)
    expect(isLegal(s, { t: 'grow', from: h, to: at(0, 0) })).toBe(false)
    const { state } = play(s, { t: 'grow', from: h, to: NEIGHBORS[h][0] })
    expect(state.turn).toBe(1)
    expect(s.owner[NEIGHBORS[h][0]]).toBe(-1)
  })

  it('перерезать стоит сока, отрезанное гаснет вместе с грибами', () => {
    const s = bare([[[6, 2], [6, 3], [6, 4], [5, 4]], [[6, 5]]])
    s.turn = 1
    s.sap = [0, RULES.cutCost - 1]
    s.caps = [{ cell: at(5, 4), owner: 0, kind: 'mirror', ply: 0 }]
    // (6,5) граничит с (6,4)
    expect(growTargets(s).has(at(6, 4))).toBe(false)
    s.owner[at(5, 3)] = 1
    s.sap[1] = RULES.cutCost
    const { state, events } = play(s, { t: 'grow', from: at(5, 3), to: at(6, 3) })
    expect(state.sap[1]).toBe(0)
    expect(state.owner[at(6, 3)]).toBe(1)
    expect(state.owner[at(6, 4)]).toBe(-1)
    expect(state.dead[at(6, 4)]).toBeGreaterThan(0)
    expect(state.owner[at(6, 2)]).toBe(0)
    expect(points(state, 0)).toBe(0)
    expect(events.map((e) => e.t)).toEqual(expect.arrayContaining(['cut', 'die', 'capDie']))
  })

  it('петля спасает сеть', () => {
    const s = bare([[[6, 2], [6, 3], [5, 1], [5, 2]], []])
    s.turn = 1
    s.sap[1] = 9
    s.owner[at(7, 2)] = 1
    const { state } = play(s, { t: 'grow', from: at(7, 2), to: at(6, 2) })
    expect(state.owner[at(6, 3)]).toBe(0)
  })

  it('сердце перерезать нельзя', () => {
    const s = bare([[], [[6, 2]]])
    s.turn = 1
    s.sap[1] = 9
    expect(isLegal(s, { t: 'grow', from: at(6, 2), to: s.hearts[0] })).toBe(false)
  })

  it('погасшее можно съесть за сок', () => {
    const s = bare()
    s.sap[0] = 0
    s.dead[at(6, 2)] = 3
    s.deadOf[at(6, 2)] = 1
    const { state } = play(s, { t: 'grow', from: s.hearts[0], to: at(6, 2) })
    expect(state.sap[0]).toBe(RULES.eatSap)
    expect(state.dead[at(6, 2)]).toBe(0)
  })
})

describe('грибы', () => {
  const ready = () => {
    const s = bare([[[5, 1], [4, 1], [3, 1], [2, 1], [1, 1], [0, 1]], []])
    s.sap = [9, 9]
    return s
  }
  it('только у поверхности и за сок', () => {
    const s = ready()
    expect(isLegal(s, { t: 'raise', kind: 'mirror', cell: at(1, 1) })).toBe(false)
    expect(isLegal({ ...s, sap: [RULES.capCost - 1, 0] }, { t: 'raise', kind: 'mirror', cell: at(0, 1) })).toBe(false)
    const { state } = play(s, { t: 'raise', kind: 'mirror', cell: at(0, 1) })
    expect(points(state, 0)).toBe(RULES.capPoints)
    expect(state.sheet[0].mirror).toBe(RULES.field.small.sheet.magic.mirror - 1)
  })
  it('простой гриб даёт только очки', () => {
    const s = { ...newGame(1, 'simple'), ...{ owner: ready().owner, trees: [], sap: [9, 9] as [number, number] } }
    expect(isLegal(s, { t: 'raise', kind: 'mirror', cell: at(0, 1) })).toBe(false)
    const { state } = play(s, { t: 'raise', kind: 'plain', cell: at(0, 1) })
    expect([points(state, 0), state.mirror, state.links]).toEqual([RULES.capPoints, [0, 0], []])
    expect(state.sheet[0].plain).toBe(RULES.field.small.sheet.simple.plain - 1)
  })
  it('Зеркальник отражает ровно два хода соперника', () => {
    let s = play(ready(), { t: 'raise', kind: 'mirror', cell: at(0, 1) }).state
    const h = s.hearts[1]
    const r = play(s, { t: 'grow', from: h, to: at(6, 6) })
    expect(r.state.owner[at(6, 8)]).toBe(1)
    expect(r.events[0]).toMatchObject({ t: 'slip', wanted: at(6, 6), got: at(6, 8) })
    s = play(r.state, { t: 'grow', from: s.hearts[0], to: at(6, 0) }).state
    expect(s.mirror[1]).toBe(1)
    s = play(s, { t: 'grow', from: h, to: at(5, 6) }).state
    expect(s.mirror[1]).toBe(0)
  })
  it('Спиральник делает далёкие клетки соседними', () => {
    const center = at(6, 3)
    const { state } = play(ready(), { t: 'raise', kind: 'spiral', cell: at(0, 1), center })
    for (const [a, b] of spiralLinks(center)) expect(distance(a, b)).toBe(4)
    // Сердце (6,1) и клетка (6,5) теперь рядом
    state.turn = 0
    expect(growTargets(state).get(at(6, 5))).toBe(state.hearts[0])
  })
})

describe('фазы', () => {
  it('в «Одно целое» растут от чужих нитей, не режут, а потом сеть рвётся', () => {
    let s = bare([[], [[6, 6]]])
    s.ply = fieldOf(s).phaseStart[3] * 2
    s.actions = RULES.oneActions
    expect(phaseOf(s)).toBe('one')
    s.sap = [9, 9]
    expect(isLegal(s, { t: 'grow', from: at(6, 6), to: at(6, 5) })).toBe(true)
    s.owner[at(6, 2)] = 1
    expect(isLegal(s, { t: 'grow', from: s.hearts[0], to: at(6, 2) })).toBe(false)
    s.owner[at(6, 2)] = -1
    s = play(s, { t: 'grow', from: at(6, 6), to: at(6, 5) }).state
    expect(s.turn).toBe(0)
    while (phaseOf(s) === 'one') {
      const [to, from] = [...growTargets(s)].find(([t, f]) => s.owner[f] === s.turn && CELLS[t].row > 6)!
      s = play(s, { t: 'grow', from, to }).state
    }
    expect(s.owner[at(6, 5)]).toBe(-1)
  })
  it('дерево поит того, у кого больше корней', () => {
    const s = newGame(3)
    const t = s.trees[4]
    s.owner[t.cells[0]] = 0
    expect([treeFeeds(s, t, 0), treeFeeds(s, t, 1)]).toEqual([true, false])
    s.owner[t.cells[1]] = 1
    expect([treeFeeds(s, t, 0), treeFeeds(s, t, 1)]).toEqual([true, true])
    s.owner[t.cells[2]] = 1
    expect([treeFeeds(s, t, 0), treeFeeds(s, t, 1)]).toEqual([false, true])
  })
})

describe('целые партии', () => {
  it('доходят до рассвета и не ломают правил', () => {
    for (let seed = 1; seed <= 12; seed++) {
      let s = newGame(seed, seed % 2 ? 'simple' : 'magic', seed % 4 < 2 ? 'small' : 'medium')
      const rand = rng(seed)
      let guard = 0
      while (!s.over) {
        const a = chooseAction(s, rand, 'sleepy')
        expect(isLegal(s, a)).toBe(true)
        s = play(s, a).state
        expect(++guard).toBeLessThan(110)
        for (const p of [0, 1] as Player[]) {
          expect(s.owner[s.hearts[p]]).toBe(p)
          expect(s.sap[p]).toBeGreaterThanOrEqual(0)
          expect(s.sap[p]).toBeLessThanOrEqual(RULES.maxSap)
          if (phaseOf(s) !== 'one') {
            const d = depths(s, p)
            for (let i = 0; i < d.length; i++) if (s.owner[i] === p) expect(d[i]).toBeGreaterThanOrEqual(0)
          }
        }
        for (const c of s.caps) expect(s.owner[c.cell]).toBe(c.owner)
      }
      expect(s.ply).toBe(fieldOf(s).rounds * 2 - 1)
      expect([0, 1, null]).toContain(winner(s))
      expect(sourceFor(s, s.hearts[0])).toBe(-1)
    }
  })
})
