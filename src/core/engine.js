import * as THREE from 'three';
import { makeGlobals } from './globals.js';
import { Atmosphere } from '../sky/atmosphere.js';
import { Clouds } from '../sky/clouds.js';
import { SkyDome } from '../sky/skydome.js';
import { OceanFFT } from '../ocean/fft.js';
import { Ocean } from '../ocean/ocean.js';
import { Wake } from '../ocean/wake.js';
import { Shadows } from './shadow.js';
import { Post } from '../post/post.js';
import { NL, NB } from '../glsl/light.js';
import { rt, Pass } from './pass.js';

export const QUALITY = {
  low: { name: '流畅', scale: 0.7, msaa: 0, fft: 64, cloudMap: [1536, 384], cloudNoise: 64, volSteps: 8, volDiv: 4, shadow: 1024, oceanSeg: 192, refl: 0.35, aurora: 512, density: 0.5, wake: 256, cloudStep: 48, reflN: 4 },
  mid: { name: '均衡', scale: 0.85, msaa: 2, fft: 128, cloudMap: [2048, 512], cloudNoise: 96, volSteps: 14, volDiv: 3, shadow: 1536, oceanSeg: 240, refl: 0.5, aurora: 640, density: 0.75, wake: 384, cloudStep: 60, reflN: 6 },
  high: { name: '精美', scale: 1, msaa: 4, fft: 256, cloudMap: [4096, 1024], cloudNoise: 128, volSteps: 22, volDiv: 2, shadow: 2048, oceanSeg: 288, refl: 0.66, aurora: 1024, density: 1, wake: 640, cloudStep: 96, reflN: 9 },
  ultra: { name: '极致', scale: 1.25, msaa: 4, fft: 256, cloudMap: [6144, 1536], cloudNoise: 128, volSteps: 28, volDiv: 2, shadow: 3072, oceanSeg: 360, refl: 0.8, aurora: 1024, density: 1.3, wake: 768, cloudStep: 110, reflN: 12 },
};
const D2R = Math.PI / 180;
export const lerpEnv = (a, b, t) => { if (typeof a === 'number') return a + (b - a) * t; if (Array.isArray(a)) return a.map((x, i) => lerpEnv(x, b[i], t)); if (a && typeof a === 'object') { const o = {}; for (const k in a) o[k] = k in b ? lerpEnv(a[k], b[k], t) : a[k]; return o; } return t < 0.5 ? a : b; };

