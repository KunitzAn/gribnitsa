import { useEffect, useRef, type PointerEvent } from 'react'
import { ROW_H, boardOf } from '../core/board.ts'
import type { State } from '../core/rules.ts'
import { useGame } from '../game/store.ts'
import type { Scene } from '../render/scene.ts'

/** Сюда сцена кладёт себя, когда готова: карте нужно знать, куда смотрит камера. */
export const lens: { scene: Scene | null } = { scene: null }

const W = 76
const PAD = 3
/** Место над землёй, где стоят грибы */
const SKY = 9
const COLOR = ['#ff4a95', '#34f0c2']

function draw(g: CanvasRenderingContext2D, s: State, k: number, h: number, v: ReturnType<Scene['view']>) {
  const b = boardOf(s)
  const at = (i: number) => [PAD + (b.cells[i].x + 0.5) * k, SKY + (b.cells[i].y + 0.5) * k] as const
  const dot = (i: number, r: number, color: string) => {
    const [x, y] = at(i)
    g.fillStyle = color
    g.beginPath()
    g.arc(x, y, r, 0, 7)
    g.fill()
  }
  g.clearRect(0, 0, W, h)
  for (const t of s.trees) for (const c of t.cells) dot(c, k * 0.42, '#a8752c')
  s.owner.forEach((o, i) => {
    if (o >= 0) dot(i, k * 0.58, COLOR[o])
    else if (s.dead[i] > 0) dot(i, k * 0.4, '#8f88a8')
  })
  s.hearts.forEach((i, p) => {
    dot(i, k * 0.95, COLOR[p])
    dot(i, k * 0.42, '#fff3dc')
  })
  for (const c of s.caps) {
    const [x] = at(c.cell)
    g.fillStyle = COLOR[c.owner]
    g.beginPath()
    g.arc(x, SKY - 2, 3.2, Math.PI, 0)
    g.fill()
    g.fillRect(x - 0.7, SKY - 2, 1.4, 3)
  }
  // Рамка: что сейчас видно на экране
  const x0 = Math.max(1, PAD + (v.x0 + 0.5) * k)
  const x1 = Math.min(W - 1, PAD + (v.x1 + 0.5) * k)
  const y0 = Math.max(1, SKY + (v.y0 + 0.5) * k)
  const y1 = Math.min(h - 1, SKY + (v.y1 + 0.5) * k)
  g.strokeStyle = '#fff3dc'
  g.lineWidth = 1.5
  g.strokeRect(x0, y0, x1 - x0, y1 - y0)
}

/** Мини-карта большого поля. Нажми или проведи пальцем, и камера приедет туда. */
export function MiniMap() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const size = useGame((g) => g.state.size)
  const { cols, rows } = boardOf({ size })
  const k = (W - 2 * PAD) / cols
  const h = Math.ceil(SKY + (rows - 1) * ROW_H * k + k + PAD)

  useEffect(() => {
    const el = canvas.current!
    const g = el.getContext('2d')!
    el.width = W * 2
    el.height = h * 2
    g.scale(2, 2)
    let raf = 0
    let was = ''
    let held: State | null = null
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const { scene } = lens
      // Поле видно целиком (планшет, компьютер) — карта не нужна
      el.hidden = !scene?.roams
      if (!scene?.roams) return
      const v = scene.view()
      const key = [v.x0, v.x1, v.y0, v.y1].map((x) => x.toFixed(1)).join()
      const { state } = useGame.getState()
      if (key === was && state === held) return
      was = key
      held = state
      draw(g, state, k, h, v)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [k, h])

  const go = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
    else if (!e.buttons) return
    const r = e.currentTarget.getBoundingClientRect()
    lens.scene?.lookAt((e.clientX - r.left - PAD) / k - 0.5, (e.clientY - r.top - SKY) / k - 0.5)
  }
  return <canvas ref={canvas} className="mini" style={{ width: W, height: h }} role="img" aria-label="Мини-карта: нажми, чтобы посмотреть другое место" onPointerDown={go} onPointerMove={go} />
}
