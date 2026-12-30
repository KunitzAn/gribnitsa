import { Container, Graphics } from 'pixi.js'

/** Велосипедист: проезжает по горизонту один раз за партию. */
export class Bike extends Container {
  private wheels: Graphics[] = []
  private legs = new Graphics()
  constructor() {
    super()
    const frame = new Graphics()
    const line = { width: 1.7, color: 0xffffff, cap: 'round' as const, join: 'round' as const }
    // рама, руль, седло
    frame.moveTo(-9, -6).lineTo(-4, -14).lineTo(5, -14).lineTo(0, -6).lineTo(-9, -6).moveTo(0, -6).lineTo(-5, -17)
      .moveTo(9, -6).lineTo(5, -16).lineTo(8, -18).moveTo(-8, -17).lineTo(-3, -17).stroke(line)
    // человек: спина, руки, голова, шляпа, развевающийся шарф
    frame.moveTo(-5, -18).quadraticCurveTo(-4, -25, 1, -28).stroke({ ...line, width: 3.4 })
    frame.moveTo(0, -27).quadraticCurveTo(4, -21, 7.5, -18).stroke({ ...line, width: 1.9 })
    frame.circle(3.4, -31.6, 3).fill(0xffffff)
    frame.moveTo(-1.6, -33.4).lineTo(7.6, -34).stroke({ ...line, width: 1.6 })
    frame.moveTo(0, -28.6).bezierCurveTo(-5, -31, -8, -26, -14, -29).stroke({ ...line, width: 1.8 })
    for (const x of [-9, 9]) {
      const w = new Graphics()
      w.circle(0, 0, 6).stroke({ width: 1.5, color: 0xffffff })
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 4
        w.moveTo(Math.cos(a) * 6, Math.sin(a) * 6).lineTo(-Math.cos(a) * 6, -Math.sin(a) * 6)
      }
      w.stroke({ width: 0.6, color: 0xffffff, alpha: 0.8 })
      w.position.set(x, -6)
      this.wheels.push(w)
      this.addChild(w)
    }
    this.addChild(frame, this.legs)
    this.visible = false
  }
  pose(x: number, y: number, dir: number, scale: number) {
    this.position.set(x, y)
    this.scale.set(scale * dir, scale)
    const a = (x / (6 * scale)) * dir
    for (const w of this.wheels) w.rotation = a
    this.legs.clear()
    for (const o of [0, Math.PI]) {
      const fx = Math.cos(a * 0.5 + o) * 2.8
      const fy = -6 + Math.sin(a * 0.5 + o) * 2.8
      this.legs.moveTo(-5, -18).lineTo((fx - 5) / 2 + 4, (fy - 18) / 2 - 0.5).lineTo(fx, fy)
    }
    this.legs.stroke({ width: 2, color: 0xffffff, cap: 'round', join: 'round' })
  }
}
