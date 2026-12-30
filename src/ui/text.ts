import type { Phase } from '../core/rules.ts'

export const PHASE_NAME: Record<Phase, string> = {
  dew: 'Роса',
  whisper: 'Шёпот',
  bloom: 'Цветение',
  one: 'Одно целое',
  dawn: 'Рассвет',
}

export const PHASE_LINE: Record<Phase, string> = {
  dew: 'Тянись к корням',
  whisper: 'Земля дышит',
  bloom: 'Ты слышишь цвета?',
  one: 'Расти от любой нити. Две за ход',
  dawn: 'Сеть снова разорвана',
}

/** Подсказка плывёт вместе с игроком. */
export const YOUR_TURN: Record<Phase, string> = {
  dew: 'Твой ход',
  whisper: 'Твой ход, слышишь?',
  bloom: 'Ход твой. Или ты его?',
  one: 'Наш ход',
  dawn: 'Твой ход',
}

export const THEIR_TURN: Record<Phase, string> = {
  dew: 'Соперник растёт',
  whisper: 'Кто-то растёт',
  bloom: 'Оно растёт',
  one: 'Мы растём',
  dawn: 'Соперник растёт',
}

/** Партия начинается в 4:19, раунд длится пять минут леса. */
export function clock(round: number): string {
  const m = 4 * 60 + 19 + round * 5
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}
