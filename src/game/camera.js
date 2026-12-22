import * as THREE from 'three';

const damp = (k, dt) => 1 - Math.exp(-k * dt);
const ease = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * t * (t * (t * 6 - 15) + 10); };
const V = () => new THREE.Vector3();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** 镜头：航行时的跟随视角、过场镜头、拍照自由视角，三者之间平滑过渡 */
export class Rig {
  constructor(E, sail, world) {
    Object.assign(this, { E, sail, world });
    this.yaw = 0; this.pitch = 0.13; this.dist = 14; this.tgt = V(); this.dolly = 14;
    this.pos = V(); this.look = V(); this.fov = 52; this.shake = 0; this.shakeOn = 1; this.t = 0;
    this.shot = null; this.w = 0; this.photo = null;
    this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._m = new THREE.Matrix4(); this._a = V(); this._b = V(); this._up = new THREE.Vector3(0, 1, 0);
    this.cp = V(); this.cl = V(); this.cf = 52;
  }
  /** 立刻回到船尾后方 */
  snap(yaw = this.sail.h, pitch = 0.13) { this.yaw = yaw; this.pitch = pitch; this.tgt.set(this.sail.p.x, this.sail.y + 2.3, this.sail.p.z); this.dolly = this.dist; }
  kick(s) { this.shake = Math.min(1, this.shake + s * this.shakeOn); }

  /**
   * 过场镜头。fn(t, k) 返回 { p:[x,y,z], l:[x,y,z], fov }，t 为秒，k 为 0..1 进度。
   * enter 为 0 时直接切换；leave 为镜头还给玩家所用的时间。
   */
  play(fn, dur, { enter = 0, leave = 0, avoid = false } = {}) { const prev = this.shot && this.w > 0.02 ? { p: this.cp.clone(), l: this.cl.clone(), f: this.cf } : null; this.shot = { fn, dur, enter, leave, avoid, t: 0, prev }; if (!enter) this.w = 1; }
  release(leave = 2) { if (this.shot) { this.shot.dur = Math.min(this.shot.dur, this.shot.t); this.shot.leave = leave; } }
  get busy() { return !!this.shot && this.shot.t < this.shot.dur; }

  _follow(dt, input) {
    const S = this.sail, fx = S.fx, fz = S.fz;
    if (input) {
      this.yaw -= input.look.x; this.pitch = Math.max(-0.16, Math.min(1.3, this.pitch + input.look.y)); this.dist = Math.max(6.5, Math.min(30, this.dist + input.zoom * (0.4 + this.dist * 0.07)));
      if (input.lookIdle > 2.4 && Math.abs(S.v) > 1.2) { const k = Math.min(1, (input.lookIdle - 2.4) / 1.5); this.yaw += wrap(S.h - this.yaw) * damp(1.15 * k, dt); this.pitch += (0.13 - this.pitch) * damp(0.5 * k, dt); }
    }
    const ty = S.plane + 2.35, k = damp(9, dt); this.tgt.x += (S.p.x + fx * 1.0 - this.tgt.x) * k; this.tgt.z += (S.p.z + fz * 1.0 - this.tgt.z) * k; this.tgt.y += (ty - this.tgt.y) * damp(2.6, dt);
    const cp = Math.cos(this.pitch), dx = Math.sin(this.yaw) * cp, dy = -Math.sin(this.pitch), dz = Math.cos(this.yaw) * cp;
    // 镜头不穿进礁石
    let want = this.dist + S.boost * 1.6; for (const c of this.world.colliders) { const rx = c.x - this.tgt.x, rz = c.z - this.tgt.z, l = Math.hypot(dx, dz) || 1, ux = -dx / l, uz = -dz / l, al = rx * ux + rz * uz, q = rx * rx + rz * rz - al * al, R = c.r * 1.06 + 1.0; if (al < 0 || q > R * R) continue; const e = (al - Math.sqrt(R * R - q)) / l; if (e > 0 && e < want) want = Math.max(4.6, e); }
    this.dolly += (want - this.dolly) * damp(want < this.dolly ? 7 : 1.6, dt); const D = this.dolly;
    const side = 1.9 * Math.min(1, D / 14); // 小船略偏画面左侧
    this.pos.set(this.tgt.x - dx * D - Math.cos(this.yaw) * side, this.tgt.y - dy * D, this.tgt.z - dz * D + Math.sin(this.yaw) * side);
    const q = this.pitch - 0.115 * (1 - Math.min(1, Math.max(0, this.pitch - 0.2) / 0.7)); // 视线略抬，给天空留出位置
    this.look.set(this.pos.x + Math.sin(this.yaw) * Math.cos(q) * 20, this.pos.y - Math.sin(q) * 20, this.pos.z + Math.cos(this.yaw) * Math.cos(q) * 20);
    this.fov += (52 + S.boost * 8 + Math.max(0, S.v - 6) * 0.35 - this.fov) * damp(2, dt);
  }

