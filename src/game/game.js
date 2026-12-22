import * as THREE from 'three';
import { lerpEnv } from '../core/engine.js';
import { ENVS, SUNRISE, mixEnv } from './envs.js';
import { CHAPTERS } from './chapters.js';
import { ROUTE } from '../world/world.js';
import { Sailing } from './sail.js';
import { Rig, ease, damp, wrap } from './camera.js';
import { Motes, Wisp, Birds, Fireworks } from '../fx/kit.js';

const R = Math.random;
const NONE = { steer: 0, throttle: 0, boost: false, act: false };
/** 每一章的空中粒子：0 雨 1 雪 2 花瓣/落叶 3 流萤 */
const AIR = [
  { mode: 2, amt: 0.05, fall: [1.6, -0.7, 0.5], col: [0.75, 0.20, 0.05], box: 30 },
  { mode: 2, amt: 0.32, fall: [1.1, -0.7, 0.4], col: [0.85, 0.46, 0.55], box: 28 },
  { mode: 3, amt: 0.10, fall: [0.2, 0.15, 0.1], col: [0.25, 0.75, 1.2], box: 46 },
  { mode: 0, amt: 1.0, fall: [6, -22, 3], col: [0.8, 0.9, 1], box: 34 },
  { mode: 1, amt: 0.45, fall: [0.7, -0.9, 0.3], col: [0.9, 0.95, 1], box: 28 },
  { mode: 3, amt: 0.08, fall: [0.3, 0.2, 0.1], col: [1.2, 0.7, 0.3], box: 46 },
];
const LAMP = new THREE.Color(1, 0.52, 0.2);

export class Game {
  constructor(o) {
    Object.assign(this, o); // E, world, boat, spr, field, bolt, kun, ui, input, snd, save
    const { E } = this;
    this.S = new Sailing(E, this.boat, this.world, this.spr, this.snd);
    this.rig = new Rig(E, this.S, this.world);
    this.motes = new Motes(E, this.spr); this.wisp = new Wisp(E, this.spr);
    this.birds = new Birds(E.G, E.scene); this.fire = new Fireworks(E, this.spr, this.snd);
    this.lampL = { p: this.S.lamp, c: LAMP.clone(), k: 6, r: 0.25, on: 1 }; this.tailL = { p: this.S.tail, c: LAMP.clone(), k: 1.2, r: 0.2, on: 1 };
    this.kunL = { p: new THREE.Vector3(), c: new THREE.Color(0.16, 0.58, 1), k: 46, r: 2.4, on: 0 };
    E.lights.push(this.lampL, this.tailL, this.kunL);
    this.mode = 'title'; this.beaconK = 1; this.ch = 0; this.env = ENVS[0]; this.blend = null; this.envT = 0; this.scripts = []; this.time = 0;
    this.ctl = false; this.auto = false; this.flame = 1; this.pulse = 0; this.target = null; this.dock = null; this.air = { mode: -1, amt: 0 }; this.aur = 1; this.hold = 0; this.fast = 1; this.swim = null; this.leapT = -1; this.stormT = 3; this.strikes = [];
    this.S.onBump = (k) => { this.rig.kick(0.35 + 0.4 * k); this.snd.noise(0, 0.5, 240, 90, 0.4, 'lowpass', 0.7, 0.004); if (this.danger) this._hurt(0.12); };
    this.S.onSlam = (s) => { this.rig.kick(0.10 * s); if (this.danger) this._hurt(0.012 * s); };
    for (const l of [...this.world.towers, ...this.world.gates, ...this.world.lotus, ...this.world.buoys, ...this.world.crystals, this.world.heaven]) l.on0 = 0;
  }

  // ───────────────────────── 剧本：用生成器写成一条时间线 ─────────────────────────
  run(gen, tag = 'main') { this.stop(tag); const s = { g: gen, w: 0, f: null, tag }; this.scripts.push(s); return s; }
  stop(tag) { this.scripts = this.scripts.filter((s) => s.tag !== tag); }
  _scripts(dt) {
    for (const s of [...this.scripts]) {
      if (!this.scripts.includes(s)) continue; s.w -= dt; let guard = 0;
      while (guard++ < 50) { if (s.w > 0) break; if (s.f) { if (!s.f(dt)) { s.w = 0; break; } s.f = null; } const r = s.g.next(); if (r.done) { this.scripts = this.scripts.filter((q) => q !== s); break; } if (typeof r.value === 'function') s.f = r.value; else s.w = Math.max(0, s.w) + (r.value || 0.001); }
    }
  }

