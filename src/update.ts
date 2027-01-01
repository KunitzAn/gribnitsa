import { useGame } from './game/store.ts'

/**
 * Новая версия скачивается сама (vite-plugin-pwa), здесь выбираем момент, чтобы на неё перейти:
 * только в меню, когда ничего не открыто. Партию не прерываем.
 */
export function watchUpdates() {
  const sw = navigator.serviceWorker
  if (!sw) return
  const idle = () => useGame.getState().screen === 'menu' && !useGame.getState().online && !document.querySelector('.veil')

  // При самом первом открытии версия тоже «сменилась», но обновлять нечего
  let known = sw.controller !== null
  let waiting = 0
  sw.addEventListener('controllerchange', () => {
    if (known) waiting ||= window.setInterval(() => idle() && location.reload(), 1000)
    known = true
  })

  // Игра с экрана «Домой» может не закрываться неделями: проверяем, когда к ней вернулись
  const check = () => void sw.getRegistration().then((r) => r?.update()).catch(() => {})
  let last = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - last < 10 * 60_000) return
    last = Date.now()
    check()
  })
  // Сервер сказал, что версия старая
  useGame.subscribe((g, old) => g.trouble === 'old' && old.trouble !== 'old' && check())
}
