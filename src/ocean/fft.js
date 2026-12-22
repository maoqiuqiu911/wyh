import * as THREE from 'three';

// GPU FFT 海浪：四级联频谱（JONSWAP + 方向扩散），Stockham radix-4，全部在一张图集里并行计算
export const LEN = [420, 97, 23, 5.3];
const G0 = 9.81, TAU = Math.PI * 2;
const KB = [0, 6 * TAU / LEN[1], 6 * TAU / LEN[2], 6 * TAU / LEN[3], 1e9];

const SPEC_GLSL = /* glsl */ `
float specOne(vec2 k,float kl,vec4 w,vec2 dir){ // w: 风速, 风区(km), 涌浪度, 振幅
  float om=sqrt(9.81*kl), U=max(w.x,.5), F=w.y*1000.; float op=22.*pow(96.2361/(U*F),1./3.); float al=.076*pow(U*U/(F*9.81),.22);
  float s=om<=op?.07:.09; float r=exp(-(om-op)*(om-op)/(2.*s*s*op*op)); float S=al*96.2361/pow(om,5.)*exp(-1.25*pow(op/om,4.))*pow(3.3,r);
  float sp=om>op?9.77*pow(om/op,-2.5):6.97*pow(om/op,5.); sp+=16.*tanh(min(op/om,20.))*w.z*w.z; sp=clamp(sp,.5,60.);
  float c=dot(-k/kl,dir); float q=sp<5.?(-.000564*sp*sp*sp*sp+.00776*sp*sp*sp-.044*sp*sp+.192*sp+.163):(-4.8e-8*sp*sp*sp*sp+1.07e-5*sp*sp*sp-9.53e-4*sp*sp+5.9e-2*sp+3.93e-1);
  float D=q*pow(max(.5+.5*c,1e-5),sp); D=mix(D,.1591549,.06);
  return S*D*(.5*sqrt(9.81/kl))/kl*w.w; }
`;
function specOne(kx, kz, kl, w, dx, dz) {
  const om = Math.sqrt(G0 * kl), U = Math.max(w.x, 0.5), F = w.y * 1000, op = 22 * Math.pow(96.2361 / (U * F), 1 / 3), al = 0.076 * Math.pow(U * U / (F * G0), 0.22);
  const s = om <= op ? 0.07 : 0.09, r = Math.exp(-((om - op) ** 2) / (2 * s * s * op * op));
  const S = al * 96.2361 / om ** 5 * Math.exp(-1.25 * (op / om) ** 4) * Math.pow(3.3, r);
  let sp = om > op ? 9.77 * Math.pow(om / op, -2.5) : 6.97 * (om / op) ** 5; sp += 16 * Math.tanh(Math.min(op / om, 20)) * w.z * w.z; sp = Math.min(60, Math.max(0.5, sp));
  const c = (-kx * dx - kz * dz) / kl;
  const q = sp < 5 ? (-0.000564 * sp ** 4 + 0.00776 * sp ** 3 - 0.044 * sp * sp + 0.192 * sp + 0.163) : (-4.8e-8 * sp ** 4 + 1.07e-5 * sp ** 3 - 9.53e-4 * sp * sp + 5.9e-2 * sp + 3.93e-1);
  let D = q * Math.pow(Math.max(0.5 + 0.5 * c, 1e-5), sp); D += (0.1591549 - D) * 0.06;
  return S * D * (0.5 * Math.sqrt(G0 / kl)) / kl * w.w;
}