  // ───────────────────────── 环境 ─────────────────────────
  _envOf(i, p = 0) { const e = ENVS[i]; return e.to && p > 0 ? mixEnv(lerpEnv, e, { ...e, ...e.to }, p) : e; }
  setEnv(e) { this.env = e; this.blend = null; this._apply(e, true); }
  /** 用 sec 秒过渡到 e，形成延时摄影般的天色变化 */
  fadeEnv(e, sec) { this.blend = { a: this.env, b: e, t: 0, d: sec }; }
  _apply(e, full) { if (!full && this.E.env) e = { ...e, sea: this.E.env.sea }; this.E.setEnv(e); this.E.G.uAurora.value = e.aurora * this.aur; }
  _env(dt) {
    const C = this.E.clouds; this._n = (this._n || 0) + 1;
    if (this.blend) { const b = this.blend; b.t += dt; const k = Math.min(1, b.t / b.d); this.env = mixEnv(lerpEnv, b.a, b.b, ease(k)); this._apply(this.env, this._n % 5 === 0 || k >= 1); C.rate = this.turbo ?? 3; if (k >= 1) { this.env = b.b; this.blend = null; } }
    else { C.rate = 1; if (this.ctl && this._n % 10 === 0 && ENVS[this.ch]?.to && this.mode === 'play' && !this.freeRoam) { const p = this._progress(); this.prog = Math.max(this.prog || 0, p); this.shown = (this.shown || 0) + (this.prog - (this.shown || 0)) * 0.02; this.env = this._envOf(this.ch, this.shown); this._apply(this.env, false); } else if (this.E.env.aurora > 0.001) this.E.G.uAurora.value = this.env.aurora * this.aur; }
    // 空中粒子的淡入淡出
    const want = AIR[this.airCh ?? this.ch], A = this.air; if (A.mode !== want.mode || A.ref !== want) { A.amt -= dt * 0.35; if (A.amt <= 0) { A.amt = 0; A.mode = want.mode; A.ref = want; } } else A.amt += (want.amt - A.amt) * damp(0.5, dt);
    const f = A.ref; if (f) this.field.set(f.mode, A.amt, f);
  }
  _progress() { const i = this.ch, a = ROUTE[i], b = ROUTE[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz; return Math.max(0, Math.min(1, ((this.S.p.x - a[0]) * dx + (this.S.p.z - a[1]) * dz) / l * 1.12)); }
  leg(i) { const a = ROUTE[i], b = ROUTE[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); return { a, b, L, u: [dx / L, dz / L], n: [-dz / L, dx / L], h: Math.atan2(dx, dz), at: (t, o = 0) => [a[0] + dx * t - dz / L * o, a[1] + dz * t + dx / L * o] }; }
  /** 避开礁石的落点 */
  free(x, z, pad = 7) { for (let k = 0; k < 6; k++) { let hit = null; for (const c of this.world.colliders) if (Math.hypot(c.x - x, c.z - z) < c.r + pad) { hit = c; break; } if (!hit) break; const d = Math.hypot(x - hit.x, z - hit.z) || 1; x = hit.x + (x - hit.x) / d * (hit.r + pad + 0.5); z = hit.z + (z - hit.z) / d * (hit.r + pad + 0.5); } return [x, z]; }

  // ───────────────────────── 流程 ─────────────────────────
  /** 让 0..n-1 的灯塔（及沿途的灯）处于点亮状态 */
  _lightUpTo(n) {
    const W = this.world, set = (o, v) => { o.goal = o.lit = v ? 1 : 0; };
    W.towers.forEach((t, i) => { set(t, i < n); if (i < n) { if (t.sky.u.uT0.value < 0) t.sky.release(60); } else { t.sky.u.uT0.value = -1; t.sky.mesh.visible = false; } });
    W.gates.forEach((g) => set(g, n > 1)); W.lotus.forEach((l) => { set(l, n > 1); l.w.goal.fill(n > 1 ? 1 : 0); l.w.lit.fill(n > 1 ? 0.99 : 0.01); if (n <= 1) l.w.lit.fill(0); l.r = 0; });
    if (n <= 1) W.lotus.forEach((l) => { for (let i = 0; i < l.w.lit.length; i++) l.w.at[i * 4] = 0; l.w.attr.needsUpdate = true; });
    W.buoys.forEach((b) => set(b, n > 3)); W.crystals.forEach((c) => set(c, n > 4)); set(W.heaven, n > 5); W.poles.forEach((p) => set(p, n > 5)); W._p0 = undefined; W.far = 1500; if (n <= 5) for (const f of W.finalSky) { f.u.uT0.value = -1; f.mesh.visible = false; }
  }
  _clear() { this.scripts = this.scripts.filter((s) => s.tag === 'jump'); this.motes.clear(); this.target = this.dock = null; this.ctl = this.auto = this.danger = this.freeRoam = false; this.hold = 0; this.fast = 1; this.swim = null; this.kun.root.visible = false; this.kunL.on = 0; this.E.ocean.u.uWhale.value.w = 0; this.leapT = -1; this.flame = 1; this.aur = 1; this.aurGoal = 0; this.cine = false; this.keepOff = null; this.offer = null; this.ended = false; this.beaconK = 1; this.jumpK = null; this.slow = undefined; this.wisp.want = 0; this.prog = this.shown = 0; this.strikes = []; this.airCh = undefined; this.air = { mode: -1, amt: 0 }; this.tipT = 0; this.snd.theme = false; const u = this.ui; u.hush(); u.act(null); u.mark(0, 0, 0, false); u.flame(null); u.hud(false); u.keys(null); u.card(0, false); u.bars(false); u.credits(false); u.end(false); u.photo(false); this.rig.photo = null; this.E.post.dof.value.y = 0; this.E.post.pTone.uniforms.uExK.value = 1; }

  title() {
    this.scripts = []; this._clear(); this.mode = 'title'; this.ch = 0; this.snd.mood = 0; this._lightUpTo(this.save.done ? 5 : 0); this.setEnv(ENVS[0]); this.E.clouds.refresh(); this.E.sim(-1);
    this.ui.title(true, this.save); this.ui.fade(false); this.ui.menu(null); this.run(this._titleLoop());
  }
  /** 标题画面：逆光的小船在右侧缓缓驶过，开出一段后淡出重来 */
  *_titleLoop() {
    const S = this.S, a0 = -Math.PI / 2 - 0.13;
    for (;;) {
      S.reset(-4, -4, -0.78, 1.4); this.rig.shot = null; this.rig.snap(); this.cut = true; this.birds.fly(S, -Math.PI / 2 + 0.25, 1, 13, 9); this.titleCam = { a: a0, off: 0.31, d: 12.8 }; const C = this.titleCam;
      this.rig.play((t) => { C.a = a0 + 0.05 * Math.sin(t * 0.05); return { p: [S.p.x - Math.sin(C.a) * C.d, S.plane + 1.9 + 0.25 * Math.sin(t * 0.09), S.p.z - Math.cos(C.a) * C.d], l: [S.p.x - Math.sin(C.a) * C.d + Math.sin(C.a + C.off) * 20, S.plane + 4.4, S.p.z - Math.cos(C.a) * C.d + Math.cos(C.a + C.off) * 20], fov: 46 }; }, 1e9);
      yield 48; this.ui.fade(true, '', 1.4); yield 1.6; this.ui.fade(false, '', 1.6);
    }
  }

  /** 从第 i 章开头直接开始 */
  jump(i) {
    this.ui.title(false); this.ui.menu(null); this.ui.end(false); this.ui.fade(true, '', 0.7);
    this.stop('main'); this.run((function* () { yield 0.8; this._clear(); this.ch = i; this._lightUpTo(i); const L = this.leg(i), d = i ? 74 : 4, [x, z] = this.free(L.a[0] + L.u[0] * d, L.a[1] + L.u[1] * d, 9); this.S.reset(x, z, L.h, 3); this.setEnv(ENVS[i]); this.E.clouds.refresh(); this.E.sim(-1); this.cut = true; this.rig.shot = null; this.rig.snap(); this.mode = 'play'; yield 0.2; this.ui.fade(false, '', 1.6); this.run(this._story(i, i ? 'jump' : 'first')); }).call(this), 'jump');
  }
  /** 从标题画面无缝启航 */
  depart() { this.ui.title(false); this.ui.fade(false, '', 0.6); this.mode = 'play'; this.ch = 0; this.run(this._story(0, 'title')); }

  *_story(i, how) {
    this.ch = i; this.mode = 'play'; this.prog = this.shown = 0; this.snd.mood = i; if (i > this.save.ch) this.save.ch = i; this.save.now = i; this.onSave?.();
    const U = this.ui, S = this.S; U.hud(false);
    if (how === 'title' || how === 'first') {
      U.bars(true); this.auto = 'story'; this.autoTo = [-90, 4];
      if (how === 'title') {
        const C = this.titleCam || { a: S.h, off: 0, d: 13 }, a0 = C.a, off = C.off;
        this.rig.play((t) => { const k = ease(t / 9.4), a = a0 + wrap(S.h - a0) * k, b = a + off * (1 - k), d = 12.8 + 1.2 * k; return { p: [S.p.x - Math.sin(a) * d, S.plane + 1.9 + 1.9 * k, S.p.z - Math.cos(a) * d], l: [S.p.x - Math.sin(a) * d + Math.sin(b) * 20, S.plane + 4.4 - 0.8 * k, S.p.z - Math.cos(a) * d + Math.cos(b) * 20], fov: 46 + 5 * k }; }, 9.4, { leave: 2.6 });
      }
      yield 1.2; U.say('长夜将至，海上的灯塔一座座熄灭了。', 4.2); U.say('你带着最后一盏灯出海，把光还给它们。', 4.4); yield 9.2;
    }
    U.card(i); this.snd.bell(62, 0, 0.09); if (how === 'jump') U.bars(false);
    yield how === 'jump' ? 2.2 : 3.2; U.bars(false); this.auto = false; this.ctl = true; this.wisp.want = 1; yield 3.4; U.card(i, false); U.hud(true);
    yield* this['_c' + i](i);
    if (i < 5) { yield* this._dock(i); yield* this._kindle(i); yield* this._depart(i); }
  }

  /** 前往码头，长按传灯 */
  *_dock(i) {
    const t = this.world.towers[i], C = CHAPTERS[i]; this.dock = { x: t.dock.x, z: t.dock.z, t }; this.target = { x: t.dock.x, z: t.dock.z, y: 3, r: 10, dock: true };
    this.goalText = ['驶向灯塔码头', 0, 0]; this.ui.goal(C.t, '驶向灯塔码头');
    yield* this._offer(() => Math.hypot(this.S.p.x - t.dock.x, this.S.p.z - t.dock.z) < 11.5, '长按传递灯火', 1.5);
  }
  /** 等待玩家进入范围并长按互动键 */
  *_offer(near, text, sec) {
    this.hold = 0; this.offer = { near, text, sec }; yield () => this.hold >= 1; this.offer = null; this.ui.act(null); this.hold = 0;
  }

  _view(cands, tx, tz) { // 选一个没有被石峰挡住的机位
    const C = this.world.colliders, ok = (p) => { for (const c of C) { if (Math.hypot(c.x - tx, c.z - tz) < 45) { if (Math.hypot(c.x - p[0], c.z - p[2]) < c.r + 4) return false; continue; } const dx = tx - p[0], dz = tz - p[2], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, rx = c.x - p[0], rz = c.z - p[2], al = Math.max(0, Math.min(L, rx * ux + rz * uz)); if (Math.hypot(rx - ux * al, rz - uz * al) < c.r * 1.15 + 3) return false; } return true; };
    return cands.find(ok) || cands[0];
  }

  /** 点亮宝塔的过场 */
  *_kindle(i) {
    const t = this.world.towers[i], U = this.ui, S = this.S, W = (a, b, c) => { const v = t.W(a, b, c); return [v.x, v.y, v.z]; };
    this.ctl = this.auto = this.danger = false; this.flame = 1; U.flame(null); this.wisp.want = 0; this.target = null; this.dock = null; U.hud(false); U.bars(true); this.cine = true; this.keepOff = { x: t.dock.x, z: t.dock.z };
    // 镜头一：灯火离船，沿石阶飞向塔门
    const side = (S.p.x - t.x) * -t.uz + (S.p.z - t.z) * t.ux > 0 ? 1 : -1, p0 = W(66, 4.2, 9 * side), l0 = W(24, 9, 0); this.rig.play((q) => { const k = ease(q / 3.4); return { p: [p0[0] + (W(60, 6, 5 * side)[0] - p0[0]) * k, p0[1] + 1.6 * k, p0[2] + (W(60, 6, 5 * side)[2] - p0[2]) * k], l: [l0[0], l0[1] + 5 * k, l0[2]], fov: 44 }; }, 3.4, { enter: 1.7 });
    this.snd.ignite(1); this.pulse = 1.6; const door = t.W(12, 10.5, 0); for (let k = 0; k < 5; k++) { this.spr.burst(S.lamp.x, S.lamp.y, S.lamp.z, 26, { type: 3, v: 2.6, vy: 2.4, drag: 0.7, size: 0.16, life: 2.3, sp: 0.4, r: 1, gg: 0.62, b: 0.24, a: 2.6, tgt: door }); yield 0.16; }
    yield 1.1; t.goal = 1; yield 1.1;
    // 镜头二：随着楼层亮起缓缓升起
    const A = W(70, 5, 25 * side), B = W(76, 33, 33 * side); this.rig.play((q) => { const k = ease(q / 6.6); return { p: [0, 1, 2].map((j) => A[j] + (B[j] - A[j]) * k), l: W(0, 13 + 17 * k, 0), fov: 50 - 5 * k }; }, 6.6);
    let f = -1; yield () => { const n = Math.floor(t.lit * (t.tiers + 1.5) - 0.2); if (n > f && n < t.tiers + 1) { f = n; this.snd.tier(Math.max(0, n)); } return t.lit > 0.925; };
    // 镜头三：灯塔放光，孔明灯升空
    this.snd.gong(); t.sky.release(0); this.rig.kick(0.3); { const p = t.top; this.spr.burst(p.x, p.y, p.z, 90, { type: 3, v: 16, drag: 1.3, g: 2.6, size: 0.5, life: 2.6, r: 1, gg: 0.72, b: 0.34, a: 3 }); this.spr.emit({ x: p.x, y: p.y, z: p.z, type: 0, size: 22, life: 1.1, r: 1, gg: 0.72, b: 0.38, a: 2.2 }); }
    const v = this._view([W(118, 7, -40 * side), W(118, 7, 40 * side), W(128, 8, -14), W(104, 7, 0), W(96, 8, -52 * side), W(96, 8, 52 * side)], t.x, t.z), drift = [t.uz * side, -t.ux * side];
    this.rig.play((q) => ({ p: [v[0] + drift[0] * q * 1.3, v[1] + q * 0.25, v[2] + drift[1] * q * 1.3], l: W(4, 23 + q * 0.5, 0), fov: 47 }), 9.5);
    U.say(['第一座灯塔亮了。', '第二座灯塔亮了，满天花灯都是它的倒影。', '第三座灯塔亮了，鲲也听见了。', '第四座灯塔亮了，风暴认出了归途。', '第五座灯塔亮了。只剩最后一段夜。'][i], 4.6);
    if (i === 1) this.run((function* () { for (let k = 0; k < 17; k++) { const a = R() * 6.28, r = 30 + R() * 60; this.fire.launch(t.x + Math.cos(a) * r, t.z + Math.sin(a) * r, 40 + R() * 24); yield 0.30 + R() * 0.75; } }).call(this), 'fire');
    if (i === 2) this.run((function* () { yield 1.6; const d = [v[0] - t.x, v[2] - t.z], l = Math.hypot(...d); this.leap(t.x + d[0] / l * 62 - drift[0] * 30, t.z + d[1] / l * 62 - drift[1] * 30, Math.atan2(drift[0], drift[1]), 66, 21, 4.6); }).call(this), 'leap');
    yield i === 1 ? 9.6 : 8.2;
  }

  /** 离港：镜头跟船，天色在途中变成下一章 */
  *_depart(i) {
    const n = i + 1, U = this.ui, S = this.S, L = this.leg(n); this.airCh = n; this.keepOff = null; const t = this.world.towers[i];
    // 船已停在码头；先把它放到离岸处，再沿航线驶出
    { const d = 62, a = Math.atan2(L.u[0], L.u[1]), b = Math.atan2(t.ux, t.uz), m = b + wrap(a - b) * 0.55; const [x, z] = this.free(t.x + Math.sin(m) * d, t.z + Math.cos(m) * d, 6); S.reset(x, z, a, 5); }
    this.auto = 'story'; this.autoTo = this.free(...L.at(260 / L.L, 0)); this.fadeEnv(ENVS[n], 12.5); this.swim = null; this.rig.snap(L.h);
    const s = L.n[0] * (S.p.x - t.x) + L.n[1] * (S.p.z - t.z) > 0 ? 1 : -1;
    this.rig.play((q) => { const k = ease(q / 13), a = L.h + s * (0.55 - 0.55 * k), d = 14.5 - 1.5 * k, h = 1.7 + 2.3 * k; return { p: [S.p.x - Math.sin(a) * d, S.plane + h, S.p.z - Math.cos(a) * d], l: [S.p.x + Math.sin(L.h) * 10, S.plane + 5.6 - 2.4 * k, S.p.z + Math.cos(L.h) * 10], fov: 50 }; }, 12.4, { leave: 2.6, avoid: true }); this.cut = true;
    U.say(['天色渐晚。前面的水巷里，有人曾放过千盏河灯。', '月亮升起来了。水下，似乎也有星星在动。', '风忽然停了一下。海平线那头，正翻起墨色的云。', '浪退了。越往北，夜越静，冷得能听见冰在说话。', '最暗的一段已经过去。东边的天，开始发白。'][i], 5.6);
    yield 9.5; this.snd.mood = n; yield 2.6; this.cine = false; this.auto = false; yield* this._story(n, 'next');
  }

  // ───────────────────────── 各章玩法 ─────────────────────────
  *_collect(i, pts, text, hint) {
    this.motes.set(pts); const need = CHAPTERS[i].need, T = CHAPTERS[i].t; let n = 0; this.onMote = () => { n++; this.snd.collect(n - 1); this.pulse = Math.max(this.pulse, 0.7); this.ui.goal(T, text, Math.min(n, need), need); }; this.ui.goal(T, text, 0, need); hint?.();
    yield () => { const m = this.motes.nearest(this.S.p.x, this.S.p.z); this.target = m ? { x: m.x, z: m.z, y: m.y, r: 5 } : this.fallback || null; return n >= need; };
    this.onMote = () => { this.snd.collect(need); this.pulse = Math.max(this.pulse, 0.5); };
  }
  *_c0(i) {
    const L = this.leg(0), pts = [[0.20, 6], [0.29, -14], [0.38, 11], [0.47, -17], [0.56, 13], [0.65, -8]].map(([t, o]) => { const [x, z] = this.free(...L.at(t, o)); return { x, z }; });
    this.ui.keys(this.touch ? null : '<span><kbd>W</kbd>扬帆</span><span><kbd>A</kbd><kbd>D</kbd>转舵</span><span><kbd>Shift</kbd>御风疾行</span><span><kbd>拖动</kbd>环顾</span><span><kbd>F</kbd>自动航行</span>'); this.run((function* () { yield 16; this.ui.keys(null); }).call(this), 'keys');
    this.run((function* () { yield 9; this.birds.fly(this.S, this.S.h + 0.12, -1, 9, 12.5); }).call(this), 'birds');
    yield* this._collect(i, pts, '收集漂浮在海上的流光', () => { this.ui.say('海上漂着散落的流光。跟着灯灵，把它们收进灯里。', 5.5); });
    this.ui.say('灯火够亮了。去点亮前方的宝塔吧。', 4.5);
  }
  *_c1(i) {
    const W = this.world, C = CHAPTERS[i], S = this.S; this.ui.say('河灯都睡着了。驶近它们，把它们唤醒。', 5); let n = 0; this.ui.goal(C.t, C.goal, 0, C.need);
    yield (dt) => {
      let best = null, bd = 1e9; for (const l of W.lotus) { const d = Math.hypot(l.x - S.p.x, l.z - S.p.z); if (!l.goal && d < 17) { l.goal = 1; l.r = 0; l.ox = S.p.x; l.oz = S.p.z; n++; this.snd.collect(n + 1); this.snd.ignite(0); this.pulse = Math.max(this.pulse, 0.6); this.ui.goal(C.t, C.goal, Math.min(n, C.need), C.need); } if (!l.goal && d < bd && ((l.x - S.p.x) * S.fx + (l.z - S.p.z) * S.fz > -25 || d < 45)) { bd = d; best = l; } }
      if (!best) for (const l of W.lotus) if (!l.goal) { const d = Math.hypot(l.x - S.p.x, l.z - S.p.z); if (d < bd) { bd = d; best = l; } } this.target = best ? { x: best.x, z: best.z, y: 1.6, r: 12 } : null; return n >= C.need;
    };
    this.ui.say('满河灯火，照亮了去第二座塔的路。', 4.5);
  }
  *_c2(i) {
    const L = this.leg(2), C = CHAPTERS[i], U = this.ui; U.say('水下有光。是鲲。', 3.6); U.say('跟着它，拾起它洒落的星光。', 4.4);
    this.swim = { s: Math.max(60, this._progress() / 1.12 * L.L + 30), t: 0, L, i: 2, ring: 0 }; this.snd.whale(); const lane = (s) => 17 * Math.sin(s * 0.0205 + 1); this.swim.lane = lane;
    const pts = []; for (let k = 0; k < 10; k++) { const s = 175 + k * 47, [x, z] = this.free(...L.at(s / L.L, lane(s) + (k % 2 ? 5 : -5)), 6); pts.push({ x, z, wait: true, s }); }
    this.fallback = null; const tick = () => { const w = this.swim; for (const m of this.motes.list) if (!m.live && !m.got && m.s < w.s - 6) this.motes.wake(m); const v = this.kun.root.position; this.fallback = { x: v.x, z: v.z, y: 2, r: 8, soft: true }; };
    this.run((function* () { while (this.ch === 2 && this.swim) { tick(); yield 0.1; } }).call(this), 'shed'); yield* this._collect(i, pts, C.goal); this.fallback = null; U.say('灯里装满了星星。去吧，第三座塔就在前面。', 4.6);
  }
  *_c3(i) {
    const W = this.world, C = CHAPTERS[i], U = this.ui, S = this.S, L = this.leg(3); this.danger = true; this.flame = 1; this.stormT = 4; this.check = { x: S.p.x, z: S.p.z, h: L.h, n: 0 }; U.flame(1); U.goal(C.t, C.goal, 0, 3);
    U.say('风暴来了。雨会让灯火越来越弱。', 4.2); U.say('去点亮浮标，铜铃能护住你的灯。', 4.4); this.run((function* () { yield 15; U.say('水面发亮的地方，雷会落下。快避开！', 4.6); }).call(this), 'hint');
    for (let k = 0; k < 3; k++) {
      const b = W.buoys[k]; this.target = { x: b.x, z: b.z, y: 6, r: 10 };
      yield () => Math.hypot(b.x - S.p.x, b.z - S.p.z) < 13.5;
      b.goal = 1; this.flame = 1; this.pulse = 1; this.snd.bell(67, 0, 0.3); this.snd.bell(62, 0, 0.2); this.snd.ignite(0); this.spr.burst(b.x, 5.6, b.z, 60, { type: 3, v: 7, drag: 1.4, g: 2, size: 0.2, life: 1.7, r: 1, gg: 0.66, b: 0.26, a: 2.6 }); this.check = { x: S.p.x, z: S.p.z, h: L.h, n: k + 1 }; U.goal(C.t, C.goal, k + 1, 3); if (k < 2) U.toast('灯火已复燃');
    }
    U.say('最后一段浪了，稳住舵。', 4);
  }
  *_c4(i) {
    const W = this.world, C = CHAPTERS[i], U = this.ui, S = this.S; U.goal(C.t, C.goal, 0, 3); U.say('风停了。这里冷得连星光都结了冰。', 4.4); U.say('靠近冰晶，把灯火分给它们。', 4.2); let n = 0;
    while (n < 3) {
      const c = W.crystals.filter((q) => !q.goal).sort((a, b) => Math.hypot(a.x - S.p.x, a.z - S.p.z) - Math.hypot(b.x - S.p.x, b.z - S.p.z))[0]; this.target = { x: c.x, z: c.z, y: 7, r: 11, stop: true };
      yield* this._offer(() => Math.hypot(c.x - S.p.x, c.z - S.p.z) < 15.5, '长按唤醒冰晶', 1.1);
      c.goal = 1; n++; this.pulse = 1; this.rig.kick(0.25); this.snd.gong(); this.snd.collect(n + 3); this.aurGoal = 1 + n * 0.17; this.spr.burst(c.x, 6, c.z, 110, { type: 1, v: 8, drag: 1.2, g: 0.6, size: 0.42, life: 2.4, r: 0.45, gg: 0.85, b: 1, a: 1.8 }); this.spr.burst(S.lamp.x, S.lamp.y, S.lamp.z, 40, { type: 3, v: 2, drag: 0.8, size: 0.14, life: 1.3, r: 1, gg: 0.65, b: 0.26, a: 2.4, tgt: new THREE.Vector3(c.x, 5, c.z) }); U.goal(C.t, C.goal, n, 3); U.say(['第一簇冰晶醒了，天幕亮了一分。', '极光在回应它们。', '整片天空都醒了。'][n - 1], 3.8);
    }
  }
  *_c5(i) {
    const W = this.world, H = W.heaven, C = CHAPTERS[i], U = this.ui, S = this.S, L = this.leg(5); U.goal(C.t, '驶向天门'); U.say('天快亮了。', 3.2); U.say('穿过天门，把最后一盏灯放走吧。', 4.6); this.target = { x: H.x, z: H.z, y: 9, r: 9, stop: true };
    yield* this._offer(() => Math.hypot(H.x - S.p.x, H.z - S.p.z) < 17, '长按放飞最后一盏灯', 1.8);
    yield* this._finale(L, H);
  }

  /** 结局：万灯齐飞，旭日东升 */
  *_finale(L, H) {
    const U = this.ui, S = this.S, W = this.world; this.ctl = false; this.cine = true; this.wisp.want = 0; this.target = null; U.hud(false); U.bars(true); H.goal = 1; W.finalSky[0].release(0); W.finalSky[1].release(0); this.beaconK = 3.2; W.far = 3400; W.crystals.forEach((c) => { c.goal = 0; }); this.pulse = 2; this.snd.ignite(1); this.snd.gong(); this.snd.theme = true; W.towers.forEach((t) => { t.goal = 1; });
    this.spr.burst(S.lamp.x, S.lamp.y, S.lamp.z, 90, { type: 3, v: 3, vy: 5, drag: 0.5, size: 0.2, life: 3, r: 1, gg: 0.62, b: 0.24, a: 2.6 }); this.auto = 'story'; const E1 = L.at(1.6, 0); this.autoTo = E1; this.slow = 0.42; this.fadeEnv(SUNRISE, 34); this.airCh = 5;
    // 一：贴着水面，看灯从天门下升起
    this.rig.play((q) => { const a = L.h + 0.34 - q * 0.02, d = 13 + q * 0.35; return { p: [S.p.x - Math.sin(a) * d, S.plane + 2.0 + q * 0.12, S.p.z - Math.cos(a) * d], l: [S.p.x + S.fx * 16, S.plane + 6.5 + q * 0.45, S.p.z + S.fz * 16], fov: 50 }; }, 11, { enter: 2 });
    yield 2.4; U.say('去吧。', 2.6); yield 8.8;
    // 二：回望来路，五座灯塔都亮着
    this.rig.play((q) => { const a = L.h + Math.PI - 0.25 + q * 0.012, k = ease(q / 11); return { p: [S.p.x - Math.sin(a) * 26, S.plane + 5 + 17 * k, S.p.z - Math.cos(a) * 26], l: [S.p.x + Math.sin(a) * 60, S.plane + 12 + 6 * k, S.p.z + Math.cos(a) * 60], fov: 48 }; }, 11);
    yield 1.6; U.say('回头看，它们都亮着。', 5); yield 4.4; W.finalSky[2].release(0); yield 5;
    // 三：向东，日出
    const h = Math.PI / 2 - 0.05; this.rig.play((q) => { const k = ease(q / 16), a = h + 0.30 - 0.18 * k, d = 15; return { p: [S.p.x - Math.sin(a) * d, S.plane + 2.4 + 1.8 * k, S.p.z - Math.cos(a) * d], l: [S.p.x + Math.sin(h) * 30, S.plane + 6.2, S.p.z + Math.cos(h) * 30], fov: 47 }; }, 200);
    yield 5.5; U.say('天亮了。', 4); yield 4.5; this.leap(S.p.x + Math.sin(h) * 88 + Math.cos(h) * 40, S.p.z + Math.cos(h) * 88 - Math.sin(h) * 40, h - Math.PI / 2, 80, 25, 5.2); this.birds.fly(S, h, 1, 14, 11); yield 7.5;
    U.credits(true); this.save.done = true; this.save.ch = 5; this.onSave?.(); yield 47; U.credits(false); yield 1.2; this.ended = true; U.end(true);
  }

  /** 自由航行：所有灯都亮着，数字键切换天色 */
  roam(fromEnd) {
    this.ui.title(false); this.ui.menu(null); this.ui.end(false); const go = () => { const at = { x: this.S.p.x, z: this.S.p.z, h: this.S.h }; this._clear(); this.mode = 'play'; this.freeRoam = true; this.ctl = true; this.ch = 5; this._lightUpTo(6); for (const f of this.world.finalSky) f.release(80); if (!fromEnd) { this.S.reset(-20, 8, -Math.PI / 2, 3); this.setEnv(ENVS[0]); this.airCh = 0; this.snd.mood = 0; this.E.clouds.refresh(); this.cut = true; this.E.sim(-1); this.rig.shot = null; this.rig.snap(); } else { this.S.h = at.h; this.setEnv(SUNRISE); this.rig.release(2.5); this.airCh = 5; this.snd.mood = 5; } this.ui.toast(this.touch ? '自由航行' : '自由航行　按数字键 1 到 7 变换天色，P 拍照', 6); };
    if (fromEnd) go(); else { this.ui.fade(true, '', 0.6); this.run((function* () { yield 0.7; go(); this.run((function* () { yield 0.2; this.ui.fade(false, '', 1.4); }).call(this), 'x'); }).call(this), 'jump'); }
  }
  sky(k) { if (!this.freeRoam) return; const e = k === 6 ? SUNRISE : ENVS[k]; this.airCh = Math.min(k, 5); this.snd.mood = Math.min(k, 5); this.fadeEnv(e, 7); this.ui.toast(k === 6 ? '日出' : CHAPTERS[k].t); }

  // ───────────────────────── 风暴 ─────────────────────────
  _hurt(v) { if (this.auto === true) v *= 0.35; this.flame -= v; // 自动航行时更宽容，想安静看风景的人不会被打断
    this.flameHit = 1; if (this.flame <= 0 && !this.dying) this._gutter(); }
  _gutter() {
    this.dying = true; this.ctl = false; this.auto = false; const U = this.ui; this.snd.noise(0, 0.8, 1800, 300, 0.10); this.run((function* () {
      yield 0.5; U.fade(true, '灯火熄灭了，海又暗了下来。', 1.1); yield 3.4; U.fade(true, '浮标上，还留着一点光。', 0.1); yield 2.2; const c = this.check; this.S.reset(c.x, c.z, c.h, 2); this.rig.snap(); this.flame = 1; this.dying = false; this.strikes = []; this.stormT = 6; this.cut = true; this.ctl = true; U.fade(false, '', 1.4);
    }).call(this), 'die');
  }
  _storm(dt) {
    const S = this.S; if ((this.env.storm || 0) > 0.55) {
      this.stormT -= dt; if (this.stormT <= 0) {
        const aim = this.danger && this.ctl && R() < 0.6;
        if (aim) { const k = 1.9, a = R() * 6.28, r = 3 + R() * 9; this.strikes.push({ x: S.p.x + S.vx * k + Math.cos(a) * r, z: S.p.z + S.vz * k + Math.sin(a) * r, t: k }); this.stormT = 4.2 + R() * 3.4; }
        else { const a = this.rig.yaw + (R() - 0.5) * 1.9, r = 320 + R() * 620; this._bolt(S.p.x + Math.sin(a) * r, S.p.z + Math.cos(a) * r); this.stormT = 2.4 + R() * 4.4; }
      }
    }
    for (const s of [...this.strikes]) {
      s.t -= dt; const k = 1 - s.t / 1.9; for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283 + this.time * 1.5, r = 7.6 * (1 - 0.35 * k); const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r; this.spr.put(x, (s.y ??= this.E.fft.height(s.x, s.z)) + 0.35, z, 0.42, 0.55, 0.75, 1, 1.4 + 3 * k, 0); } if (R() < 0.7) this.spr.emit({ x: s.x + (R() - 0.5) * 9, y: 0.2, z: s.z + (R() - 0.5) * 9, vy: 5 + 9 * k, life: 0.5, size: 0.12, type: 3, r: 0.6, gg: 0.8, b: 1, a: 2.4 }); s.y += (this.E.fft.height(s.x, s.z) - s.y) * 0.2;
      if (s.t <= 0) { this.strikes = this.strikes.filter((q) => q !== s); this._bolt(s.x, s.z); this.spr.burst(s.x, 0.6, s.z, 90, { type: 3, v: 15, vy: 9, g: 14, drag: 0.6, size: 0.22, life: 1.1, r: 0.6, gg: 0.8, b: 1, a: 3.4 }); this.spr.burst(s.x, 0.6, s.z, 34, { type: 2, v: 5, vy: 9, g: 9, size: 1.0, grow: 2.2, life: 1.4, r: 0.8, gg: 0.88, b: 1, a: 0.4 }); this.E.wake.splash(s.x, s.z, 3.4, 1.1); const d = Math.hypot(s.x - S.p.x, s.z - S.p.z); this.rig.kick(Math.min(0.8, 9 / (d + 4))); if (d < 8.2 && this.danger) { this._hurt(0.30); this.ui.toast('雷火灼伤了灯芯'); } }
    }
    if (this.danger && this.ctl) { this.flame -= dt * (this.auto === true ? 0.007 : 0.013); if (this.flame <= 0 && !this.dying) this._gutter(); }
    this.bolt.update(dt);
  }
  _bolt(x, z) { this.bolt.strike(x, z, this.E.cam.position); this.snd.thunder(Math.hypot(x - this.S.p.x, z - this.S.p.z)); }