export class Engine {
  constructor(canvas, q) {
    this.q = q; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!q.preserve });
    r.autoClear = false; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.sortObjects = true; r.info.autoReset = false; r.setPixelRatio(1);
    r.debug.checkShaderErrors = !!q.debug;
    const G = this.G = makeGlobals();
    this.scene = new THREE.Scene(); this.sceneT = new THREE.Scene(); // 不透明 / 海面与透明
    for (const s of [this.scene, this.sceneT]) s.matrixWorldAutoUpdate = true;
    this.cam = new THREE.PerspectiveCamera(52, 1, 0.2, 30000); this.cam.layers.enableAll(); this.reflCam = new THREE.PerspectiveCamera(); this.reflCam.layers.set(2); this.soft = [];
    this.scale = 1; this.lights = []; this.beams = []; this.focus = new THREE.Vector3(); this.reflY = 0;
    this.steps = [
      ['散射大气', () => { this.atm = new Atmosphere(G); G.sync(); }],
      ['凝结云层', () => { this.clouds = new Clouds(r, G, q); }],
      ['点亮星空', () => { G.sync(); this.dome = new SkyDome(r, G, q); this.scene.add(this.dome.group); this.dome.quad.layers.set(3); this.dome.stars.layers.set(3); this.dome.stars.layers.enable(2); }],
      ['唤醒海浪', () => { this.fft = new OceanFFT(r, G, q.fft); this.wake = new Wake(r, G, q.wake || 384); G.sync(); this.ocean = new Ocean(r, G, q); this.sceneT.add(this.ocean.group); }],
      ['架设光影', () => { this.shadows = new Shadows(r, G, q); G.sync(); this.post = new Post(r, G, q); }],
    ];
  }
  resize(w, h) {
    this.cw = w; this.ch = h; const s = this.scale * this.q.scale; const W = Math.max(64, Math.round(w * s)), H = Math.max(64, Math.round(h * s)); this.r.setSize(w, h, false); if (this.main && this.main.width === W && this.main.height === H) { this._asp(w, h); return; }
    this.main?.depthTexture?.dispose(); this.main?.dispose(); this.refl?.dispose();
    this.main = rt(W, H, { depth: true, samples: this.q.msaa }); this.main.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    if (!this.q.msaa) { this.copy = rt(W, H, { depth: true }); this.copy.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); }
    const k = this.q.refl; this.refl = rt(Math.round(W * k), Math.round(H * k), { depth: true, mips: true, min: THREE.LinearMipmapLinearFilter });
    this.post.resize(W, H); this.G.uRes.value.set(W, H, 1 / W, 1 / H); this._asp(w, h); if (this.dome) this.dome.stars.material.uniforms.uPx.value = Math.max(1, H / 760);
  }
  _blit() { const p = new Pass('uniform sampler2D tA,tZ; out vec4 o; void main(){ ivec2 q=ivec2(gl_FragCoord.xy); o=texelFetch(tA,q,0); gl_FragDepth=texelFetch(tZ,q,0).r; }', { tA: { value: null }, tZ: { value: null } }); Object.assign(p.material, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth }); return p; }
  _asp(w, h) { this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }

  /** 把环境参数写入所有系统 */
  setEnv(e) {
    this.env = e; const G = this.G, s = G.uSunDir.value, m = G.uMoonDir.value; const dir = (o, az, el) => o.set(Math.cos(az * D2R) * Math.cos(el * D2R), Math.sin(el * D2R), Math.sin(az * D2R) * Math.cos(el * D2R));
    dir(s, e.sunAz, e.sunEl); dir(m, e.moonAz, e.moonEl); const A = this.atm; A.u.uMie.value = e.mie; A.u.uOzone.value = e.ozone; A.u.uSunE.value.set(1, 0.955, 0.9).multiplyScalar(e.sunE); A.u.uMoonE.value.set(0.62, 0.78, 1).multiplyScalar(e.moonE); G.uMoonTint.value.set(0.7, 0.85, 1.15);
    G.uNightZen.value.fromArray(e.nightZen); G.uNightHor.value.fromArray(e.nightHor); G.uAurora.value = e.aurora; this.dome.u.uStar.value = e.stars;
    const t = this._t || (this._t = new THREE.Vector3()), t2 = this._t2 || (this._t2 = new THREE.Vector3()); A.transmittance(0.02, s.y, t).multiply(A.u.uSunE.value); A.transmittance(0.02, m.y, t2).multiply(A.u.uMoonE.value); const L = (v) => v.x * 0.21 + v.y * 0.72 + v.z * 0.07, ls = L(t), lm = L(t2); const f = THREE.MathUtils.smoothstep(Math.abs(ls - lm) / (ls + lm + 1e-6), 0.02, 0.4);
    const sun = ls >= lm; this.keyOn = Math.max(ls, lm) > 1e-4; G.uKeyDir.value.copy(sun ? s : m); G.uKeyCol.value.copy(sun ? t : t2).multiplyScalar(f * (e.keyK ?? 1)); if (G.uKeyDir.value.y < 0.02) { G.uKeyDir.value.y = 0.02; G.uKeyDir.value.normalize(); }
    this.dome.u.uSunDisc.value.copy(t).multiplyScalar(e.sunDisc ?? 60); { const T = A.transmittance(0.02, m.y, this._t3 || (this._t3 = new THREE.Vector3())), k = Math.max(T.x, T.y, T.z, 1e-4), f = (v, c) => c * (0.12 + 0.88 * v / k) * (0.3 + 0.7 * Math.min(1, k * 1.15)) * e.moonDisc; this.dome.u.uMoonDisc.value.set(f(T.x, 0.95), f(T.y, 1.02), f(T.z, 1.2)); } // 贴近海平线的月亮是橘红色的
    this.dome.u.uMoonR.value = e.moonR ?? 0.021;
    A.transmittance(2.5, s.y, t); A.transmittance(2.5, m.y, t2); const cs = L(t.multiply(A.u.uSunE.value)), cm = L(t2.multiply(A.u.uMoonE.value)); const cf = THREE.MathUtils.smoothstep(Math.abs(cs - cm) / (cs + cm + 1e-6), 0.02, 0.5); const C = this.clouds; C.u.uKDir.value.copy(cs >= cm ? s : m); C.u.uKE.value.copy(cs >= cm ? A.u.uSunE.value : A.u.uMoonE.value).multiplyScalar(cf); Object.assign(C.p, e.cloud); C.wind.set(Math.cos(e.wind[0] * D2R), Math.sin(e.wind[0] * D2R)).multiplyScalar(e.cloudSpeed ?? 0.008);
    const F = this.fft, S = e.sea; const k = [e.wind[0], ...S].map((x) => x.toFixed(2)).join(); if (k !== this._sk) { this._sk = k; F.w1 = { x: S[0], y: S[1], z: S[2], w: S[3] }; F.w2 = { x: S[4], y: S[5], z: 1, w: S[6] }; const a = e.wind[0] * D2R, b = S[7] * D2R; F.d1 = { x: Math.cos(a), y: Math.sin(a) }; F.d2 = { x: Math.cos(b), y: Math.sin(b) }; F.chop = S[8]; F.dirty = true; }
    G.uWind.value.set(Math.cos(e.wind[0] * D2R), Math.sin(e.wind[0] * D2R), e.wind[1], 0); const O = this.ocean.u; O.uAbs.value.fromArray(e.abs); O.uScat.value.fromArray(e.scat); O.uFoamP.value.fromArray(e.foam); O.uMicro.value = e.micro; O.uSss.value = e.sss; O.uBio.value.w = e.bio; O.uRain.value = e.rain; G.uDeep.value.copy(O.uScat.value); G.uWet.value = e.rain;
    G.uFog.value.set(e.fog[0], e.fog[1], 0, 0); const P = this.post; P.u.uMist.value.set(e.mist[0], e.mist[1], 0, e.mist[3] ?? 420); P.u.uVol.value.set(e.mist[2], e.vol[0], e.vol[1], 0); P.grade.value.set(e.grade[0], e.grade[1], 0, 0); P.shT.value.fromArray(e.shadowTint); P.hiT.value.fromArray(e.lightTint); P.expo.value.set(e.expo[0], e.expo[1], e.expo[2], e.expo[3] ?? 1.4); P.bloom = e.bloom; P.rayK = e.rays; P.vig.value = e.vig;
  }
  _lights() {
    const G = this.G, c = this.cam.position; const a = this.lights.filter((l) => l.on > 0.003); for (const l of a) l._d = l.p.distanceTo(c) / Math.sqrt(l.on * l.k); a.sort((x, y) => x._d - y._d); const n = Math.min(NL, a.length); G.uLN.value = n; for (let i = 0; i < n; i++) { const l = a[i]; G.uLP.value[i].set(l.p.x, l.p.y, l.p.z, l.r); this.post.u.uLG.value[i] = l.g ?? 1; const f = i === NL - 1 && a.length > NL ? 0.6 : 1; G.uLC.value[i].set(l.c.r, l.c.g, l.c.b).multiplyScalar(l.on * l.k * f); }
    const b = this.beams.filter((l) => l.on > 0.003).sort((x, y) => x.p.distanceToSquared(c) - y.p.distanceToSquared(c)); for (let i = 0; i < NB; i++) { const l = b[i]; if (l) { G.uBP.value[i].set(l.p.x, l.p.y, l.p.z, l.cos); G.uBD.value[i].set(l.d.x, l.d.y, l.d.z, l.on); G.uBC.value[i].set(l.c.r, l.c.g, l.c.b).multiplyScalar(l.k); } else G.uBD.value[i].w = 0; }
  }
  /** 换场：先算好天空，再一次性重画整张云图，避免头几秒的云还带着上一幕的光 */
  refresh() { this.atm.update(this.r); this.clouds.cam.set(this.cam.position.x / 1000, this.cam.position.z / 1000); this.clouds.refresh(); }
  sim(dt) {
    const G = this.G, q = Math.max(0, dt); G.uTime.value += q; this.atm.update(this.r); this.clouds.update(q, this.cam.position.x, this.cam.position.z); this.dome.sim(dt < 0 ? 1 : 0.2); this.fft.update(q);
  }
  render(dt, out = null) {
    const r = this.r, G = this.G, cam = this.cam; r.info.reset(); cam.updateMatrixWorld(); G.uCamPos.value.copy(cam.position); this._lights();
    this.shadows.update(this.scene, this.focus, G.uKeyDir.value, this.keyOn, dt < 0);
    // 平面反射
    const h = this.reflY, rc = this.reflCam; rc.projectionMatrix.copy(cam.projectionMatrix); rc.projectionMatrixInverse.copy(cam.projectionMatrixInverse); const v = this._v || (this._v = [0, 1, 2].map(() => new THREE.Vector3())); const e = cam.matrixWorld.elements; rc.position.set(cam.position.x, 2 * h - cam.position.y, cam.position.z); v[0].set(-e[8], e[9], -e[10]); v[1].set(e[4], -e[5], e[6]).negate(); rc.up.copy(v[1]); rc.lookAt(v[2].copy(rc.position).add(v[0])); rc.updateMatrixWorld();
    G.uClipY.value = h - 0.05; G.uCamPos.value.copy(rc.position); r.setRenderTarget(this.refl); r.setClearColor(0, 0); r.clear(true, true, false); r.render(this.scene, rc); this.ocean.group.visible = false; r.render(this.sceneT, rc); this.ocean.group.visible = true; G.uClipY.value = -1e5; G.uCamPos.value.copy(cam.position);
    const O = this.ocean.u; O.tRefl.value = this.refl.texture; O.uReflVP.value.multiplyMatrices(rc.projectionMatrix, rc.matrixWorldInverse);
    // 主画面
    this.dome.setCam(cam); const m = this.main; let a = m; if (this.copy && !this.q.msaa) a = this.copy; r.setRenderTarget(a); r.setClearColor(0, 1); r.clear(true, true, false); r.render(this.scene, cam);
    if (a !== m) { r.setRenderTarget(m); r.clear(true, true, false); const B = this.blit || (this.blit = this._blit()); B.uniforms.tA.value = a.texture; B.uniforms.tZ.value = a.depthTexture; B.render(r, m); }
    O.tOpq.value = a.texture; O.tDep.value = a.depthTexture; for (const f of this.soft || []) f.tDep.value = a.depthTexture; this.ocean.cull(cam); r.setRenderTarget(m); r.render(this.sceneT, cam);
    this.post.render(m, cam, dt, out);
  }
}
