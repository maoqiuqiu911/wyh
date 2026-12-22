import * as THREE from 'three';
import { makeMat, reg } from './material.js';
import { fbm, ridge, vn, rng, smooth, clamp, mix } from '../core/noise.js';

/** 石林：由参数化曲面加噪声生成的喀斯特峰柱，带海蚀凹槽 */
export function karstGeo({ seed = 1, R = 16, H = 48, flat = 0, U = 84, V = 58, lean = 0.12, sharp = 7, lump = 0.34 }) {
  const pos = [], idx = [], uv = [], S = seed * 17.31, Y0 = -16; const a0 = seed * 2.1;
  for (let i = 0; i <= V; i++) for (let j = 0; j <= U; j++) {
    const v = i / V, a = (j % U) / U * Math.PI * 2; const cx = Math.cos(a), cz = Math.sin(a);
    const vv = v < 0.12 ? v / 0.12 : 1; const k = v < 0.12 ? 0 : (v - 0.12) / 0.88; let y = v < 0.12 ? mix(Y0, 0, vv) : H * Math.pow(k, 0.92); let r;
    if (v < 0.12) r = R * mix(1.5, 1.04, vv); else r = R * Math.pow(Math.max(0, 1 - Math.pow(k, flat ? 16 : sharp)), flat ? 0.5 : 0.62) * mix(1.04, flat ? 0.94 : 0.74, k);
    const q = y / R; const big = fbm(cx * 0.9 + S, q * 0.55, cz * 0.9, 3), md = ridge(cx * 2.2 + S, q * 1.0 + 4, cz * 2.2, 4), fl = ridge(cx * 6 + S, q * 0.5, cz * 6 + 3, 3), led = ridge(S, q * 2.4 + big, 2.2, 2);
    r *= 1 + big * lump * 1.7 + (md - 0.2) * 0.22 + (fl - 0.25) * 0.10 + (led - 0.25) * 0.08; r *= 1 - 0.15 * Math.exp(-(((y - 1.1) / 1.5) ** 2));
    const top = smooth(0.72, 1, k); y += (fbm(cx * 1.4 * (1 - k) + S, 3, cz * 1.4 * (1 - k), 4) * H * (flat ? 0.05 : 0.16)) * top;
    const L = lean * y; pos.push(cx * r + Math.cos(a0) * L + fbm(S, q * 0.9, 1, 2) * R * 0.3 * (flat ? 0.2 : 1), y, cz * r + Math.sin(a0) * L + fbm(S + 9, q * 0.9, 5, 2) * R * 0.3 * (flat ? 0.2 : 1)); uv.push(j / U, v);
  }
  const W = U + 1; for (let i = 0; i < V; i++) for (let j = 0; j < U; j++) { const a = i * W + j, b = a + 1, c = a + W, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const N = g.attributes.normal; for (let i = 0; i <= V; i++) { const a = i * W, b = a + U; const x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z); N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); }
  g.computeBoundingSphere(); g.userData = { R, H }; return g;
}
/** 多面体切割体：冰山、礁石、冰晶 */
export function shardGeo({ seed = 1, n = 14, U = 48, V = 30, sy = 1, rough = 0.05, tall = 0 }) {
  const R = rng(seed * 991), pl = []; for (let i = 0; i < n; i++) { const a = R() * 6.283, y = (R() * 2 - 1) * (tall ? 0.45 : 0.9), s = Math.sqrt(1 - y * y); pl.push([Math.cos(a) * s, y, Math.sin(a) * s, 0.62 + R() * 0.38]); }
  const pos = [], idx = []; for (let i = 0; i <= V; i++) for (let j = 0; j <= U; j++) { const t = Math.PI * i / V, a = (j % U) / U * Math.PI * 2; const d = [Math.sin(t) * Math.cos(a), -Math.cos(t), Math.sin(t) * Math.sin(a)]; let r = 1.25; for (const p of pl) { const c = d[0] * p[0] + d[1] * p[1] + d[2] * p[2]; if (c > 0.02) r = Math.min(r, p[3] / c); } r *= 1 + rough * fbm(d[0] * 3 + seed, d[1] * 3, d[2] * 3, 4) + rough * 0.6 * ridge(d[0] * 6, d[1] * 6 + seed, d[2] * 6, 3); pos.push(d[0] * r, d[1] * r * sy, d[2] * r); }
  const W = U + 1; for (let i = 0; i < V; i++) for (let j = 0; j < U; j++) { const a = i * W + j, b = a + 1, c = a + W, e = c + 1; idx.push(a, c, b, b, c, e); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); g = g.toNonIndexed(); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}

