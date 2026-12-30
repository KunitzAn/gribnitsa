import { Buffer, BufferUsage, Geometry } from 'pixi.js'
import { rng } from '../core/rng.ts'

export interface Pt {
  x: number
  y: number
}

/** Копит вершины и превращает их в геометрию PixiJS. */
export class Batch {
  data: number[] = []
  index: number[] = []
  count = 0
  readonly layout: [string, number][]
  readonly stride: number
  constructor(layout: [string, number][]) {
    this.layout = layout
    this.stride = layout.reduce((n, [, k]) => n + k, 0)
  }
  vertex(...v: number[]) {
    for (const x of v) this.data.push(x)
    return this.count++
  }
  quad(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, a, c, d)
  }
  clear() {
    this.data.length = this.index.length = this.count = 0
  }
  /** Для того, что меняется каждый кадр: пишем в готовый буфер, лишнее место обнуляем. */
  writeTo(out: Float32Array) {
    const n = Math.min(this.data.length, out.length)
    for (let i = 0; i < n; i++) out[i] = this.data[i]
    out.fill(0, n)
  }
  build(): Geometry {
    if (!this.count) {
      // Пустую геометрию WebGL не любит: кладём один невидимый треугольник
      for (let i = 0; i < 3; i++) this.vertex(...Array<number>(this.stride).fill(0))
      this.index.push(0, 1, 2)
    }
    const buffer = new Buffer({ data: new Float32Array(this.data), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST })
    const attributes: Record<string, { buffer: Buffer; format: 'float32' | 'float32x2' | 'float32x3' | 'float32x4'; stride: number; offset: number }> = {}
    let offset = 0
    for (const [name, k] of this.layout) {
      attributes[name] = { buffer, format: k === 1 ? 'float32' : (`float32x${k}` as 'float32x2'), stride: this.stride * 4, offset: offset * 4 }
      offset += k
    }
    return new Geometry({ attributes, indexBuffer: new Uint32Array(this.index) })
  }
}

export const threadBatch = () => new Batch([['aPosition', 2], ['aNormal', 2], ['aData', 4], ['aLife', 4], ['aInfo', 3]])
export const cellBatch = () => new Batch([['aPosition', 2], ['aLocal', 2], ['aInfo', 4], ['aMisc', 4]])
export const glyphBatch = cellBatch
export const sporeBatch = () => new Batch([['aPosition', 2], ['aLocal', 2], ['aTo', 2], ['aSeed', 3]])

export interface Life {
  birth: number
  dur: number
  dead: number
  gone: number
}

/** Лента вдоль точек. half — половина ширины вместе со свечением. */
export function ribbon(
  b: Batch, pts: Pt[], half: (t: number) => number,
  seed: number, hair: number, life: Life, kind: number, depth: number, tint: number,
) {
  const n = pts.length
  for (let i = 0; i < n; i++) {
    const p = pts[i]
    const q = pts[Math.min(n - 1, i + 1)]
    const o = pts[Math.max(0, i - 1)]
    let dx = q.x - o.x
    let dy = q.y - o.y
    const l = Math.hypot(dx, dy) || 1
    dx /= l
    dy /= l
    const t = i / (n - 1)
    const w = half(t)
    for (const s of [-1, 1]) {
      b.vertex(p.x, p.y, -dy * w * s, dx * w * s, t, s, seed, hair, life.birth, life.dur, life.dead, life.gone, kind, depth, tint)
    }
    if (i) {
      const k = b.count
      b.quad(k - 4, k - 3, k - 1, k - 2)
    }
  }
}

export function sprite(b: Batch, x: number, y: number, rx: number, ry: number, info: number[], misc: number[], angle = 0) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const at = (u: number, v: number) => b.vertex(x + u * rx * c - v * ry * s, y + u * rx * s + v * ry * c, u, v, ...info, ...misc)
  const i = at(-1, -1)
  at(1, -1)
  at(1, 1)
  at(-1, 1)
  b.quad(i, i + 1, i + 2, i + 3)
}

/** Живая кривая между точками: та же пара клеток всегда даёт ту же форму. */
export function wander(a: Pt, b: Pt, seed: number, amp: number, n = 14): Pt[] {
  const r = rng(seed)
  const k1 = (r() - 0.5) * 2 * amp
  const k2 = (r() - 0.5) * 1.6 * amp
  const k3 = (r() - 0.5) * 0.9 * amp
  const dx = b.x - a.x
  const dy = b.y - a.y
  const l = Math.hypot(dx, dy) || 1
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1)
    const o = k1 * Math.sin(Math.PI * t) + k2 * Math.sin(2 * Math.PI * t) + k3 * Math.sin(3 * Math.PI * t)
    return { x: a.x + dx * t - (dy / l) * o, y: a.y + dy * t + (dx / l) * o }
  })
}

/** Нить через закрученный участок: по спирали мимо центра. */
export function spiralPath(a: Pt, b: Pt, n = 34): Pt[] {
  const cx = (a.x + b.x) / 2
  const cy = (a.y + b.y) / 2
  const R = Math.hypot(a.x - cx, a.y - cy)
  const a0 = Math.atan2(a.y - cy, a.x - cx)
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1)
    const r = R * (1 - 0.72 * Math.sin(Math.PI * t))
    const w = a0 + Math.PI * t
    return { x: cx + Math.cos(w) * r, y: cy + Math.sin(w) * r }
  })
}

/** Тонкие волоски, которые отходят от нити. */
export function hairs(b: Batch, path: Pt[], count: number, len: number, w: number, seed: number, life: Life, kind: number, depth: number) {
  const r = rng(seed * 31 + 7)
  for (let h = 0; h < count; h++) {
    const t = 0.18 + 0.82 * ((h + r() * 0.8) / count)
    const i = Math.min(path.length - 2, Math.floor(t * (path.length - 1)))
    const p = path[i]
    const q = path[i + 1]
    const ang = Math.atan2(q.y - p.y, q.x - p.x) + (h % 2 ? 1 : -1) * (0.45 + r() * 0.85)
    const curl = (r() - 0.5) * 0.62
    const L = len * (0.45 + r() * 0.75)
    const born: Life = { ...life, birth: life.birth + life.dur * t * 0.75, dur: life.dur * (0.9 + r() * 0.6) }
    const grow = (x: number, y: number, a: number, length: number, n: number, wide: number, start: Life, level: number) => {
      const pts: Pt[] = [{ x, y }]
      let c = a
      for (let k = 1; k < n; k++) {
        c += curl + (r() - 0.5) * 0.22
        x += (Math.cos(c) * length) / (n - 1)
        y += (Math.sin(c) * length) / (n - 1)
        pts.push({ x, y })
      }
      ribbon(b, pts, (u) => wide * (1 - 0.65 * u), r(), 1, start, kind, depth + t, -1)
      if (level < 1) {
        const m = pts[Math.floor(n * (0.4 + r() * 0.3))]
        grow(m.x, m.y, c + (r() < 0.5 ? 0.8 : -0.8), length * 0.55, 6, wide * 0.75, { ...start, birth: start.birth + start.dur * 0.5 }, level + 1)
      }
    }
    grow(p.x, p.y, ang, L, 9, w, born, 0)
  }
}
