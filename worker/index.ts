import { DurableObject } from 'cloudflare:workers'
import { SIZES, type Size } from '../src/core/board.ts'
import type { Variant } from '../src/core/rules.ts'
import { PROTOCOL, isCode, type Seat, type ToClient, type ToServer } from '../src/online/protocol.ts'
import { handle, join, lifetime, openRoom, seatOf, snapshot, upgrade, type Room as Data } from '../src/online/room.ts'

interface Env {
  ROOMS: DurableObjectNamespace<Room>
}

const random = () => crypto.getRandomValues(new Uint32Array(1))[0]
const seed = () => random() >>> 1
/** Комната по умолчанию, дальше случайные коды */
const FIRST = '1943'

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const [, api, rooms, code, tail] = url.pathname.split('/')
    if (api !== 'api' || rooms !== 'rooms') return new Response('Не найдено', { status: 404 })
    // Чужие сайты не должны открывать комнаты от имени игрока
    if (req.headers.get('sec-fetch-site') === 'cross-site') return new Response('Нельзя', { status: 403 })

    if (!code && req.method === 'POST') {
      const body = await req.json<{ variant?: unknown; size?: unknown } | null>().catch(() => null)
      const variant = body?.variant === 'magic' ? 'magic' : 'simple'
      const size = SIZES.find((x) => x === body?.size) ?? 'small'
      for (let i = 0; i < 20; i++) {
        const c = i ? String(random() % 10000).padStart(4, '0') : FIRST
        const token = await env.ROOMS.getByName(c).open(c, variant, size)
        if (token) return Response.json({ code: c, token })
      }
      return new Response('Все комнаты заняты', { status: 503 })
    }
    if (!isCode(code)) return new Response('Не найдено', { status: 404 })
    const room = env.ROOMS.getByName(code)
    if (tail === 'join' && req.method === 'POST') {
      const body = await req.json<{ token?: unknown }>().catch(() => null)
      const r = await room.enter(typeof body?.token === 'string' ? body.token : null)
      if (typeof r === 'string') return Response.json({ error: r }, { status: r === 'full' ? 409 : 404 })
      return Response.json(r)
    }
    if (tail === 'ws' && req.headers.get('upgrade') === 'websocket') return room.fetch(req)
    return new Response('Не найдено', { status: 404 })
  },
} satisfies ExportedHandler<Env>

/** Одна комната на один код. Между ходами засыпает, соединения при этом не рвутся. */
export class Room extends DurableObject<Env> {
  private room: Data | null = null

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    void ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<Data>('room')
      this.room = saved ? upgrade(saved, seed()) : null
    })
  }

  private async save() {
    if (!this.room) return
    await this.ctx.storage.put('room', this.room)
    await this.ctx.storage.setAlarm(Date.now() + lifetime(this.room))
  }

  /** Занять код. null — в нём уже кто-то есть. */
  async open(code: string, variant: Variant, size: Size): Promise<string | null> {
    if (this.room) return null
    const token = crypto.randomUUID()
    this.room = openRoom(code, token, variant, size)
    await this.save()
    return token
  }

  async enter(token: string | null) {
    if (!this.room) return 'none' as const
    const r = join(this.room, token, crypto.randomUUID(), seed())
    if (typeof r === 'string') return r
    if (r.joined) {
      await this.save()
      this.tell()
    }
    return { token: r.token }
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  private seat = (ws: WebSocket) => (ws.deserializeAttachment() as { seat: Seat } | null)?.seat ?? null
  private send = (ws: WebSocket, m: ToClient) => {
    try {
      ws.send(JSON.stringify(m))
    } catch {
      // Соединение уже закрывается
    }
  }

  private online(except?: WebSocket): [boolean, boolean] {
    const on: [boolean, boolean] = [false, false]
    for (const ws of this.ctx.getWebSockets()) {
      const s = this.seat(ws)
      if (s !== null && ws !== except && ws.readyState === WebSocket.OPEN) on[s] = true
    }
    return on
  }

  /** Разослать комнату всем, кто представился. */
  private tell(gone?: WebSocket) {
    if (!this.room) return
    const on = this.online(gone)
    for (const ws of this.ctx.getWebSockets()) {
      const s = this.seat(ws)
      if (s !== null && ws !== gone) this.send(ws, snapshot(this.room, s, on))
    }
  }

  private async wipe() {
    for (const ws of this.ctx.getWebSockets()) {
      this.send(ws, { t: 'gone' })
      ws.close(1000)
    }
    this.room = null
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 1000) return ws.close(1009)
    let m: ToServer
    try {
      m = JSON.parse(raw) as ToServer
    } catch {
      return
    }
    if (typeof m !== 'object' || !m) return
    if (!this.room) return this.send(ws, { t: 'gone' })

    if (m.t === 'hello') {
      if (m.v !== PROTOCOL) return this.send(ws, { t: 'old' })
      const s = seatOf(this.room, m.token)
      if (s === null) return this.send(ws, { t: 'gone' })
      ws.serializeAttachment({ seat: s })
      return this.tell()
    }
    const s = this.seat(ws)
    if (s === null) return
    // Закрыть можно только комнату, где ещё никого не дождались
    if (m.t === 'close') return this.room.tokens[1] ? undefined : this.wipe()
    const r = handle(this.room, s, m, seed)
    if (r === 'ok') {
      await this.save()
      this.tell()
    } else this.send(ws, snapshot(this.room, s, this.online(), r === 'reject'))
  }

  webSocketClose(ws: WebSocket) {
    this.tell(ws)
  }
  webSocketError(ws: WebSocket) {
    this.tell(ws)
  }

  alarm() {
    return this.wipe()
  }
}