  startPhoto() { const d = this._a.subVectors(this.E.cam.position, this.sail.p); const r = Math.max(3, d.length()); this.photo = { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(Math.max(-0.99, Math.min(0.99, d.y / r))), dist: Math.min(60, r), off: V(), fov: this.E.cam.fov, dof: 0.35, ev: 0 }; }
  _photo(dt, input) {
    const P = this.photo, s = input.state; P.yaw -= input.look.x; P.pitch = Math.max(-0.3, Math.min(1.45, P.pitch + input.look.y)); P.dist = Math.max(2.2, Math.min(140, P.dist * (1 + input.zoom * 0.09)));
    const v = dt * (2 + P.dist * 0.45), f = s.throttle, r = s.steer, sn = Math.sin(P.yaw), cs = Math.cos(P.yaw); P.off.x += (sn * f - cs * r) * v; P.off.z += (cs * f + sn * r) * v; P.off.y += ((input.down('KeyR') ? 1 : 0) - (input.down('KeyF') ? 1 : 0)) * v * 0.6; P.off.clampLength(0, 260); P.off.y = Math.max(-1, P.off.y);
    this.tgt.set(this.sail.p.x + P.off.x, this.sail.y + 1.9 + P.off.y, this.sail.p.z + P.off.z);
    const c = Math.cos(P.pitch); this.pos.set(this.tgt.x - sn * c * P.dist, this.tgt.y + Math.sin(P.pitch) * P.dist, this.tgt.z - cs * c * P.dist); this.look.copy(this.tgt); this.fov += (P.fov - this.fov) * damp(8, dt);
  }

  update(dt, input) {
    this.t += dt; const cam = this.E.cam, F = this.E.fft;
    if (this.photo) this._photo(dt, input); else this._follow(dt, input);
    const p = this._a.copy(this.pos), l = this._b.copy(this.look); let fov = this.fov;
    this._m.lookAt(p, l, this._up); this._q.setFromRotationMatrix(this._m);
    const s = this.photo ? null : this.shot;
    if (s) {
      s.t += dt; const o = s.fn(Math.min(s.t, s.dur + s.leave), Math.min(1, s.t / s.dur)); this.cp.set(...o.p); this.cl.set(...o.l); this.cf = o.fov ?? 46;
      if (s.avoid) for (const c of this.world.colliders) { const dx = this.cp.x - c.x, dz = this.cp.z - c.z, d = Math.hypot(dx, dz) || 1, r = c.r * 1.05 + 1.5; if (d < r) { this.cp.x = c.x + dx / d * r; this.cp.z = c.z + dz / d * r; } }
      if (s.prev && s.enter && s.t < s.enter) { const k = ease(s.t / s.enter); this.cp.lerpVectors(s.prev.p, this.cp, k); this.cl.lerpVectors(s.prev.l, this.cl, k); this.cf = s.prev.f + (this.cf - s.prev.f) * k; this.w = 1; } else this.w = s.enter ? ease(s.t / s.enter) : 1;
      if (s.t > s.dur) { this.w = s.leave ? 1 - ease((s.t - s.dur) / s.leave) : 0; if (this.w <= 0.0005) { this.shot = null; this.w = 0; } }
      if (this.w > 0) { this._m.lookAt(this.cp, this.cl, this._up); this._q2.setFromRotationMatrix(this._m); p.lerp(this.cp, this.w); this._q.slerp(this._q2, this.w); fov += (this.cf - fov) * this.w; }
    }
    p.y = Math.max(p.y, F.height(p.x, p.z) + 0.55); cam.position.copy(p); cam.quaternion.copy(this._q);
    this.shake = Math.max(0, this.shake - dt * 1.1); const k = this.shake * this.shake;
    if (k > 1e-4) { const n = (a) => Math.sin(this.t * a) * 0.6 + Math.sin(this.t * a * 1.73 + 1.3) * 0.4; cam.rotateX(n(31) * 0.030 * k); cam.rotateY(n(27) * 0.026 * k); cam.rotateZ(n(23) * 0.04 * k); }
    if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }
}
export { ease, damp, wrap };
