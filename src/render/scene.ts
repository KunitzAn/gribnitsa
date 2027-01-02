import { Container, Geometry, GlProgram, Mesh, RenderTexture, Shader, WebGLRenderer, type Texture } from 'pixi.js'
import { BOARDS, ROW_H, boardOf, type Board } from '../core/board.ts'
import { rng } from '../core/rng.ts'
import { depths, isOne, neighbors, phaseIndex, phaseOf, treeFeeds, type Cap, type GameEvent, type Phase, type Player, type State } from '../core/rules.ts'
import { Bike } from './bike.ts'
import { cellBatch, glyphBatch, hairs, ribbon, spiralPath, sprite, threadBatch, wander, type Life, type Pt } from './geometry.ts'
import { MOODS, makeGlobals, type Mood } from './globals.ts'
import * as S from './glsl.ts'
import { sporeGeometry } from './spores.ts'
import { TITLE_RATIO, titleTexture } from './title.ts'

/** Подсветка клетки, номера совпадают с шейдером клеток. */
export const HI = { none: 0, grow: 1, cut: 2, eat: 3, cap: 4, spiral: 5 } as const

export interface Insets {
  top: number
  bottom: number
}

export interface Marks {
  hi: Map<number, number>
  /** клетка под пальцем и откуда к ней потянется нить */
  ghost: { from: number; to: number } | null
  who: Player
  /** куда зовёт обучение, -1 — никуда */
  beacon?: number
}

interface Edge extends Life {
  a: number
  b: number
  who: Player
  main: boolean
  depth: number
  seed: number
}

interface Fx {
  kind: 'drop' | 'wave' | 'mote' | 'cap'
  start: number
  dur: number
  path: Pt[]
  size: number
  who: Player
  seed: number
  cap?: Cap
}

interface Cam extends Pt {
  z: number
}

const SOFT = 0.5 // шлейфы и так размыты, им хватает половины

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** Сколько значков помещается в буфер: с запасом, обычно их около сотни */
const MAX_GLYPHS = 420

const elastic = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -9 * t) * Math.cos(t * 9.5))

