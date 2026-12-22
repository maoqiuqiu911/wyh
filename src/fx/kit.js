import * as THREE from 'three';
import { makeMat, reg, Builder } from '../world/material.js';

const damp = (k, dt) => 1 - Math.exp(-k * dt);
const R = Math.random;

/** 海面上漂浮的流光：靠近时被吸进船头的灯里 */
export class Motes {
  constructor(E, spr) { this.E = E; this.spr = spr; this.list = []; this.t = 0; this.pool = Array.from({ length: 5 }, () => { const l = { p: new THREE.Vector3(), c: new THREE.Color(1, 0.62, 0.26), k: 5, r: 0.35, on: 0 }; E.lights.push(l); return l; }); }
  /** pts: [{x,z,wait}]；wait 为真表示先藏在水下，等 wake() 唤醒 */
  set(pts, col = [1, 0.66, 0.28]) { this.col = col; this.pool.forEach((l) => l.c.setRGB(col[0], col[1] * 0.9, col[2] * 0.85)); this.list = pts.map((p, i) => ({ ...p, i, y: 0, a: 0, got: false, live: !p.wait, ph: R() * 6.28 })); }
  clear() { this.list = []; }
  wake(m) { if (m.live) return; m.live = true; const c = this.col, y = this.E.fft.height(m.x, m.z); this.spr.burst(m.x, y + 0.3, m.z, 26, { type: 0, v: 2.4, vy: 3.4, g: 5, size: 0.14, life: 1.3, sp: 0.8, r: c[0], gg: c[1], b: c[2], a: 1.6 }); }
  get left() { return this.list.filter((m) => !m.got).length; }
  nearest(x, z) { let b = null, bd = 1e9; for (const m of this.list) { if (m.got || !m.live) continue; const d = Math.hypot(m.x - x, m.z - z); if (d < bd) { bd = d; b = m; } } return b; }
  update(dt, S, onGet) {
    this.t += dt; const near = [];
    for (const m of this.list) {
      if (m.got || !m.live) continue; const d = Math.hypot(m.x - S.p.x, m.z - S.p.z); if (d > 700) continue; m.a += (1 - m.a) * damp(1.6, dt);
      const h = d < 260 ? this.E.fft.height(m.x, m.z) : 0; m.y += (h + 1.35 + 0.28 * Math.sin(this.t * 1.5 + m.ph) - m.y) * (m.y ? damp(6, dt) : 1);
      if (d < 5.2) { m.got = true; this._take(m, S); onGet?.(m); continue; }
      const pull = Math.max(0, 1 - d / 11); if (pull > 0) { m.x += (S.p.x - m.x) * pull * dt * 1.6; m.z += (S.p.z - m.z) * pull * dt * 1.6; }
      const c = this.col, s = 0.9 + 0.1 * Math.sin(this.t * 3.1 + m.ph), far = 1 + Math.min(2.4, d / 130);
      this.spr.put(m.x, m.y, m.z, 1.5 * s * far, c[0], c[1], c[2], 1.5 * m.a, 1, this.t * 0.25 + m.ph); this.spr.put(m.x, m.y, m.z, 0.85 * far, c[0], c[1], c[2], 2.6 * m.a, 0);
      for (let k = 0; k < 3; k++) { const a = this.t * (1.1 + k * 0.23) + k * 2.1 + m.ph, r = 0.62 + 0.12 * k; this.spr.put(m.x + Math.cos(a) * r, m.y + Math.sin(a * 1.3) * 0.3, m.z + Math.sin(a) * r, 0.11 * far, 1, 0.85, 0.6, 2.2 * m.a, 3); }
      if (R() < dt * 5 && d < 120) this.spr.emit({ x: m.x + (R() - 0.5) * 0.7, y: m.y, z: m.z + (R() - 0.5) * 0.7, vy: 0.5 + R() * 0.5, life: 1.6, size: 0.06, type: 3, r: c[0], gg: c[1], b: c[2], a: 1.3, drag: 0.4 });
      near.push([d, m]);
    }
    near.sort((a, b) => a[0] - b[0]); this.pool.forEach((l, i) => { const e = near[i]; if (e && e[0] < 240) { l.p.set(e[1].x, e[1].y, e[1].z); l.on = e[1].a; } else l.on = 0; });
  }
  _take(m, S) { const c = this.col; this.spr.burst(m.x, m.y, m.z, 34, { type: 3, v: 3.4, drag: 1.6, size: 0.10, life: 1.25, sp: 0.4, r: c[0], gg: c[1], b: c[2], a: 2.2, tgt: S.lamp }); this.spr.burst(m.x, m.y, m.z, 10, { type: 1, v: 2.2, drag: 1.8, size: 0.34, life: 0.9, r: 1, gg: 0.86, b: 0.6, a: 1.4 }); this.spr.emit({ x: m.x, y: m.y, z: m.z, type: 4, size: 0.5, grow: 5, life: 0.7, r: c[0], gg: c[1], b: c[2], a: 0.9 }); }
}

