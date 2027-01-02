import { useEffect, useRef } from 'react'
import type { Sound } from '../audio/sound.ts'
import { canSpiral, capCells, growTargets, newGame, phaseOf, play, type State } from '../core/rules.ts'
import { think } from '../game/brain.ts'
import { lessonsFor } from '../game/lessons.ts'
import { ME, randomSeed, read, useGame, write, type Mode } from '../game/store.ts'
import { lens } from './MiniMap.tsx'
import { HI, Scene, type Marks } from '../render/scene.ts'

/** В обучении светится только нужная клетка. */
function lessonMarks(s: State, mode: Mode, over: number, n: number): Marks {
  const goal = lessonsFor(s)[n].goal
  const hi = new Map<number, number>()
  const none = { hi, ghost: null, who: ME }
  if (s.turn !== ME || goal.t === 'read' || (goal.t !== 'grow' && mode.t === 'grow')) return none
  const all = marksFor(s, mode, over)
  const cell = mode.t === 'center' && goal.t === 'spiral' ? goal.center : goal.cell
  hi.set(cell, all.hi.get(cell) ?? HI.none)
  return { hi, ghost: over === cell ? all.ghost : null, who: ME, beacon: cell }
}

function marksFor(s: State, mode: Mode, over: number): Marks {
  const hi = new Map<number, number>()
  let ghost: Marks['ghost'] = null
  if (!s.over && s.turn === ME) {
    if (mode.t === 'grow') {
      for (const [to, from] of growTargets(s)) {
        hi.set(to, s.owner[to] >= 0 ? HI.cut : s.dead[to] > 0 ? HI.eat : HI.grow)
        if (to === over) ghost = { from, to }
      }
    } else if (mode.t === 'cap') {
      for (const c of capCells(s)) hi.set(c, HI.cap)
    } else {
      for (let i = 0; i < s.owner.length; i++) if (canSpiral(s, i)) hi.set(i, HI.spiral)
      hi.set(mode.cell, HI.cap)
    }
    if (mode.t !== 'grow' && hi.has(over)) ghost = { from: over, to: over }
  }
  return { hi, ghost, who: ME }
}

const MOVED = 'gribnitsa:moved'

