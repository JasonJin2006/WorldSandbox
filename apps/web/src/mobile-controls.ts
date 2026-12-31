/**
 * WorldSandbox Mobile Touch Controls
 *
 * Ultra-minimal monochrome floating joystick (left) + look/pinch pad (right)
 * + linear-icon action cluster (bottom-right), active only on touch devices.
 */

export interface MobileInputState {
  ix: number;
  iz: number;
  sprint: boolean;
}

export interface MobileControlsHooks {
  onLookDelta: (dx: number, dy: number) => void;
  onPinchZoom: (factor: number) => void;
  onJump: () => void;
  onCrouchToggle: () => void;
  onOpenPhone: () => void;
  onOpenMap: () => void;
  onOpenBackpack: () => void;
  onCycleView: () => void;
}

export function isTouchCapableDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints ?? 0) > 0 ||
    'ontouchstart' in window
  );
}

const MAX_STICK_R = 46;

export class MobileTouchController {
  readonly enabled: boolean;
  private root: HTMLDivElement | null = null;
  private moveZone: HTMLDivElement | null = null;
  private lookZone: HTMLDivElement | null = null;
  private stickBase: HTMLDivElement | null = null;
  private stickKnob: HTMLDivElement | null = null;

  private moveTouchId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;

  private lookTouches = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  private state: MobileInputState = { ix: 0, iz: 0, sprint: false };
  private visible = false;

  constructor(private readonly hooks: MobileControlsHooks) {
    this.enabled = isTouchCapableDevice();
    document.documentElement.classList.toggle('is-touch', this.enabled);
    if (this.enabled) {
      this.mount();
    }
  }

  getState(): MobileInputState {
    return this.state;
  }

  setVisible(show: boolean) {
    if (!this.enabled || !this.root) return;
    if (this.visible === show) return;
    this.visible = show;
    this.root.hidden = !show;
    if (!show) {
      this.resetInput();
    }
  }

  private resetInput() {
    this.moveTouchId = null;
    this.lookTouches.clear();
    this.lastPinchDist = 0;
    this.state.ix = 0;
    this.state.iz = 0;
    this.state.sprint = false;
    if (this.stickBase) this.stickBase.hidden = true;
  }

  private mount() {
    const root = document.createElement('div');
    root.id = 'mobileTouchLayer';
    root.className = 'mt-layer';
    root.hidden = true;
    root.innerHTML = `
      <div class="mt-move-zone" id="mtMoveZone" aria-label="移动摇杆区">
        <div class="mt-stick-hint">拖动移动</div>
        <div class="mt-stick-base" id="mtStickBase" hidden>
          <div class="mt-stick-knob" id="mtStickKnob"></div>
        </div>
      </div>
      <div class="mt-look-zone" id="mtLookZone" aria-label="视角控制区"></div>
      <div class="mt-top-tools">
        <button type="button" class="mt-chip" id="mtBtnView" aria-label="切换视角">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>
          <span>视角</span>
        </button>
        <button type="button" class="mt-chip" id="mtBtnMap" aria-label="地图">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>
          <span>地图</span>
        </button>
        <button type="button" class="mt-chip" id="mtBtnBackpack" aria-label="背包">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/></svg>
          <span>背包</span>
        </button>
        <button type="button" class="mt-chip" id="mtBtnPhone" aria-label="手机">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>
          <span>手机</span>
        </button>
      </div>
      <div class="mt-actions">
        <button type="button" class="mt-btn mt-btn-sm" id="mtBtnCrouch" aria-label="下蹲">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg>
        </button>
        <button type="button" class="mt-btn mt-btn-lg" id="mtBtnJump" aria-label="跳跃">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>
        </button>
      </div>
    `;
    document.body.appendChild(root);

    this.root = root;
    this.moveZone = root.querySelector('#mtMoveZone');
    this.lookZone = root.querySelector('#mtLookZone');
    this.stickBase = root.querySelector('#mtStickBase');
    this.stickKnob = root.querySelector('#mtStickKnob');

    this.bindJoystick();
    this.bindLookPad();
    this.bindButtons(root);
  }

