import type { RenderScene } from './render';
import type { SettingsStore } from '../core/settings';
import type { Vec2 } from '../types';
import { norm2 } from '../types';

export type InputAction =
  | 'pause'
  | 'inventory'
  | 'character'
  | 'skills'
  | 'quests'
  | 'map'
  | 'interact'
  | 'townPortal'
  | 'potion'
  | 'evade'
  | 'slot0'
  | 'slot1'
  | 'slot2'
  | 'slot3'
  | 'slot4'
  | 'slot5';

export type InputDevice = 'kb' | 'gamepad' | 'touch';

const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

const SKILL_KEYS: Record<string, number> = { Digit1: 2, Digit2: 3, Digit3: 4, Digit4: 5 };

const PAD_SLOT_BUTTONS: Record<number, number> = { 2: 2, 3: 3, 4: 5, 5: 4 };

// Единый ввод: клавиатура + мышь, геймпад (Gamepad API), тач (виртуальный
// стик и кнопки HUD). Игровые системы читают нормализованное состояние.
export class InputManager {
  readonly canvas: HTMLCanvasElement;
  readonly render: RenderScene;
  readonly settings: SettingsStore;
  readonly touchLayer: HTMLElement;

  onAction: ((action: InputAction) => void) | null = null;
  device: InputDevice = 'kb';

  /** Направление прямого движения (WASD / стик / джойстик), 0..1. */
  moveX = 0;
  moveZ = 0;
  /** Направление прицела правым стиком (если задано). */
  stickAim: Vec2 | null = null;
  /** Мировая точка под курсором (для мыши). */
  pointerWorld: Vec2 | null = null;
  pointerInside = false;

  lmbDown = false;
  rmbDown = false;
  private lmbPress: Vec2 | null = null;
  private rmbPress: Vec2 | null = null;

  private keys = new Set<string>();
  private pointerClient = { x: 0, y: 0 };
  private padSlotHeld = [false, false, false, false, false, false];
  private touchSlotHeld = [false, false, false, false, false, false];
  private padPrevButtons: boolean[] = [];
  private padMoveX = 0;
  private padMoveZ = 0;
  private joyActive = false;
  private joyPointerId = -1;
  private joyVec = { x: 0, z: 0 };
  private joyBase: HTMLDivElement | null = null;
  private joyKnob: HTMLDivElement | null = null;
  private joyOrigin = { x: 0, y: 0 };

  private handleKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const code = e.code;
    if (code in MOVE_KEYS || code in SKILL_KEYS || ['Space', 'Tab', 'KeyQ', 'KeyE', 'KeyT', 'KeyI', 'KeyC', 'KeyK', 'KeyJ', 'KeyM', 'Escape'].includes(code)) {
      if (!e.repeat) e.preventDefault();
    }
    this.keys.add(code);
    if (this.device !== 'kb' && !e.repeat) this.device = 'kb';
    if (e.repeat) return;
    if (code === 'Escape') this.emit('pause');
    else if (code === 'KeyQ') this.emit('potion');
    else if (code === 'Space') this.emit('evade');
    else if (code === 'KeyE') this.emit('interact');
    else if (code === 'KeyT') this.emit('townPortal');
    else if (code === 'KeyI') this.emit('inventory');
    else if (code === 'KeyC') this.emit('character');
    else if (code === 'KeyK') this.emit('skills');
    else if (code === 'KeyJ') this.emit('quests');
    else if (code === 'KeyM' || code === 'Tab') this.emit('map');
    else if (code in SKILL_KEYS) this.emit(`slot${SKILL_KEYS[code]}` as InputAction);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleBlur = () => {
    this.keys.clear();
    this.lmbDown = false;
    this.rmbDown = false;
    this.padMoveX = 0;
    this.padMoveZ = 0;
    this.padSlotHeld.fill(false);
    this.releaseJoystick();
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    this.pointerClient.x = e.clientX;
    this.pointerClient.y = e.clientY;
    this.pointerInside = true;
  };

