/**
 * Поле: шестиугольники «остриём вверх», чётные ряды по 9 клеток, нечётные по 8.
 * Такое поле симметрично относительно вертикальной оси, поэтому стороны равны.
 * Ряд 0 лежит сразу под поверхностью.
 */
export const COLS = 9
export const ROWS = 10
export const ROW_H = Math.sqrt(3) / 2

export interface CellPos {
  row: number
  col: number
  /** осевая координата */
  q: number
  /** центр в ширинах клетки */
  x: number
  y: number
}

export const CELLS: CellPos[] = []
const byAxial = new Map<string, number>()

for (let row = 0; row < ROWS; row++) {
  const n = row % 2 ? COLS - 1 : COLS
  for (let col = 0; col < n; col++) {
    const q = col - Math.floor(row / 2)
    byAxial.set(`${q},${row}`, CELLS.length)
    CELLS.push({ row, col, q, x: col + (row % 2 ? 0.5 : 0), y: row * ROW_H })
  }
}

export const N = CELLS.length

export function cellAt(q: number, row: number): number {
  return byAxial.get(`${q},${row}`) ?? -1
}

export function cellRC(row: number, col: number): number {
  return cellAt(col - Math.floor(row / 2), row)
}

const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
] as const

export const NEIGHBORS: number[][] = CELLS.map((c) =>
  DIRS.map(([dq, dr]) => cellAt(c.q + dq, c.row + dr)).filter((i) => i >= 0),
)

export function distance(a: number, b: number): number {
  const A = CELLS[a]
  const B = CELLS[b]
  const dq = A.q - B.q
  const dr = A.row - B.row
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2
}

/** Клетка, симметричная `to` относительно вертикали через `from`. */
export function mirrorAround(from: number, to: number): number {
  const A = CELLS[from]
  const B = CELLS[to]
  const dq = B.q - A.q
  const dr = B.row - A.row
  return cellAt(A.q - dq - dr, B.row)
}

/** Отражение всего поля слева направо. */
export function flip(i: number): number {
  const { row, col } = CELLS[i]
  return cellRC(row, (row % 2 ? COLS - 2 : COLS - 1) - col)
}

/** Пары клеток, которые соединяет Спиральник: противоположные на втором кольце. */
export function spiralLinks(center: number): [number, number][] {
  const c = CELLS[center]
  const out: [number, number][] = []
  for (let i = 0; i < N; i++) {
    if (distance(center, i) !== 2) continue
    const p = CELLS[i]
    const j = cellAt(2 * c.q - p.q, 2 * c.row - p.row)
    if (j > i) out.push([i, j])
  }
  return out
}
