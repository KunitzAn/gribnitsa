import { expect, it } from 'vitest'
import { BOARDS } from '../core/board.ts'
import { growTargets, isLegal, phaseOf, play, points, type Action } from '../core/rules.ts'
import { fits, lessonField, lessonsFor, prepare } from './lessons.ts'

const at = BOARDS.small.rc

it('обучение проходится целиком, и на поле происходит то, что обещает текст', () => {
  let s = lessonField('magic')
  const seen: string[][] = []
  lessonsFor(s).forEach(({ goal, title }, n) => {
    const p = prepare(s, n)
    s = p.state
    if (n === 2) expect(points(s, 1)).toBe(3)
    if (n === 5) expect(p.events).toContainEqual({ t: 'slip', player: 1, wanted: at(6, 4), got: at(6, 5) })
    if (n === 7) expect(phaseOf(s)).toBe('one')
    if (n === 8) expect(phaseOf(s)).toBe('dawn')
    if (goal.t === 'read') return
    const a: Action =
      goal.t === 'grow'
        ? { t: 'grow', from: growTargets(s).get(goal.cell) ?? -1, to: goal.cell }
        : { t: 'raise', kind: goal.t, cell: goal.cell, center: goal.t === 'spiral' ? goal.center : undefined }
    expect(isLegal(s, a), title).toBe(true)
    expect(fits(goal, a), title).toBe(true)
    const r = play(s, a)
    s = r.state
    seen[n] = r.events.map((e) => e.t)
  })
  expect(seen[2]).toEqual(expect.arrayContaining(['cut', 'die', 'capDie']))
  expect(seen[3]).toContain('grow')
  // Прыжок сквозь спираль ведёт от своей клетки к чужому дереву
  expect(s.from[at(4, 6)]).toBe(at(4, 2))
  expect([points(s, 0), points(s, 1)]).toEqual([6, 0])
})

it('простое обучение короче и без сил', () => {
  let s = lessonField('simple')
  const steps = lessonsFor(s)
  expect(steps.map((l) => l.title)).toEqual(['Прорасти', 'Найди корень', 'Перережь', 'Съешь остатки', 'Подними гриб', 'Одно целое', 'Дождись рассвета'])
  expect(steps.map((l) => l.text).join()).not.toMatch(/Зеркальник|Спиральник/)
  steps.forEach(({ goal, title }, n) => {
    s = prepare(s, n).state
    if (goal.t === 'read') return
    const a: Action = goal.t === 'grow' ? { t: 'grow', from: growTargets(s).get(goal.cell) ?? -1, to: goal.cell } : { t: 'raise', kind: goal.t, cell: goal.cell }
    expect(isLegal(s, a) && fits(goal, a), title).toBe(true)
    s = play(s, a).state
  })
  expect([points(s, 0), points(s, 1)]).toEqual([3, 0])
})