export class Scene {
  readonly globals = makeGlobals()
  private u = this.globals.uniforms
  private renderer: WebGLRenderer
  private programs = new Map<string, GlProgram>()
  private full = new Geometry({
    attributes: { aPosition: { buffer: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), format: 'float32x2' } },
    indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
  })

  private bgRT = RenderTexture.create({ width: 8, height: 8, resolution: 1 })
  private lightRT = RenderTexture.create({ width: 8, height: 8, resolution: SOFT })
  private trail = [0, 1].map(() => RenderTexture.create({ width: 8, height: 8, resolution: SOFT }))
  private flipFlop = 0

  private bg = new Container()
  private light = new Container()
  private fb = new Container()
  private comp = new Container()
  private field = new Container()
  private over = new Container()
  private fbShader: Shader
  private compShader: Shader
  private threads: Mesh<Geometry, Shader>
  private woods: Mesh<Geometry, Shader>
  private glyphs: Mesh<Geometry, Shader>
  private cells: Mesh<Geometry, Shader>
  private spores: Mesh<Geometry, Shader> | null = null
  private bike = new Bike()
  private bikeStart = -1
  private bikeSeen = false

  private state: State | null = null
  private edges = new Map<string, Edge>()
  private board: Board = BOARDS.small
  private changed = new Float32Array(this.board.n).fill(-10)
  private fx: Fx[] = []
  private marks: Marks = { hi: new Map(), ghost: null, who: 0 }
  private treesHeld = ''
  private trunks: Pt[][] = []
  private phase: Phase | 'menu' = 'menu'
  private gaze: Pt = { x: 0, y: 0 }
  private spin = new Map<number, number>()

  W = 0
  H = 0
  private insets: Insets = { top: 0, bottom: 0 }
  private cell = 40
  /** Линия земли, в координатах поля */
  private horizon = 0
  /** Камера: точка поля p видна на экране в p * z + (x, y). Маленькое поле видно целиком, камера стоит. */
  private cam: Cam = { x: 0, y: 0, z: 1 }
  /** Куда камера плывёт */
  private goal: Cam = { x: 0, y: 0, z: 1 }
  private held = false
  private zMin = 1
  private zMax = 1
  private ox = 0
  private oy = 0
  time = 0
  private last = 0
  /** Чёткость: снижается сама, если телефон не успевает */
  private sharp = 2
  private slow = 0
  private raf = 0

  /** Сила эффектов 0..1 с ползунка */
  fxLevel = 1
  topView = false
  viewer: Player | null = 0
  showTitle = true
  level: () => number = () => 0

  static async create(canvas: HTMLCanvasElement): Promise<Scene> {
    const renderer = new WebGLRenderer()
    await renderer.init({
      canvas,
      width: canvas.clientWidth || innerWidth,
      height: canvas.clientHeight || innerHeight,
      // Тройная плотность айфона глазу ничего не даёт, а рисовать вдвое дольше
      resolution: Math.min(devicePixelRatio || 1, 2),
      autoDensity: false,
      antialias: false,
      backgroundColor: 0x0a0618,
      powerPreference: 'high-performance',
    })
    const title = await titleTexture([['Гриб', 170], ['ница', 150], ['4:19', 82]])
    return new Scene(renderer, title)
  }

  private constructor(renderer: WebGLRenderer, title: Texture) {
    this.renderer = renderer
    const quad = (fs: string, extra = {}) => new Mesh({ geometry: this.full, shader: this.shader(S.FULL_VS, fs, extra) })
    this.bg.addChild(quad(S.BG_FS))
    const fb = quad(S.FEEDBACK_FS, { uPrev: this.trail[0].source, uLight: this.lightRT.source })
    this.fbShader = fb.shader!
    this.fb.addChild(fb)
    const comp = quad(S.COMPOSITE_FS, { uBg: this.bgRT.source, uTrail: this.trail[0].source })
    this.compShader = comp.shader!
    this.comp.addChild(comp)

    const empty = () => threadBatch().build()
    this.woods = new Mesh({ geometry: empty(), shader: this.shader(S.THREAD_VS, S.THREAD_FS) })
    this.threads = new Mesh({ geometry: empty(), shader: this.shader(S.THREAD_VS, S.THREAD_FS) })
    const room = glyphBatch()
    for (let i = 0; i < MAX_GLYPHS; i++) sprite(room, 0, 0, 0, 0, [0, 0, 0, 0], [0, 0, 0, 0])
    this.glyphs = new Mesh({ geometry: room.build(), shader: this.shader(S.GLYPH_VS, S.GLYPH_FS) })
    this.cells = new Mesh({ geometry: cellBatch().build(), shader: this.shader(S.CELL_VS, S.CELL_FS) })
    this.field.addChild(this.cells)
    this.light.addChild(this.bike, this.woods, this.threads, this.glyphs)
    this.over.addChild(quad(S.TITLE_FS, { uSdf: title.source }))
    const m = MOODS.menu
    this.mood = { ...m, colors: m.colors.map((c) => c.slice()) }
  }

  private shader(vertex: string, fragment: string, resources: Record<string, unknown> = {}) {
    const key = vertex + fragment
    let glProgram = this.programs.get(key)
    if (!glProgram) this.programs.set(key, (glProgram = GlProgram.from({ vertex, fragment })))
    return new Shader({ glProgram, resources: { globals: this.globals, ...resources } })
  }

  private swap(mesh: Mesh<Geometry, Shader>, g: Geometry) {
    const old = mesh.geometry
    mesh.geometry = g
    old.destroy(true)
  }

  /* ---------- размеры ---------- */

  resize(W: number, H: number, insets: Insets) {
    if (W < 10 || H < 10) return
    this.W = W
    this.H = H
    this.insets = insets
    this.renderer.resize(W, H, Math.min(devicePixelRatio || 1, this.sharp))
    for (const t of [this.lightRT, ...this.trail]) t.resize(W, H, SOFT)
    this.bgRT.resize(W, H, this.sharp / 2)
    this.measure()
  }

  private measure() {
    const { W, H, insets, board } = this
    const rows = (board.rows - 1) * ROW_H + 1.15
    const room = H - insets.top - insets.bottom
    const sky = Math.max(92, room * 0.2)
    const tall = Math.min((room - sky) / rows, 74)
    const fit = Math.min((W - 14) / board.cols, tall)
    // На телефоне широкое поле целиком вышло бы слишком мелким для пальца: берём клетку как на маленьком и двигаем камеру.
    // По высоте поле помещается вместе с грибами, под часы они не заходят
    const handy = Math.min((W - 14) / BOARDS.small.cols, room / (rows + 1.75), 74)
    // Мешает только высота — значит, в ширину всё видно и двигать нечего
    this.cell = board === BOARDS.small || fit === tall ? fit : Math.max(fit, handy)
    this.zMin = fit / this.cell
    this.zMax = this.roams ? 1.7 : 1
    this.ox = W / 2 - ((board.cols - 1) / 2) * this.cell
    // Поле прижато к низу, всё лишнее место достаётся небу
    this.oy = H - insets.bottom - ((board.rows - 1) * ROW_H + 0.6) * this.cell
    const u = this.u
    u.uRes[0] = W
    u.uRes[1] = H
    this.horizon = this.oy - 0.72 * this.cell
    const tw = Math.min(W * 1.02, 560, (H * 0.42) / TITLE_RATIO)
    u.uTitle.set([(W - tw) / 2, Math.max(insets.top * 0.4, H * 0.05), tw, tw * TITLE_RATIO])
    this.treesHeld = ''
    this.goal = this.clamp(this.goal)
    this.cam = { ...this.goal }
    this.place()
    this.rebuild()
  }

  /** Клетка в координатах поля. */
  pos(i: number): Pt {
    const c = this.board.cells[i]
    return { x: this.ox + c.x * this.cell, y: this.oy + c.y * this.cell }
  }

  /* ---------- камера ---------- */

  /** Поле больше экрана, его можно двигать и приближать. */
  get roams() {
    return this.zMin < 0.98
  }

  /** Где точка поля видна на экране. */
  onScreen(p: Pt, c: Cam = this.cam): Pt {
    return { x: p.x * c.z + c.x, y: p.y * c.z + c.y }
  }

  /** Не даёт увести поле за край: вбок до крайних клеток, вверх до грибов, вниз до нижнего ряда. */
  private clamp(c: Cam): Cam {
    if (!this.roams) return { x: 0, y: 0, z: 1 }
    const z = Math.min(this.zMax, Math.max(this.zMin, c.z))
    const side = 7 / z + this.cell / 2
    const left = this.ox - side
    const right = this.ox + (this.board.cols - 1) * this.cell + side
    const x = (right - left) * z <= this.W + 1 ? this.W / 2 - ((left + right) / 2) * z : Math.min(-left * z, Math.max(this.W - right * z, c.x))
    const floor = this.H - this.insets.bottom
    const roof = this.horizon - 1.9 * this.cell
    const low = floor - floor * z
    const y = Math.max(low, Math.min(Math.max(low, this.insets.top - roof * z), c.y))
    return { x, y, z }
  }

  private moveTo(c: Cam, now = false) {
    this.goal = this.clamp(c)
    if (now) this.cam = { ...this.goal }
  }

  /** Поле идёт за пальцем. */
  pan(dx: number, dy: number) {
    this.held = true
    this.moveTo({ x: this.cam.x + dx, y: this.cam.y + dy, z: this.cam.z }, true)
  }

  /** Щипок: точка между пальцами остаётся на месте. */
  zoom(x: number, y: number, k: number) {
    this.held = true
    const z = Math.min(this.zMax, Math.max(this.zMin, this.cam.z * k))
    const r = z / this.cam.z
    this.moveTo({ x: x - (x - this.cam.x) * r, y: y - (y - this.cam.y) * r, z }, true)
  }

  /** Палец отпустили: поле ещё немного едет. Скорость в пикселях за секунду. */
  release(vx = 0, vy = 0) {
    this.held = false
    this.moveTo({ x: this.cam.x + vx * 0.16, y: this.cam.y + vy * 0.16, z: this.cam.z })
  }

  /** Сдвинуть поле ровно настолько, чтобы точка стала видна. */
  reveal(p: Pt) {
    if (!this.roams || this.held) return
    const q = this.onScreen(p, this.goal)
    const m = this.cell * this.goal.z * 1.6
    const dx = Math.max(0, m - q.x) + Math.min(0, this.W - m - q.x)
    const dy = Math.max(0, this.insets.top + m / 2 - q.y) + Math.min(0, this.H - this.insets.bottom - m / 2 - q.y)
    if (dx || dy) this.moveTo({ x: this.goal.x + dx, y: this.goal.y + dy, z: this.goal.z })
  }

  /** Что видно на экране, в клетках: слева, справа, сверху, снизу. */
  view() {
    const { x, y, z } = this.cam
    const col = (sx: number) => ((sx - x) / z - this.ox) / this.cell
    const row = (sy: number) => ((sy - y) / z - this.oy) / this.cell
    return { x0: col(0), x1: col(this.W), y0: row(this.insets.top), y1: row(this.H - this.insets.bottom) }
  }

  /** Камера едет к месту на поле, в клетках. */
  lookAt(x: number, y: number) {
    this.held = false
    const { z } = this.cam
    const mid = (this.insets.top + this.H - this.insets.bottom) / 2
    this.moveTo({ x: this.W / 2 - (this.ox + x * this.cell) * z, y: mid - (this.oy + y * this.cell) * z, z })
  }

  private sees(p: Pt) {
    const q = this.onScreen(p)
    return q.x > 0 && q.x < this.W
  }

  /** Ставит сцену туда, куда смотрит камера. */
  private place() {
    const { cam: c, u } = this
    for (const box of [this.field, this.light]) {
      box.position.set(c.x, c.y)
      box.scale.set(c.z)
    }
    // Шлейфы нарисованы в прошлом кадре: говорим шейдеру, где тогда была эта точка
    const [x, y, z] = u.uCam
    u.uWas.set([x - (c.x * z) / c.z, y - (c.y * z) / c.z, z / c.z])
    u.uCam.set([c.x, c.y, c.z])
    u.uCell = this.cell * c.z
    u.uHorizon = this.horizon * c.z + c.y
    const mid = this.onScreen({ x: this.ox + ((this.board.cols - 1) / 2) * this.cell, y: this.oy + 5 * ROW_H * this.cell })
    u.uCenter[0] = mid.x
    u.uCenter[1] = mid.y
  }

  /** Клетка под точкой экрана или -1. */
  hit(sx: number, sy: number): number {
    const x = (sx - this.cam.x) / this.cam.z
    const y = (sy - this.cam.y) / this.cam.z
    let best = -1
    let bd = (this.cell * 0.62) ** 2
    for (let i = 0; i < this.board.n; i++) {
      const p = this.pos(i)
      const d = (p.x - x) ** 2 + (p.y - y) ** 2
      if (d < bd) {
        bd = d
        best = i
      }
    }
    return best
  }

  /* ---------- состояние партии ---------- */

  reset(s: State) {
    this.edges.clear()
    this.fx = []
    this.spin.clear()
    const board = boardOf(s)
    const resized = board !== this.board
    this.board = board
    this.changed = new Float32Array(board.n).fill(-10)
    this.spores?.destroy()
    this.spores = null
    this.u.uBurst = 0
    this.bikeSeen = phaseIndex(s) > 2
    this.bikeStart = -1
    this.treesHeld = ''
    this.state = s
    s.spirals.forEach((x) => this.spin.set(x.center, this.time - 9))
    this.syncEdges(true)
    if (resized && this.W) this.measure()
    else this.rebuild()
    this.held = false
    if (this.W) {
      // Сначала всё поле целиком, потом камера подплывает к своему сердцу
      this.moveTo({ x: 0, y: 0, z: this.zMin }, true)
      const home = this.pos(s.hearts[this.viewer ?? 0])
      this.moveTo({ x: this.W / 2 - home.x, y: 0, z: 1 })
      this.place()
    }
  }

  setPhase(p: Phase | 'menu') {
    this.phase = p
  }

  sync(s: State, events: GameEvent[]) {
    const prev = this.state
    this.state = s
    const now = this.time
    if (prev) for (let i = 0; i < this.board.n; i++) if (prev.owner[i] !== s.owner[i] || prev.dead[i] > 0 !== s.dead[i] > 0) this.changed[i] = now
    for (const e of events) {
      if (e.t === 'grow' || e.t === 'cut') {
        this.gaze = this.pos(e.to)
        this.fx.push({ kind: 'wave', start: now + 0.45, dur: e.t === 'cut' ? 0.9 : 0.6, path: [this.pos(e.to)], size: e.t === 'cut' ? 2.1 : 0.9, who: e.player, seed: 0 })
        if (e.t === 'grow' && e.ate) this.drop([this.pos(e.to), ...this.wayHome(s, e.to, e.player)], e.player, 0.4)
      } else if (e.t === 'die') {
        for (const c of e.cells) this.motes(this.pos(c), e.of, 5)
      } else if (e.t === 'sap') {
        for (const i of e.trees) {
          const t = s.trees[i]
          const c = [...t.cells].reverse().find((x) => s.owner[x] === e.player) ?? t.cells.find((x) => s.owner[x] >= 0)
          if (c !== undefined) this.drop([this.pos(t.cells[0]), ...t.cells.slice(0, t.cells.indexOf(c) + 1).map((x) => this.pos(x)), ...this.wayHome(s, c, e.player)], e.player, 0.3 + i * 0.12)
        }
      } else if (e.t === 'raise') {
        const p = this.pos(e.cap.cell)
        this.gaze = p
        this.fx.push({ kind: 'wave', start: now, dur: 1.4, path: [{ x: p.x, y: this.horizon - this.cell * 0.6 }], size: 4, who: e.cap.owner, seed: 0 })
        if (e.center !== undefined) {
          this.spin.set(e.center, now)
          this.fx.push({ kind: 'wave', start: now + 0.2, dur: 1.6, path: [this.pos(e.center)], size: 4, who: e.cap.owner, seed: 0 })
        }
      } else if (e.t === 'capDie') {
        this.fx.push({ kind: 'cap', start: now, dur: 1.6, path: [this.capPos(e.cap.cell)], size: 1, who: e.cap.owner, seed: 0, cap: e.cap })
        this.motes(this.capPos(e.cap.cell), e.cap.owner, 14)
      } else if (e.t === 'phase' && e.phase === 'bloom') this.ride()
    }
    this.syncEdges(false)
    this.rebuild()
    this.follow(events)
  }

  /** Чужой ход за краем экрана: важный показываем, об обычном напоминает волна у края. */
  private follow(events: GameEvent[]) {
    if (!this.roams || this.viewer === null) return
    for (const e of events) {
      if (e.t === 'raise' && e.cap.owner !== this.viewer) this.reveal(this.pos(e.center ?? e.cap.cell))
      else if (e.t === 'cut' && e.player !== this.viewer) this.reveal(this.pos(e.to))
      else if (e.t === 'grow' && e.player !== this.viewer && !this.sees(this.pos(e.to))) {
        const q = this.onScreen(this.pos(e.to))
        const { x, y, z } = this.cam
        const edge = { x: ((q.x < 0 ? 0 : this.W) - x) / z, y: (q.y - y) / z }
        this.fx.push({ kind: 'wave', start: this.time + 0.3, dur: 1.5, path: [edge], size: 1.6, who: e.player, seed: 0 })
      }
    }
  }

  setMarks(m: Marks) {
    const spots = (x: Marks) => [...x.hi].filter(([, k]) => k === HI.cap).map(([i]) => this.pos(i))
    // Выбрали гриб, а места для него не видно: показываем ближайшее
    const caps = this.roams && !spots(this.marks).length ? spots(m) : []
    this.marks = m
    if (caps.length && !caps.some((p) => this.sees(p))) {
      const off = (p: Pt) => Math.abs(this.onScreen(p).x - this.W / 2)
      this.reveal(caps.sort((a, b) => off(a) - off(b))[0])
    }
    this.buildCells()
  }

  private wayHome(s: State, from: number, p: Player): Pt[] {
    const d = depths(s, p)
    const out: Pt[] = []
    let i = from
    while (i >= 0 && d[i] > 0) {
      i = neighbors(s, i).find((j) => d[j] === d[i] - 1) ?? -1
      if (i >= 0) out.push(this.pos(i))
    }
    return out
  }

  private drop(path: Pt[], who: Player, delay: number) {
    for (let k = 0; k < 3; k++) {
      this.fx.push({ kind: 'drop', start: this.time + delay + k * 0.09, dur: 0.35 + path.length * 0.13, path, size: 0.2 - k * 0.045, who, seed: k })
    }
  }

  private motes(p: Pt, who: Player, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28
      const r = this.cell * (0.3 + Math.random() * 1.1)
      this.fx.push({ kind: 'mote', start: this.time + Math.random() * 0.4, dur: 1.1 + Math.random(), path: [p, { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r - this.cell * 0.8 }], size: 0.08 + Math.random() * 0.08, who, seed: Math.random() })
    }
  }

  /** Какие нити должны быть видны. Живые растут, погасшие сереют, лишние тают. */
  private syncEdges(instant: boolean) {
    const s = this.state!
    const now = this.time
    const depth = [depths(s, 0), depths(s, 1)]
    const want = new Set<string>()
    const one = isOne(s)
    const add = (a: number, b: number, who: Player, main: boolean) => {
      const key = `${Math.min(a, b)}_${Math.max(a, b)}_${who}`
      want.add(key)
      const d = Math.max(0, depth[who][a])
      const old = this.edges.get(key)
      if (old && !old.dead && !old.gone) {
        old.depth = d
        old.main ||= main
        return
      }
      this.edges.set(key, {
        a, b, who, main, depth: d, seed: (a * 131 + b * 17 + who * 7) % 9973,
        birth: instant ? now - 9 : now + (main ? 0 : 0.35), dur: main ? 0.75 : 0.6, dead: 0, gone: 0,
      })
    }
    for (let b = 0; b < this.board.n; b++) {
      const who = s.owner[b]
      if (who < 0) continue
      const w = who as Player
      const parent = s.from[b]
      for (const a of neighbors(s, b)) {
        if (s.owner[a] === who) {
          const da = depth[w][a]
          const db = depth[w][b]
          if (da > db || (da === db && a > b)) continue
          const isParent = parent === a || s.from[a] === b || (da < db && neighbors(s, b).find((j) => depth[w][j] === db - 1) === a)
          add(a, b, w, isParent)
        } else if (one && s.owner[a] >= 0 && parent === a) add(a, b, w, true)
      }
    }
    for (const [key, e] of this.edges) {
      if (want.has(key)) continue
      const ash = (i: number) => s.deadOf[i] === e.who
      if ((ash(e.a) || ash(e.b)) && s.owner[e.b] !== 1 - e.who) e.dead ||= now
      else e.gone ||= now
    }
  }

  /* ---------- геометрия ---------- */

  private rebuild() {
    if (!this.state || !this.W) return
    this.buildCells()
    this.buildThreads()
    this.buildWoods()
  }

  private buildCells() {
    const s = this.state
    if (!s || !this.W) return
    const b = cellBatch()
    const h = this.cell * 0.6
    const { hi, ghost, who } = this.marks
    const roots = new Set(s.trees.flatMap((t) => t.cells))
    for (let i = 0; i < this.board.n; i++) {
      const p = this.pos(i)
      const info = [s.owner[i], hi.get(i) ?? 0, this.changed[i], roots.has(i) ? 1 : 0]
      const misc = [s.dead[i] > 0 ? 0.4 + 0.1 * s.dead[i] : 0, (i * 0.618) % 1, ghost?.to === i ? 1 : 0, who]
      const at = (x: number, y: number) => b.vertex(p.x + x * h, p.y + y * h, x * 0.6, y * 0.6, ...info, ...misc)
      const k = at(-1, -1)
      at(1, -1)
      at(1, 1)
      at(-1, 1)
      b.quad(k, k + 1, k + 2, k + 3)
    }
    this.swap(this.cells, b.build())
  }

  private buildThreads() {
    const b = threadBatch()
    const c = this.cell
    const now = this.time
    for (const [key, e] of this.edges) {
      if (e.gone && now - e.gone > 0.8) {
        this.edges.delete(key)
        continue
      }
      const A = this.pos(e.a)
      const B = this.pos(e.b)
      const far = !this.board.neighbors[e.a].includes(e.b)
      const path = far ? spiralPath(A, B) : wander(A, B, e.seed, c * (e.main ? 0.13 : 0.2))
      const w = e.main ? c * 0.24 : c * 0.1
      ribbon(b, path, (t) => w * (1.08 - 0.22 * t), (e.seed % 97) / 97, 0, e, e.who, e.depth, -1)
      if (e.main) {
        // вторая прядь, чтобы нить не была трубой
        if (!far) ribbon(b, wander(A, B, e.seed + 1, c * 0.26), () => c * 0.075, 0.5, 0, e, e.who, e.depth, -1)
        hairs(b, path, far ? 12 : 7, c * 0.44, c * 0.055, e.seed, e, e.who, e.depth)
      }
    }
    const s = this.state!
    s.hearts.forEach((h, p) => {
      const o = this.pos(h)
      const life = { birth: -99, dur: 1, dead: 0, gone: 0 }
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * 6.283 + 0.3
        const q = { x: o.x + Math.cos(a) * c * 0.5, y: o.y + Math.sin(a) * c * 0.5 }
        ribbon(b, wander(o, q, h * 9 + k, c * 0.1, 9), (t) => c * 0.07 * (1 - 0.6 * t), k / 9, 1, life, p, 0, -1)
      }
    })
    // Грибы держатся на нити, которая выходит на поверхность
    for (const cap of s.caps) {
      const p = this.pos(cap.cell)
      const life = { birth: -99, dur: 1, dead: 0, gone: 0 }
      ribbon(b, wander(p, { x: p.x, y: this.horizon + 2 }, cap.cell + 5, c * 0.06, 8), () => c * 0.2, 0.3, 0, life, cap.owner, depths(s, cap.owner)[cap.cell], -1)
    }
    this.swap(this.threads, b.build())
  }

  private holder(i: number): number {
    const s = this.state!
    const a = treeFeeds(s, s.trees[i], 0)
    const b = treeFeeds(s, s.trees[i], 1)
    return a && b ? 2 : a ? 0 : b ? 1 : -1
  }

  /** Деревья над землёй и корни под ней. Меняются редко, поэтому отдельно от нитей. */
  private buildWoods() {
    const s = this.state!
    const held = s.trees.map((_, i) => this.holder(i)).join() + s.seed
    if (held === this.treesHeld) return
    this.treesHeld = held
    const b = threadBatch()
    const c = this.cell
    const hz = this.horizon
    const life = { birth: -99, dur: 1, dead: 0, gone: 0 }
    s.trees.forEach((t, i) => {
      const r = rng(s.seed * 13 + i * 101)
      const top = this.pos(t.cells[0])
      const tint = this.holder(i)
      // корни
      const pts: Pt[] = []
      const stops = [{ x: top.x, y: hz + 3 }, ...t.cells.map((k) => this.pos(k))]
      for (let k = 1; k < stops.length; k++) pts.push(...wander(stops[k - 1], stops[k], s.seed + i * 50 + k, c * 0.1, 8).slice(k > 1 ? 1 : 0))
      const n = pts.length
      ribbon(b, pts, (u) => c * (0.25 - 0.17 * u), 0.2, 0, life, 2, 0, tint)
      for (let k = 0; k < n * 0.9; k += 2) {
        const p = pts[k]
        const side = r() < 0.5 ? -1 : 1
        const a = Math.PI / 2 + side * (0.5 + r() * 0.8)
        const L = c * (0.2 + r() * 0.32)
        ribbon(b, wander(p, { x: p.x + Math.cos(a) * L, y: p.y + Math.sin(a) * L }, k + i * 9 + s.seed, c * 0.12, 6), (u) => c * 0.055 * (1 - 0.7 * u), 0.4, 1, life, 2, 0, tint)
      }
      // ствол и ветки
      const H = Math.min(hz - this.insets.top * 0.35, c * 7.5) * (0.62 + r() * 0.3)
      const branch = (x: number, y: number, a: number, len: number, w: number, lvl: number) => {
        const p: Pt[] = [{ x, y }]
        const bend = (r() - 0.5) * 0.5
        for (let k = 1; k <= 7; k++) {
          a += bend / 7 + (r() - 0.5) * 0.22
          x += (Math.cos(a) * len) / 7
          y += (Math.sin(a) * len) / 7
          p.push({ x, y })
        }
        if (!lvl) this.trunks[i] = p
        const lift = Math.min(1, (hz - y) / H)
        ribbon(b, p, (u) => Math.max(0.5, w * (1 - 0.42 * u) + (lvl ? 0 : w * 0.9 * Math.pow(1 - u, 6))), 0, 0, life, 3, lift * 0.9, -1)
        if (lvl > 4 || len < 4) return
        const kids = lvl ? 2 + (r() < 0.25 ? 1 : 0) : 3
        for (let k = 0; k < kids; k++) {
          const spread = (k - (kids - 1) / 2) * (0.75 + r() * 0.35)
          branch(x, y, a + spread, len * (0.62 + r() * 0.16), w * 0.58, lvl + 1)
        }
      }
      branch(top.x, hz + 5, -Math.PI / 2 + (r() - 0.5) * 0.16, H * 0.36, c * 0.13, 0)
    })
    this.swap(this.woods, b.build())
  }

  private capPos(cell: number): Pt {
    return { x: this.pos(cell).x, y: this.horizon - this.cell * 0.78 }
  }

  private sprites = glyphBatch()
  private buildGlyphs() {
    const s = this.state
    const b = this.sprites
    b.clear()
    const now = this.time
    const c = this.cell
    if (s) {
      const eyes = this.eyes
      s.trees.forEach((t, i) => {
        const p = this.pos(t.cells[0])
        if (this.u.uTop > 0.01) sprite(b, p.x, this.horizon - c * 0.55, c * 0.95, c * 0.95, [8, i * 0.37, 0, this.u.uTop], [0, 0, 0, c])
        if (eyes > 0.03) {
          const n = 1 + (i % 2)
          for (let k = 0; k < n; k++) {
            const { x, y } = this.trunks[i]?.[k ? 6 : 3] ?? p
            const dx = this.gaze.x - x
            const dy = this.gaze.y - y
            const l = Math.hypot(dx, dy) || 1
            sprite(b, x, y, c * (0.25 - k * 0.05), c * (0.25 - k * 0.05), [3, (i * 0.29 + k * 0.41) % 1, 0, (1 - this.u.uTop) * Math.min(1, eyes * 1.4)], [0, dx / l, dy / l, eyes])
          }
        }
      })
      for (const { center, owner } of s.spirals) {
        const p = this.pos(center)
        const age = Math.min(1, (now - (this.spin.get(center) ?? now)) / 1.4)
        const R = c * 2.5 * elastic(age)
        sprite(b, p.x, p.y, R, R, [5, center * 0.17, 0, Math.min(1, age * 2)], [owner, 1, 0, c])
        // Колечки одного цвета отмечают клетки, которые стали соседями
        this.board.spiralLinks(center).forEach((pair, k) => {
          const near = pair.some((i) => s.owner[i] >= 0) ? 0.95 : 0.28
          for (const i of pair) {
            const q = this.pos(i)
            sprite(b, q.x - (q.x - p.x) * 0.1, q.y - (q.y - p.y) * 0.1, c * 0.26, c * 0.26, [9, 0, 0, age * near], [0, k / 6, 0, c])
          }
        })
      }
      s.hearts.forEach((h, p) => {
        const o = this.pos(h)
        sprite(b, o.x, o.y, c * 0.95, c * 0.95, [0, 0.1, 0, 1], [p, 0, 0, c])
      })
      for (const cap of s.caps) this.capSprite(b, cap, 0)
    }
    const beacon = this.marks.beacon ?? -1
    if (beacon >= 0) {
      const p = this.pos(beacon)
      for (const o of [0, 0.5]) sprite(b, p.x, p.y, c * 1.5, c * 1.5, [7, 0, (now * 0.55 + o) % 1, 1], [this.marks.who, 0, 0, c])
    }
    this.fx = this.fx.filter((f) => now < f.start + f.dur)
    for (const f of this.fx) {
      const t = (now - f.start) / f.dur
      if (t < 0) continue
      if (f.kind === 'cap') this.capSprite(b, f.cap!, t)
      else if (f.kind === 'wave') sprite(b, f.path[0].x, f.path[0].y, c * f.size, c * f.size, [7, 0, t, 1], [f.who, 0, 0, c])
      else {
        const n = f.path.length - 1
        const e = f.kind === 'drop' ? t * n : (1 - (1 - t) ** 3) * n
        const k = Math.min(n - 1, Math.floor(e))
        const p = n > 0 ? { x: lerp(f.path[k].x, f.path[k + 1].x, e - k), y: lerp(f.path[k].y, f.path[k + 1].y, e - k) } : f.path[0]
        const a = f.kind === 'drop' ? Math.min(1, t * 8, (1 - t) * 6) : 1 - t
        const size = c * f.size * (f.kind === 'drop' ? 1.6 : 1.8)
        sprite(b, p.x, p.y, size, size, [f.kind === 'drop' ? 4 : 6, f.seed, t, a], [f.who, 0, 0, c])
      }
    }
    // Светлячки: живой воздух, чем дальше партия, тем их больше
    const flies = 10 + Math.round(26 * this.u.uTrip)
    for (let i = 0; i < flies; i++) {
      const a = i * 2.4
      const x = ((Math.sin(now * 0.05 * (1 + (i % 5) * 0.2) + a * 3) + 1) / 2) * this.W
      const y = this.u.uHorizon * (0.35 + 0.6 * ((Math.sin(now * 0.09 + a * 5) + 1) / 2))
      // Светлячки живут на экране, а не на поле
      const { x: cx, y: cy, z } = this.cam
      sprite(b, (x - cx) / z, (y - cy) / z, 5 / z, 5 / z, [6, (i * 0.37) % 1, 0, 0.35 + 0.35 * Math.sin(now * 1.2 + i * 9)], [i % 2, 0, 0, c])
    }
    const buffer = this.glyphs.geometry.getBuffer('aPosition')
    b.writeTo(buffer.data as Float32Array)
    buffer.update()
  }

  private capSprite(b: ReturnType<typeof glyphBatch>, cap: Cap, dying: number) {
    const s = this.state!
    const key = 1000 + cap.cell * 100 + cap.ply
    let born = this.spin.get(key)
    if (born === undefined) this.spin.set(key, (born = this.time - (s.ply - cap.ply > 1 ? 9 : 0)))
    const grow = elastic(Math.min(1, (this.time - born) / 1.3))
    const p = this.capPos(cap.cell)
    const h = this.cell * 0.76
    const seed = (cap.cell * 0.37 + cap.ply * 0.11) % 1
    const shrink = 1 - dying * dying * 0.5
    sprite(b, p.x, p.y + dying * h * 0.5, h * shrink, h * shrink, [{ mirror: 1, spiral: 2, plain: 10 }[cap.kind], seed, 0, 1 - dying], [cap.owner, grow, dying, h], dying * (seed > 0.5 ? 1 : -1))
  }

  /* ---------- велосипедист и рассвет ---------- */

  ride() {
    if (this.bikeSeen) return
    this.bikeSeen = true
    this.bikeStart = this.time + 1.5
  }

  finale() {
    const s = this.state!
    // На рассвете виден весь лес, споры летят оттуда, где грибы окажутся на экране
    this.held = false
    this.moveTo({ x: 0, y: 0, z: this.zMin })
    const from = s.caps.length ? s.caps.map((c) => this.capPos(c.cell)) : s.hearts.map((h) => this.pos(h))
    const src = from.map((p) => this.onScreen(p, this.goal))
    const R = Math.min(this.W * 0.44, this.H * 0.26)
    const m = new Mesh({ geometry: sporeGeometry(s, src, R, 3600), shader: this.shader(S.SPORE_VS, S.SPORE_FS) })
    this.spores?.destroy()
    this.spores = m
    this.over.addChild(m)
    this.u.uPattern[0] = this.W / 2
    this.u.uPattern[1] = Math.max(R + this.insets.top * 0.5, this.H * 0.34)
    this.u.uBurst = 0.001
  }

  /* ---------- кадр ---------- */

  private mood: Mood
  private eyes = 0

  start() {
    this.last = performance.now()
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick)
      const dt = Math.min(0.05, (now - this.last) / 1000)
      this.watchSpeed(now - this.last)
      this.last = now
      this.frame(dt)
    }
    this.raf = requestAnimationFrame(tick)
  }

  /** Две секунды подряд медленнее ~40 кадров — рисуем чуть мельче. */
  private watchSpeed(ms: number) {
    if (ms > 250) return // вкладка спала
    this.slow = Math.max(Math.min(this.slow, 0), this.slow + (ms > 25 ? ms : -ms * 1.5))
    if (this.slow < 2000 || this.sharp <= 1) return
    this.slow = -1000
    this.sharp -= 0.35
    this.resize(this.W, this.H, this.insets)
  }

  stop() {
    cancelAnimationFrame(this.raf)
  }

  frame(dt: number) {
    if (!this.W) return
    const u = this.u
    this.time += dt
    u.uTime = this.time
    u.uDt = Math.max(dt, 0.001)

    if (!this.held) {
      const c = this.cam
      const to = this.goal
      const near = 1 - Math.exp(-dt * 5.5)
      const still = Math.abs(to.x - c.x) + Math.abs(to.y - c.y) < 0.2 && Math.abs(to.z - c.z) < 0.001
      this.cam = still ? { ...to } : { x: lerp(c.x, to.x, near), y: lerp(c.y, to.y, near), z: lerp(c.z, to.z, near) }
    }
    this.place()

    // Настроение перетекает за несколько секунд, без скачков
    const to = MOODS[this.phase]
    const k = 1 - Math.exp(-dt * 0.75)
    const m = this.mood
    m.trip = lerp(m.trip, to.trip, k)
    m.bloom = lerp(m.bloom, to.bloom, k)
    m.merge = lerp(m.merge, to.merge, k)
    m.dawn = lerp(m.dawn, to.dawn, k)
    m.colors.forEach((c, i) => c.forEach((_, j) => (c[j] = lerp(c[j], to.colors[i][j], k))))
    const caps = this.phase === 'menu' ? 0 : (this.state?.caps.length ?? 0)
    u.uTrip = lerp(u.uTrip, Math.min(1, m.trip + caps * 0.04) * this.fxLevel, Math.min(1, k * 3))
    u.uBloom = m.bloom * this.fxLevel
    u.uMerge = m.merge
    u.uDawn = m.dawn
    ;[u.uSkyA, u.uSkyB, u.uSkyC, u.uGroundA, u.uGroundB].forEach((v, i) => v.set(m.colors[i]))
    u.uAudio = lerp(u.uAudio, this.level() * this.fxLevel, 1 - Math.exp(-dt * 6))
    u.uTop = lerp(u.uTop, this.topView ? 1 : 0, 1 - Math.exp(-dt * 4))
    const mirrored = this.state && this.viewer !== null && this.state.mirror[this.viewer] > 0 && this.phase !== 'menu'
    u.uMirror = lerp(u.uMirror, mirrored ? 1 : 0, 1 - Math.exp(-dt * 2.5))
    u.uTitleOn = lerp(u.uTitleOn, this.showTitle ? 1 : 0, 1 - Math.exp(-dt * 3))
    const eyesOn = this.phase === 'whisper' || this.phase === 'bloom' || this.phase === 'one'
    this.eyes = lerp(this.eyes, eyesOn ? 1 : 0, 1 - Math.exp(-dt * 0.9))
    if (u.uBurst > 0) u.uBurst += dt
    u.uFade = lerp(u.uFade, u.uBurst > 1.2 ? 1 : 0, 1 - Math.exp(-dt * 1.2))

    u.uSpirals.fill(0)
    this.state?.spirals.slice(0, 6).forEach((s, i) => {
      const p = this.onScreen(this.pos(s.center))
      const age = Math.min(1, (this.time - (this.spin.get(s.center) ?? this.time)) / 1.8)
      u.uSpirals.set([p.x, p.y, elastic(age) * (0.4 + 0.6 * this.fxLevel), i % 2 ? -1 : 1], i * 4)
    })

    this.moveBike()
    if (this.edgesFading()) this.buildThreads()
    this.buildGlyphs()

    const r = this.renderer
    r.render({ container: this.bg, target: this.bgRT, clear: true, clearColor: [0, 0, 0, 1] })
    r.render({ container: this.light, target: this.lightRT, clear: true, clearColor: [0, 0, 0, 0] })
    const prev = this.trail[this.flipFlop]
    const next = this.trail[(this.flipFlop ^= 1)]
    this.fbShader.resources.uPrev = prev.source
    r.render({ container: this.fb, target: next, clear: true, clearColor: [0, 0, 0, 1] })
    this.compShader.resources.uTrail = next.source
    r.render({ container: this.comp, clear: true })
    r.render({ container: this.field, clear: false })
    r.render({ container: this.light, clear: false })
    r.render({ container: this.over, clear: false })
  }

  private edgesFading() {
    for (const e of this.edges.values()) if (e.gone && this.time - e.gone > 0.8) return true
    return false
  }

  private moveBike() {
    const u = this.u
    const dur = 11
    const t = (this.time - this.bikeStart) / dur
    if (this.bikeStart < 0 || t < 0 || t > 1.25) {
      this.bike.visible = false
      u.uBike.fill(0)
      return
    }
    // Едет вдоль всего поля
    const left = Math.min(0, this.ox - this.cell)
    const x = left - 40 + (this.W - 2 * left + 80) * t
    const y = this.horizon - this.cell * 0.12
    this.bike.visible = t <= 1.05
    this.bike.pose(x, y - 1.5 * Math.sin(this.time * 2), 1, Math.max(1.15, this.cell / 34))
    const hueShift = (this.time * 60) % 360
    this.bike.tint = `hsl(${hueShift}, 100%, 78%)`
    const seen = this.onScreen({ x, y: y - 20 })
    u.uBike.set([seen.x, seen.y, Math.min(1, t * 8, (1.25 - t) * 4) * (0.35 + 0.65 * this.fxLevel), 1])
  }

  setPhaseFrom(s: State) {
    this.phase = phaseOf(s)
  }

  destroy() {
    this.stop()
    this.renderer.destroy()
  }
}