export function rockMat(G, o = {}) {
  const u = { uVeg: { value: o.veg ?? 1 }, uTintA: { value: new THREE.Vector3(...(o.a || [0.40, 0.37, 0.33])) }, uTintB: { value: new THREE.Vector3(...(o.b || [0.22, 0.20, 0.19])) }, uMoss: { value: new THREE.Vector3(...(o.moss || [0.085, 0.115, 0.035])) }, uSnow: { value: o.snow || 0 } };
  return makeMat(G, { inst: o.inst, uniforms: u, depthSide: THREE.DoubleSide, vertW: 'vI.w=length(M[0].xyz);', fragHead: 'uniform float uVeg,uSnow; uniform vec3 uTintA,uTintB,uMoss;', frag: /* glsl */ `
    vec3 b=pow(abs(N),vec3(5.)); b/=b.x+b.y+b.z; vec3 q=vP/9.; vec4 a=tri(tRock,q,b),d=tri(tRock,vP/2.3+.37,b); vec4 g=texture(tGrain,vP.xz/60.+vP.y/90.); vec4 st=texture(tGrain,vec2(atan(vO.z,vO.x)*1.1+vI.x,vP.y*.006)); float far=smoothstep(60.,260.,length(uCamPos-vP));
    float hh=a.b*.7+d.b*.3; vec3 tn=vec3(0.); { vec2 x=(texture(tRock,q.zy).rg*2.-1.)*b.x,y=(texture(tRock,q.xz).rg*2.-1.)*b.y,z=(texture(tRock,q.xy).rg*2.-1.)*b.z; tn+=vec3(0.,x.y,x.x)+vec3(y.x,0.,y.y)+vec3(z.x,z.y,0.); vec3 q2=vP/2.3+.37; x=(texture(tRock,q2.zy).rg*2.-1.)*b.x; y=(texture(tRock,q2.xz).rg*2.-1.)*b.y; z=(texture(tRock,q2.xy).rg*2.-1.)*b.z; tn+=(vec3(0.,x.y,x.x)+vec3(y.x,0.,y.y)+vec3(z.x,z.y,0.))*.6*(1.-far); }
    s.n=normalize(N+tn*1.15); s.alb=mix(uTintB,uTintA,smoothstep(.22,.72,hh)); s.alb*=.62+.75*a.a; s.alb=mix(s.alb,uTintA*vec3(1.05,.78,.52),smoothstep(.52,.72,g.r+.12*st.r)*.55); s.alb*=mix(1.,.42,smoothstep(.46,.66,st.g*.7+st.r*.4)*(1.-b.y)); s.alb*=.8+.4*d.b; s.ao=mix(.45,1.,smoothstep(.15,.6,hh))*mix(.75,1.,sat(vP.y/6.));
    float sea=smoothstep(3.2,.4,vP.y+(g.b-.5)*2.2); s.alb=mix(s.alb,vec3(.035,.04,.03),sea*.82); s.alb=mix(s.alb,vec3(.5,.48,.42),smoothstep(.25,.0,abs(vP.y-3.0-(g.g-.5)*2.))*.16);
    float mo=smoothstep(.12,.55,s.n.y+(g.g-.5)*.6+(a.b-.5)*.35)*smoothstep(2.6,6.,vP.y)*uVeg; vec3 mc=uMoss*(.55+1.*d.b)*mix(vec3(1.),vec3(1.5,1.15,.6),g.r*g.r*1.4); s.alb=mix(s.alb,mc,mo); s.trans=mc*mo*.25; s.rough=mix(.86,.95,mo);
    if(uSnow>0.){ float sn=smoothstep(.35,.62,s.n.y+(a.b-.5)*.4)*uSnow; s.alb=mix(s.alb,vec3(.82,.86,.92),sn); s.rough=mix(s.rough,.7,sn); }` });
}
export function iceMat(G, o = {}) {
  return makeMat(G, { inst: o.inst, uniforms: { uCore: { value: 0 } }, fragHead: 'uniform float uCore;', noWet: true, frag: /* glsl */ `
    vec3 b=pow(abs(N),vec3(4.)); b/=b.x+b.y+b.z; vec4 a=tri(tRock,vP/13.,b),d=tri(tRock,vP/3.1,b); s.n=normalize(N+vec3(a.r-.5,(a.g-.5)*.6,a.b-.5)*.42+vec3(d.r-.5,d.g-.5,d.b-.5)*.18); float sn=smoothstep(.42,.72,N.y+(a.b-.45)*.5); vec3 V=normalize(uCamPos-vP); float nv=sat(dot(s.n,V)); vec3 deep=vec3(.03,.20,.34),pale=vec3(.42,.66,.78); float cr=smoothstep(.55,.2,a.a); float lay=.5+.5*sin(vP.y*1.3+a.b*7.+vO.x*3.); s.alb=mix(deep,pale,sat(.28+.5*a.b+.25*lay-.35*cr)); s.alb=mix(s.alb,vec3(.86,.90,.95),sn); s.rough=mix(.16+.2*d.b,.75,sn); s.F0=vec3(.03); s.trans=mix(vec3(.10,.42,.60),vec3(.3),sn)*(.8+.6*a.b); float wl=smoothstep(2.4,.0,vP.y); s.alb=mix(s.alb,vec3(.05,.34,.44),wl*.75); s.emi=vec3(.10,.55,.95)*(uCore+vI.x*step(1.5,vI.y))*(.15+.85*pow(1.-nv,1.5))*(.4+a.b)+irrAt(vec3(0.,1.,0.))*vec3(.03,.13,.17)*(1.-sn)*(.5+.5*lay); s.ao=.6+.4*a.b;` });
}

