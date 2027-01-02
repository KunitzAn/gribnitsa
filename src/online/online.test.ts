import { describe, expect, it } from 'vitest'
import { chooseAction } from '../core/ai.ts'
import type { Size } from '../core/board.ts'
import { rng } from '../core/rng.ts'
import { growTargets, isLegal, newGame, play, winner, type State, type Variant } from '../core/rules.ts'
import { fingerprint } from '../render/spores.ts'
import { playerOf, type Seat, type ToServer } from './protocol.ts'
import { cleanAction, handle, join, openRoom, snapshot, upgrade, type Room } from './room.ts'
import { flipAction, flipEvent, flipState } from './view.ts'

const ready = (variant: Variant = 'magic', size: Size = 'small') => {
  const r = openRoom('1943', 'A', variant, size)
  expect(join(r, null, 'B', 7)).toEqual({ token: 'B', joined: true })
  return r
}
const grow = (r: Room) => {
  const [to, from] = [...growTargets(r.game!)][0]
  return { t: 'grow' as const, from, to }
}
const send = (r: Room, seat: Seat, m: ToServer) => handle(r, seat, m, () => 11)

it('партия глазами второго игрока — та же самая партия', () => {
  for (let seed = 1; seed <= 8; seed++) {
    let s = newGame(seed, 'magic', seed % 2 ? 'small' : 'medium')
    const rand = rng(seed)
    expect(flipState(flipState(s))).toEqual(s)
    expect(fingerprint(flipState(s))).toBe(fingerprint(s))
    while (!s.over) {
      const a = chooseAction(s, rand, 'sleepy')
      const seen = flipState(s)
      expect(flipAction(flipAction(a, s), s)).toEqual(a)
      expect(isLegal(seen, flipAction(a, s))).toBe(true)
      const r = play(s, a)
      const v = play(seen, flipAction(a, s))
      // Порядок пар в спирали и погасших клеток в событии не важен
      const same = (x: State) => ({ ...x, links: x.links.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`).sort() })
      expect(same(v.state)).toEqual(same(flipState(r.state)))
      const plain = (ev: typeof r.events) => ev.map((e) => (e.t === 'die' ? { ...e, cells: [...e.cells].sort() } : e)).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))
      expect(plain(v.events)).toEqual(plain(r.events.map((e) => flipEvent(e, seen))))
      s = r.state
    }
  }
})

describe('комната', () => {
  it('пускает двоих, третьего нет, свои возвращаются', () => {
    const r = ready()
    expect(join(r, null, 'C', 1)).toBe('full')
    expect(join(r, 'чужой', 'C', 1)).toBe('full')
    expect(join(r, 'A', 'C', 1)).toEqual({ token: 'A', joined: false })
    expect(join(r, 'B', 'C', 1)).toEqual({ token: 'B', joined: false })
  })

  it('грибы и поле не меняются и в следующих партиях', () => {
    const r = ready('simple', 'medium')
    expect([r.game!.variant, r.game!.size]).toEqual(['simple', 'medium'])
    send(r, 0, { t: 'again', round: 0 })
    send(r, 1, { t: 'again', round: 0 })
    expect([r.round, r.game!.variant, r.game!.size]).toEqual([1, 'simple', 'medium'])
  })

  it('ходит только тот, чья очередь, повтор хода не считается', () => {
    const r = ready()
    const action = grow(r)
    expect(send(r, 1, { t: 'act', round: 0, rev: 0, action })).toBe('reject')
    expect(send(r, 0, { t: 'act', round: 0, rev: 0, action })).toBe('ok')
    expect(send(r, 0, { t: 'act', round: 0, rev: 0, action })).toBe('same')
    expect(r.rev).toBe(1)
    expect(send(r, 1, { t: 'act', round: 0, rev: 1, action: { t: 'grow', from: 0, to: 1 } })).toBe('reject')
    expect(r.rev).toBe(1)
  })

  it('мусор из сети не ломает комнату', () => {
    const r = ready()
    for (const x of [null, 1, 'grow', {}, { t: 'grow' }, { t: 'grow', from: '1', to: 2 }, { t: 'grow', from: 1.5, to: 2 }, { t: 'raise', kind: '__proto__', cell: 1 }, { t: 'raise', kind: 'spiral', cell: 1 }]) {
      expect(cleanAction(x)).toBe(null)
      expect(send(r, 0, { t: 'act', round: 0, rev: 0, action: x as never })).toBe('reject')
    }
    expect(send(r, 0, { t: 'act', round: 0, rev: 0, action: { t: 'grow', from: -5, to: 9999 } })).toBe('reject')
    expect(send(r, 0, { t: 'чепуха', round: 0 } as never)).toBe('same')
  })

  it('заново начинают только вдвоём, первый ход переходит к другому', () => {
    const r = ready()
    expect(send(r, 0, { t: 'again', round: 0 })).toBe('ok')
    expect(send(r, 0, { t: 'again', round: 0 })).toBe('same')
    expect(r.round).toBe(0)
    expect(send(r, 1, { t: 'decline', round: 0 })).toBe('ok')
    expect(r.asked).toBe(null)
    send(r, 1, { t: 'again', round: 0 })
    send(r, 0, { t: 'again', round: 0 })
    expect([r.round, r.rev, r.asked]).toEqual([1, 0, null])
    // Запоздавшее «заново» из прошлой партии не трогает новую
    expect(send(r, 0, { t: 'again', round: 0 })).toBe('same')
    expect(r.asked).toBe(null)
    expect(playerOf(1, r.round)).toBe(0)
    expect(send(r, 0, { t: 'act', round: 1, rev: 0, action: grow(r) })).toBe('reject')
    expect(send(r, 1, { t: 'act', round: 1, rev: 0, action: grow(r) })).toBe('ok')
  })

  it('считает победы по местам, а не по цвету', () => {
    const r = ready()
    const rand = rng(3)
    const total: [number, number] = [0, 0]
    for (let n = 0; n < 4; n++) {
      while (!r.game!.over) {
        const seat = playerOf(0, r.round) === r.game!.turn ? 0 : 1
        expect(send(r, seat, { t: 'act', round: r.round, rev: r.rev, action: chooseAction(r.game!, rand, 'sleepy') })).toBe('ok')
      }
      const w = winner(r.game!)
      if (w !== null) total[playerOf(0, r.round) === w ? 0 : 1]++
      expect(r.wins).toEqual(total)
      send(r, 0, { t: 'again', round: r.round })
      send(r, 1, { t: 'again', round: r.round })
    }
    expect(total[0] + total[1]).toBeGreaterThan(0)
  })

  it('ключи игроков не уходят в сеть, старая комната начинает партию заново', () => {
    const r = ready()
    expect(JSON.stringify(snapshot(r, 0, [true, true]))).not.toContain('token')
    r.v = 0
    r.wins = [2, 1]
    upgrade(r, 5)
    expect([r.round, r.rev, r.wins]).toEqual([1, 0, [2, 1]])
  })

  it('партия, начатая до выбора поля, продолжается на маленьком', () => {
    const r = ready()
    send(r, 0, { t: 'act', round: 0, rev: 0, action: grow(r) })
    const old = JSON.parse(JSON.stringify({ ...r, v: 1, size: undefined, game: { ...r.game, size: undefined } })) as Room
    expect(upgrade(old, 5)).toEqual(r)
    expect(send(old, 1, { t: 'act', round: 0, rev: 1, action: grow(old) })).toBe('ok')
  })
})
