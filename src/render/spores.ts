import { rng } from '../core/rng.ts'
import type { State } from '../core/rules.ts'
import { flipState } from '../online/view.ts'
import { sporeBatch, type Pt } from './geometry.ts'

/** Друзья видят партию отражённой друг для друга, а узор у них должен быть один. */
export const fingerprint = (s: State) => Math.min(mark(s), mark(flipState(s)))

/** Число из всей партии: другой ход — другой узор. */
function mark(s: State): number {
  let h = s.seed >>> 0
  const add = (x: number) => (h = Math.imul(h ^ (x + 0x9e37), 0x01000193) >>> 0)
  s.owner.forEach((o, i) => add(o * 97 + i))
  s.from.forEach(add)
  s.caps.forEach((c) => add(c.cell * 31 + c.ply))
  s.spirals.forEach((c) => add(c.center * 17 + 5))
  return h
}

/** Узор рассвета: несколько вложенных роз с общей симметрией. */
export function sporeGeometry(s: State, sources: Pt[], radius: number, count: number) {
  const r = rng(fingerprint(s))
  const fold = 3 + Math.floor(r() * 7)
  const layers = Array.from({ length: 4 }, (_, i) => ({
    base: 0.24 + i * 0.22,
    amp: 0.07 + r() * 0.17,
    amp2: 0.03 + r() * 0.09,
    mul: 1 + Math.floor(r() * 3),
    twist: (r() - 0.5) * 1.6,
    phase: r() * 6.283,
    tint: r(),
  }))
  const b = sporeBatch()
  const u = rng(fingerprint(s) + 1)
  for (let i = 0; i < count; i++) {
    const from = sources[i % sources.length]
    let x: number
    let y: number
    let tint: number
    if (i % 6 === 0) {
      // Подсолнух заполняет промежутки
      const k = i / count
      const a = i * 2.399963
      const d = Math.sqrt(k) * radius
      x = Math.cos(a) * d
      y = Math.sin(a) * d
      tint = k
    } else {
      const l = layers[Math.floor(u() * u() * 4 + u() * 0.999) % 4]
      const a = u() * 6.28318
      const d = radius * Math.min(1.08, l.base + l.amp * Math.cos(fold * a + l.phase) + l.amp2 * Math.cos(fold * l.mul * 2 * a)) + (u() - 0.5) * 3
      const w = a + l.twist * Math.sin(fold * a) * 0.22
      x = Math.cos(w) * d
      y = Math.sin(w) * d
      tint = l.tint + d / radius / 3
    }
    const s1 = u()
    const s2 = u()
    const j = { x: from.x + (u() - 0.5) * 26, y: from.y + (u() - 0.5) * 12 }
    const at = (lx: number, ly: number) => b.vertex(j.x, j.y, lx, ly, x, y, s1, s2, tint)
    const k = at(-1, -1)
    at(1, -1)
    at(1, 1)
    at(-1, 1)
    b.quad(k, k + 1, k + 2, k + 3)
  }
  return b.build()
}
