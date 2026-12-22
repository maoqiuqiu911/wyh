/** 键盘、鼠标、触屏与手柄的统一输入 */
export class Input {
  constructor(el) {
    this.keys = new Set();
    this.hits = new Set();        // 本帧刚按下的键
    this.look = { x: 0, y: 0 };   // 本帧视角增量（弧度）
    this.zoom = 0;
    this.touch = false;
    this.stick = { x: 0, y: 0 };
    this.btn = { act: false, boost: false };
    this.idle = 0;                // 距离上次操作的秒数
    this.lookIdle = 9;
    this.sens = 1;
    this.enabled = true;
    this.pad = null;
    this._padHeld = {};

    const typing = (e) => /INPUT|SELECT|TEXTAREA/.test(e.target?.tagName || '');
    addEventListener('keydown', (e) => {
      if (typing(e) && e.code !== 'Escape') return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.hits.add(e.code);
      this.keys.add(e.code);
      this.idle = 0;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.btn.act = this.btn.boost = false; });
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    // 指针：鼠标拖动转视角；触屏左半边是摇杆、右半边转视角
    const ptr = new Map();
    let pinch = 0;
    el.addEventListener('pointerdown', (e) => {
      this.touch = e.pointerType === 'touch';
      const joy = this.touch && e.clientX < innerWidth * 0.42;
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, joy });
      try { el.setPointerCapture(e.pointerId); } catch { /* 指针可能已经抬起 */ }
      this.idle = 0;
      if (joy) this.onStick?.(e.clientX, e.clientY, 0, 0, true);
    });
    el.addEventListener('pointermove', (e) => {
      const p = ptr.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      this.idle = 0;
      if (p.joy) {
        let x = (p.x - p.x0) / 56, y = (p.y - p.y0) / 56;
        const l = Math.hypot(x, y);
        if (l > 1) { x /= l; y /= l; }
        this.stick.x = x; this.stick.y = -y;
        this.onStick?.(p.x0, p.y0, x, y, true);
        return;
      }
      const free = [...ptr.values()].filter((q) => !q.joy);
      if (this.touch && free.length === 2) {
        const d = Math.hypot(free[0].x - free[1].x, free[0].y - free[1].y);
        if (pinch) this.zoom += (pinch - d) * 0.012;
        pinch = d;
        return;
      }
      const k = (this.touch ? 0.0058 : 0.0040) * this.sens;
      this.look.x += dx * k; this.look.y += dy * k;
      this.lookIdle = 0;
    });
    const up = (e) => {
      const p = ptr.get(e.pointerId);
      if (!p) return;
      ptr.delete(e.pointerId);
      pinch = 0;
      if (p.joy) { this.stick.x = this.stick.y = 0; this.onStick?.(0, 0, 0, 0, false); }
    };
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, up);
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom += Math.sign(e.deltaY) * 0.9; this.idle = 0; }, { passive: false });
  }

  hit(...codes) { return codes.some((c) => this.hits.has(c)); }
  down(...codes) { return codes.some((c) => this.keys.has(c)); }

  /** 每帧开始时调用，汇总各设备 */
  poll(dt) {
    this.idle += dt; this.lookIdle += dt;
    const s = this.state = { steer: 0, throttle: 0, boost: false, act: false };
    if (this.down('KeyD', 'ArrowRight')) s.steer += 1;
    if (this.down('KeyA', 'ArrowLeft')) s.steer -= 1;
    if (this.down('KeyW', 'ArrowUp')) s.throttle += 1;
    if (this.down('KeyS', 'ArrowDown')) s.throttle -= 1;
    s.boost = this.down('ShiftLeft', 'ShiftRight') || this.btn.boost;
    s.act = this.down('KeyE', 'Space', 'Enter') || this.btn.act;
    if (this.stick.x || this.stick.y) { s.steer += this.stick.x; s.throttle += Math.abs(this.stick.y) < 0.2 ? 0 : this.stick.y; }

    const g = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p && p.connected && p.mapping === 'standard') : null;
    if (g) {
      const dz = (v) => (Math.abs(v) < 0.14 ? 0 : v);
      const ax = g.axes.map(dz), b = (i) => g.buttons[i]?.pressed;
      if (ax.some(Boolean) || g.buttons.some((x) => x.pressed)) { this.pad = g; this.idle = 0; }
      s.steer += ax[0] || 0;
      s.throttle += -(ax[1] || 0) + (g.buttons[7]?.value || 0) - (g.buttons[6]?.value || 0);
      if (ax[2] || ax[3]) { this.look.x += (ax[2] || 0) * dt * 2.4; this.look.y += (ax[3] || 0) * dt * 1.7; this.lookIdle = 0; }
      s.boost ||= b(5) || b(10);
      s.act ||= b(0);
      const edge = (i, code) => { if (b(i) && !this._padHeld[i]) this.hits.add(code); this._padHeld[i] = b(i); };
      edge(9, 'Escape'); edge(3, 'KeyF'); edge(8, 'KeyP'); edge(0, 'Enter');
    }
    s.steer = Math.max(-1, Math.min(1, s.steer)); s.throttle = Math.max(-1, Math.min(1, s.throttle));
    if (!this.enabled) this.state = { steer: 0, throttle: 0, boost: false, act: false };
    return this.state;
  }
  /** 每帧结束时调用 */
  flush() { this.hits.clear(); this.look.x = this.look.y = 0; this.zoom = 0; }
}
