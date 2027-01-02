import { motion, useDragControls } from 'motion/react'
import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { RULES } from '../core/rules.ts'
import { useGame } from '../game/store.ts'
import { Stamp } from './art.tsx'

export function Modal({ title, onClose, children, foot = 'Готово' }: { title: string; onClose: () => void; children: ReactNode; foot?: string | null }) {
  const box = useRef<HTMLElement>(null)
  const drag = useDragControls()
  const moved = useRef(false)
  // Фокус на само окно: на кнопке внизу длинный текст открылся бы с конца
  useEffect(() => box.current?.focus({ preventScroll: true }), [])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [onClose])
  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => el.classList.toggle('long', el.scrollHeight > el.clientHeight + 1))
    ro.observe(el)
    for (const c of el.children) ro.observe(c)
    return () => ro.disconnect()
  }, [])
  // Окно тянется вниз за любое место. Длинное — только за заголовок: остальное в нём листается
  const grab = (e: PointerEvent) => {
    moved.current = false
    const el = box.current!
    const at = e.target as HTMLElement
    if (e.pointerType === 'mouse' || at.closest('input')) return
    if (!el.classList.contains('long') || at.closest('header')) drag.start(e)
  }
  return (
    <motion.div className="veil" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.section
        ref={box} tabIndex={-1} className="modal" role="dialog" aria-modal="true" aria-label={title}
        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 380, damping: 38 }}
        drag="y" dragListener={false} dragControls={drag} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 1 }} dragMomentum={false}
        onPointerDown={grab} onDragStart={() => (moved.current = true)}
        onDragEnd={(_, i) => (i.offset.y > 110 || i.velocity.y > 500) && onClose()}
        // Потянули за кнопку — это не нажатие
        onClickCapture={(e) => moved.current && (e.preventDefault(), e.stopPropagation())}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>{title}</h2>
          {!foot && <button onClick={onClose} aria-label="Закрыть">✕</button>}
        </header>
        {children}
        {foot && <button className="main-btn" onClick={onClose}>{foot}</button>}
      </motion.section>
    </motion.div>
  )
}

export function Settings({ onClose, onRules }: { onClose: () => void; onRules: () => void }) {
  const { settings: o, set, screen, start, menu, online, again } = useGame()
  return (
    <Modal title="Настройки" onClose={onClose}>
      <label className="field">
        <span>Сила эффектов</span>
        <input type="range" min={0} max={1} step={0.05} value={o.fx} onChange={(e) => set({ fx: Number(e.target.value) })} />
      </label>
      <Choice label="Звук" value={o.sound} options={[[true, 'Есть'], [false, 'Нет']]} onPick={(sound) => set({ sound })} />
      <Choice label="Вид" value={o.top} options={[[false, 'В разрезе'], [true, 'Сверху']]} onPick={(top) => set({ top })} />
      {!online && <Choice label="Соперник" value={o.level} options={[['sleepy', 'Сонный'], ['awake', 'Бодрый']]} onPick={(level) => set({ level })} />}
      {!online && <NextGame />}
      {!online && screen === 'game' && <p className="aside">Грибы и поле поменяются в новой партии.</p>}
      <div className="row">
        <button className="ghost-btn" onClick={onRules}>Правила</button>
        {screen === 'game' && (
          <>
            <button className="ghost-btn" onClick={() => (online ? again() : start(), onClose())}>{online ? 'Начать заново' : 'Новая партия'}</button>
            <button className="ghost-btn" onClick={() => (menu(), onClose())}>На главный</button>
          </>
        )}
      </div>
    </Modal>
  )
}

/** Какой будет новая партия: и в настройках, и перед игрой с другом. */
export function NextGame() {
  const { settings: o, set } = useGame()
  return (
    <>
      <Choice label="Грибы" value={o.variant} options={[['simple', 'Простые'], ['magic', 'С силами']]} onPick={(variant) => set({ variant })} />
      <Choice label="Поле" value={o.size} options={[['small', 'Малое'], ['medium', 'Среднее'], ['large', 'Большое']]} onPick={(size) => set({ size })} />
    </>
  )
}

function Choice<T extends string | boolean>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="choice">
        {options.map(([v, name]) => (
          <button key={name} aria-pressed={v === value} onClick={() => onPick(v)}>{name}</button>
        ))}
      </div>
    </div>
  )
}

export function Rules({ onClose }: { onClose: () => void }) {
  const { screen, state, settings } = useGame()
  const magic = (screen === 'game' ? state : settings).variant === 'magic'
  const { size } = screen === 'game' ? state : settings
  const wide = size !== 'small'
  return (
    <Modal title="Как расти" onClose={onClose}>
      <div className="rules">
        <p>Ты розовая грибница. К рассвету нужно поднять больше грибов, чем соперник. За ход одно действие.</p>
        {wide && <p>Поле шире экрана: двигай его пальцем, щипком меняй масштаб.{size === 'large' && ' Мини-карта вверху показывает всё поле, нажми на неё, чтобы перейти в другое место.'}</p>}
        <h3>Прорасти</h3>
        <p>Коснись светящейся клетки рядом со своей сетью. Корни деревьев каждый ход дают сок. Дерево поит того, у кого больше его корней, а при равенстве обоих.</p>
        <h3>Перережь</h3>
        <p>За {RULES.cutCost} сока можно прорасти сквозь чужую нить. Всё, что потеряло связь с сердцем, гаснет. Погасшую клетку можно съесть: +{RULES.eatSap} сок. Сделай петлю, и одним разрезом тебя не разорвать.</p>
        <h3>Подними гриб</h3>
        <p>Дотянись до верхнего ряда, накопи {RULES.capCost} сока и нажми {magic ? 'кнопку с силой гриба' : 'кнопку «Поднять гриб»'} внизу. Гриб даёт {RULES.capPoints} очка, но если его отрежут от сердца, он погибнет вместе с ними.</p>
        {magic ? (
        <div className="kinds">
          <Stamp kind="mirror" />
          <p><b>Зеркальник.</b> Два следующих хода соперника отражаются: идёт влево, растёт вправо.</p>
          <Stamp kind="spiral" />
          <p><b>Спиральник.</b> Закручивает землю. Клетки с колечками одного цвета становятся соседними для обоих.</p>
        </div>
        ) : (
          <p>У грибов бывают и силы: отразить ходы соперника или закрутить землю. Их можно включить в настройках.</p>
        )}
        <h3>Одно целое</h3>
        <p>Ближе к утру сети срастаются на два раунда. Расти можно от любой нити, по две за ход, а резать нельзя. Потом каждому остаётся то, что он вырастил сам и что связано с его сердцем.</p>
      </div>
    </Modal>
  )
}