  // ───────────────────────── 鲲 ─────────────────────────
  leap(x, z, h, D, H, T) { this.swim = this.swim || { t: 0 }; this.jumpK = { x, z, h, D, H, T, t: 0 }; this.snd.whale(); }
  _whale(dt) {
    const K = this.kun, W = this.E.ocean.u; const j = this.jumpK;
    if (j) {
      j.t += dt; const k = j.t / j.T; if (k >= 1) { this.jumpK = null; if (!this.swim?.L) { K.root.visible = false; this.kunL.on = 0; W.uWhale.value.w = 0; this.swim = null; } else this.swim.sink = 1; return; }
      const f = (q) => new THREE.Vector3(j.x + Math.sin(j.h) * j.D * (q - 0.5), -7 + (j.H + 7) * 4 * q * (1 - q), j.z + Math.cos(j.h) * j.D * (q - 0.5)); const p = f(k), d = f(Math.min(1, k + 0.02)).sub(p); K.root.visible = true; K.pose(p, d, 0.5 * Math.sin(k * 3.14), dt, 1.6); K.u.uGl.value = 1.5; this.kunL.p.copy(p); this.kunL.on = 2.4; W.uWhale.value.set(p.x, p.z, Math.min(p.y, 0), 1.6 * Math.exp(-Math.max(0, p.y) * 0.12));
      const cross = (j.py ?? -7) * p.y < 0; j.py = p.y; if (cross) { const bio = 0.4 + (this.env.bio || 0); this.spr.burst(p.x, 0.8, p.z, 150, { type: 2, v: 9, vy: 11, g: 9.5, size: 1.5, grow: 1.7, life: 1.9, sp: 7, r: 0.8, gg: 0.9, b: 1, a: 0.34 }); this.spr.burst(p.x, 0.8, p.z, 130, { type: 3, v: 8, vy: 11, g: 9, size: 0.34, life: 2, sp: 6, r: 0.2, gg: 0.66, b: 1, a: 2.6 * bio }); this.snd.splash(0.5); this.rig.kick(0.4); }
      if (p.y > 0) for (let i = 0; i < 3; i++) this.spr.emit({ x: p.x + (R() - 0.5) * 9, y: p.y - 1.5, z: p.z + (R() - 0.5) * 9, vy: -1.5, g: 5, life: 1.5, size: 0.2 + R() * 0.2, type: 3, r: 0.3, gg: 0.75, b: 1, a: 2 });
      return;
    }
    const w = this.swim; if (!w || !w.L) return; w.t += dt; const L = w.L, S = this.S; const along = (S.p.x - L.a[0]) * L.u[0] + (S.p.z - L.a[1]) * L.u[1]; const end = L.L - 118; let x, z;
    const pos = (s) => { if (s < end) return L.at(s / L.L, w.lane(s)); const e = (s - end) / 96, o = L.at(end / L.L, w.lane(end)), dx = o[0] - L.b[0], dz = o[1] - L.b[1], r0 = Math.hypot(dx, dz), a = Math.atan2(dz, dx) + e, r = r0 + (98 - r0) * Math.min(1, e); return [L.b[0] + Math.cos(a) * r, L.b[1] + Math.sin(a) * r]; };
    const sp = Math.max(w.s >= end ? 7 : 2.2, Math.min(16, (along + 37 - w.s) * 0.7 + 3)); w.sp = (w.sp ?? sp) + (sp - (w.sp ?? sp)) * damp(1.2, dt); w.s += w.sp * dt; [x, z] = pos(w.s); const [x2, z2] = pos(w.s + 3);
    const br = Math.pow(Math.max(0, Math.sin(w.t * 0.40)), 5), y = -3.0 + br * 3.3 - (w.sink ? 3 * (w.sink = Math.max(0, w.sink - dt * 0.3)) : 0), dy = 0.40 * 5 * Math.pow(Math.max(0, Math.sin(w.t * 0.40)), 4) * Math.cos(w.t * 0.40) * 3.3; const wv = this.E.fft.height(x, z);
    K.root.visible = true; K.u.uGl.value = 1.15; const p = this.kunL.p.set(x, y + wv * 0.6, z); K.pose(p, new THREE.Vector3((x2 - x) / 3 * w.sp, dy, (z2 - z) / 3 * w.sp), Math.sin(w.t * 0.5) * 0.1, dt, 0.5 + w.sp * 0.07); this.kunL.on = 0.35 + br; W.uWhale.value.set(x, z, y, 1.25); const l = Math.hypot(x2 - x, z2 - z) || 1; W.uWhaleD.value.set((x2 - x) / l, (z2 - z) / l, 0, 0);
    if (br > 0.35 && R() < dt * 40) this.spr.emit({ x: x + (R() - 0.5) * 6, y: 0.4, z: z + (R() - 0.5) * 6, vy: 2 + R() * 2.4, g: 5, life: 1.1, size: 0.16, type: 3, r: 0.2, gg: 0.7, b: 1, a: 2 }); if (br > 0.93 && !w.blew) { w.blew = true; this.snd.whale(); this.spr.burst(x + (x2 - x) * 2, y + 2.6, z + (z2 - z) * 2, 50, { type: 2, v: 1.2, vy: 7.5, g: 6, size: 0.5, grow: 3, life: 1.5, sp: 0.4, r: 0.7, gg: 0.88, b: 1, a: 0.32 }); } if (br < 0.1) w.blew = false;
  }

