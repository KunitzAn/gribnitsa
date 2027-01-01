// Иконки и заставки для экрана «Домой» из public/favicon.svg
import { mkdir, readFile } from 'node:fs/promises'
import sharp from 'sharp'

const svg = await readFile(new URL('../public/favicon.svg', import.meta.url))
const out = (name) => new URL(`../public/${name}`, import.meta.url).pathname
await mkdir(out('icons'), { recursive: true })
await mkdir(out('splash'), { recursive: true })
const icon = (size, file) => sharp(svg, { density: 300 }).resize(size, size).png().toFile(out(file))
await Promise.all([
  icon(180, 'apple-touch-icon.png'),
  icon(192, 'icons/icon-192.png'),
  icon(512, 'icons/icon-512.png'),
  // У maskable система обрезает края, поэтому рисунок мельче на своём фоне
  sharp(svg, { density: 300 }).resize(410, 410).extend({ top: 51, bottom: 51, left: 51, right: 51, extendWith: 'copy' }).png().toFile(out('icons/icon-512-maskable.png')),
])

// Ширина, высота и плотность экранов айфонов. Размер должен совпасть точно, иначе iOS заставку не покажет
const phones = [[375, 667, 2], [414, 736, 3], [375, 812, 3], [414, 896, 2], [414, 896, 3], [390, 844, 3], [393, 852, 3], [402, 874, 3], [420, 912, 3], [428, 926, 3], [430, 932, 3], [440, 956, 3]]
await Promise.all(phones.map(async ([w, h, k]) => {
  const size = 132 * k
  const round = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * 0.23}"/></svg>`)
  const mark = await sharp(svg, { density: 300 }).resize(size, size).composite([{ input: round, blend: 'dest-in' }]).png().toBuffer()
  await sharp({ create: { width: w * k, height: h * k, channels: 3, background: '#0a0618' } }).composite([{ input: mark }]).png({ palette: true }).toFile(out(`splash/${w}x${h}-${k}.png`))
}))
