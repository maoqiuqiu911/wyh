import * as THREE from 'three';

/** 两级级联阴影：近处（小船）与远处（岛屿） */
export class Shadows {
  constructor(r, G, q) {
    this.r = r; this.G = G; this.half = [13, 230]; this.depth = [160, 1600]; const S = q.shadow || 2048;
    this.rt = [0, 1].map((i) => { const s = i ? S : S; const t = new THREE.WebGLRenderTarget(s, s, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); t.depthTexture = new THREE.DepthTexture(s, s, THREE.UnsignedIntType); t.depthTexture.compareFunction = THREE.LessEqualCompare; t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.LinearFilter; return t; });
    this.cam = [0, 1].map((i) => { const h = this.half[i], c = new THREE.OrthographicCamera(-h, h, h, -h, 0, this.depth[i]); c.layers.set(1); return c; });
    G.tSh0.value = this.rt[0].depthTexture; G.tSh1.value = this.rt[1].depthTexture; this.S = S; this.n = 0;
    this.B = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this._f = new THREE.Vector3(); this._d = new THREE.Vector3();
    for (const t of this.rt) { r.setRenderTarget(t); r.clear(true, true, false); } r.setRenderTarget(null); // 先建好深度贴图：无直射光的章节也要能正常采样
  }
  update(scene, focus, dir, on, force) {
    const G = this.G; G.uShP.value.set(0.0016, 0.0016, 0, on ? 1 : 0); if (!on) return; const r = this.r; this.n++;
    const swaps = this._sw || (this._sw = []); swaps.length = 0; scene.traverseVisible((o) => { if (o.isMesh && (o.layers.mask & 2) && o.userData.depth) { swaps.push(o, o.material); o.material = o.userData.depth; } });
    for (let i = 0; i < 2; i++) {
      if (i === 1 && !force && this.n % 6 !== 0) continue;
      const c = this.cam[i], tx = 2 * this.half[i] / this.S; const up = Math.abs(dir.y) > 0.95 ? this._d.set(1, 0, 0) : this._d.set(0, 1, 0);
      c.position.set(0, 0, 0); c.up.copy(up); c.lookAt(this._f.copy(dir).negate()); c.updateMatrixWorld(); // 纹素对齐，避免抖动
      const f = this._f.copy(focus).applyQuaternion(c.quaternion.clone().invert()); f.x = Math.round(f.x / tx) * tx; f.y = Math.round(f.y / tx) * tx; f.applyQuaternion(c.quaternion);
      c.position.copy(f).addScaledVector(dir, this.depth[i] * 0.55); c.updateMatrixWorld(); r.setRenderTarget(this.rt[i]); r.clear(true, true, false); r.render(scene, c);
      (i ? G.uShM1 : G.uShM0).value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).premultiply(this.B);
    }
    for (let i = 0; i < swaps.length; i += 2) swaps[i].material = swaps[i + 1];
  }
}
