import type { Action, GameEvent, Player, State } from '../core/rules.ts'

/** Меняется вместе с правилами: старая вкладка не должна играть по другим правилам с новым сервером. */
export const PROTOCOL = 1

/** Место в комнате: 0 — кто создал, 1 — кто пришёл. Не меняется от партии к партии. */
export type Seat = 0 | 1

/** Первый ход в каждой новой партии переходит к другому. */
export const playerOf = (seat: Seat, round: number): Player => (round % 2 ? 1 - seat : seat) as Player

export type ToServer =
  | { t: 'hello'; v: number; token: string }
  | { t: 'act'; round: number; rev: number; action: Action }
  /** позвать сыграть заново или согласиться, если друг уже позвал */
  | { t: 'again'; round: number }
  /** отказаться или забрать своё приглашение */
  | { t: 'decline'; round: number }
  | { t: 'close' }

/** Сервер на любое изменение шлёт комнату целиком: она маленькая, а рассинхрон невозможен. */
export interface Snapshot {
  t: 'room'
  code: string
  seat: Seat
  round: number
  /** сколько ходов сделано в этой партии */
  rev: number
  game: State | null
  /** события последнего хода, чтобы проиграть анимацию */
  last: GameEvent[]
  wins: [number, number]
  asked: Seat | null
  online: [boolean, boolean]
  /** ход отклонён: показать то, что на сервере */
  reject?: boolean
}

export type ToClient = Snapshot | { t: 'gone' } | { t: 'old' }

export type JoinError = 'none' | 'full'
export const isCode = (x: unknown): x is string => typeof x === 'string' && /^\d{4}$/.test(x)