  // ───────────────────────── 每帧 ─────────────────────────
  _guide(dt) {
    const T = this.target, S = this.S, U = this.ui, show = !!T && this.ctl && this.mode === 'play' && !this.cine; let dir = S.h, y = S.plane;
    if (T && show) {
      const p = S.pilot(T.x, T.z); dir = S.pa; const d = Math.hypot(T.x - S.p.x, T.z - S.p.z); // 屏幕上的目标标记
      const v = this._pv || (this._pv = new THREE.Vector3()), cam = this.E.cam; v.set(T.x, (T.y ?? 2) + 2.2, T.z).applyMatrix4(cam.matrixWorldInverse); const back = v.z > -0.1; v.applyMatrix4(cam.projectionMatrix); let x = v.x, w = v.y; if (back) { x = x > 0 ? -1 : 1; w = 0; } const lim = 0.88; const out = back || Math.abs(x) > lim || Math.abs(w) > lim; x = Math.max(-lim, Math.min(lim, x)); w = Math.max(-0.7, Math.min(0.8, w)); U.mark((x * 0.5 + 0.5) * innerWidth, (0.5 - w * 0.5) * innerHeight, d, d > T.r + 2 || out);
      this._auto = p;
    } else U.mark(0, 0, 0, false);
    this.wisp.update(dt, S, dir, y);
    if (this.dock && this.ctl) { const D = this.dock; D.y = (D.y ?? 0) + (this.E.fft.height(D.x, D.z) - (D.y ?? 0)) * damp(5, dt); for (let i = 0; i < 30; i++) { const a = i / 30 * 6.283 + this.time * 0.22, r = 7.2 + 0.4 * Math.sin(this.time * 1.4 + i); this.spr.put(D.x + Math.cos(a) * r, D.y + 0.45 + 0.22 * Math.sin(this.time * 2 + i * 1.7), D.z + Math.sin(a) * r, 0.36, 1, 0.62, 0.24, 1.7, 0); } if (R() < dt * 22) { const a = R() * 6.28; this.spr.emit({ x: D.x + Math.cos(a) * 7, y: D.y + 0.4, z: D.z + Math.sin(a) * 7, vy: 1.6 + R() * 2, life: 2, size: 0.07, type: 3, r: 1, gg: 0.66, b: 0.28, a: 1.8 }); } }
  }

