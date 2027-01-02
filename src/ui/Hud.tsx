import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { KINDS, RULES, canAffordCap, capCells, fieldOf, phaseOf, points, roundOf, winner, type Kind } from '../core/rules.ts'
import { lessonsFor } from '../game/lessons.ts'
import { ME, useGame } from '../game/store.ts'
import { Drop, Stamp } from './art.tsx'
import { MiniMap } from './MiniMap.tsx'
import { PHASE_LINE, PHASE_NAME, THEIR_TURN, YOUR_TURN, clock } from './text.ts'

export function Hud({ onSettings }: { onSettings: () => void }) {
  const { state: s, mode, setMode, say, note, banner, result, lesson, learn, online } = useGame()
  const they = online ? 'Друг' : 'Соперник'
  // В обучении живёт только тот листок, о котором говорит текст
  const goal = lesson === null ? null : lessonsFor(s)[lesson].goal
  const taught = (kind: Kind) => !goal || goal.t === kind
  const phase = phaseOf(s)
  const mine = s.turn === ME && !s.over
  const sheet = fieldOf(s).sheet[s.variant]
  const kinds = KINDS.filter((k) => sheet[k] > 0)

  const ready = (k: Kind) => mine && taught(k) && canAffordCap(s, k, ME) && capCells(s, ME).length > 0
  const picked = (k: Kind) => (mode.t === 'cap' && mode.kind === k) || (mode.t === 'center' && k === 'spiral')
  /** Чего не хватает, чтобы поднять гриб: видно сразу, без нажатия. */
  const status = (k: Kind) => {
    if (!s.sheet[ME][k]) return 'Закончились'
    if (s.sap[ME] < RULES.capCost) return `Сок: ${s.sap[ME]} из ${RULES.capCost}`
    if (!capCells(s, ME).length) return 'Дорасти до верха'
    return picked(k) ? 'Выбери место' : ready(k) ? 'Нажми сюда' : 'Готов расти'
  }

  const pick = (kind: Kind) => {
    if (!mine || !taught(kind)) return
    if (mode.t === 'cap' && mode.kind === kind) return setMode({ t: 'grow' })
    if (s.sap[ME] < RULES.capCost) return say(`На гриб нужно ${RULES.capCost} сока`)
    if (!capCells(s, ME).length) return say('Дотянись до верхнего ряда, там растут грибы')
    if (canAffordCap(s, kind, ME)) setMode({ t: 'cap', kind })
  }

  let hint = s.over ? 'Светает' : mine ? YOUR_TURN[phase] : THEIR_TURN[phase].replace('{кто}', they)
  if (mine && s.mirror[ME] > 0) hint = 'Ты в зеркале'
  if (online && !s.over) {
    if (!online.live) hint = 'Нет связи, подключаюсь'
    else if (!online.friend && !mine) hint = 'Друг вышел, партия подождёт'
  }
  if (mode.t === 'grow' && phase !== 'one' && kinds.some(ready)) hint = 'Можно поднять гриб'
  if (mode.t === 'cap') hint = 'Где поднять гриб?'
  if (mode.t === 'center') hint = 'Где закрутить землю?'
  if (mine && phase === 'one' && mode.t === 'grow' && s.actions === 1) hint = 'И ещё одну'

  return (
    <>
      <header className="top">
        <div className="mine">
          <Score who={0} label="Ты" value={points(s, 0)} active={mine} />
          {s.size === 'large' && !result && <MiniMap />}
        </div>
        <div className="clock">
          <time>{clock(roundOf(s))}</time>
          <span>{PHASE_NAME[phase]}</span>
        </div>
        <Score who={1} label={lesson === null ? they : 'Соперник'} value={points(s, 1)} active={!mine && !s.over} sap={s.sap[1]} />
      </header>

      <Banner key={banner?.id} show={!!banner && !result} title={banner ? PHASE_NAME[banner.phase] : ''} line={banner ? PHASE_LINE[banner.phase] : ''} />

      <AnimatePresence>
        {!result && (
          <motion.footer className="panel" exit={{ opacity: 0, y: 40 }} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }}>
            {lesson === null && !s.over && <Ask />}
            {lesson !== null ? <Coach step={lesson} /> : (
            <div className="hint-row">
              <Hint text={hint} note={note} wavy={phase === 'bloom' || phase === 'one'} />
              {mode.t !== 'grow' ? (
                <button className="ghost-btn" onClick={() => setMode({ t: 'grow' })}>Отмена</button>
              ) : (
                <div className="corner">
                  <button className="ghost-btn" onClick={onSettings}>Меню</button>
                  <button className="help-btn" onClick={learn} aria-label="Научиться играть">?</button>
                </div>
              )}
            </div>
            )}
            {goal?.t !== 'read' && (
            <div className="tools" style={{ gridTemplateColumns: `52px repeat(${kinds.length}, minmax(0, 1fr))` }}>
              <div className="sap" role="img" aria-label={`Сок: ${s.sap[ME]} из ${RULES.maxSap}`}>
                <Drop level={s.sap[ME]} max={RULES.maxSap} />
                <b>{s.sap[ME]}</b>
              </div>
              {kinds.map((k) => (
                <CapButton
                  key={k} kind={k} left={s.sheet[ME][k]} onPick={pick} status={status(k)}
                  call={mine && goal?.t === k && mode.t === 'grow'}
                  ready={ready(k)}
                  picked={picked(k)}
                />
              ))}
            </div>
            )}
          </motion.footer>
        )}
      </AnimatePresence>
      <AnimatePresence>{result && <Result />}</AnimatePresence>
    </>
  )
}