  private bindJoystick() {
    const zone = this.moveZone;
    if (!zone) return;

    zone.addEventListener(
      'touchstart',
      (e) => {
        if (this.moveTouchId !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        e.preventDefault();
        this.moveTouchId = t.identifier;
        this.stickOriginX = t.clientX;
        this.stickOriginY = t.clientY;
        if (this.stickBase && this.stickKnob) {
          this.stickBase.hidden = false;
          this.stickBase.style.left = `${this.stickOriginX}px`;
          this.stickBase.style.top = `${this.stickOriginY}px`;
          this.stickKnob.style.transform = 'translate(-50%, -50%)';
        }
        zone.classList.add('active');
      },
      { passive: false }
    );

    zone.addEventListener(
      'touchmove',
      (e) => {
        if (this.moveTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier !== this.moveTouchId) continue;
          e.preventDefault();
          const dx = t.clientX - this.stickOriginX;
          const dy = t.clientY - this.stickOriginY;
          const dist = Math.hypot(dx, dy);
          const clamped = Math.min(dist, MAX_STICK_R);
          const nx = dist > 1e-4 ? (dx / dist) * (clamped / MAX_STICK_R) : 0;
          const ny = dist > 1e-4 ? (dy / dist) * (clamped / MAX_STICK_R) : 0;

          this.state.ix = Math.abs(nx) < 0.08 ? 0 : nx;
          this.state.iz = Math.abs(ny) < 0.08 ? 0 : -ny;
          this.state.sprint = dist >= MAX_STICK_R * 0.88;

          if (this.stickKnob) {
            const kx = nx * MAX_STICK_R;
            const ky = ny * MAX_STICK_R;
            this.stickKnob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;
          }
          break;
        }
      },
      { passive: false }
    );

    const endStick = (e: TouchEvent) => {
      if (this.moveTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.moveTouchId) {
          this.moveTouchId = null;
          this.state.ix = 0;
          this.state.iz = 0;
          this.state.sprint = false;
          if (this.stickBase) this.stickBase.hidden = true;
          zone.classList.remove('active');
          break;
        }
      }
    };
    zone.addEventListener('touchend', endStick, { passive: true });
    zone.addEventListener('touchcancel', endStick, { passive: true });
  }

  private bindLookPad() {
    const zone = this.lookZone;
    if (!zone) return;

    zone.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          this.lookTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
        }
        if (this.lookTouches.size === 2) {
          const pts = Array.from(this.lookTouches.values());
          this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        }
      },
      { passive: false }
    );

    zone.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        if (this.lookTouches.size === 1) {
          const t = e.changedTouches[0];
          const prev = t && this.lookTouches.get(t.identifier);
          if (prev) {
            const dx = t.clientX - prev.x;
            const dy = t.clientY - prev.y;
            prev.x = t.clientX;
            prev.y = t.clientY;
            this.hooks.onLookDelta(dx, dy);
          }
          return;
        }

        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          const prev = this.lookTouches.get(t.identifier);
          if (prev) {
            prev.x = t.clientX;
            prev.y = t.clientY;
          }
        }
        if (this.lookTouches.size === 2) {
          const pts = Array.from(this.lookTouches.values());
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (this.lastPinchDist > 12 && dist > 12) {
            const factor = this.lastPinchDist / dist;
            this.hooks.onPinchZoom(factor);
          }
          this.lastPinchDist = dist;
        }
      },
      { passive: false }
    );

    const endLook = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        this.lookTouches.delete(e.changedTouches[i].identifier);
      }
      if (this.lookTouches.size < 2) {
        this.lastPinchDist = 0;
      }
    };
    zone.addEventListener('touchend', endLook, { passive: true });
    zone.addEventListener('touchcancel', endLook, { passive: true });
  }

  private bindButtons(root: HTMLDivElement) {
    const bindTap = (id: string, fn: () => void) => {
      const btn = root.querySelector<HTMLButtonElement>(`#${id}`);
      if (!btn) return;
      btn.addEventListener(
        'touchstart',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          fn();
        },
        { passive: false }
      );
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
      });
    };

    bindTap('mtBtnJump', () => this.hooks.onJump());
    bindTap('mtBtnCrouch', () => this.hooks.onCrouchToggle());
    bindTap('mtBtnPhone', () => this.hooks.onOpenPhone());
    bindTap('mtBtnMap', () => this.hooks.onOpenMap());
    bindTap('mtBtnBackpack', () => this.hooks.onOpenBackpack());
    bindTap('mtBtnView', () => this.hooks.onCycleView());
  }
}
