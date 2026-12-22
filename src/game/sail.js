import * as THREE from 'three';

const damp = (k, dt) => 1 - Math.exp(-k * dt);
const L = 2.5, W = 0.9; // 浮力采样点到船心的距离

/** 小船：推进、转舵、随浪起伏、碰撞，以及帆、橹、水花的动画。前方 = (sin h, cos h) */
export class Sailing {
  constructor(E, boat, world, spr, snd) {
    Object.assign(this, { E, boat, world, spr, snd });
    this.p = new THREE.Vector3();
    this.lamp = new THREE.Vector3();
    this.tail = new THREE.Vector3();
    this.reset(0, 0, 0);
    this.onBump = null;
  }
  get fx() { return Math.sin(this.h); }
  get fz() { return Math.cos(this.h); }

  reset(x, z, h, v = 0) {
    this.p.set(x, 0, z); this.h = h; this.v = v; this.w = 0; this.vx = Math.sin(h) * v; this.vz = Math.cos(h) * v; this.boost = 0;
    this.y = this.E.fft?.height(x, z) || 0; this.vy = 0; this.pitch = this.vpitch = this.roll = this.vroll = 0; this.wx = 0.3; this.side = 1; this.t = 0; this.spray = 0; this.cool = 0; this.hit = 0; this.plane = this.y;
    this.E.wake?.reset?.(); this.pose(0);
  }

  update(dt, c, env) {
    this.t += dt;
    const F = this.E.fft, fx = this.fx, fz = this.fz;

    // 推进与转舵
    const push = c.throttle > 0;
    this.boost += ((c.boost && push ? 1 : 0) - this.boost) * damp(1.8, dt);
    const want = push ? (c.boost ? 13.6 : 8.6) * c.throttle : c.throttle * 2.8;
    const k = want > this.v ? (c.boost ? 0.95 : 0.62) : c.throttle < 0 ? 1.2 : 0.24;
    this.v += (want - this.v) * damp(k, dt);
    const grip = 0.30 + 0.44 * Math.min(1, Math.abs(this.v) / 5);
    this.w += (c.steer * grip * (this.v < -0.4 ? -1 : 1) - this.w) * damp(2.4, dt);
    this.h -= this.w * dt;
    const m = damp(1.7, dt);
    this.vx += (fx * this.v - this.vx) * m; this.vz += (fz * this.v - this.vz) * m;
    this.p.x += this.vx * dt; this.p.z += this.vz * dt;
    this._collide(dt);

    // 浮力：船头、船尾、左舷、右舷四点采样
    const { x, z } = this.p;
    const hb = F.height(x + fx * L, z + fz * L), hs = F.height(x - fx * L, z - fz * L);
    const hl = F.height(x + fz * W, z - fx * W), hr = F.height(x - fz * W, z + fx * W);
    const yT = (hb + hs) * 0.3 + (hl + hr) * 0.2, slope = (hb - hs) / (2 * L);
    this.v -= slope * dt * 2.2 * Math.min(1, Math.abs(this.v) / 3);
    const spring = (val, vel, target, w, d) => vel + ((target - val) * w * w - 2 * d * w * vel) * dt;
    this.vy = spring(this.y, this.vy, yT, 6.5, 0.6); this.y += this.vy * dt;
    const trim = Math.min(Math.abs(this.v), 14) * 0.0055 + this.boost * 0.03;
    this.vpitch = spring(this.pitch, this.vpitch, -Math.atan(slope) - trim, 5.2, 0.5); this.pitch += this.vpitch * dt;
    const heel = -this.side * (0.02 + 0.05 * Math.min(1, this.v / 9) + 0.05 * this.boost) - this.w * this.v * 0.02;
    this.vroll = spring(this.roll, this.vroll, Math.atan((hl - hr) / (2 * W)) * 0.8 + heel, 4.6, 0.38); this.roll += this.vroll * dt;
    this.plane += (yT - this.plane) * damp(3, dt);

    // 船头砸浪
    this.cool -= dt;
    const bow = this.y - Math.sin(this.pitch) * L, imp = hb - bow;
    if (imp > 0.42 && this.v > 2 && this.cool <= 0) { this.cool = 0.7; this.slam(Math.min(1.6, imp * 1.5)); }

    this._sail(dt, env); this._spray(dt, env); this.pose(dt);
  }

