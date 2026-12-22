import * as THREE from 'three';
import { rt } from '../core/pass.js';
import { VERT, FRAG, GLASS_FS, DEPTH_FS, SKY_FS, SKY_VS, RAIN_VS, RAIN_FS, PUFF_VS, PUFF_FS, NS, ND } from './shaders.js';
import { makeTextures, makeNoise, SCALE } from './textures.js';
import { Baker } from './bake.js';
import { Post } from './post.js';

export const QUALITY = {
  low: { name: '流畅', scale: 0.7, msaa: 0, refl: 0.4, rs: 5, fog: 12, fogDiv: 4, ao: 2, cell: 0.4, rays: 16, tex: 512, shadow: 512, rain: 2500 },
  mid: { name: '均衡', scale: 0.85, msaa: 2, refl: 0.5, rs: 8, fog: 18, fogDiv: 3, ao: 3, cell: 0.32, rays: 24, tex: 1024, shadow: 1024, rain: 5000 },
  high: { name: '精美', scale: 1, msaa: 4, refl: 0.6, rs: 12, fog: 26, fogDiv: 2, ao: 4, cell: 0.25, rays: 32, tex: 1024, shadow: 1024, rain: 8000 },
  ultra: { name: '极致', scale: 1.25, msaa: 4, refl: 0.8, rs: 18, fog: 36, fogDiv: 2, ao: 6, cell: 0.25, rays: 48, tex: 2048, shadow: 2048, rain: 11000 },
};
const V3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) }), V4 = (x = 0, y = 0, z = 0, w = 0) => ({ value: new THREE.Vector4(x, y, z, w) }), F = (x) => ({ value: x });