/** Предложение начать заново. Без согласия второго партия продолжается. */
function Ask() {
  const { online, again, decline } = useGame()
  if (!online?.asked) return null
  const mine = online.asked === 'me'
  return (
    <section className="ask" aria-live="polite">
      <p>{mine ? 'Ждём, согласится ли друг начать заново' : 'Друг предлагает начать заново'}</p>
      {!mine && <button className="main-btn" onClick={again}>Давай</button>}
      <button className="ghost-btn" onClick={decline}>{mine ? 'Отменить' : 'Нет'}</button>
    </section>
  )
}

/** Обучение: короткий текст, а делать всё нужно на поле. */
function Coach({ step }: { step: number }) {
  const { nextLesson, leaveLesson, parked, mode, state } = useGame()
  const all = lessonsFor(state)
  const { title, text, goal } = all[step]
  const last = step === all.length - 1
  let line = text
  if (mode.t === 'cap') line = 'Теперь коснись светящейся клетки в верхнем ряду, гриб вырастет над ней.'
  if (mode.t === 'center') line = 'Коснись клетки со спиралью, она станет центром.'
  return (
    <section className="coach" aria-live="polite">
      <header>
        <h2>{title}</h2>
        <small>{step + 1} из {all.length}</small>
        <button onClick={() => leaveLesson(false)} aria-label="Закончить обучение">✕</button>
      </header>
      <p>{line}</p>
      {goal.t === 'read' && (
        <button className="main-btn" onClick={() => (last ? leaveLesson(true) : nextLesson())}>
          {!last ? 'Дальше' : parked ? 'Вернуться к партии' : 'Играть'}
        </button>
      )}
    </section>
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

const KIND_NAME: Record<Kind, string> = { plain: 'Поднять гриб', mirror: 'Зеркальник', spiral: 'Спиральник' }

/** Кнопка гриба. Марка с перфорацией отрывается, когда гриб подняли. */
function CapButton({ kind, left, status, ready, call, picked, onPick }: { kind: Kind; left: number; status: string; ready: boolean; call: boolean; picked: boolean; onPick: (k: Kind) => void }) {
  return (
    <button className={`cap ${ready ? 'ready' : ''} ${picked ? 'picked' : ''} ${call ? 'call' : ''}`} disabled={!left} onClick={() => onPick(kind)} aria-pressed={picked} aria-label={`${KIND_NAME[kind]}. ${status}. Осталось ${left}`}>
      <span className="stamp">
        <AnimatePresence initial={false}>
          <motion.span key={left} className="square" exit={{ y: -90, x: 26, rotate: 65, opacity: 0, scale: 1.25 }} transition={{ duration: 0.9, ease: [0.3, 0, 0.6, 1] }}>
            <Stamp kind={kind} />
          </motion.span>
        </AnimatePresence>
        <i>{left}</i>
      </span>
      <span className="cap-text">
        <b>{KIND_NAME[kind]}</b>
        <small>{status}</small>
      </span>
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
  const { state: s, start, menu, online, again, decline } = useGame()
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
      {online && <p className="small">По партиям: {online.wins[0]} : {online.wins[1]}</p>}
      {online && (
        <p className="small" role="status">
          {!online.live ? 'Нет связи, подключаюсь' : online.asked === 'friend' ? 'Друг зовёт сыграть ещё' : online.asked === 'me' ? 'Ждём, согласится ли друг' : ''}
        </p>
      )}
      <div className="row">
        {online?.asked === 'me' ? (
          <button className="ghost-btn" onClick={decline}>Передумать</button>
        ) : (
          <button className="main-btn" disabled={online?.live === false} onClick={online ? again : start}>{online?.asked === 'friend' ? 'Давай' : 'Ещё раз'}</button>
        )}
        <button className="ghost-btn" onClick={menu}>В меню</button>
      </div>
    </motion.section>
  )
}