  slam(s) {
    const { spr, p, fx, fz } = this, bio = this.E.env?.bio || 0;
    spr.burst(p.x + fx * 2.7, this.y + 0.35, p.z + fz * 2.7, Math.round(22 * s), { type: 2, v: 3.2 * s, vy: 3.0 * s, vx: this.vx * 0.5, vz: this.vz * 0.5, g: 9, size: 0.30, grow: 2.4, life: 0.95, sp: 1.3, r: 0.75, gg: 0.82, b: 0.88, a: 0.32, sw: 0.6 });
    if (bio > 0.3) spr.burst(p.x + fx * 2.7, this.y + 0.3, p.z + fz * 2.7, 18, { type: 0, v: 3, vy: 3.2, g: 8, size: 0.12, life: 0.9, sp: 1.2, r: 0.08, gg: 0.5, b: 1, a: 1.2 });
    this.E.wake.splash(p.x + fx * 2.4, p.z + fz * 2.4, 1.7, 0.35 * s);
    this.snd.splash(0.05 + 0.07 * s); this.onSlam?.(s);
  }

  _collide(dt) {
    this.hit = Math.max(0, this.hit - dt);
    const p = this.p;
    for (const c of this.world.colliders) {
      const dx = p.x - c.x, dz = p.z - c.z, R = c.r + 1.7, d2 = dx * dx + dz * dz;
      if (d2 >= R * R || d2 < 1e-4) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d; p.x = c.x + nx * R; p.z = c.z + nz * R;
      const vn = this.vx * nx + this.vz * nz;
      if (vn < 0) {
        this.vx -= nx * vn * 1.25; this.vz -= nz * vn * 1.25;
        const along = this.vx * this.fx + this.vz * this.fz; this.v = Math.min(this.v, Math.max(along, this.v * 0.55));
        // 贴着石壁时把船头轻轻拨开，不会卡死
        const cross = this.fx * nz - this.fz * nx; this.h -= Math.sign(cross || 1) * dt * 0.7;
        if (vn < -2.2 && this.hit <= 0) { this.hit = 1.2; this.onBump?.(Math.min(1, -vn / 9)); this.slam(1); }
      }
    }
  }

  _sail(dt, env) {
    const a = (env?.wind?.[0] ?? 200) * Math.PI / 180, wl = Math.cos(a) * this.fz - Math.sin(a) * this.fx; // 风在左舷方向的分量
    this.wx += (wl - this.wx) * damp(0.8, dt); const s = this.side = this.wx / (Math.abs(this.wx) + 0.16);
    const U = this.boat.sailU, full = 0.32 + 0.45 * Math.min(1, Math.max(0, this.v) / 9) + 0.42 * this.boost, storm = env?.storm || 0;
    U.uBel.value += (s * full - U.uBel.value) * damp(1.6, dt); U.uFlap.value = 0.12 + 0.4 * Math.exp(-Math.abs(this.wx) * 5) + 0.35 * storm;
    const ry = -s * (0.42 + 0.55 * (1 - Math.min(1, Math.abs(this.wx)))) + this.w * 0.12 + Math.sin(this.t * 0.9) * 0.02;
    this.boat.sail.rotation.y += (ry - this.boat.sail.rotation.y) * damp(1.4, dt);
    const o = Math.min(1, Math.abs(this.v) / 3), q = Math.sin(this.t * 2.1);
    this.boat.oar.rotation.y = q * 0.16 * o - this.w * 0.35; this.boat.oar.rotation.z = Math.cos(this.t * 2.1) * 0.05 * o;
    this.boat.keeper.rotation.set(0.03 + 0.05 * this.boost + 0.02 * q * o, -0.12 * q * o + this.w * 0.3, -this.roll * 0.6 + 0.015 * q);
  }

