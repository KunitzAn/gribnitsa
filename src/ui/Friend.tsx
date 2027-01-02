import { useState, type FormEvent } from 'react'
import { lastRoom, type Trouble } from '../game/link.ts'
import { useGame } from '../game/store.ts'
import { isCode } from '../online/protocol.ts'
import { Modal, NextGame } from './Panels.tsx'

export const TROUBLE: Record<Trouble, string> = {
  none: 'Такой комнаты нет. Проверь код.',
  full: 'В этой комнате уже играют двое.',
  net: 'Нет связи с сервером. Попробуй ещё раз.',
  gone: 'Эта комната закрыта.',
  old: 'Вышла новая версия, сейчас обновлюсь. Если нет, закрой игру и открой снова.',
}

/** Код из ссылки вида /?room=1943 */
export function invitedTo(): string | null {
  const c = new URLSearchParams(location.search).get('room')
  return isCode(c) ? c : null
}

const installed = () => matchMedia('(display-mode: standalone)').matches
const apple = /iPhone|iPad/.test(navigator.userAgent)

export function Friend({ invite, onClose }: { invite: string | null; onClose: () => void }) {
  const { online, host, join } = useGame()
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const [back] = useState(lastRoom)

  const run = async (f: () => Promise<Trouble | null>) => {
    if (busy) return
    setBusy(true)
    setTrouble(null)
    setTrouble(await f())
    setBusy(false)
  }
  const type = (v: string) => {
    const c = v.replace(/\D/g, '').slice(0, 4)
    setCode(c)
    setTrouble(null)
    if (isCode(c)) void run(() => join(c))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (isCode(code)) void run(() => join(code))
  }

  if (online) return online.waiting ? <Waiting code={online.code} live={online.live} onClose={onClose} /> : null

  const problem = <p className="trouble" role="status">{busy ? 'Ищу комнату…' : trouble && TROUBLE[trouble]}</p>

  if (invite) {
    return (
      <Modal title="Тебя зовут играть" onClose={onClose} foot={null}>
        <p className="code">{invite}</p>
        <button className="main-btn" disabled={busy} onClick={() => run(() => join(invite))}>Войти</button>
        {problem}
        {apple && !installed() && <p className="aside">Игра стоит на экране «Домой»? Лучше открой её там, нажми «С другом» и введи этот код.</p>}
      </Modal>
    )
  }

  return (
    <Modal title="С другом" onClose={onClose} foot={null}>
      {back && <button className="main-btn" disabled={busy} onClick={() => run(() => join(back))}>Вернуться в {back}</button>}
      <NextGame />
      <button className={back ? 'ghost-btn tall' : 'main-btn'} disabled={busy} onClick={() => run(host)}>Создать игру</button>
      <form className="enter" onSubmit={submit}>
        <label htmlFor="room-code">Или введи код друга</label>
        <input id="room-code" className="code" value={code} onChange={(e) => type(e.target.value)} onBlur={() => scrollTo(0, 0)} inputMode="numeric" pattern="[0-9]*" autoComplete="off" placeholder="····" />
      </form>
      {problem}
    </Modal>
  )
}

function Waiting({ code, live, onClose }: { code: string; live: boolean; onClose: () => void }) {
  const { closeRoom, menu } = useGame()
  const [copied, setCopied] = useState(false)
  const url = `${location.origin}/?room=${code}`

  const share = async () => {
    const text = `Грибница 4:19. Сыграем? Код ${code}`
    if (navigator.share) {
      // Человек мог просто закрыть окошко «Поделиться»
      await navigator.share({ text, url }).catch(() => {})
      return
    }
    await navigator.clipboard?.writeText(`${text}\n${url}`).then(() => setCopied(true)).catch(() => {})
  }

  return (
    <Modal title="Жду друга" onClose={() => (menu(), onClose())} foot={null}>
      <p className="code" aria-label={`Код комнаты ${code}`}>{code}</p>
      <p>Продиктуй код или отправь ссылку. Партия начнётся сама, как только друг войдёт.</p>
      <button className="main-btn" onClick={share}>{copied ? 'Скопировано' : 'Отправить ссылку'}</button>
      <div className="row">
        <button className="ghost-btn" onClick={() => (closeRoom(), onClose())}>Закрыть комнату</button>
      </div>
      <p className="trouble" role="status">{live ? '' : 'Подключаюсь…'}</p>
    </Modal>
  )
}
