// Иконки для экрана «Домой» из public/favicon.svg
import { mkdir, readFile } from 'node:fs/promises'
import sharp from 'sharp'

const svg = await readFile(new URL('../public/favicon.svg', import.meta.url))
const out = (name) => new URL(`../public/${name}`, import.meta.url).pathname
await mkdir(out('icons'), { recursive: true })
const icon = (size, file) => sharp(svg, { density: 300 }).resize(size, size).png().toFile(out(file))
await Promise.all([
  icon(180, 'apple-touch-icon.png'),
  icon(192, 'icons/icon-192.png'),
  icon(512, 'icons/icon-512.png'),
  // У maskable система обрезает края, поэтому рисунок мельче на своём фоне
  sharp(svg, { density: 300 }).resize(410, 410).extend({ top: 51, bottom: 51, left: 51, right: 51, extendWith: 'copy' }).png().toFile(out('icons/icon-512-maskable.png')),
])
