import { UniformGroup } from 'pixi.js'
import type { Phase } from '../core/rules.ts'

const f = (value = 0) => ({ value, type: 'f32' as const })
const v = (n: 2 | 3 | 4) => ({ value: new Float32Array(n), type: `vec${n}<f32>` as const })

/** Один набор значений на все шейдеры: каждый берёт то, что объявил. */
export function makeGlobals() {
  return new UniformGroup({
    uRes: v(2),
    uTime: f(),
    uTrip: f(),
    uBloom: f(),
    uMerge: f(),
    uDawn: f(),
    uAudio: f(),
    uTop: f(),
    uMirror: f(),
    uHorizon: f(),
    uCell: f(40),
    uDt: f(1 / 60),
    uCenter: v(2),
    uCam: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' as const },
    uWas: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' as const },
    uBike: v(4),
    uSkyA: v(3),
    uSkyB: v(3),
    uSkyC: v(3),
    uGroundA: v(3),
    uGroundB: v(3),
    uSpirals: { value: new Float32Array(24), type: 'vec4<f32>' as const, size: 6 },
    uTitle: v(4),
    uTitleOn: f(),
    uBurst: f(),
    uFade: f(),
    uPattern: v(2),
  })
}
export type Globals = ReturnType<typeof makeGlobals>

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

export interface Mood {
  trip: number
  bloom: number
  merge: number
  dawn: number
  colors: number[][]
}

const mood = (trip: number, bloom: number, merge: number, dawn: number, ...c: string[]): Mood => ({
  trip, bloom, merge, dawn, colors: c.map(rgb),
})

/** Настроение каждой фазы: искажения и пять цветов (небо сверху вниз, земля). */
export const MOODS: Record<Phase | 'menu', Mood> = {
  menu: mood(0.55, 0.35, 0, 0, '#1a0848', '#a01f7c', '#ff7a3c', '#160a2a', '#3a1258'),
  dew: mood(0.1, 0, 0, 0, '#0a0a26', '#211a63', '#5a3f9c', '#110b1d', '#21143a'),
  whisper: mood(0.42, 0.12, 0, 0, '#12083a', '#55157f', '#cf4a8c', '#140a28', '#321450'),
  bloom: mood(1, 1, 0, 0, '#3a0a72', '#e0268c', '#ffb02a', '#190a32', '#431262'),
  one: mood(0.85, 0.55, 1, 0, '#0a2f72', '#7a2be0', '#3df0c0', '#0a1636', '#2c1a66'),
  dawn: mood(0.2, 0.06, 0, 1, '#4a4a9c', '#f58ba6', '#ffdf9c', '#1c1430', '#432a4c'),
}
