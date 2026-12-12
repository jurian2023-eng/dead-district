/**
 * DOM-independent virtual joystick logic (floating origin). Fully unit-testable;
 * TouchControls feeds it pointer events, the UI only renders its state.
 */
export class VirtualJoystick {
  pointerId: number | null = null;
  originX = 0;
  originY = 0;
  curX = 0;
  curY = 0;

  constructor(public radius = 60, public deadZone = 0.12) {}

  get active(): boolean {
    return this.pointerId !== null;
  }

  start(id: number, x: number, y: number): boolean {
    if (this.pointerId !== null) return false;
    this.pointerId = id;
    this.originX = this.curX = x;
    this.originY = this.curY = y;
    return true;
  }

  move(id: number, x: number, y: number): boolean {
    if (id !== this.pointerId) return false;
    this.curX = x;
    this.curY = y;
    // drag the origin along when the finger travels far beyond the radius (comfortable on phones)
    const dx = x - this.originX, dy = y - this.originY;
    const d = Math.hypot(dx, dy), max = this.radius * 1.6;
    if (d > max) {
      this.originX = x - (dx / d) * max;
      this.originY = y - (dy / d) * max;
    }
    return true;
  }

  end(id: number): boolean {
    if (id !== this.pointerId) return false;
    this.pointerId = null;
    return true;
  }

  reset(): void {
    this.pointerId = null;
  }

  /** Normalised deflection (x right, y down), magnitude 0..1 with radial dead zone. */
  value(): { x: number; y: number; mag: number } {
    if (this.pointerId === null) return { x: 0, y: 0, mag: 0 };
    const dx = this.curX - this.originX, dy = this.curY - this.originY;
    const d = Math.hypot(dx, dy);
    const raw = Math.min(1, d / this.radius);
    if (raw <= this.deadZone || d === 0) return { x: 0, y: 0, mag: 0 };
    const mag = (raw - this.deadZone) / (1 - this.deadZone);
    return { x: (dx / d) * mag, y: (dy / d) * mag, mag };
  }
}
