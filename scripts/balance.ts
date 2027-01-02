/** Компьютер играет сам с собой: `npm run balance [партий]`. */
import { availableParallelism } from 'node:os'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { chooseAction, type Level } from '../src/core/ai.ts'
import type { Size } from '../src/core/board.ts'
import { rng } from '../src/core/rng.ts'
import { fieldOf, income, isLegal, netSize, newGame, play, points, winner, RULES } from '../src/core/rules.ts'

// Простая игра: VARIANT=simple npm run balance, среднее поле: SIZE=medium npm run balance
// Проба других чисел: RULES='{"cutCost":3}' npm run balance
// То, что зависит от размера: FIELD='{"rounds":30}'
const size = (process.env.SIZE ?? 'small') as Size
Object.assign(RULES, JSON.parse(process.env.RULES ?? '{}'))
Object.assign(RULES.field[size], JSON.parse(process.env.FIELD ?? '{}'))

type Totals = Record<string, number>

function run(from: number, to: number, levels: [Level, Level]): Totals {
  const t: Totals = { games: 0, first: 0, second: 0, draw: 0, points: 0, zero: 0, cuts: 0, caps: 0, capDead: 0, plain: 0, mirror: 0, spiral: 0, slips: 0, income: 0, net: 0, ms: 0, moves: 0, maxMs: 0, comeback: 0, splitLoss: 0, linkGrow: 0 }
  for (let seed = from; seed < to; seed++) {
    let s = newGame(seed, process.env.VARIANT === 'simple' ? 'simple' : 'magic', size)
    const rand = rng(seed * 7919 + 1)
    let mid: number | null = null
    while (!s.over) {
      const t0 = performance.now()
      const a = chooseAction(s, rand, levels[s.turn])
      const dt = performance.now() - t0
      t.ms += dt
      t.maxMs = Math.max(t.maxMs, dt)
      t.moves++
      if (!isLegal(s, a)) throw new Error(`seed ${seed}: недопустимый ход ${JSON.stringify(a)}`)
      if (a.t === 'grow' && s.links.some(([x, y]) => (x === a.from && y === a.to) || (y === a.from && x === a.to))) t.linkGrow++
      const r = play(s, a)
      s = r.state
      if (s.ply === fieldOf(s).rounds && mid === null) mid = winner(s)
      for (const e of r.events) {
        if (e.t === 'cut') t.cuts++
        if (e.t === 'raise') { t.caps++; t[e.cap.kind]++ }
        if (e.t === 'capDie') t.capDead++
        if (e.t === 'slip') t.slips++
        if (e.t === 'die' && r.events.some((x) => x.t === 'phase' && x.phase === 'dawn')) t.splitLoss += e.cells.length
      }
    }
    const w = winner(s)
    t.games++
    if (w === 0) t.first++
    else if (w === 1) t.second++
    else t.draw++
    if (mid !== null && w !== null && mid !== w) t.comeback++
    if (points(s, 0) + points(s, 1) === 0) t.zero++
    t.points += points(s, 0) + points(s, 1)
    t.income += income(s, 0) + income(s, 1)
    t.net += netSize(s, 0) + netSize(s, 1)
  }
  return t
}

if (isMainThread) {
  const games = Number(process.argv[2] ?? 400)
  const n = Math.max(1, Math.min(8, availableParallelism() - 2))
  // EVEN=1 — только равные соперники
  for (const levels of ([['awake', 'awake'], ['awake', 'sleepy'], ['sleepy', 'awake']] as [Level, Level][]).slice(0, process.env.EVEN ? 1 : 3)) {
    const parts = await Promise.all(
      Array.from({ length: n }, (_, i) => new Promise<Totals>((ok, bad) => {
        const w = new Worker(new URL(import.meta.url), { workerData: { from: 1 + Math.floor((games * i) / n), to: 1 + Math.floor((games * (i + 1)) / n), levels } })
        w.once('message', ok)
        w.once('error', bad)
      })),
    )
    const sum: Totals = {}
    for (const p of parts) for (const k in p) sum[k] = k === 'maxMs' ? Math.max(sum[k] ?? 0, p[k]) : (sum[k] ?? 0) + p[k]
    const per = (k: string) => (sum[k] / sum.games).toFixed(2)
    console.log(`\n${levels.join(' против ')}, партий ${sum.games}`)
    console.log(`  побед: первый ${sum.first}, второй ${sum.second}, ничьих ${sum.draw}, партий без грибов ${sum.zero}, перелом после середины ${sum.comeback}`)
    console.log(`  за партию: очков ${per('points')}, грибов ${per('caps')} (прост ${per('plain')}, зерк ${per('mirror')}, спир ${per('spiral')}, погибло ${per('capDead')}), перерезано ${per('cuts')}`)
    console.log(`  сбито зеркалом ${per('slips')}, ростков через спираль ${per('linkGrow')}, погасло при разрыве ${per('splitLoss')}, клеток в конце ${per('net')}, доход ${per('income')}`)
    console.log(`  думает ${(sum.ms / sum.moves).toFixed(1)} мс, максимум ${sum.maxMs.toFixed(0)} мс`)
  }
} else {
  const { from, to, levels } = workerData
  parentPort!.postMessage(run(from, to, levels))
}
