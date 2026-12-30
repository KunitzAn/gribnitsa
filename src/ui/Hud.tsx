import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { RULES, canAffordCap, capCells, phaseOf, points, roundOf, winner, type Kind } from '../core/rules.ts'
import { ME, useGame } from '../game/store.ts'
import { Drop, Stamp } from './art.tsx'
import { PHASE_LINE, PHASE_NAME, THEIR_TURN, YOUR_TURN, clock } from './text.ts'

export function Hud({ onSettings }: { onSettings: () => void }) {
  const { state: s, mode, setMode, say, note, banner, result } = useGame()
  const phase = phaseOf(s)
  const mine = s.turn === ME && !s.over

  const pick = (kind: Kind) => {
    if (!mine) return
    if (mode.t === 'cap' && mode.kind === kind) return setMode({ t: 'grow' })
    if (s.sap[ME] < RULES.capCost) return say(`На гриб нужно ${RULES.capCost} сока`)
    if (!capCells(s, ME).length) return say('Дотянись до верхнего ряда, там растут грибы')
    if (canAffordCap(s, kind, ME)) setMode({ t: 'cap', kind })
  }

  let hint = s.over ? 'Светает' : mine ? YOUR_TURN[phase] : THEIR_TURN[phase]
  if (mine && s.mirror[ME] > 0) hint = 'Ты в зеркале'
  if (mode.t === 'cap') hint = 'Где поднять гриб?'
  if (mode.t === 'center') hint = 'Где закрутить землю?'
  if (mine && phase === 'one' && mode.t === 'grow' && s.actions === 1) hint = 'И ещё одну'

  return (
    <>
      <header className="top">
        <Score who={0} label="Ты" value={points(s, 0)} active={mine} />
        <div className="clock">
          <time>{clock(roundOf(s))}</time>
          <span>{PHASE_NAME[phase]}</span>
        </div>
        <Score who={1} label="Соперник" value={points(s, 1)} active={!mine && !s.over} sap={s.sap[1]} />
      </header>

      <Banner key={banner?.id} show={!!banner && !result} title={banner ? PHASE_NAME[banner.phase] : ''} line={banner ? PHASE_LINE[banner.phase] : ''} />

      <AnimatePresence>
        {!result && (
          <motion.footer className="panel" exit={{ opacity: 0, y: 40 }} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }}>
            <div className="hint-row">
              <Hint text={hint} note={note} wavy={phase === 'bloom' || phase === 'one'} />
              {mode.t !== 'grow' ? (
                <button className="ghost-btn" onClick={() => setMode({ t: 'grow' })}>Отмена</button>
              ) : (
                <button className="ghost-btn" onClick={onSettings}>Меню</button>
              )}
            </div>
            <div className="tools" style={{ gridTemplateColumns: `52px ${RULES.sheet.mirror}fr ${RULES.sheet.spiral}fr` }}>
              <div className="sap" role="img" aria-label={`Сок: ${s.sap[ME]} из ${RULES.maxSap}`}>
                <Drop level={s.sap[ME]} max={RULES.maxSap} />
                <b>{s.sap[ME]}</b>
              </div>
              <Sheet kind="mirror" left={s.sheet[ME].mirror} ready={mine && canAffordCap(s, 'mirror', ME) && capCells(s, ME).length > 0} picked={mode.t === 'cap' && mode.kind === 'mirror'} onPick={pick} />
              <Sheet kind="spiral" left={s.sheet[ME].spiral} ready={mine && canAffordCap(s, 'spiral', ME) && capCells(s, ME).length > 0} picked={mode.t === 'center' || (mode.t === 'cap' && mode.kind === 'spiral')} onPick={pick} />
            </div>
          </motion.footer>
        )}
      </AnimatePresence>
      <AnimatePresence>{result && <Result />}</AnimatePresence>
    </>
  )
}

function Score({ who, label, value, active, sap }: { who: 0 | 1; label: string; value: number; active: boolean; sap?: number }) {
  return (
    <div className={`score p${who} ${active ? 'on' : ''}`}>
      <span>{label}</span>
      <div>
        <motion.b key={value} initial={{ scale: 1.7 }} animate={{ scale: 1 }}>{value}</motion.b>
        {sap !== undefined && <small aria-label={`Сок соперника: ${sap}`}>{sap}</small>}
      </div>
    </div>
  )
}

function Hint({ text, note, wavy }: { text: string; note: { text: string; id: number } | null; wavy: boolean }) {
  const [shown, setShown] = useState<typeof note>(null)
  useEffect(() => {
    if (!note) return setShown(null)
    setShown(note)
    const t = setTimeout(() => setShown(null), 2600)
    return () => clearTimeout(t)
  }, [note])
  const line = shown?.text ?? text
  return (
    <p className={`hint ${shown ? 'note' : ''}`} aria-live="polite">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={line} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }}>
          {wavy && !shown ? line.split(' ').map((w, i) => <i key={i} style={{ animationDelay: `${i * -0.45}s` }}>{w} </i>) : line}
        </motion.span>
      </AnimatePresence>
    </p>
  )
}

const KIND_NAME: Record<Kind, string> = { mirror: 'Зеркальник', spiral: 'Спиральник' }

/** Листок с перфорацией: использованный квадратик отрывается. */
function Sheet({ kind, left, ready, picked, onPick }: { kind: Kind; left: number; ready: boolean; picked: boolean; onPick: (k: Kind) => void }) {
  return (
    <button className={`sheet ${ready ? 'ready' : ''} ${picked ? 'picked' : ''}`} disabled={!left} onClick={() => onPick(kind)} aria-pressed={picked} aria-label={`${KIND_NAME[kind]}, осталось ${left}`}>
      <span className="squares">
        {Array.from({ length: RULES.sheet[kind] }, (_, i) => (
          <span className="slot" key={i}>
            <AnimatePresence initial={false}>
              {i < left && (
                <motion.span className="square" exit={{ y: -90, x: 26, rotate: 65, opacity: 0, scale: 1.25 }} transition={{ duration: 0.9, ease: [0.3, 0, 0.6, 1] }}>
                  <Stamp kind={kind} />
                </motion.span>
              )}
            </AnimatePresence>
          </span>
        ))}
      </span>
      <span className="sheet-name">{KIND_NAME[kind]}</span>
    </button>
  )
}

function Banner({ show, title, line }: { show: boolean; title: string; line: string }) {
  const [on, setOn] = useState(show)
  useEffect(() => {
    const t = setTimeout(() => setOn(false), 2300)
    return () => clearTimeout(t)
  }, [])
  return (
    <AnimatePresence>
      {on && show && (
        <motion.div className="banner" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.25 }} transition={{ duration: 0.55 }}>
          <h2>{title}</h2>
          <p>{line}</p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function Result() {
  const { state: s, start, menu } = useGame()
  const w = winner(s)
  const [a, b] = [points(s, 0), points(s, 1)]
  return (
    <motion.section className="result" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9 }}>
      <h2>{w === null ? 'Ничья' : w === ME ? 'Лес твой' : 'Лес не твой'}</h2>
      <p>
        <b className="p0">{a}</b> : <b className="p1">{b}</b>
      </p>
      {a === b && w !== null && <p className="small">Грибов поровну, решил размер сети</p>}
      <p className="small">Второго такого узора не будет</p>
      <div className="row">
        <button className="main-btn" onClick={start}>Ещё раз</button>
        <button className="ghost-btn" onClick={menu}>В меню</button>
      </div>
    </motion.section>
  )
}
