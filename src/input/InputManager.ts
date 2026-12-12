import { VirtualJoystick } from './VirtualJoystick';

export type InputDevice = 'kbm' | 'touch';

export interface PointerLike {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  button?: number;
}

/**
 * Unified input: keyboard + mouse + multi-touch twin-stick.
 * - Left half of the screen: movement stick, right half: aim/fire stick (floating origins).
 * - Each stick is bound to one pointerId -> true simultaneous multitouch.
 * - Browser gestures (scroll, pinch, double-tap zoom, context menu, callout) are suppressed.
 */
export type InputAction = 'pause' | 'reload' | 'debug' | 'confirm' | 'swap' | 'card1' | 'card2' | 'card3';

export class InputManager {
  readonly keys = new Set<string>();
  readonly left = new VirtualJoystick(60, 0.12);
  readonly right = new VirtualJoystick(60, 0.18);
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  hasMouse = false;
  device: InputDevice = 'kbm';
  viewportWidth = 1;
  fireThreshold = 0.35;
  enabled = false;
  onAction?: (a: InputAction) => void;
  private lastWheel = 0;
  private el: HTMLElement | null = null;

  setViewportWidth(w: number): void {
    this.viewportWidth = w;
    const r = Math.max(46, Math.min(80, w * 0.06));
    this.left.radius = this.right.radius = r;
  }

  attach(el: HTMLElement): void {
    this.el = el;
    el.addEventListener('pointerdown', (e) => this.pointerDown(e), { passive: false });
    window.addEventListener('pointermove', (e) => this.pointerMove(e), { passive: false });
    window.addEventListener('pointerup', (e) => this.pointerUp(e));
    window.addEventListener('pointercancel', (e) => this.pointerUp(e));
    window.addEventListener('keydown', (e) => this.keyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.releaseAll());
    // mouse wheel switches weapons (rate limited – trackpads fire many wheel events)
    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.enabled || Math.abs(e.deltaY) < 4) return;
        const now = performance.now();
        if (now - this.lastWheel < 280) return;
        this.lastWheel = now;
        this.onAction?.('swap');
      },
      { passive: true },
    );
    // gesture suppression
    const prevent = (e: Event) => e.preventDefault();
    // Block scroll/zoom gestures on the play field, but never on UI controls: preventing
    // touchstart there would suppress the synthesized click (menu buttons untappable on phones).
    const preventGameplayTouch = (e: Event) => {
      const t = e.target as Element | null;
      if (!t?.closest?.('button, select, input, label, .screen')) e.preventDefault();
    };
    el.addEventListener('touchstart', preventGameplayTouch, { passive: false });
    el.addEventListener('touchmove', preventGameplayTouch, { passive: false });
    document.addEventListener('gesturestart', prevent as EventListener, { passive: false } as AddEventListenerOptions);
    document.addEventListener('contextmenu', prevent);
    el.addEventListener('dblclick', prevent);
  }

  releaseAll(): void {
    this.keys.clear();
    this.mouseDown = false;
    this.left.reset();
    this.right.reset();
  }

  pointerDown(e: PointerLike & { preventDefault?: () => void }): void {
    if (!this.enabled) return;
    e.preventDefault?.();
    if (e.pointerType === 'mouse') {
      this.device = 'kbm';
      this.hasMouse = true;
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if ((e.button ?? 0) === 0) this.mouseDown = true;
      return;
    }
    this.device = 'touch';
    if (e.clientX < this.viewportWidth * 0.5) {
      if (!this.left.start(e.pointerId, e.clientX, e.clientY)) this.right.start(e.pointerId, e.clientX, e.clientY);
    } else if (!this.right.start(e.pointerId, e.clientX, e.clientY)) this.left.start(e.pointerId, e.clientX, e.clientY);
    try {
      (this.el as HTMLElement & { setPointerCapture?: (id: number) => void })?.setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic pointer ids in tests */
    }
  }

  pointerMove(e: PointerLike & { preventDefault?: () => void }): void {
    if (e.pointerType === 'mouse') {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.hasMouse = true;
      return;
    }
    if (this.left.move(e.pointerId, e.clientX, e.clientY) || this.right.move(e.pointerId, e.clientX, e.clientY)) e.preventDefault?.();
  }

  pointerUp(e: PointerLike): void {
    if (e.pointerType === 'mouse') {
      if ((e.button ?? 0) === 0) this.mouseDown = false;
      return;
    }
    this.left.end(e.pointerId);
    this.right.end(e.pointerId);
  }

  private keyDown(e: KeyboardEvent): void {
    if (e.repeat) return;
    this.keys.add(e.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.code === 'Escape' || e.code === 'KeyP') this.onAction?.('pause');
    else if (e.code === 'KeyR') this.onAction?.('reload');
    else if (e.code === 'KeyQ' || e.code === 'Tab') {
      e.preventDefault();
      this.onAction?.('swap');
    } else if (e.code === 'Digit1' || e.code === 'Numpad1') this.onAction?.('card1');
    else if (e.code === 'Digit2' || e.code === 'Numpad2') this.onAction?.('card2');
    else if (e.code === 'Digit3' || e.code === 'Numpad3') this.onAction?.('card3');
    else if (e.code === 'F3' || e.code === 'Backquote') {
      e.preventDefault();
      this.onAction?.('debug');
    } else if (e.code === 'Enter') this.onAction?.('confirm');
    this.device = 'kbm';
  }

  /** Movement vector on the ground plane (x right, z down-screen), magnitude <= 1. */
  move(): { x: number; z: number } {
    let x = 0, z = 0;
    const k = this.keys;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) z -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) z += 1;
    if (x || z) {
      const l = Math.hypot(x, z);
      return { x: x / l, z: z / l };
    }
    const v = this.left.value();
    return { x: v.x, z: v.y };
  }

  /** Touch aim from right stick: returns direction + whether to fire. */
  touchAim(): { x: number; z: number; fire: boolean } {
    const v = this.right.value();
    return { x: v.x, z: v.y, fire: v.mag >= this.fireThreshold };
  }
}
