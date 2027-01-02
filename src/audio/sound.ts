import * as Tone from 'tone'
import { boardOf, type Size } from '../core/board.ts'
import type { GameEvent, Phase } from '../core/rules.ts'

/** Аккорд и окраска каждой фазы. Всё в одной пентатонике, поэтому любые ноты дружат. */
const HARMONY: Record<Phase | 'menu', { chord: string[]; scale: string[]; open: number; wobble: number; every: number }> = {
  menu: { chord: ['D2', 'A2', 'F3'], scale: ['D4', 'F4', 'G4', 'A4', 'C5'], open: 700, wobble: 9, every: 2.4 },
  dew: { chord: ['D2', 'A2', 'E3'], scale: ['D4', 'E4', 'G4', 'A4', 'B4'], open: 420, wobble: 4, every: 3.4 },
  whisper: { chord: ['B1', 'F#2', 'D3'], scale: ['D4', 'E4', 'F#4', 'A4', 'B4'], open: 650, wobble: 12, every: 2.6 },
  bloom: { chord: ['G1', 'D2', 'B2', 'F#3'], scale: ['D4', 'F#4', 'A4', 'B4', 'C#5'], open: 1500, wobble: 26, every: 1.3 },
  one: { chord: ['E1', 'B1', 'G#2', 'D#3'], scale: ['E4', 'F#4', 'G#4', 'B4', 'D#5'], open: 1900, wobble: 18, every: 1.0 },
  dawn: { chord: ['D2', 'A2', 'F#3'], scale: ['D4', 'E4', 'F#4', 'A4', 'D5'], open: 900, wobble: 3, every: 3 },
}

class Sound {
  private master = new Tone.Gain(0)
  private meter = new Tone.Meter({ smoothing: 0.85, normalRange: true })
  private filter = new Tone.Filter(420, 'lowpass')
  private pad = new Tone.PolySynth(Tone.AMSynth, {
    harmonicity: 1.005,
    oscillator: { type: 'fatsawtooth', count: 3, spread: 18 },
    envelope: { attack: 4, decay: 2, sustain: 0.8, release: 6 },
    modulationEnvelope: { attack: 3, decay: 1, sustain: 1, release: 6 },
    volume: -21,
  })
  private pluck = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 2.01,
    modulationIndex: 3,
    envelope: { attack: 0.004, decay: 0.5, sustain: 0.05, release: 1.4 },
    modulationEnvelope: { attack: 0.002, decay: 0.25, sustain: 0, release: 0.4 },
    volume: -13,
  })
  private hiss = new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.005, decay: 0.3, sustain: 0 }, volume: -21 })
  private wobble = new Tone.Vibrato({ frequency: 0.35, depth: 0.05 })
  private phase: Phase | 'menu' = 'menu'
  private on = false
  private timer = 0

  constructor() {
    const space = new Tone.Reverb({ decay: 7, wet: 0.45 })
    const echo = new Tone.PingPongDelay({ delayTime: 0.42, feedback: 0.42, wet: 0.28 })
    const hissTone = new Tone.Filter(1800, 'bandpass')
    this.pad.chain(this.filter, this.wobble, space)
    this.pluck.chain(echo, space)
    this.hiss.chain(hissTone, echo)
    space.chain(this.master, new Tone.Limiter(-3), Tone.getDestination())
    space.connect(this.meter)
  }

  setOn(on: boolean) {
    if (this.on === on) return
    this.on = on
    this.master.gain.rampTo(on ? 0.9 : 0, 0.8)
    if (on) {
      this.chord()
      this.dream()
    } else {
      this.pad.releaseAll()
      clearTimeout(this.timer)
    }
  }

  setPhase(p: Phase | 'menu') {
    if (p === this.phase) return
    this.phase = p
    this.filter.frequency.rampTo(HARMONY[p].open, 5)
    this.wobble.depth.rampTo(HARMONY[p].wobble / 100, 5)
    if (this.on) this.chord()
  }

  private chord() {
    this.pad.releaseAll()
    this.pad.triggerAttack(HARMONY[this.phase].chord, Tone.now() + 0.05, 0.7)
  }

  /** Редкие ноты сами по себе: лес что-то напевает. */
  private dream() {
    const { scale, every } = HARMONY[this.phase]
    this.note(scale[Math.floor(Math.random() * scale.length)], 0.12 + Math.random() * 0.14, Math.random() < 0.3 ? 12 : 0)
    this.timer = window.setTimeout(() => this.on && this.dream(), every * 1000 * (0.5 + Math.random()))
  }

  private note(n: string, velocity: number, up = 0, delay = 0) {
    this.pluck.triggerAttackRelease(Tone.Frequency(n).transpose(up).toFrequency(), 0.25, Tone.now() + delay, velocity)
  }

  play(events: GameEvent[], size: Size) {
    if (!this.on) return
    const { scale } = HARMONY[this.phase]
    for (const e of events) {
      if (e.t === 'grow') {
        // Высота ноты — как высоко выросла нить, соперник звучит на октаву ниже
        const k = Math.max(0, 10 - boardOf({ size }).cells[e.to].row) / 2
        const n = scale[Math.floor(k) % scale.length]
        const oct = e.player ? -12 : 0
        this.note(n, 0.55, oct)
        this.note(scale[(Math.floor(k) + 2) % scale.length], 0.3, oct, 0.13)
      } else if (e.t === 'cut') {
        this.hiss.triggerAttackRelease(0.2, Tone.now(), 0.8)
        this.note(scale[4], 0.6, -12)
        this.note(scale[1], 0.6, -12, 0.09)
        this.note(scale[0], 0.6, -24, 0.18)
      } else if (e.t === 'raise') {
        scale.forEach((n, i) => this.note(n, 0.4, e.cap.owner ? 0 : 12, 0.1 * i))
      } else if (e.t === 'sap') {
        e.trees.slice(0, 4).forEach((_, i) => this.note(scale[(i * 2) % 5], 0.14, 24, 0.5 + i * 0.1))
      } else if (e.t === 'capDie') {
        this.note(scale[2], 0.4, -12, 0.2)
        this.note(scale[0], 0.4, -24, 0.4)
      }
    }
  }

  level = () => (this.on ? Math.min(1, Math.max(0, Number(this.meter.getValue()) * 5)) : 0)
}

/** Safari даёт включить звук только из касания, поэтому создаём всё здесь. */
export async function wake(): Promise<Sound> {
  await Tone.start()
  return new Sound()
}
export type { Sound }
