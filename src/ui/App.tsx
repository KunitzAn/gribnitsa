import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useState } from 'react'
import { useGame } from '../game/store.ts'
import { Friend, TROUBLE, invitedTo } from './Friend.tsx'
import { Hud } from './Hud.tsx'
import { Rules, Settings } from './Panels.tsx'
import { Stage } from './Stage.tsx'

export function App() {
  const screen = useGame((g) => g.screen)
  const saved = useGame((g) => g.saved)
  const start = useGame((g) => g.start)
  const resume = useGame((g) => g.resume)
  const learn = useGame((g) => g.learn)
  const [open, setOpen] = useState<'settings' | 'rules' | 'friend' | null>(() => (invitedTo() ? 'friend' : null))
  const [invite, setInvite] = useState(invitedTo)
  const trouble = useGame((g) => g.trouble)
  const online = useGame((g) => g.online !== null)
  const close = useCallback(() => {
    setOpen(null)
    setInvite(null)
  }, [])

  // Код из ссылки уже прочитан: в адресе он больше не нужен
  useEffect(() => history.replaceState(null, '', '/'), [])
  // Друг вошёл, партия началась
  useEffect(() => {
    if (screen === 'game' && online) close()
  }, [screen, online, close])

  return (
    <main>
      <Stage />
      {screen === 'game' ? (
        <Hud onSettings={() => setOpen('settings')} />
      ) : (
        <motion.nav className="menu" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <h1 className="sr-only">Грибница 4:19</h1>
          {saved && <button className="main-btn" onClick={resume}>Продолжить</button>}
          <button className={saved ? 'ghost-btn' : 'main-btn'} onClick={start}>{saved ? 'Новая партия' : 'Играть'}</button>
          <button className="ghost-btn" onClick={() => setOpen('friend')}>С другом</button>
          {trouble && <p className="trouble" role="status">{TROUBLE[trouble]}</p>}
          <div className="row">
            <button className="ghost-btn" onClick={() => setOpen('rules')}>Правила</button>
            <button className="ghost-btn" onClick={() => setOpen('settings')}>Настройки</button>
          </div>
          <button className="help-btn" onClick={learn} aria-label="Научиться играть">?</button>
        </motion.nav>
      )}
      <AnimatePresence mode="wait">
        {open === 'settings' && <Settings key="s" onClose={close} onRules={() => setOpen('rules')} />}
        {open === 'friend' && screen === 'menu' && <Friend key="f" invite={invite} onClose={close} />}
        {open === 'rules' && <Rules key="r" onClose={close} />}
      </AnimatePresence>
    </main>
  )
}
