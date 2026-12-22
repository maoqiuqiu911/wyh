import * as THREE from 'three';
import { FSQ_VS, HEAD, COMMON } from '../glsl/common.js';

const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

/** 全屏三角形绘制通道 */
export class Pass {
  static all = [];
  constructor(fragment, uniforms = {}, opts = {}) {
    this.uniforms = uniforms;
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FSQ_VS,
      fragmentShader: HEAD + (opts.noCommon ? '' : COMMON) + 'in vec2 vUv;\n' + fragment,
      uniforms, depthTest: false, depthWrite: false, defines: opts.defines || {},
      blending: opts.blending ?? THREE.NoBlending,
      transparent: !!opts.transparent,
    });
    if (opts.blendSrc !== undefined) {
      Object.assign(this.material, { blending: THREE.CustomBlending, blendSrc: opts.blendSrc, blendDst: opts.blendDst, blendEquation: THREE.AddEquation });
      this.material.blendSrcAlpha = opts.blendSrcAlpha ?? null; this.material.blendDstAlpha = opts.blendDstAlpha ?? null;
    }
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(this.mesh); Pass.all.push(this);
  }
  render(renderer, target = null, layer = 0) {
    renderer.setRenderTarget(target, layer);
    renderer.render(this.scene, cam);
  }
}

export function rt(w, h, o = {}) {
  const t = new THREE.WebGLRenderTarget(w, h, {
    type: o.type ?? THREE.HalfFloatType, format: o.format ?? THREE.RGBAFormat,
    minFilter: o.min ?? THREE.LinearFilter, magFilter: o.mag ?? THREE.LinearFilter,
    wrapS: o.wrapS ?? o.wrap ?? THREE.ClampToEdgeWrapping, wrapT: o.wrapT ?? o.wrap ?? THREE.ClampToEdgeWrapping,
    depthBuffer: !!o.depth, generateMipmaps: !!o.mips, count: o.count ?? 1, samples: o.samples ?? 0,
    colorSpace: THREE.NoColorSpace,
  });
  return t;
}