  private handlePointerDown = (e: PointerEvent) => {
    const isTouch = e.pointerType === 'touch';
    if (e.button !== 0 && e.button !== 2 && !isTouch) return;
    if (isTouch) {
      this.device = 'touch';
      this.pointerInside = false;
      const world = this.render.screenToGround(e.clientX, e.clientY);
      if (world) {
        this.lmbDown = true;
        this.lmbPress = world;
      }
      return;
    }
    this.device = 'kb';
    this.pointerClient.x = e.clientX;
    this.pointerClient.y = e.clientY;
    this.pointerInside = true;
    const world = this.render.screenToGround(e.clientX, e.clientY) ?? this.pointerWorld ?? undefined;
    if (e.button === 0) {
      this.lmbDown = true;
      this.lmbPress = world ?? null;
    } else if (e.button === 2) {
      this.rmbDown = true;
      this.rmbPress = world ?? null;
    }
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      this.lmbDown = false;
    } else if (e.button === 0) {
      this.lmbDown = false;
    } else if (e.button === 2) {
      this.rmbDown = false;
    }
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.render.setZoom(Math.sign(e.deltaY) * 2.2);
  };

  constructor(canvas: HTMLCanvasElement, render: RenderScene, settings: SettingsStore, touchLayer: HTMLElement) {
    this.canvas = canvas;
    this.render = render;
    this.settings = settings;
    this.touchLayer = touchLayer;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.setupJoystick();
  }

  private emit(a: InputAction): void {
    this.onAction?.(a);
  }

  private setupJoystick(): void {
    const zone = document.createElement('div');
    zone.className = 'joy-zone';
    const base = document.createElement('div');
    base.className = 'joy-base';
    const knob = document.createElement('div');
    knob.className = 'joy-knob';
    base.appendChild(knob);
    zone.appendChild(base);
    this.touchLayer.appendChild(zone);
    this.joyBase = base;
    this.joyKnob = knob;

    const start = (e: PointerEvent) => {
      if (this.joyActive) return;
      e.preventDefault();
      this.device = 'touch';
      this.joyActive = true;
      this.joyPointerId = e.pointerId;
      const r = base.getBoundingClientRect();
      this.joyOrigin.x = r.left + r.width / 2;
      this.joyOrigin.y = r.top + r.height / 2;
      base.classList.add('active');
      this.moveJoystick(e.clientX, e.clientY);
    };
    const move = (e: PointerEvent) => {
      if (!this.joyActive || e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      this.moveJoystick(e.clientX, e.clientY);
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.joyPointerId) return;
      this.releaseJoystick();
    };
    zone.addEventListener('pointerdown', start);
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  private moveJoystick(cx: number, cy: number): void {
    const dx = cx - this.joyOrigin.x;
    const dy = cy - this.joyOrigin.y;
    const max = 46;
    const len = Math.hypot(dx, dy);
    const k = len > max ? max / len : 1;
    const px = dx * k;
    const py = dy * k;
    if (this.joyKnob) this.joyKnob.style.transform = `translate(${px}px, ${py}px)`;
    const mag = Math.min(1, len / max);
    if (len > 4) {
      this.joyVec.x = (dx / len) * mag;
      this.joyVec.z = (-dy / len) * mag;
    } else {
      this.joyVec.x = 0;
      this.joyVec.z = 0;
    }
  }

  private releaseJoystick(): void {
    this.joyActive = false;
    this.joyPointerId = -1;
    this.joyVec.x = 0;
    this.joyVec.z = 0;
    if (this.joyKnob) this.joyKnob.style.transform = 'translate(0px, 0px)';
    this.joyBase?.classList.remove('active');
  }

  setTouchVisible(visible: boolean): void {
    this.touchLayer.classList.remove('hidden');
    this.touchLayer.classList.toggle('active', visible);
  }

  setTouchSlotHeld(slot: number, held: boolean): void {
    if (slot >= 0 && slot < 6) this.touchSlotHeld[slot] = held;
  }

  markTouch(): void {
    this.device = 'touch';
  }

  consumeLmbPress(): Vec2 | null {
    const v = this.lmbPress;
    this.lmbPress = null;
    return v;
  }

  consumeRmbPress(): Vec2 | null {
    const v = this.rmbPress;
    this.rmbPress = null;
    return v;
  }

  isSlotHeld(slot: number): boolean {
    if (slot === 0) return this.padSlotHeld[0];
    if (slot === 1) return this.rmbDown || this.padSlotHeld[1];
    if (slot >= 2 && slot <= 5) {
      const key = slot === 2 ? 'Digit1' : slot === 3 ? 'Digit2' : slot === 4 ? 'Digit3' : 'Digit4';
      return this.keys.has(key) || this.padSlotHeld[slot] || this.touchSlotHeld[slot];
    }
    return false;
  }

  update(): void {
    this.pollGamepad();

    let mx = 0;
    let mz = 0;
    for (const code of this.keys) {
      const mv = MOVE_KEYS[code];
      if (mv) {
        mx += mv[0];
        mz += mv[1];
      }
    }
    if (Math.hypot(mx, mz) > 0.01) {
      const n = norm2({ x: mx, z: mz });
      mx = n.x;
      mz = n.z;
    }
    if (Math.hypot(this.padMoveX, this.padMoveZ) > 0.15) {
      mx = this.padMoveX;
      mz = this.padMoveZ;
    }
    if (this.joyActive && Math.hypot(this.joyVec.x, this.joyVec.z) > 0.12) {
      mx = this.joyVec.x;
      mz = this.joyVec.z;
    }
    this.moveX = mx;
    this.moveZ = mz;

    if (this.device === 'kb' && this.pointerInside) {
      const w = this.render.screenToGround(this.pointerClient.x, this.pointerClient.y);
      if (w) this.pointerWorld = w;
    }
  }

  private pollGamepad(): void {
    const nav = navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] };
    if (!nav.getGamepads) return;
    let pad: Gamepad | null = null;
    try {
      const pads = nav.getGamepads();
      for (const p of pads) {
        if (p && p.connected) {
          pad = p;
          break;
        }
      }
    } catch {
      return;
    }
    if (!pad) {
      this.padMoveX = 0;
      this.padMoveZ = 0;
      this.stickAim = null;
      this.padSlotHeld.fill(false);
      return;
    }
    const dz = 0.24;
    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    const rx = pad.axes[2] ?? 0;
    const ry = pad.axes[3] ?? 0;
    let active = false;
    if (Math.hypot(ax, ay) > dz) {
      this.padMoveX = ax;
      this.padMoveZ = -ay;
      active = true;
    } else {
      this.padMoveX = 0;
      this.padMoveZ = 0;
    }
    if (Math.hypot(rx, ry) > 0.35) {
      this.stickAim = norm2({ x: rx, z: -ry });
      active = true;
    } else {
      this.stickAim = null;
    }

    for (let i = 0; i < pad.buttons.length; i++) {
      const b = pad.buttons[i];
      const pressed = !!b && (b.pressed || b.value > 0.5);
      const prev = this.padPrevButtons[i] ?? false;
      if (i < this.padPrevButtons.length || pressed) this.padPrevButtons[i] = pressed;
      if (pressed) active = true;
      if (pressed && !prev) this.onPadButtonDown(i);
    }
    if (active && this.device !== 'gamepad') this.device = 'gamepad';
    this.padSlotHeld[0] = !!pad.buttons[7]?.pressed;
    this.padSlotHeld[1] = !!pad.buttons[6]?.pressed;
  }

  private onPadButtonDown(i: number): void {
    if (i === 0) this.emit('interact');
    else if (i === 1) this.emit('evade');
    else if (i in PAD_SLOT_BUTTONS) this.emit(`slot${PAD_SLOT_BUTTONS[i]}` as InputAction);
    else if (i === 6) this.emit('slot1');
    else if (i === 7) this.emit('slot0');
    else if (i === 8) this.emit('inventory');
    else if (i === 9) this.emit('pause');
    else if (i === 11) this.emit('townPortal');
    else if (i === 12) this.emit('map');
    else if (i === 13) this.emit('character');
    else if (i === 14) this.emit('potion');
    else if (i === 15) this.emit('skills');
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('wheel', this.handleWheel);
  }
}