/** 植被：一团团叶片簇，实例化绘制 */
export class Foliage {
  constructor(G, tex) {
    this.items = []; const R = rng(5); const pos = [], nor = [], uv = [], col = [], mat = [], idx = [];
    const Q = 13; for (let k = 0; k < Q; k++) { const c = new THREE.Vector3(R() * 2 - 1, (R() * 2 - 1) * 0.8, R() * 2 - 1); if (c.length() > 1) c.normalize(); c.multiplyScalar(0.55); const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 2.4, R() * 6.283, (R() - 0.5) * 1.4)); const s = 0.62 + R() * 0.28; const b = pos.length / 3; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const v = new THREE.Vector3(x * s, y * s, 0).applyQuaternion(q).add(c); pos.push(v.x, v.y, v.z); const n = v.clone().multiplyScalar(1.2).add(new THREE.Vector3(0, 0.35, 0)).normalize(); nor.push(n.x, n.y, n.z); uv.push(x * 0.5 + 0.5, y * 0.5 + 0.5); col.push(1, 1, 1, R()); mat.push(v.length(), 0, 0, 0); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setAttribute('aMat', new THREE.Float32BufferAttribute(mat, 4)); g.setIndex(idx);
    const cut = 'float la=texture(tLeaf,vec2(vUv.x*.5+step(.5,fract(vI.w))*.5,vUv.y)).a; if(la<.42) discard;';
    this.mat = makeMat(G, { inst: true, side: THREE.DoubleSide, uniforms: { tLeaf: { value: tex.leaf } }, noWet: true, cut, cutHead: 'uniform sampler2D tLeaf;', fragHead: 'uniform sampler2D tLeaf;',
      vertW: 'float sw=sin(uTime*1.7+w.x*.31+w.z*.27)*.5+sin(uTime*3.9+w.x*.9+w.y*.7)*.25; w.xz+=uWind.xy*uWind.z*.008*sw*length(p);',
      frag: `float lv=texture(tLeaf,vec2(vUv.x*.5+step(.5,fract(vI.w))*.5,vUv.y)).r; s.n=normalize(vN); vec3 V=normalize(uCamPos-vP); if(dot(s.n,V)<0.) s.n=normalize(s.n-1.0*V*dot(s.n,V)); vec3 t=vI.rgb; s.alb=t*(.35+.85*lv)*(.8+.4*vC.a); float in_=smoothstep(.15,.95,vM.x); s.ao=mix(.28,1.,in_)*(.75+.25*sat(vN.y+.4)); s.alb*=mix(.55,1.,in_); s.trans=t*1.25*lv*in_*vec3(1.1,1.,.7); s.rough=.8;` });
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this.R = R; this.trunks = [];
  }
  /** kind: 0 阔叶 1 松针 */
  add(p, sx, sy, sz, tint, kind = 0, base = null) { const m = new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, this.R() * 6.28, 0)), new THREE.Vector3(sx, sy, sz)); if (base) m.premultiply(base); this.items.push([m, tint[0], tint[1], tint[2], kind ? 0.75 : 0.25]); }
  /** 迎客松 / 花树：弯曲树干 + 层层叶片 */
  tree(p, h, tint, kind, base, R = this.R) {
    const a = R() * 6.28, bend = 0.25 + R() * 0.35; const T = (k) => new THREE.Vector3(p.x + Math.cos(a) * bend * h * k * k, p.y + h * k, p.z + Math.sin(a) * bend * h * k * k); this.trunks.push([T(0), T(0.35), T(0.7), T(1), h * 0.035, base]);
    const n = kind ? 5 : 7; for (let i = 0; i < n; i++) { const k = kind ? 0.42 + 0.62 * i / (n - 1) : 0.62 + 0.5 * R(); const c = T(Math.min(k, 1.02)); const b = R() * 6.28, d = h * (kind ? 0.30 * (1.15 - k) + 0.08 : 0.24) * (0.6 + R() * 0.7); c.x += Math.cos(b) * d; c.z += Math.sin(b) * d; const s = h * (kind ? 0.30 : 0.25) * (0.75 + R() * 0.5); const f = 0.8 + R() * 0.45; this.add(c, s * 1.15, s * (kind ? 0.34 : 0.78), s * 1.15, tint.map((x) => x * f), kind, base); }
  }
  /** 在石峰表面撒播灌木与松树 */
  scatter(geo, base, n, trees, tints, seed, o = {}) {
    const R = rng(seed), P = geo.attributes.position, N = geo.attributes.normal; let c = 0, t = 0, it = 0; const s = o.s || 1; while ((c < n || t < trees) && it++ < 9000) { const i = Math.floor(R() * P.count), y = P.getY(i), ny = N.getY(i); if (y < (o.minY ?? 6) || ny < 0.10 + R() * 0.42) continue; const p = new THREE.Vector3(P.getX(i), y, P.getZ(i)); if (o.keep && o.keep(p)) continue; const tn = tints[Math.floor(R() * tints.length)]; if (t < trees && ny > 0.5) { this.tree(p.setY(y - 0.3), (4.5 + R() * 5) * s, tn.t, tn.k, base, R); t++; } else if (c < n) { const z = (1.1 + R() * 1.7) * s; const f = 0.65 + R() * 0.7; this.add(p, z, z * 0.72, z, (o.bush || tn.t).map((x) => x * f), 0, base); c++; } }
  }
  build(scene, wood) {
    // 按空间格子分块，便于视锥剔除
    const cells = new Map(); const v = new THREE.Vector3(); for (const it of this.items) { v.setFromMatrixPosition(it[0]); const k = Math.round(v.x / 160) + ',' + Math.round(v.z / 160); (cells.get(k) || cells.set(k, []).get(k)).push(it); }
    for (const L of cells.values()) { const g = this.geo.clone(); const at = new Float32Array(L.length * 4); const m = new THREE.InstancedMesh(g, this.mat, L.length); L.forEach((it, i) => { m.setMatrixAt(i, it[0]); at.set(it.slice(1), i * 4); }); g.setAttribute('aInst', new THREE.InstancedBufferAttribute(at, 4)); m.computeBoundingSphere(); scene.add(reg(m)); }
    const pos = [], nor = [], idx = [], uv = []; const A = new THREE.Vector3(); for (const [a, b, c, d, r, base] of this.trunks) { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a, b, c, d]), 6, r, 5); const o = pos.length / 3, P = g.attributes.position, N = g.attributes.normal; for (let i = 0; i < P.count; i++) { A.fromBufferAttribute(P, i); const k = Math.floor(i / 6) / 6; if (base) A.applyMatrix4(base); pos.push(A.x, A.y, A.z); A.fromBufferAttribute(N, i); if (base) A.transformDirection(base); nor.push(A.x, A.y, A.z); uv.push(k * 4, (i % 6) / 6); } for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + o); }
    if (pos.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); const n = pos.length / 3; const c = new Float32Array(n * 4), mt = new Float32Array(n * 4); for (let i = 0; i < n; i++) { c.set([0.10, 0.065, 0.04, 0], i * 4); mt.set([14, 0.9, 0, 0], i * 4); } g.setAttribute('color', new THREE.BufferAttribute(c, 4)); g.setAttribute('aMat', new THREE.BufferAttribute(mt, 4)); g.setIndex(idx); g.computeBoundingSphere(); scene.add(reg(new THREE.Mesh(g, wood))); }
    this.items = []; this.trunks = [];
  }
}