const VS = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;
const HD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
const float TAU=6.28318530718; uniform int uN;
`;

export class OceanFFT {
  constructor(renderer, G, N = 128) {
    this.N = N; this.r = renderer; this.G = G;
    const gl = this.gl = renderer.getContext();
    // 高斯噪声（固定种子，CPU 与 GPU 共用，保证小船浮力与画面一致）
    const M = 2 * N, g = this.gauss = new Float32Array(M * M * 2); let s = 1234567;
    const rnd = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let i = 0; i < g.length; i += 2) { const a = Math.sqrt(-2 * Math.log(1 - rnd())), b = TAU * rnd(); g[i] = a * Math.cos(b); g[i + 1] = a * Math.sin(b); }
    this.w1 = { x: 7, y: 120, z: 0.4, w: 1 }; this.d1 = { x: 1, y: 0 };
    this.w2 = { x: 9, y: 400, z: 1.0, w: 0.25 }; this.d2 = { x: 0.6, y: 0.8 };
    this.chop = 1.0; this.time = 0;
    const tex = (w, h, ifmt, fmt, type, data) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.tG = tex(M, M, gl.RG32F, gl.RG, gl.FLOAT, g);
    const f32 = () => tex(M, M, gl.RGBA32F, gl.RGBA, gl.FLOAT, null);
    this.tH0 = f32(); this.fH0 = this._fbo([this.tH0]);
    this.pp = [0, 1].map(() => { const t = [f32(), f32()]; return { t, f: this._fbo(t) }; });
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const arr = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(N) + 1, gl.RGBA16F, N, N, 4);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); return t; };
    this.D = [arr(), arr()]; this.S = arr();
    this.fA = [0, 1].map((k) => [0, 1, 2, 3].map((l) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.D[k], 0, l); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, this.S, 0, l); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (k === 0 && l === 0) { gl.clearColor(0, 0, 0, 0); } gl.clear(gl.COLOR_BUFFER_BIT); return f; }));
    const wrap = (t) => { const w = new THREE.DataArrayTexture(null, N, N, 4); const p = renderer.properties.get(w); p.__webglTexture = t; p.__webglInit = true; return w; };
    this.wD = this.D.map(wrap); this.wS = wrap(this.S);
    G.tDisp.value = this.wD[0]; G.tSlope.value = this.wS; G.uOceanN.value = N;
    const cons = `const float L[4]=float[4](${LEN.map((x) => x.toFixed(3)).join(',')}); const float KB[5]=float[5](${KB.map((x) => x.toExponential(6)).join(',')});\n`;
    this.pH0 = this._prog(cons + SPEC_GLSL + `uniform sampler2D a; uniform vec4 w1,w2; uniform vec2 d1,d2; out vec4 o;
      vec2 h0(ivec2 l,ivec2 tile,int c){ ivec2 m=ivec2(l.x<uN/2?l.x:l.x-uN,l.y<uN/2?l.y:l.y-uN); vec2 k=TAU*vec2(m)/L[c]; float kl=length(k); if(kl<KB[c]||kl>=KB[c+1]||kl<1e-4||abs(m.x)>uN/2-2||abs(m.y)>uN/2-2) return vec2(0.);
        float dk=TAU/L[c]; float s=specOne(k,kl,w1,d1)+specOne(k,kl,w2,d2); return texelFetch(a,l+tile*uN,0).xy*.5*sqrt(max(s,0.)*dk*dk)*exp(-kl*kl*1.2e-4); }
      void main(){ ivec2 p=ivec2(gl_FragCoord.xy),t=p/uN,l=p-t*uN; int c=t.x+2*t.y; o=vec4(h0(l,t,c),h0((ivec2(uN)-l)%uN,t,c)); }`, ['a', 'w1', 'w2', 'd1', 'd2']);
    this.pT = this._prog(cons + `uniform sampler2D a; uniform float t; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
      vec2 cm(vec2 a,vec2 b){ return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x); }
      void main(){ ivec2 p=ivec2(gl_FragCoord.xy),tl=p/uN,l=p-tl*uN; int c=tl.x+2*tl.y; vec2 k=TAU*vec2(l.x<uN/2?l.x:l.x-uN,l.y<uN/2?l.y:l.y-uN)/L[c]; float kl=max(length(k),1e-5);
        float w=sqrt(9.81*kl)*t; vec2 e=vec2(cos(w),sin(w)); vec4 h0=texelFetch(a,p,0); vec2 h=cm(h0.xy,e)+cm(vec2(h0.z,-h0.w),vec2(e.x,-e.y)); vec2 ih=vec2(-h.y,h.x);
        vec2 Dx=ih*k.x/kl,Dz=ih*k.y/kl,Dy=h,Dxz=-h*k.x*k.y/kl,Yx=ih*k.x,Yz=ih*k.y,Xx=-h*k.x*k.x/kl,Zz=-h*k.y*k.y/kl;
        o0=vec4(Dx.x-Dz.y,Dx.y+Dz.x,Dy.x-Dxz.y,Dy.y+Dxz.x); o1=vec4(Yx.x-Yz.y,Yx.y+Yz.x,Xx.x-Zz.y,Xx.y+Zz.x); }`, ['a', 't']);
    this.pF = this._prog(`uniform sampler2D a,b; uniform int ns,rx,ax; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
      vec4 cm(vec2 w,vec4 b){ return vec4(w.x*b.x-w.y*b.y,w.x*b.y+w.y*b.x,w.x*b.z-w.y*b.w,w.x*b.w+w.y*b.z); }
      void main(){ ivec2 p=ivec2(gl_FragCoord.xy),t=(p/uN)*uN,l=p-t; int i=ax==0?l.x:l.y; int id=(i/(rx*ns))*ns+i%ns; float g=TAU*float(i%(rx*ns))/float(rx*ns); o0=vec4(0.); o1=vec4(0.);
        for(int m=0;m<4;m++){ if(m>=rx) break; int s=id+m*(uN/rx); ivec2 q=t+(ax==0?ivec2(s,l.y):ivec2(l.x,s)); vec2 w=vec2(cos(g*float(m)),sin(g*float(m))); o0+=cm(w,texelFetch(a,q,0)); o1+=cm(w,texelFetch(b,q,0)); } }`, ['a', 'b', 'ns', 'rx', 'ax']);
    this.pA = this._prog(`uniform sampler2D a,b; uniform sampler2DArray pv; uniform int c; uniform float ch,dc; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
      void main(){ ivec2 l=ivec2(gl_FragCoord.xy); ivec2 q=l+ivec2(c%2,c/2)*uN; vec4 A=texelFetch(a,q,0),B=texelFetch(b,q,0);
        float xx=1.+ch*B.z,zz=1.+ch*B.w,xz=ch*A.w; float J=xx*zz-xz*xz; vec2 s=vec2(B.x/max(xx,.25),B.y/max(zz,.25)); s*=min(1.,2.5/max(length(s),1e-4));
        float pf=texelFetch(pv,ivec3(l,c),0).a; float br=max(0.,1.-J); o0=vec4(ch*A.x,A.z,ch*A.y,max(br,pf*dc)); o1=vec4(s,s*s); }`, ['a', 'b', 'pv', 'c', 'ch', 'dc']);
    this.radix = N === 256 ? [4, 4, 4, 4] : N === 64 ? [4, 4, 4] : [4, 4, 4, 2];
    this.k = 0; this.dirty = true;
    renderer.resetState();
  }
  _fbo(ts) { const gl = this.gl, f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); ts.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)); gl.drawBuffers(ts.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return f; }
  _prog(fs, names) {
    const gl = this.gl, p = gl.createProgram();
    for (const [ty, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, HD + fs]]) { const s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('FFT shader: ' + gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = { uN: gl.getUniformLocation(p, 'uN') }; for (const n of names) u[n] = gl.getUniformLocation(p, n); return { p, u };
  }
  _use(P, f, w, h) { const gl = this.gl; gl.useProgram(P.p); gl.uniform1i(P.u.uN, this.N); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w, h); }
  _bind(u, loc, t, tgt) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(tgt || gl.TEXTURE_2D, t); gl.uniform1i(loc, u); }
  update(dt) {
    this.time += dt; const gl = this.gl, N = this.N, M = 2 * N;
    this.r.resetState(); gl.bindVertexArray(null); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.colorMask(true, true, true, true);
    if (this.dirty) { this.dirty = false; const P = this.pH0; this._use(P, this.fH0, M, M); this._bind(0, P.u.a, this.tG);
      gl.uniform4f(P.u.w1, this.w1.x, this.w1.y, this.w1.z, this.w1.w); gl.uniform4f(P.u.w2, this.w2.x, this.w2.y, this.w2.z, this.w2.w); gl.uniform2f(P.u.d1, this.d1.x, this.d1.y); gl.uniform2f(P.u.d2, this.d2.x, this.d2.y); gl.drawArrays(gl.TRIANGLES, 0, 3); this._cpuAmps(); }
    this._use(this.pT, this.pp[0].f, M, M); this._bind(0, this.pT.u.a, this.tH0); gl.uniform1f(this.pT.u.t, this.time); gl.drawArrays(gl.TRIANGLES, 0, 3);
    let s = 0; const F = this.pF;
    for (let ax = 0; ax < 2; ax++) { let ns = 1; for (const rx of this.radix) { this._use(F, this.pp[1 - s].f, M, M); this._bind(0, F.u.a, this.pp[s].t[0]); this._bind(1, F.u.b, this.pp[s].t[1]); gl.uniform1i(F.u.ns, ns); gl.uniform1i(F.u.rx, rx); gl.uniform1i(F.u.ax, ax); gl.drawArrays(gl.TRIANGLES, 0, 3); ns *= rx; s = 1 - s; } }
    const nk = 1 - this.k, A = this.pA; const dc = Math.exp(-dt * 0.42);
    for (let c = 0; c < 4; c++) { this._use(A, this.fA[nk][c], N, N); this._bind(0, A.u.a, this.pp[s].t[0]); this._bind(1, A.u.b, this.pp[s].t[1]); this._bind(2, A.u.pv, this.D[this.k], gl.TEXTURE_2D_ARRAY); gl.uniform1i(A.u.c, c); gl.uniform1f(A.u.ch, this.chop); gl.uniform1f(A.u.dc, dc); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    this.k = nk; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.D[nk]); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.S); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.G.tDisp.value = this.wD[nk]; this.r.resetState();
  }
  /** 选出能量最大的若干长波，在 CPU 上逐项求和，用来算浮力 */
  _cpuAmps() {
    const N = this.N, all = [];
    for (let c = 0; c < 2; c++) { const L = LEN[c], dk = TAU / L, tx = c % 2, ty = c >> 1, R = Math.min(N / 2 - 2, Math.ceil(KB[c + 1] / dk));
      for (let mz = -R; mz <= R; mz++) for (let mx = -R; mx <= R; mx++) { const kx = mx * dk, kz = mz * dk, kl = Math.hypot(kx, kz); if (kl < KB[c] || kl >= KB[c + 1] || kl < 1e-4) continue;
        const S = specOne(kx, kz, kl, this.w1, this.d1.x, this.d1.y) + specOne(kx, kz, kl, this.w2, this.d2.x, this.d2.y); const a = Math.sqrt(Math.max(S, 0)) * dk * Math.exp(-kl * kl * 1.2e-4); // 2*0.5
        const ix = (mx + N) % N + tx * N, iz = (mz + N) % N + ty * N, g = (iz * 2 * N + ix) * 2; const ar = this.gauss[g] * a, ai = this.gauss[g + 1] * a; all.push([kx, kz, Math.sqrt(G0 * kl), ar, ai, ar * ar + ai * ai, kl]); } }
    all.sort((p, q) => q[5] - p[5]); const K = Math.min(260, all.length); const w = this.waves = new Float32Array(K * 7); for (let i = 0; i < K; i++) for (let j = 0; j < 5; j++) w[i * 7 + j] = all[i][j]; for (let i = 0; i < K; i++) w[i * 7 + 5] = 1 / all[i][6];
    let tot = 0; for (const a of all) tot += a[5]; this.hs = 4 * Math.sqrt(tot / 2);
  }
  _lag(x, z, o) { const w = this.waves; let h = 0, dx = 0, dz = 0; const t = this.time; for (let i = 0; i < w.length; i += 7) { const p = w[i] * x + w[i + 1] * z + w[i + 2] * t, c = Math.cos(p), s = Math.sin(p); h += w[i + 3] * c - w[i + 4] * s; const q = -(w[i + 3] * s + w[i + 4] * c) * w[i + 5]; dx += q * w[i]; dz += q * w[i + 1]; } o[0] = dx * this.chop; o[1] = h; o[2] = dz * this.chop; return o; }
  /** 世界坐标处的海面高度 */
  height(x, z) { if (!this.waves) return 0; const o = this._o || (this._o = [0, 0, 0]); let px = x, pz = z; for (let i = 0; i < 2; i++) { this._lag(px, pz, o); px = x - o[0]; pz = z - o[2]; } this._lag(px, pz, o); return o[1]; }
}
