import * as THREE from 'three';
/**
 * 体素全局光照：整条街切成 0.25 米的格子，每格存球谐一阶的彩色入射光。
 * 先算所有灯的直接光（在体素里步进求柔和阴影），再做两次反弹，最后把墙内的格子用邻居填满。
 * 灯光变化时重算一份，再沿街道方向像波浪一样切换过去。
 */
const VS = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;
const HD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D; precision highp sampler2D;
uniform vec3 uMin,uCell; uniform ivec3 uN; uniform int uZ; uniform sampler3D tV; uniform vec3 uSky,uSkyH;
vec3 cellP(){ return uMin+(vec3(gl_FragCoord.xy,float(uZ)+.5))*uCell; }
vec3 uvw(vec3 p){ return (p-uMin)/(uCell*vec3(uN)); }
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
void put(vec3 A,vec3 R,vec3 G,vec3 B){ o0=vec4(A.r,R); o1=vec4(A.g,G); o2=vec4(A.b,B); }
`;
const DIRECT = HD + `
uniform sampler2D tL; uniform int uCount; uniform int uIdx[256]; uniform float uSpots;
float march(vec3 p,vec3 d,float D){ float T=1.; float s=max(.16,D/22.); for(float t=s*.8;t<D-.3;t+=s){ float a=textureLod(tV,uvw(p+d*t),0.).a; T*=exp(-a*s*14.); if(T<.01) return 0.; } return T; }
void main(){ vec3 p=cellP(); vec3 A=vec3(0.),R=vec3(0.),G=vec3(0.),B=vec3(0.);
  for(int k=0;k<uCount;k++){ int i=uIdx[k]; vec4 a=texelFetch(tL,ivec2(0,i),0),b=texelFetch(tL,ivec2(1,i),0),c=texelFetch(tL,ivec2(2,i),0); // a 位置+半径, b 颜色+聚光标记, c 朝向+锥角
    vec3 v=a.xyz-p; float d2=dot(v,v),D=sqrt(d2); if(D>a.w) continue; vec3 w=v/max(D,1e-3); float f=1./(d2+.09); float win=clamp(1.-pow(D/a.w,4.),0.,1.); f*=win*win;
    if(b.w>.5){ if(uSpots<.5) continue; float ca=dot(-w,c.xyz); f*=smoothstep(c.w,mix(c.w,1.,.6),ca); } else if(dot(c.xyz,c.xyz)>.1) f*=max(dot(-w,c.xyz),0.)*.92+.08;
    if(f*max(b.r,max(b.g,b.b))<2e-4) continue; f*=march(p,w,D); vec3 L=b.rgb*f; A+=L; R+=w*L.r; G+=w*L.g; B+=w*L.b; }
  put(A,R,G,B); }`;
const DILATE = HD + `uniform sampler3D t0,t1,t2; void main(){ ivec3 q=ivec3(ivec2(gl_FragCoord.xy),uZ); float a=texelFetch(tV,q,0).a; if(a<.35){ o0=texelFetch(t0,q,0); o1=texelFetch(t1,q,0); o2=texelFetch(t2,q,0); return; }
  vec4 s0=vec4(0.),s1=s0,s2=s0; float w=1e-5; for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec3 g=q+ivec3(x,y,z); if(any(lessThan(g,ivec3(0)))||any(greaterThanEqual(g,uN))) continue; float k=max(0.,1.-texelFetch(tV,g,0).a*2.)/float(1+x*x+y*y+z*z); s0+=texelFetch(t0,g,0)*k; s1+=texelFetch(t1,g,0)*k; s2+=texelFetch(t2,g,0)*k; w+=k; } o0=s0/w; o1=s1/w; o2=s2/w; }`;
const BOUNCE = HD + `uniform sampler3D t0,t1,t2; uniform float uK,uSkyK;
float ev(vec4 s,vec3 n){ return max(0.,.25*s.x+.5*dot(s.yzw,n)); }
void main(){ vec3 p=cellP(); vec3 A=vec3(0.),R=vec3(0.),G=vec3(0.),B=vec3(0.); vec3 hi=uMin+uCell*vec3(uN);
  for(int i=0;i<RAYS;i++){ float y=1.-2.*(float(i)+.5)/float(RAYS),f=float(i)*2.399963,r=sqrt(1.-y*y); vec3 w=vec3(cos(f)*r,y,sin(f)*r); vec3 L=vec3(0.); float t=.3; vec3 q=p; bool hit=false,esc=false;
    for(int s=0;s<20;s++){ vec3 n=p+w*t; if(n.y<0.){ vec3 e=p-w*(p.y/w.y); vec3 u=uvw(e+vec3(0.,.12,0.)); L=vec3(ev(textureLod(t0,u,0.),-w),ev(textureLod(t1,u,0.),-w),ev(textureLod(t2,u,0.),-w))*vec3(.13,.135,.16); hit=true; break; }
      if(n.y>hi.y||n.x<uMin.x||n.x>hi.x||n.z<uMin.z||n.z>hi.z){ esc=true; break; } vec4 v=textureLod(tV,uvw(n),0.); if(v.a>.45){ vec3 u=uvw(q); vec3 al=v.rgb/max(v.a,.01); L=vec3(ev(textureLod(t0,u,0.),-w),ev(textureLod(t1,u,0.),-w),ev(textureLod(t2,u,0.),-w))*al; hit=true; break; } q=n; t+=max(.2,t*.16); }
    if(esc) L=mix(uSkyH,uSky,sqrt(max(w.y,0.)))*step(0.,w.y)*uSkyK*3.14159; L*=uK*4./float(RAYS); // 辐亮度 E*rho/pi 乘以立体角 4pi/N
    A+=L; R+=w*L.r; G+=w*L.g; B+=w*L.b; }
  put(A,R,G,B); }`;
const COPY = HD + `uniform sampler3D t0,t1,t2; void main(){ ivec3 q=ivec3(ivec2(gl_FragCoord.xy),uZ); o0=texelFetch(t0,q,0); o1=texelFetch(t1,q,0); o2=texelFetch(t2,q,0); }`;

export class Baker {
  constructor(r, G, cell, rays) {
    this.r = r; this.G = G; const gl = this.gl = r.getContext(); this.min = [-16, 0, -124]; const size = [32, 12, 140]; this.n = size.map((s) => Math.round(s / cell)); this.cell = size.map((s, i) => s / this.n[i]); this.rays = rays;
    const mk = (fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); } gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p)); const u = {}; return { p, u: (k) => (k in u ? u[k] : (u[k] = gl.getUniformLocation(p, k))) }; };
    this.pD = mk(DIRECT); this.pI = mk(DILATE); this.pB = mk(BOUNCE.replaceAll('RAYS', String(rays))); this.pC = mk(COPY);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    this.fb = gl.createFramebuffer(); this.sets = {}; for (const k of ['a', 'b', 'x', 'y']) this.sets[k] = this._set(); this.sky = [0.028, 0.052, 0.13]; this.skyH = [0.062, 0.098, 0.21]; this.job = null; this.cur = 'a'; r.resetState();
  }
  _tex(int, fmt, type, data, filter) { const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texStorage3D(gl.TEXTURE_3D, 1, int, ...this.n); if (data) gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, ...this.n, fmt, type, data); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, filter); return t; }
  _set() { const gl = this.gl; return [0, 1, 2].map(() => { const t = this._tex(gl.RGBA16F, 0, 0, null, gl.LINEAR); const w = new THREE.Data3DTexture(null, ...this.n); w.format = THREE.RGBAFormat; w.type = THREE.HalfFloatType; w.version = 0; const p = this.r.properties.get(w); p.__webglTexture = t; p.__webglInit = true; p.__version = 0; w._gl = t; return w; }); }
  /** 盒子列表光栅化成体素：rgb 为反照率，a 为占据率 */
  voxelize(list) {
    const [nx, ny, nz] = this.n, c = this.cell, m = this.min, occ = new Float32Array(nx * ny * nz), col = new Float32Array(nx * ny * nz * 3);
    for (const [x0, y0, z0, x1, y1, z1, rgb, cov] of list) {
      const a = [(x0 - m[0]) / c[0], (y0 - m[1]) / c[1], (z0 - m[2]) / c[2]], b = [(x1 - m[0]) / c[0], (y1 - m[1]) / c[1], (z1 - m[2]) / c[2]]; const lo = a.map((v) => Math.max(0, Math.floor(v))), hi = b.map((v, i) => Math.min(this.n[i] - 1, Math.ceil(v) - 1)); const L = rgb.map((v) => Math.pow(v, 2.2) * 0.75);
      for (let k = lo[2]; k <= hi[2]; k++) { const fz = Math.min(b[2], k + 1) - Math.max(a[2], k); for (let j = lo[1]; j <= hi[1]; j++) { const fy = fz * (Math.min(b[1], j + 1) - Math.max(a[1], j)); for (let i = lo[0]; i <= hi[0]; i++) { const f = fy * (Math.min(b[0], i + 1) - Math.max(a[0], i)) * cov; if (f <= 0) continue; const q = i + nx * (j + ny * k); occ[q] += f; col[q * 3] += L[0] * f; col[q * 3 + 1] += L[1] * f; col[q * 3 + 2] += L[2] * f; } } }
    }
    const d = new Uint8Array(nx * ny * nz * 4); for (let q = 0; q < occ.length; q++) { const o = occ[q]; if (o <= 0) continue; const a = Math.min(1, o * 1.5); d[q * 4] = Math.min(255, col[q * 3] / o * a * 255); d[q * 4 + 1] = Math.min(255, col[q * 3 + 1] / o * a * 255); d[q * 4 + 2] = Math.min(255, col[q * 3 + 2] / o * a * 255); d[q * 4 + 3] = a * 255; }
    const gl = this.gl; this.tV = this._tex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, d, gl.LINEAR); this.r.resetState();
  }
  /** lights: {p, c, r, n, cone, spot, g}；gain(g) 给出每个灯组的亮度 */
  setLights(lights, gain) {
    const L = lights.filter((l) => gain(l) > 0.001).slice(0, 1024), d = new Float32Array(1024 * 4 * 4); this.active = L;
    L.forEach((l, i) => { const k = gain(l), o = i * 16; d.set([l.p.x, l.p.y, l.p.z, l.r, l.c[0] * k, l.c[1] * k, l.c[2] * k, l.spot ? 1 : 0, l.n ? l.n.x : 0, l.n ? l.n.y : 0, l.n ? l.n.z : 0, l.cone ?? 0], o); });
    const gl = this.gl; if (!this.tL) { this.tL = gl.createTexture(); } gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tL); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, 1024, 0, gl.RGBA, gl.FLOAT, d); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); this.r.resetState();
  }
  /** 安排一次重算；dst 为目标组，step() 分帧推进 */
  start(dst) { const S = []; const st = (fn) => S.push(fn); st(['D', dst, null, 1]); st(['I', 'x', dst]); st(['B', 'y', 'x', 1.15, 1]); st(['I', 'x', 'y']); st(['D', dst, null, 0]); st(['C+', dst, 'x']); st(['B', 'y', 'x', 1.15, 0]); st(['C+', dst, 'y']); st(['I', 'x', dst]); st(['C', dst, 'x']); this.job = { S, i: 0, z: 0, dst }; }
  /** 推进 n 个切片，返回是否完成 */
  step(n) {
    const J = this.job; if (!J) return true; const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.viewport(0, 0, this.n[0], this.n[1]); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.depthMask(false); gl.colorMask(true, true, true, true); gl.bindVertexArray(this.vao); let last = null;
    while (n > 0 && J.i < J.S.length) {
      const [op, dst, src, a, b] = J.S[J.i], P = op === 'D' ? this.pD : op === 'I' ? this.pI : op === 'B' ? this.pB : this.pC, u = P.u, cost = op === 'D' || op === 'B' ? 1 : 0.15;
      if (last !== J.i) { last = J.i; gl.useProgram(P.p); gl.uniform3fv(u('uMin'), this.min); gl.uniform3fv(u('uCell'), this.cell); gl.uniform3iv(u('uN'), this.n); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, this.tV); gl.uniform1i(u('tV'), 0); if (src) [0, 1, 2].forEach((k) => { gl.activeTexture(gl.TEXTURE1 + k); gl.bindTexture(gl.TEXTURE_3D, this.sets[src][k]._gl); gl.uniform1i(u('t' + k), 1 + k); }); if (op === 'D') { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.tL); gl.uniform1i(u('tL'), 4); gl.uniform1f(u('uSpots'), a); } if (op === 'B') { gl.uniform1f(u('uK'), a); gl.uniform1f(u('uSkyK'), b); gl.uniform3fv(u('uSky'), this.sky); gl.uniform3fv(u('uSkyH'), this.skyH); } if (op === 'C+') { gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE); } else gl.disable(gl.BLEND); }
      const z = J.z; for (let k = 0; k < 3; k++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, this.sets[dst][k]._gl, 0, z); if (!this._db) { this._db = 1; } gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]); gl.uniform1i(u('uZ'), z);
      if (op === 'D') { const wz = this.min[2] + (z + 0.5) * this.cell[2], id = []; this.active.forEach((l, i) => { if (Math.abs(l.p.z - wz) < l.r && id.length < 256 && (a || !l.spot)) id.push(i); }); gl.uniform1i(u('uCount'), id.length); if (id.length) gl.uniform1iv(u('uIdx'), new Int32Array(id)); }
      gl.drawArrays(gl.TRIANGLES, 0, 3); n -= cost; if (++J.z >= this.n[2]) { J.z = 0; J.i++; last = null; }
    }
    gl.disable(gl.BLEND); gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.r.resetState(); if (J.i >= J.S.length) { this.job = null; return true; } return false;
  }
  get progress() { return this.job ? (this.job.i + this.job.z / this.n[2]) / this.job.S.length : 1; }
  /** 立即算完（载入时用） */
  now(dst) { this.start(dst); while (!this.step(64)) { /* 继续 */ } }
}
