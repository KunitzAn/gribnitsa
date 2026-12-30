import { Texture } from 'pixi.js'

const W = 512
const H = 384

/** Точное расстояние до края фигуры (Felzenszwalb), отдельно по строкам и столбцам. */
function edt(grid: Float64Array) {
  const f = new Float64Array(W)
  const v = new Int32Array(W)
  const z = new Float64Array(W + 1)
  const pass = (offset: number, step: number, n: number) => {
    for (let q = 0; q < n; q++) f[q] = grid[offset + q * step]
    let k = 0
    v[0] = 0
    z[0] = -1e20
    z[1] = 1e20
    for (let q = 1; q < n; q++) {
      let s: number
      do {
        const r = v[k]
        s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2
      } while (s <= z[k] && --k > -1)
      k++
      v[k] = q
      z[k] = s
      z[k + 1] = 1e20
    }
    k = 0
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++
      grid[offset + q * step] = f[v[k]] + (q - v[k]) ** 2
    }
  }
  for (let x = 0; x < W; x++) pass(x, W, H)
  for (let y = 0; y < H; y++) pass(y * W, 1, W)
}

/** Название как поле расстояний: из него шейдер рисует текучие контуры. */
export async function titleTexture(lines: [string, number][]): Promise<Texture> {
  await document.fonts.load('80px Oi', lines.map((l) => l[0]).join('')).catch(() => {})
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  let y = 22
  for (const [text, size] of lines) {
    g.font = `${size}px Oi, serif`
    const fit = Math.min(1, (W - 60) / g.measureText(text).width)
    g.font = `${size * fit}px Oi, serif`
    y += size * fit * 0.86
    g.fillText(text, W / 2, y)
    y += size * fit * 0.2
  }
  const px = g.getImageData(0, 0, W, H).data
  const out = new Float64Array(W * H)
  const inn = new Float64Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const a = px[i * 4 + 3] / 255
    out[i] = a === 1 ? 0 : a === 0 ? 1e20 : Math.max(0, 0.5 - a) ** 2
    inn[i] = a === 1 ? 1e20 : a === 0 ? 0 : Math.max(0, a - 0.5) ** 2
  }
  edt(out)
  edt(inn)
  const img = g.createImageData(W, H)
  const range = W * 0.22
  for (let i = 0; i < W * H; i++) {
    const d = Math.sqrt(out[i]) - Math.sqrt(inn[i])
    const v = Math.max(0, Math.min(255, Math.round(255 * (0.5 - d / range / 2))))
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v
    img.data[i * 4 + 3] = 255
  }
  g.putImageData(img, 0, 0)
  return Texture.from(canvas)
}
export const TITLE_RATIO = H / W