/** Холст и всё, что связывает партию с картинкой и звуком. */
export function Stage() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const probe = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let scene: Scene | null = null
    let sound: Sound | null = null
    let dead = false
    let demo = 0
    let over = -1
    const el = canvas.current!
    const off: (() => void)[] = []

    const marks = () => {
      const g = useGame.getState()
      if (g.screen !== 'game') scene?.setMarks({ hi: new Map(), ghost: null, who: ME })
      else scene?.setMarks(g.lesson === null ? marksFor(g.state, g.mode, over) : lessonMarks(g.state, g.mode, over, g.lesson))
    }

    /** В меню две сети сами растут на фоне. */
    const runDemo = async () => {
      const mine = ++demo
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
      while (!dead && demo === mine) {
        let s = newGame(randomSeed())
        scene!.reset(s)
        marks()
        while (!s.over && demo === mine && !dead) {
          const [a] = await Promise.all([think(s, 'awake'), wait(850)])
          if (demo !== mine || dead) return
          const r = play(s, a)
          s = r.state
          if (!document.hidden) scene!.sync(s, r.events.filter((e) => e.t !== 'phase'))
        }
        await wait(2500)
      }
    }

    /** Пока ни разу не двигали большое поле, напоминаем, что это можно. */
    const teach = () => {
      if (!scene?.roams || read(MOVED)) return
      const { state } = useGame.getState()
      setTimeout(() => {
        const g = useGame.getState()
        if (!dead && g.screen === 'game' && g.state.seed === state.seed && !read(MOVED)) g.say('Двигай поле пальцем, щипком меняй масштаб')
      }, 2600)
    }

    const enter = () => {
      const g = useGame.getState()
      scene!.showTitle = g.screen === 'menu'
      scene!.viewer = g.screen === 'menu' ? null : ME
      if (g.screen === 'menu') {
        scene!.setPhase('menu')
        sound?.setPhase('menu')
        void runDemo()
      } else {
        demo++
        scene!.reset(g.state)
        scene!.setPhaseFrom(g.state)
        if (g.state.over) scene!.finale()
        sound?.setPhase(phaseOf(g.state))
        marks()
        teach()
      }
    }

    const prefs = () => {
      const { settings } = useGame.getState()
      scene!.fxLevel = settings.fx
      scene!.topView = settings.top
      sound?.setOn(settings.sound && !document.hidden)
    }

    void Scene.create(el).then((s) => {
      if (dead) return s.destroy()
      scene = s
      lens.scene = s
      if (import.meta.env.DEV) Object.assign(window, { scene: s, game: useGame })
      const fit = () => {
        const css = getComputedStyle(probe.current!)
        s.resize(el.clientWidth, el.clientHeight, { top: parseFloat(css.paddingTop) + 84, bottom: parseFloat(css.paddingBottom) + 152 })
      }
      const ro = new ResizeObserver(fit)
      ro.observe(el)
      off.push(() => ro.disconnect())
      fit()
      prefs()
      enter()
      s.start()

      off.push(
        useGame.subscribe((g, old) => {
          if (g.settings !== old.settings) prefs()
          // Новая партия и выход в меню сбрасывают счётчик ходов
          if (g.screen !== old.screen || (g.screen === 'game' && g.tick === 0 && g.state !== old.state)) return enter()
          if (g.tick !== old.tick) {
            over = -1
            s.sync(g.state, g.events)
            s.setPhaseFrom(g.state)
            sound?.setPhase(phaseOf(g.state))
            sound?.play(g.events, g.state.size)
            if (g.state.over) s.finale()
          }
          if (g.state !== old.state || g.mode !== old.mode) marks()
        }),
      )
    })

    // Звук просыпается от первого касания: раньше Safari не разрешает
    const first = () => {
      window.removeEventListener('pointerup', first)
      void import('../audio/sound.ts').then(async (m) => {
        sound = await m.wake()
        if (dead || !scene) return
        scene.level = sound.level
        const g = useGame.getState()
        sound.setPhase(g.screen === 'menu' ? 'menu' : phaseOf(g.state))
        prefs()
      })
    }
    window.addEventListener('pointerup', first)
    const hidden = () => scene && prefs()
    document.addEventListener('visibilitychange', hidden)
    off.push(() => window.removeEventListener('pointerup', first), () => document.removeEventListener('visibilitychange', hidden))

    const at = (e: PointerEvent) => scene?.hit(e.offsetX, e.offsetY) ?? -1
    const hover = (c: number) => {
      if (c === over) return
      over = c
      marks()
    }
    // Большое поле двигают одним пальцем, а двумя приближают. Ход — это короткое касание
    const fingers = new Map<number, { x: number; y: number }>()
    let start = { x: 0, y: 0 }
    let moved = false
    let speed = { x: 0, y: 0, t: 0 }
    /** Середина между пальцами и расстояние между ними. */
    const grip = () => {
      const [a, b = a] = [...fingers.values()]
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
    }
    const drag = (e: PointerEvent) => {
      if (!scene || !fingers.has(e.pointerId)) return false
      const was = grip()
      const p = { x: e.offsetX, y: e.offsetY }
      if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < 9) return false
      fingers.set(e.pointerId, p)
      if (!moved) {
        // Порог пройден: дальше поле идёт ровно за пальцем, без скачка
        moved = true
        hover(-1)
        return true
      }
      const now = grip()
      scene.pan(now.x - was.x, now.y - was.y)
      if (fingers.size > 1 && was.d > 0) scene.zoom(now.x, now.y, now.d / was.d)
      const dt = Math.max(1, e.timeStamp - speed.t) / 1000
      const k = Math.min(1, dt * 25)
      speed = { x: speed.x + ((now.x - was.x) / dt - speed.x) * k, y: speed.y + ((now.y - was.y) / dt - speed.y) * k, t: e.timeStamp }
      return true
    }
    /** Палец убрали. true — это было движение, а не касание. */
    const lift = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || !moved) return false
      if (!fingers.size) {
        const fast = e.timeStamp - speed.t < 60
        if (!read(MOVED)) write(MOVED, true)
        scene?.release(fast ? speed.x : 0, fast ? speed.y : 0)
      }
      speed = { x: 0, y: 0, t: e.timeStamp }
      return true
    }

    // Нажали — видно, куда пойдёт нить; можно сдвинуть палец и передумать
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId)
      if (scene?.roams && useGame.getState().screen === 'game') {
        if (!fingers.size) {
          start = { x: e.offsetX, y: e.offsetY }
          moved = false
        }
        fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY })
        speed = { x: 0, y: 0, t: e.timeStamp }
        if (fingers.size > 1) {
          moved = true
          return hover(-1)
        }
      }
      hover(at(e))
    }
    const move = (e: PointerEvent) => {
      if (!drag(e) && !(moved && fingers.size) && (e.pointerType === 'mouse' || e.buttons)) hover(at(e))
    }
    const up = (e: PointerEvent) => {
      if (lift(e)) return
      const c = at(e)
      hover(e.pointerType === 'mouse' ? c : -1)
      if (useGame.getState().screen === 'game') useGame.getState().tapCell(c)
    }
    const cancel = (e: PointerEvent) => {
      lift(e)
      hover(-1)
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
    el.addEventListener('pointerleave', cancel)

    return () => {
      dead = true
      demo++
      off.forEach((f) => f())
      sound?.setOn(false)
      lens.scene = null
      scene?.destroy()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
      el.removeEventListener('pointerleave', cancel)
    }
  }, [])

  return (
    <>
      <div ref={probe} className="safe-probe" />
      <canvas ref={canvas} className="stage" aria-label="Игровое поле" />
    </>
  )
}