  /** 单步更新；raw 为真实帧间隔 */
  update(raw) {
    const I = this.input, U = this.ui, S = this.S, W = this.world; const st = I.poll(raw); let dt = raw;
    if (this.mode === 'photo') { this.rig.update(raw, I); dt = this.frozen ? 0 : raw; if (this.frozen) { this._sprites(0); I.flush(); return 0; } }
    else if (this.paused) { I.flush(); return 0; }
    this.fast = this.cine && st.act && this.time > (this.cineLock || 0) && !this.ended ? Math.min(4, this.fast + raw * 6) : Math.max(1, this.fast - raw * 12); dt = Math.min(0.1, raw * this.fast);
    if (this.cine && !this.ended) { if (I.hits.size && !this.touch) this.tipT = 2.2; if (this.tipT > 0) { this.tipT -= raw; U.keys(this.tipT > 0 ? '<span><kbd>E</kbd>按住快进</span>' : null); } } else if (this.tipT > 0) { this.tipT = 0; U.keys(null); }
    this.time += dt; this._scripts(dt); this._env(dt); W.update(dt, this.E.cam.position, this.E.fft); this.aur += ((this.aurGoal && this.ch >= 4 ? this.aurGoal : 1) - this.aur) * damp(0.6, dt);

    // 操控：玩家 / 自动航行 / 剧情
    let c = NONE; const dockNear = this.offer?.near(); if (this.ctl) { if (I.hit('KeyF') && this.mode === 'play') { this.auto = !this.auto; U.toast(this.auto ? '自动航行　开' : '自动航行　关'); } if (this.auto === true && (st.throttle || st.steer)) { this.auto = false; U.toast('自动航行　关'); } }
    if (this.auto === true && this.ctl && this.target) { const T = this.target; c = S.pilot(T.x, T.z, T.dock ? 6 : T.stop ? T.r : 0); if (dockNear) c = { ...c, throttle: 0, act: true }; else if (!T.dock && !T.stop) c.throttle = Math.max(c.throttle, 0.55); } else if (this.auto === true && this.ctl) c = { ...NONE, throttle: 0.6 };
    else if (this.auto === 'story') { const p = S.pilot(...this.autoTo); const m = this.slow ?? 0.78; c = { ...p, throttle: Math.min(p.throttle, m) }; } else if (this.ctl && this.mode === 'play') c = st; else if (this.mode === 'title') c = { ...NONE, throttle: 0.17 };
    if (this.keepOff) { S.v *= Math.exp(-dt * 1.5); }
    if (!this.cine) this.slow = undefined;
    S.update(dt, c, this.env); this._bounds(dt);

    // 长按互动
    if (this.offer) { const O = this.offer; if (dockNear) { const on = this.ctl && (st.act || c.act); this.hold = Math.max(0, Math.min(1, this.hold + (on ? dt / O.sec : -dt * 1.6))); U.act(O.text, this.hold); if (on) { this.pulse = Math.max(this.pulse, this.hold * 0.9); S.v *= Math.exp(-dt * 1.2); if (R() < 0.6) { const a = R() * 6.28, r = 1.4 + R(); this.spr.emit({ x: S.lamp.x + Math.cos(a) * r, y: S.lamp.y + (R() - 0.5) * 1.4, z: S.lamp.z + Math.sin(a) * r, life: 0.7, size: 0.07, type: 3, r: 1, gg: 0.7, b: 0.3, a: 2.2, tgt: S.lamp }); } } } else { this.hold = 0; U.act(null); } }

    // 灯巷：牌坊与河灯
    if (this.mode === 'play' && (this.ch === 1 || this.freeRoam)) for (const g of W.gates) if (!g.goal && Math.hypot(g.x - S.p.x, g.z - S.p.z) < 15) { g.goal = 1; this.snd.ignite(0); this.spr.burst(g.x, 5.4, g.z, 60, { type: 3, v: 5, drag: 1.2, g: 1.2, size: 0.13, life: 1.8, sp: 7, r: 1, gg: 0.6, b: 0.22, a: 2.4 }); }
    for (const l of W.lotus) if (l.goal && l.r !== undefined && l.r < 60) { l.r += dt * 11; const L = l.w.list; for (let k = 0; k < L.length; k++) if (!l.w.goal[k] && Math.hypot(L[k][0] - (l.ox ?? l.x), L[k][1] - (l.oz ?? l.z)) < l.r) { l.w.goal[k] = 1; if (R() < 0.35) this.spr.burst(L[k][0], 0.8, L[k][1], 5, { type: 3, v: 0.8, vy: 1.4, size: 0.06, life: 1.4, r: 1, gg: 0.6, b: 0.25, a: 2 }); } }

    if (this.mode === 'play' && this.ch === 5) for (const p of W.poles) if (!p.goal && Math.hypot(p.x - S.p.x, p.z - S.p.z) < 40) { p.goal = 1; if (p.l.p.y) this.spr.burst(p.x, 6.2, p.z, 22, { type: 3, v: 2.4, drag: 1.2, g: 1, size: 0.11, life: 1.5, sp: 2.4, r: 1, gg: 0.62, b: 0.24, a: 2.2 }); if (W.poles.indexOf(p) % 2 === 0) { this.snd.collect(p.i); this.snd.ignite(0); } }
    this._beacons();

    this.motes.update(dt, S, (m) => this.onMote?.(m)); this._guide(dt); this._storm(dt); this._whale(dt); this.birds.update(dt); this.fire.update(dt, this.E.cam.position); this._lamp(dt);
    if (this.mode !== 'photo') this.rig.update(dt, I); this._sprites(dt); U.update(raw); if (this.danger) U.flame(Math.max(0, this.flame)); this.snd.ambient(this.env.sound, Math.abs(S.v), this.time); I.flush(); return dt;
  }
  /** 远处已点亮的灯塔：海平线上的暖色星点，光束扫过时一闪 */
  _beacons() {
    const c = this.E.cam.position; for (const t of this.world.towers) {
      if (t.beam.on < 0.02) continue; const p = t.top, dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz); if (d < 110) continue; const k = Math.min(1, (d - 110) / 160) * t.beam.on, f = Math.pow(Math.abs((t.beam.d.x * dx + t.beam.d.z * dz) / d), 90);
      this.spr.put(p.x, p.y, p.z, (5 + d * 0.016) * (1 + f * 0.8), 1, 0.70, 0.36, (1.1 + d / 420) * (1 + f * 5) * k * this.beaconK, 0); if (f > 0.05) this.spr.put(p.x, p.y, p.z, 10 + d * 0.05, 1, 0.78, 0.48, (0.5 + d / 900) * f * k * this.beaconK, 1);
    }
  }
  _sprites(dt) { const w = this.E.G.uWind.value; this.spr.update(dt, w.x * w.z * 0.4, w.y * w.z * 0.4); this.spr.flush(); this.spr.begin(); }
  _lamp(dt) {
    this.pulse = Math.max(0, this.pulse - dt * 0.9); this.flameHit = Math.max(0, (this.flameHit || 0) - dt * 1.5); const t = this.time, f = this.danger || this.dying ? Math.max(0, this.flame) : 1; const fl = 0.93 + 0.07 * Math.sin(t * 11.3) * Math.sin(t * 7.1 + 1) - this.flameHit * 0.5 * R(); const k = Math.max(0.02, (0.16 + 0.84 * Math.pow(f, 0.8)) * fl) * (1 + this.pulse * 1.3);
    this.lampL.k = 6 * (this.env.lamp ?? 1); this.lampL.on = k; this.tailL.on = Math.min(1, k); this.boat.mat.uniforms.uGlow.value = Math.max(0.05, k); const p = this.S.lamp, g = 0.9 + this.pulse * 0.9; this.spr.put(p.x, p.y, p.z, g, 1, 0.52, 0.2, 0.85 * k, 0);
  }
  _bounds(dt) {
    const S = this.S; let m = 1e9, bx = 0, bz = 0; for (let k = 0; k < ROUTE.length - 1; k++) { const a = ROUTE[k], b = ROUTE[k + 1], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((S.p.x - a[0]) * ex + (S.p.z - a[1]) * ez) / (ex * ex + ez * ez))), x = a[0] + ex * t, z = a[1] + ez * t, d = Math.hypot(S.p.x - x, S.p.z - z); if (d < m) { m = d; bx = x; bz = z; } }
    const lim = this.freeRoam || this.cine ? 900 : 330, o = m - lim; if (o > 0) { const k = Math.min(1, o / 60) * 7 * dt; S.p.x += (bx - S.p.x) / m * k; S.p.z += (bz - S.p.z) / m * k; if (!this.warned || this.time - this.warned > 12) { this.warned = this.time; this.ui.toast('前方是无光的深海，灯灵催你回航'); } }
  }

  photo(v) { if (v) { this.prevMode = this.mode; this.mode = 'photo'; this.frozen = true; this.rig.startPhoto(); const P = this.rig.photo; this.ui.photo(true, P); this.ui.hud(false); this.ui.act(null); this.ui.mark(0, 0, 0, false); this.setPhoto(); } else { this.mode = this.prevMode || 'play'; this.frozen = false; this.rig.photo = null; this.ui.photo(false); if (this.mode === 'play' && this.ctl && !this.freeRoam) this.ui.hud(true); this.E.post.dof.value.y = 0; this.E.post.pTone.uniforms.uExK.value = 1; } }
  setPhoto(k, v) { const P = this.rig.photo; if (!P) return; if (k) P[k] = v; this.E.post.pTone.uniforms.uExK.value = Math.pow(2, P.ev); }
  /** 渲染前的收尾：景深对焦 */
  preRender(dt) { const P = this.rig.photo, D = this.E.post.dof.value; if (P) { const d = this.E.cam.position.distanceTo(this.rig.tgt); D.set(d, P.dof * 1.25, 4 + P.dof * 16 * (this.E.G.uRes.value.y / 1080), 0); } else if (this.mode === 'title') D.set(12, 0, 0, 0); }
}