/** 灯灵：在前方引路的小光点 */
export class Wisp {
  constructor(E, spr) { this.E = E; this.spr = spr; this.p = new THREE.Vector3(); this.on = 0; this.want = 0; this.t = 0; this.l = { p: this.p, c: new THREE.Color(1, 0.72, 0.36), k: 2.4, r: 0.22, on: 0 }; E.lights.push(this.l); }
  update(dt, S, dir, y) {
    this.t += dt; this.on += (this.want - this.on) * damp(1.5, dt); this.l.on = this.on; if (this.on < 0.01) { this.p.set(S.lamp.x, S.lamp.y, S.lamp.z); return; }
    const t = this.t, d = 9.5 + 1.2 * Math.sin(t * 0.7) + Math.max(0, S.v) * 0.35, a = dir + 0.16 * Math.sin(t * 0.9); const q = this.p, k = damp(2.2, dt);
    q.x += (S.p.x + Math.sin(a) * d - q.x) * k + S.vx * dt * 0.8; q.z += (S.p.z + Math.cos(a) * d - q.z) * k + S.vz * dt * 0.8; q.y += (y + 2.5 + 0.55 * Math.sin(t * 1.7) - q.y) * damp(3, dt);
    this.spr.put(q.x, q.y, q.z, 0.62, 1, 0.74, 0.38, 2.4 * this.on, 0); this.spr.put(q.x, q.y, q.z, 0.5, 1, 0.85, 0.55, 1.2 * this.on, 1, t * 0.6);
    if (R() < dt * 26 * this.on) this.spr.emit({ x: q.x, y: q.y, z: q.z, vx: (R() - 0.5) * 0.4, vy: -0.1 - R() * 0.3, vz: (R() - 0.5) * 0.4, life: 1.1, size: 0.05, type: 3, r: 1, gg: 0.7, b: 0.34, a: 1.5 });
  }
}

/** 飞鸟：落霞与孤鹜齐飞 */
export class Birds {
  constructor(G, scene, n = 15) {
    const B = new Builder(), tri = (v, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3)); g.computeVertexNormals(); B.add(g, { color: c, type: 0 }); };
    const w = '#f2ece2', k = '#3a342e';
    tri([[0, 0.05, 0.75], [-0.09, 0, 0.1], [0.09, 0, 0.1]], w); tri([[-0.09, 0, 0.1], [0, -0.02, -0.62], [0.09, 0, 0.1]], w); tri([[0, -0.08, 0.1], [0, 0.05, 0.75], [0, 0.05, -0.55]], w); tri([[0, 0.05, 0.98], [-0.03, 0.04, 0.72], [0.03, 0.04, 0.72]], '#c9822f'); tri([[0, 0, -0.5], [-0.11, 0, -0.85], [0.11, 0, -0.85]], w);
    for (const s of [-1, 1]) { const f = (a) => a.map(([x, y, z]) => [x * s, y, z]); tri(f([[0.05, 0, 0.26], [0.05, 0, -0.2], [0.62, 0, 0.30]]), w); tri(f([[0.62, 0, 0.30], [0.05, 0, -0.2], [0.66, 0, -0.14]]), w); tri(f([[0.62, 0, 0.30], [0.66, 0, -0.14], [1.42, 0, -0.12]]), k); }
    const g = B.build(), at = new Float32Array(n * 4); this.mat = makeMat(G, { inst: true, side: THREE.DoubleSide, noWet: true, vert: 'float sp=abs(p.x),fl=sin(uTime*(5.4+aInst.x*1.2)+aInst.y*6.28)*(.55+.45*sin(uTime*.6+aInst.y*9.)); p.y+=sp*fl*.55+sp*sp*fl*.18; p.x*=1.-.12*abs(fl);', vertW: 'w.y+=sin(uTime*.9+aInst.y*20.)*.5;', frag: 's.alb=vC.rgb; s.trans=vC.rgb*.6; s.rough=.8;' });
    const m = this.mesh = new THREE.InstancedMesh(g, this.mat, n), M = new THREE.Matrix4(); for (let i = 0; i < n; i++) { const r = Math.ceil(i / 2), s = i % 2 ? 1 : -1; M.makeScale(1.25, 1.25, 1.25).setPosition(s * r * 2.7 + (R() - 0.5) * 1.6, (R() - 0.5) * 1.6, -r * 2.3 + (R() - 0.5) * 1.6); m.setMatrixAt(i, M); at.set([R(), R(), 0, 0], i * 4); }
    g.setAttribute('aInst', new THREE.InstancedBufferAttribute(at, 4)); m.frustumCulled = false; reg(m, { cast: false }); this.root = new THREE.Group(); this.root.add(m); this.root.visible = false; scene.add(this.root); this.a = 0; this.t = 0;
  }
  /** 从小船侧后方掠过，飞向 dir */
  fly(S, dir, side = 1, h = 11, sp = 12) { this.a = dir; this.sp = sp; this.t = 0; this.root.visible = true; this.root.position.set(S.p.x - Math.sin(dir) * 60 + Math.cos(dir) * 22 * side, h, S.p.z - Math.cos(dir) * 60 - Math.sin(dir) * 22 * side); }
  update(dt) { if (!this.root.visible) return; this.t += dt; const a = this.a + 0.22 * Math.sin(this.t * 0.17), p = this.root.position; p.x += Math.sin(a) * this.sp * dt; p.z += Math.cos(a) * this.sp * dt; p.y += (Math.sin(this.t * 0.4) * 0.7 + 0.35) * dt; this.root.rotation.set(0, a, -0.22 * 0.17 * Math.cos(this.t * 0.17) * 3); if (this.t > 75) this.root.visible = false; }
}