export class Engine {
  constructor(canvas, q) {
    this.q = q; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!q.preserve });
    r.autoClear = false; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.info.autoReset = false; r.setPixelRatio(1); r.debug.checkShaderErrors = !!q.debug; r.getContext().getExtension('EXT_color_buffer_float'); r.getContext().getExtension('OES_texture_float_linear');
    const vec = (n, C) => ({ value: Array.from({ length: n }, () => new C()) });
    this.G = { tTex: F(null), tAtlas: F(null), tNoise: F(null), tRefl: F(null), tEnv: F(null), tSh: F(null), tG0: F(null), tG1: F(null), tG2: F(null), tH0: F(null), tH1: F(null), tH2: F(null), uGMin: V3(), uGInv: V3(1, 1, 1), uWave: V4(-999, 0, -999, -999), uAmbA: V3(0.02, 0.032, 0.07), uAmbB: V3(0.02, 0.026, 0.05), uGiK: F(1),
      uSP: vec(NS, THREE.Vector4), uSD: vec(NS, THREE.Vector4), uSC: vec(NS, THREE.Vector3), uSM: vec(NS, THREE.Matrix4), uDP: vec(ND, THREE.Vector4), uDC: vec(ND, THREE.Vector3), uCat: V4(),
      uCam: V3(), uTime: F(0), uWind: F(1), uWet: F(1), uRain: F(1), uClear: F(0), uRefl: F(0), uReflVP: { value: new THREE.Matrix4() }, uGL: { value: new Float32Array(16).fill(1) }, uTS: { value: new Float32Array(SCALE) }, uEnvK: F(1), uHaze: V3(0.018, 0.030, 0.062), uRes: V4(), uClip: { value: new THREE.Vector2(0.06, 600) }, uZen: V3(0.010, 0.020, 0.055), uHor: V3(0.040, 0.062, 0.125), uCloud: V3(0.036, 0.056, 0.115), uMoonD: V3(0.32, 0.36, -0.88), uFwd: F(0), uShel: F(1), tZ: F(null) };
    this.G.uMoonD.value.normalize(); const G = this.G; const raw = (vs, fs, o = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: G, side: THREE.DoubleSide, ...o });
    const keepA = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
    this.mat = raw(VERT, FRAG, { defines: { RS: q.rs } }); this.glass = raw(VERT, GLASS_FS, keepA); this.depthMat = raw(VERT, DEPTH_FS); this.skyMat = raw(SKY_VS, SKY_FS, { depthWrite: false }); this.rainMat = raw(RAIN_VS, RAIN_FS, { ...keepA }); this.puffMat = raw(PUFF_VS, PUFF_FS, { ...keepA });
    this.scene = new THREE.Scene(); this.sceneT = new THREE.Scene(); this.sceneF = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(62, 1, 0.06, 600); this.rcam = new THREE.PerspectiveCamera(); this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.skyMat); this.sky.frustumCulled = false; this.sky.renderOrder = 10; this.scene.add(this.sky);
    this.spots = []; this.dyn = []; this.scale = 1; this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); this.white.needsUpdate = true;
  }
  init() { const G = this.G, r = this.r; G.tNoise.value = makeNoise(r); G.tTex.value = makeTextures(r, this.q.tex); this.post = new Post(r, G, this.q); this.baker = new Baker(r, G, this.q.cell, this.q.rays); const b = this.baker; G.uGMin.value.fromArray(b.min); G.uGInv.value.set(1 / 32, 1 / 12, 1 / 140); this._bind('a', 'a'); }
  _bind(a, b) { const S = this.baker.sets, G = this.G; for (let i = 0; i < 3; i++) { G['tG' + i].value = S[a][i]; G['tH' + i].value = S[b][i]; } }
  resize(w, h) {
    const s = this.scale * this.q.scale, W = Math.max(64, Math.round(w * s)), H = Math.max(64, Math.round(h * s)); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); if (this.main && this.main.width === W && this.main.height === H) return;
    this.main?.depthTexture?.dispose(); this.main?.dispose(); this.refl?.dispose(); this.main = rt(W, H, { depth: true, samples: this.q.msaa }); this.main.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); const k = this.q.refl; this.refl = rt(Math.round(W * k), Math.round(H * k), { depth: true, mips: true, min: THREE.LinearMipmapLinearFilter }); this.refl.texture.generateMipmaps = true;
    this.post.resize(W, H); this.G.uRes.value.set(W, H, 1 / W, 1 / H);
  }
  /** 路灯：带阴影贴图的聚光 */
  setSpots(list) {
    this.spots = list.slice(0, NS); const G = this.G, r = this.r, S = this.q.shadow; if (!this.sh) { this.sh = new THREE.WebGLRenderTarget(S * 3, S * 2, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); const d = this.sh.depthTexture = new THREE.DepthTexture(S * 3, S * 2, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; }
    const c = new THREE.PerspectiveCamera(); r.setRenderTarget(this.sh); r.clear(true, true, false); this.scene.overrideMaterial = this.depthMat; this.sky.visible = false; const hid = this.noShadow || []; hid.forEach((m) => { m.visible = false; });
    this.spots.forEach((s, i) => { c.fov = Math.min(150, Math.acos(s.cone) * 2 * 57.3 + 6); c.near = 0.25; c.far = s.r; c.aspect = 1; c.updateProjectionMatrix(); c.position.copy(s.p); c.up.set(0, 0, 1); c.lookAt(s.p.clone().add(s.n)); c.updateMatrixWorld(); this.sh.viewport.set((i % 3) * S, Math.floor(i / 3) * S, S, S); this.sh.scissor.copy(this.sh.viewport); this.sh.scissorTest = true; r.setRenderTarget(this.sh); r.render(this.scene, c); G.uSM.value[i].set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.4992, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse); G.uSP.value[i].set(s.p.x, s.p.y, s.p.z, s.r); G.uSD.value[i].set(s.n.x, s.n.y, s.n.z, s.cone); });
    this.scene.overrideMaterial = null; this.sky.visible = true; hid.forEach((m) => { m.visible = true; }); r.setRenderTarget(null); G.tSh.value = this.sh.depthTexture;
  }
  /** 从街上一点拍一张环境立方体，给玻璃、金属反光用 */
  capture(p, size = 128) {
    const r = this.r; if (!this.envRT) { this.envRT = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.envBlack = new THREE.CubeTexture([0, 1, 2, 3, 4, 5].map(() => { const d = new THREE.DataTexture(new Uint8Array([8, 12, 24, 255]), 1, 1); d.needsUpdate = true; return d; })); this.envBlack.needsUpdate = true; this.G.tEnv.value = this.envBlack; }
    const cc = new THREE.CubeCamera(0.3, 300, this.envRT); cc.position.copy(p); this.G.uCam.value.copy(p); const keep = this.G.tEnv.value; this.G.tEnv.value = this.envBlack; this.G.uRefl.value = 1; this.G.tRefl.value = this.white; const clip = this.G.uClip; void clip; r.autoClear = true; cc.updateMatrixWorld(); cc.update(r, this.scene); r.autoClear = false; this.G.uRefl.value = 0; this.G.tEnv.value = this.envRT.texture; void keep;
  }
  _lights() {
    const G = this.G; this.spots.forEach((s, i) => { const k = s.on ?? 1; G.uSC.value[i].set(s.c[0] * k, s.c[1] * k, s.c[2] * k); }); const c = this.cam.position; const d = this.dyn.filter((l) => l.on > 0.002).sort((a, b) => a.p.distanceToSquared(c) - b.p.distanceToSquared(c)); for (let i = 0; i < ND; i++) { const l = d[i]; if (l) { G.uDP.value[i].set(l.p.x, l.p.y, l.p.z, l.r); G.uDC.value[i].set(l.c[0] * l.on, l.c[1] * l.on, l.c[2] * l.on); } else G.uDP.value[i].w = 0; }
  }
  render(out = null) {
    const r = this.r, G = this.G, cam = this.cam, m = this.main; r.info.reset(); cam.updateMatrixWorld(); this._lights();
    // 平面倒影
    const rc = this.rcam, e = cam.matrixWorld.elements, p = cam.position; rc.projectionMatrix.copy(cam.projectionMatrix); rc.projectionMatrixInverse.copy(cam.projectionMatrixInverse); rc.position.set(p.x, -p.y, p.z); rc.up.set(-e[4], e[5], -e[6]); rc.lookAt(p.x - e[8], -p.y + e[9], p.z - e[10]); rc.updateMatrixWorld(); G.uReflVP.value.multiplyMatrices(rc.projectionMatrix, rc.matrixWorldInverse);
    G.uRefl.value = 1; G.tRefl.value = this.white; G.uCam.value.copy(rc.position); r.setRenderTarget(this.refl); r.setClearColor(0, 0); r.clear(true, true, false); this.refl.texture.generateMipmaps = false; r.render(this.scene, rc); this.refl.texture.generateMipmaps = true; r.render(this.sceneT, rc);
    G.uRefl.value = 0; G.tRefl.value = this.refl.texture; G.uCam.value.copy(p); r.setRenderTarget(m); r.clear(true, true, false); r.render(this.scene, cam); r.render(this.sceneT, cam); G.tZ.value = this.q.msaa ? m.depthTexture : this.white; r.setRenderTarget(m); r.render(this.sceneF, cam);
    this.post.render(m, cam, out);
  }
}