  _spray(dt, env) {
    const s = Math.max(0, this.v - 4.2); if (s <= 0) return;
    const { spr, p, fx, fz } = this, R = Math.random, bio = env?.bio || 0; this.spray += dt * (9 + s * 6);
    while (this.spray > 1) {
      this.spray--; const e = R() < 0.5 ? 1 : -1, lx = fz * e, lz = -fx * e, z = 1.6 + R() * 1.3, up = 0.8 + R() * (0.8 + s * 0.16);
      const o = { x: p.x + fx * z + lx * 0.62, y: this.y + 0.12, z: p.z + fz * z + lz * 0.62, vx: this.vx * 0.55 + lx * (1 + R() * 1.3), vy: up, vz: this.vz * 0.55 + lz * (1 + R() * 1.3), g: 6.5, life: 0.55 + R() * 0.4, rot: R() * 6 };
      if (bio > 0.3 && R() < 0.55) spr.emit({ ...o, type: 0, size: 0.05 + R() * 0.05, r: 0.10, gg: 0.62, b: 1, a: 1.5 }); else spr.emit({ ...o, type: 2, size: 0.10 + R() * 0.12, grow: 2.6, r: 0.78, gg: 0.85, b: 0.9, a: 0.16 + s * 0.012 });
    }
  }

  /** 把状态写进模型与海面 */
  pose() {
    const r = this.boat.root; r.position.set(this.p.x, this.y, this.p.z); r.rotation.set(this.pitch, this.h, this.roll); r.updateMatrixWorld(true);
    this.p.y = this.y; this.lamp.copy(this.boat.lampLocal).applyMatrix4(r.matrixWorld); this.tail.copy(this.boat.tailLocal).applyMatrix4(r.matrixWorld);
    this.E.ocean.u.uBoatInv.value.copy(r.matrixWorld).invert(); this.E.focus.set(this.p.x, this.y + 2.5, this.p.z); this.E.reflY = this.plane;
  }

  /** 朝目标点自动行驶：在扇形方向里挑一条最近且畅通的 */
  pilot(tx, tz, stop = 0) {
    const p = this.p, dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), base = Math.atan2(dx, dz), look = Math.min(d, 62), pad = 3.4;
    const near = this.world.colliders.filter((c) => Math.hypot(c.x - p.x, c.z - p.z) < look + c.r + 8 && Math.hypot(c.x - tx, c.z - tz) > c.r + 1.5);
    const clear = (a) => {
      const ux = Math.sin(a), uz = Math.cos(a); let m = look;
      for (const c of near) {
        const rx = c.x - p.x, rz = c.z - p.z, al = rx * ux + rz * uz, l2 = rx * rx + rz * rz - al * al, R = c.r + pad + Math.min(2.4, Math.max(0, al - 8) * 0.09); // 越远留的余量越大，提早避让
        if (l2 > R * R || al < 0) continue; m = Math.min(m, Math.max(0, al - Math.sqrt(R * R - l2)));
      }
      return m;
    };
    let best = base, bs = -1e9;
    for (let i = 0; i <= 34; i++) { const o = (i >> 1) * (i & 1 ? 1 : -1) * 0.105, a = base + o, s = Math.min(clear(a), 46) * 1.5 - Math.abs(o) * 15 - Math.abs(this._wrap(a - (this.pa ?? this.h))) * 3; if (s > bs) { bs = s; best = a; } }
    this.pa = best;
    const e = this._wrap(best - this.h), turn = Math.max(-1, Math.min(1, -e * 1.7)), room = clear(this.h);
    let thr = Math.abs(e) > 1.3 ? 0.35 : Math.abs(e) > 0.6 ? 0.62 : 1; if (room < 14) thr = Math.min(thr, 0.5); if (stop && d < stop * 3.2) thr = Math.min(thr, Math.max(0, (d - stop * 0.55) / (stop * 3.2))); else if (room < 4 && Math.abs(e) > 0.5) thr = -0.8; // 船头顶着石壁：先退开再转向
    return { steer: this.v < -0.4 ? -turn : turn, throttle: thr, boost: false, act: false };
  }
  _wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
}
