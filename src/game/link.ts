import type { Size } from '../core/board.ts'
import type { Action, Variant } from '../core/rules.ts'
import { PROTOCOL, type Snapshot, type ToClient, type ToServer } from '../online/protocol.ts'

/** none — комнаты нет, full — уже двое, net — нет связи, gone — комнату закрыли, old — игра устарела */
export type Trouble = 'none' | 'full' | 'net' | 'gone' | 'old'

/* ---------- ключи от комнат ---------- */

const KEYS = 'gribnitsa:rooms'
/** Последние комнаты: по ключу сервер узнаёт, что это мы, и возвращает на своё место. */
type Keys = { code: string; token: string }[]

function keys(): Keys {
  try {
    const k = JSON.parse(localStorage.getItem(KEYS) ?? '[]') as Keys
    return Array.isArray(k) ? k : []
  } catch {
    return []
  }
}
function keep(k: Keys) {
  try {
    localStorage.setItem(KEYS, JSON.stringify(k.slice(0, 8)))
  } catch {
    // Без хранилища играть можно, но вернуться после перезагрузки не выйдет
  }
}
const remember = (code: string, token: string) => keep([{ code, token }, ...keys().filter((k) => k.code !== code)])
export const forget = (code: string) => keep(keys().filter((k) => k.code !== code))
export const lastRoom = () => keys()[0]?.code ?? null

/* ---------- вход ---------- */

async function post<T>(path: string, body: unknown): Promise<T | Trouble> {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) })
    if (r.status === 404) return 'none'
    if (r.status === 409) return 'full'
    return r.ok ? ((await r.json()) as T) : 'net'
  } catch {
    return 'net'
  }
}

export async function createRoom(variant: Variant, size: Size) {
  const r = await post<{ code: string; token: string }>('/api/rooms', { variant, size })
  if (typeof r !== 'string') remember(r.code, r.token)
  return r
}

export async function joinRoom(code: string) {
  const token = keys().find((k) => k.code === code)?.token ?? null
  const r = await post<{ token: string }>(`/api/rooms/${code}/join`, { token })
  if (typeof r !== 'string') remember(code, r.token)
  // Комнаты больше нет или в ней другие люди: старый ключ не нужен
  else if (r === 'none' || r === 'full') forget(code)
  return r
}

/* ---------- связь ---------- */

interface Handlers {
  room: (r: Snapshot) => void
  live: (on: boolean) => void
  gone: (why: 'gone' | 'old') => void
}

/** Соединение с комнатой. Само восстанавливается и досылает ход, который не успел уйти. */
export class Link {
  private ws: WebSocket | null = null
  private closed = false
  private tries = 0
  private retry = 0
  private beat = 0
  private heard = 0
  private pending: { round: number; rev: number; action: Action }[] = []
  private code: string
  private token: string
  private on: Handlers

  constructor(code: string, token: string, on: Handlers) {
    this.code = code
    this.token = token
    this.on = on
    document.addEventListener('visibilitychange', this.wake)
    window.addEventListener('online', this.wake)
    this.beat = window.setInterval(this.pulse, 20_000)
    this.open()
  }

  private open() {
    clearTimeout(this.retry)
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/rooms/${this.code}/ws`)
    this.ws = ws
    this.heard = Date.now()
    let first = true
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, token: this.token } satisfies ToServer))
    ws.onmessage = (e: MessageEvent<string>) => {
      if (ws !== this.ws) return
      this.heard = Date.now()
      if (e.data === 'pong') return
      const m = JSON.parse(e.data) as ToClient
      if (m.t !== 'room') return this.on.gone(m.t)
      this.tries = 0
      this.pending = m.reject ? [] : this.pending.filter((p) => p.round === m.round && p.rev >= m.rev)
      this.on.room(m)
      if (first) for (const p of this.pending) this.send({ t: 'act', ...p })
      first = false
    }
    ws.onclose = () => {
      if (ws !== this.ws || this.closed) return
      this.on.live(false)
      this.retry = window.setTimeout(() => this.open(), Math.min(8000, 400 * 2 ** this.tries++))
    }
  }

  /** Айфон усыпляет вкладку, и соединение умирает молча: проверяем, отвечает ли сервер. */
  private pulse = () => {
    if (document.hidden || this.ws?.readyState !== WebSocket.OPEN) return
    this.ws.send('ping')
    this.expect(6000)
  }

  /** Сервер должен отозваться за это время, иначе соединение мёртвое. */
  private expect(ms: number) {
    const ws = this.ws
    const asked = Date.now()
    setTimeout(() => ws === this.ws && !this.closed && !document.hidden && this.heard < asked && this.again(), ms)
  }

  private wake = () => {
    if (document.hidden || this.closed) return
    if (this.ws?.readyState !== WebSocket.OPEN) return this.again()
    this.ws.send('ping')
    this.expect(2500)
  }

  /** Бросить старое соединение и открыть новое. */
  private again() {
    const old = this.ws
    this.ws = null
    old?.close()
    this.tries = 0
    this.on.live(false)
    this.open()
  }

  send(m: ToServer) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m))
  }

  act(round: number, rev: number, action: Action) {
    this.pending.push({ round, rev, action })
    this.send({ t: 'act', round, rev, action })
    this.expect(6000)
  }

  close() {
    this.closed = true
    clearTimeout(this.retry)
    clearInterval(this.beat)
    document.removeEventListener('visibilitychange', this.wake)
    window.removeEventListener('online', this.wake)
    this.ws?.close()
  }
}
