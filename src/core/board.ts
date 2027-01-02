/** Размер поля. Выбирается до партии и не меняется, пока она идёт. */
export const SIZES = ['small', 'medium', 'large'] as const
export type Size = (typeof SIZES)[number]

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

const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
] as const

/**
 * Поле: шестиугольники «остриём вверх», в нечётных рядах на клетку меньше.
 * Такое поле симметрично относительно вертикальной оси, поэтому стороны равны.
 * Ряд 0 лежит сразу под поверхностью.
 */
function makeBoard(cols: number, rows: number) {
  const cells: CellPos[] = []
  const byAxial = new Map<string, number>()
  for (let row = 0; row < rows; row++) {
    const n = row % 2 ? cols - 1 : cols
    for (let col = 0; col < n; col++) {
      const q = col - Math.floor(row / 2)
      byAxial.set(`${q},${row}`, cells.length)
      cells.push({ row, col, q, x: col + (row % 2 ? 0.5 : 0), y: row * ROW_H })
    }
  }
  const n = cells.length
  const cellAt = (q: number, row: number): number => byAxial.get(`${q},${row}`) ?? -1
  /** Клетка по ряду и месту в нём. */
  const rc = (row: number, col: number): number => cellAt(col - Math.floor(row / 2), row)
  const neighbors: number[][] = cells.map((c) => DIRS.map(([dq, dr]) => cellAt(c.q + dq, c.row + dr)).filter((i) => i >= 0))

  const distance = (a: number, b: number): number => {
    const dq = cells[a].q - cells[b].q
    const dr = cells[a].row - cells[b].row
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2
  }

  /** Клетка, симметричная `to` относительно вертикали через `from`. */
  const mirrorAround = (from: number, to: number): number => {
    const dq = cells[to].q - cells[from].q
    const dr = cells[to].row - cells[from].row
    return cellAt(cells[from].q - dq - dr, cells[to].row)
  }

  const mirrored = cells.map(({ row, col }) => rc(row, (row % 2 ? cols - 2 : cols - 1) - col))
  /** Отражение всего поля слева направо. */
  const flip = (i: number): number => mirrored[i]

  /** Пары клеток, которые соединяет Спиральник: противоположные на втором кольце. */
  const spiralLinks = (center: number): [number, number][] => {
    const c = cells[center]
    const out: [number, number][] = []
    for (let i = 0; i < n; i++) {
      if (distance(center, i) !== 2) continue
      const j = cellAt(2 * c.q - cells[i].q, 2 * c.row - cells[i].row)
      if (j > i) out.push([i, j])
    }
    return out
  }

  return { cols, rows, n, cells, neighbors, rc, distance, mirrorAround, flip, spiralLinks }
}
export type Board = ReturnType<typeof makeBoard>

export const BOARDS: Record<Size, Board> = { small: makeBoard(9, 10), medium: makeBoard(13, 12), large: makeBoard(17, 14) }
export const boardOf = (s: { size: Size }): Board => BOARDS[s.size]