/** 烟花 */
export class Fireworks {
  constructor(E, spr, snd) { this.E = E; this.spr = spr; this.snd = snd; this.rk = []; this.fl = Array.from({ length: 3 }, () => { const l = { p: new THREE.Vector3(), c: new THREE.Color(), k: 2600, r: 14, g: 0.10, on: 0 }; E.lights.push(l); return l; }); this.n = 0; }
  launch(x, z, h = 80, col = null) { const C = [[1, 0.16, 0.04], [1, 0.46, 0.08], [1, 0.08, 0.14], [0.85, 0.16, 0.75], [0.10, 0.50, 1], [1, 0.62, 0.20]]; this.rk.push({ x, y: 6, z, h, t: 0, c: col || C[R() * C.length | 0], s: 0.8 + R() * 0.5, k: R() * 3 | 0 }); this.snd?.noise(0, 1.1, 500, 1900, 0.012, 'bandpass', 3, 0.2); }
  update(dt, cam) {
    for (const l of this.fl) l.on = Math.max(0, l.on - dt * (l.on > 0.3 ? 2.2 : 0.6)); const L = this.rk;
    for (let i = L.length - 1; i >= 0; i--) {
      const r = L[i]; r.t += dt; const k = Math.min(1, r.t / 1.45), y = 6 + r.h * (1 - (1 - k) ** 2.1); r.y = y; this.spr.put(r.x, y, r.z, 1.1, 1, 0.7, 0.35, 3, 0); if (R() < dt * 55) this.spr.emit({ x: r.x, y, z: r.z, vy: -5, vx: (R() - 0.5) * 2, vz: (R() - 0.5) * 2, life: 0.6, size: 0.28, type: 3, r: 1, gg: 0.62, b: 0.25, a: 1.6 });
      if (k < 1) continue; L.splice(i, 1); const [a, b, c] = r.c, l = this.fl[this.n++ % 3]; l.p.set(r.x, y, r.z); l.c.setRGB(a, b, c); l.on = 1; const v = 32 * r.s;
      if (r.k === 2) this.spr.burst(r.x, y, r.z, 130, { type: 5, v: v * 0.86, drag: 0.85, g: 5.4, size: 0.28, life: 3.8, r: 1, gg: 0.56, b: 0.16, a: 4.2, sp: 0.5 }); // 金柳：慢慢垂下的长丝
      else { this.spr.burst(r.x, y, r.z, 150, { type: 5, v, drag: 1.15, g: 3.4, size: 0.32, life: 2.6, r: a, gg: b, b: c, a: 5.2, sp: 0.5 }); this.spr.burst(r.x, y, r.z, 44, { type: r.k === 1 ? 1 : 5, v: v * 0.52, drag: 1.0, g: 3.0, size: r.k === 1 ? 1.3 : 0.3, life: 2.9, r: 1, gg: 0.80, b: 0.46, a: 3.2, sp: 0.5 }); }
      this.spr.emit({ x: r.x, y, z: r.z, type: 0, size: 16, life: 0.5, r: a, gg: b, b: c, a: 2.4 });
      const d = Math.hypot(r.x - cam.x, r.z - cam.z, y - cam.y); setTimeout(() => { this.snd?.noise(0, 1.3, 190, 60, 0.32, 'lowpass', 0.6, 0.004); this.snd?.noise(0, 1.2, 5200, 2600, 0.018, 'bandpass', 0.7, 0.25); }, Math.min(900, d / 0.34));
    }
  }
}
