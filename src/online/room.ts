import type { Size } from '../core/board.ts'
import { isLegal, newGame, play, winner, type Action, type GameEvent, type State, type Variant } from '../core/rules.ts'
import { PROTOCOL, playerOf, type JoinError, type Seat, type Snapshot, type ToServer } from './protocol.ts'

/** Комната как данные. Здесь нет сети и хранилища, они в worker/index.ts. */
export interface Room {
  v: number
  code: string
  /** выбирает тот, кто создал комнату */
  variant: Variant
  size: Size
  tokens: [string, string | null]
  round: number
  rev: number
  game: State | null
  last: GameEvent[]
  wins: [number, number]
  asked: Seat | null
}

const HOUR = 3600_000
/** Сколько живёт комната без ходов: пустая сутки, с партией неделю. */
export const lifetime = (r: Room) => (r.tokens[1] ? 7 * 24 : 24) * HOUR

export const openRoom = (code: string, token: string, variant: Variant, size: Size): Room => ({
  v: PROTOCOL, code, variant, size, tokens: [token, null], round: 0, rev: 0, game: null, last: [], wins: [0, 0], asked: null,
})

export function seatOf(r: Room, token: unknown): Seat | null {
  if (typeof token !== 'string' || !token) return null
  return token === r.tokens[0] ? 0 : token === r.tokens[1] ? 1 : null
}

/** Вернуться на своё место или занять свободное. Со вторым игроком начинается партия. */
export function join(r: Room, token: unknown, fresh: string, seed: number): { token: string; joined: boolean } | JoinError {
  if (seatOf(r, token) !== null) return { token: token as string, joined: false }
  if (r.tokens[1]) return 'full'
  r.tokens[1] = fresh
  r.game = newGame(seed, r.variant, r.size)
  return { token: fresh, joined: true }
}

function deal(r: Room, seed: number) {
  r.round++
  r.rev = 0
  r.game = newGame(seed, r.variant, r.size)
  r.last = []
  r.asked = null
}

/** Комната пережила обновление правил: счёт остаётся, партия начинается заново. */
export function upgrade(r: Room, seed: number): Room {
  if (r.v === PROTOCOL) return r
  // До выбора поля все играли на маленьком
  if (r.v === 1) {
    r.size = 'small'
    if (r.game) r.game.size = 'small'
  }
  // С тех пор добавлялись только размеры поля, правила те же: партия продолжается
  if (r.v === 1 || r.v === 2) {
    r.v = PROTOCOL
    return r
  }
  r.v = PROTOCOL
  if (r.game) deal(r, seed)
  return r
}

const int = (x: unknown): x is number => Number.isInteger(x)

/** Из сети может прийти что угодно: собираем ход заново только из проверенных полей. */
export function cleanAction(x: unknown): Action | null {
  if (typeof x !== 'object' || !x) return null
  const a = x as Record<string, unknown>
  if (a.t === 'pass') return { t: 'pass' }
  if (a.t === 'grow' && int(a.from) && int(a.to)) return { t: 'grow', from: a.from, to: a.to }
  if (a.t === 'raise' && int(a.cell)) {
    if (a.kind === 'plain' || a.kind === 'mirror') return { t: 'raise', kind: a.kind, cell: a.cell }
    if (a.kind === 'spiral' && int(a.center)) return { t: 'raise', kind: 'spiral', cell: a.cell, center: a.center }
  }
  return null
}

/**
 * Обрабатывает сообщение игрока и меняет комнату.
 * ok — изменилось, разослать обоим; same — ничего не произошло; reject — ход не принят.
 */
export function handle(r: Room, seat: Seat, m: ToServer, seed: () => number): 'ok' | 'same' | 'reject' {
  if (!r.game || m.t === 'hello' || m.t === 'close' || m.round !== r.round) return 'same'
  if (m.t === 'act') {
    // Повтор хода, который уже дошёл: связь рвалась после отправки
    if (int(m.rev) && m.rev < r.rev) return 'same'
    const a = cleanAction(m.action)
    if (!a || m.rev !== r.rev || r.game.turn !== playerOf(seat, r.round) || !isLegal(r.game, a)) return 'reject'
    const { state, events } = play(r.game, a)
    r.game = state
    r.last = events
    r.rev++
    if (state.over) {
      const w = winner(state)
      if (w !== null) r.wins[playerOf(0, r.round) === w ? 0 : 1]++
    }
    return 'ok'
  }
  if (m.t === 'again') {
    if (r.asked === seat) return 'same'
    if (r.asked === null) r.asked = seat
    else deal(r, seed())
    return 'ok'
  }
  if (m.t === 'decline' && r.asked !== null) {
    r.asked = null
    return 'ok'
  }
  return 'same'
}

export const snapshot = (r: Room, seat: Seat, online: [boolean, boolean], reject = false): Snapshot => ({
  t: 'room', code: r.code, seat, round: r.round, rev: r.rev, game: r.game, last: r.last, wins: r.wins, asked: r.asked, online,
  ...(reject ? { reject } : {}),
})
