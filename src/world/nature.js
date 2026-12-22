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

/** 六方冰晶簇：主晶居中，小晶体向外辐射；每个晶面独立成片，顶点色记录到棱边的距离 */
export function crystalGeo(seed = 1) {
  const R = rng(seed * 137 + 5), pos = [], nor = [], col = [], mat = [], uv = [], a = new THREE.Vector3(), b = new THREE.Vector3(), M = new THREE.Matrix4();
  const face = (P, E, H) => { const Q = P.map((p) => new THREE.Vector3(...p).applyMatrix4(M)); a.subVectors(Q[1], Q[0]); b.subVectors(Q[2], Q[0]); const n = a.clone().cross(b).normalize(); for (const t of P.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) { pos.push(Q[t].x, Q[t].y, Q[t].z); nor.push(n.x, n.y, n.z); col.push(...E[t], 0); mat.push(H[t], 0, 0, 0); uv.push(0, 0); } };
  const one = (r, h) => {
    const a0 = R() * 6.28, K = []; for (let k = 0; k < 6; k++) { const t = a0 + k / 6 * 6.283 + (R() - 0.5) * 0.22, q = r * (0.84 + R() * 0.32); K.push([Math.cos(t) * q, Math.sin(t) * q, h * (0.62 + R() * 0.2)]); }
    const tx = (R() - 0.5) * r * 0.7, tz = (R() - 0.5) * r * 0.7, w = r;
    for (let k = 0; k < 6; k++) { const A = K[k], B = K[(k + 1) % 6]; face([[B[0] * 0.86, -h * 0.22, B[1] * 0.86], [A[0] * 0.86, -h * 0.22, A[1] * 0.86], [A[0], A[2], A[1]], [B[0], B[2], B[1]]], [[w, 0, h], [0, w, h], [0, w, 0], [w, 0, 0]], [0, 0, 0.7, 0.7]); face([[B[0], B[2], B[1]], [A[0], A[2], A[1]], [tx, h, tz]], [[w, 0, 0], [0, w, 0], [0, 0, w]], [0.7, 0.7, 1]); }
  };
  one(1.75, 13.5); const n = 9; for (let i = 0; i < n; i++) { const t = i / n * 6.283 + R() * 0.5, d = 1.5 + R() * 1.7, tilt = 0.22 + d * 0.13 + R() * 0.16; M.makeRotationFromEuler(new THREE.Euler(Math.sin(t) * tilt, R() * 6, -Math.cos(t) * tilt, 'XZY')).setPosition(Math.cos(t) * d, -0.2, Math.sin(t) * d); one(0.55 + R() * 0.65, (4 + R() * 5.2) * (1.15 - d * 0.12)); }
  for (let i = 0; i < 26; i++) { const t = i * 2.4 + R() * 0.8, d = 1.6 + R() * 3.4, tilt = 0.1 + d * 0.09 + R() * 0.35; M.makeRotationFromEuler(new THREE.Euler(Math.sin(t) * tilt, R() * 6, -Math.cos(t) * tilt, 'XZY')).setPosition(Math.cos(t) * d, 1.15 - d * 0.16, Math.sin(t) * d); one(0.15 + R() * 0.24, 1.5 + R() * R() * 3.2); } // 脚边的碎晶，把大晶体和冰面接起来
  const g = new THREE.BufferGeometry(); for (const [k, v, c] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 4], ['aMat', mat, 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, c)); g.computeBoundingSphere(); return g;
}
/** 冰晶：棱线高光、内部裂隙的视差、沿晶体上升的流光 */
export function crystalMat(G) {
  return makeMat(G, { uniforms: { uCore: { value: 0.1 } }, side: THREE.DoubleSide, noWet: true, fragHead: 'uniform float uCore; uniform sampler3D tNoise3;', frag: /* glsl */ `
    vec3 V=normalize(uCamPos-vP); float nv=sat(dot(N,V)); float ed=min(vC.x,min(vC.y,vC.z)); float w=max(fwidth(ed),.004); float line=smoothstep(.05+w*1.5,.0,ed); float h=sat(vP.y/13.);
    vec3 rd=refract(-V,N,.76),q=vP; float fr=0.,dust=0.; for(int i=0;i<5;i++){ q+=rd*.42; vec4 n=textureLod(tNoise3,q*vec3(.115,.047,.115),0.); vec4 m=textureLod(tNoise3,q.zyx*.21+.37,0.); float k=1.-float(i)*.16; fr+=smoothstep(.035,.0,abs(n.g-.42))*k; fr+=smoothstep(.03,.0,abs(m.b-.5))*k*.6; dust+=n.r*k; } fr=min(fr,2.2); dust*=.28;
    s.alb=mix(vec3(.05,.17,.27),vec3(.30,.50,.60),sat(fr*.35)); s.rough=.06+.10*dust; s.F0=vec3(.055); s.trans=vec3(.10,.34,.46)*(.5+dust);
    float flow=pow(.5+.5*sin(vP.y*.75-uTime*1.7+dust*5.),6.); float mid=pow(nv,1.6); vec3 c0=mix(vec3(.50,.95,1.),vec3(.05,.32,.95),sat(h*.9+(1.-nv)*.45));
    s.emi=c0*uCore*(.05+mid*exp(-h*2.1)*.55+fr*(.16+.20*(1.-h))+flow*(.05+.28*fr)+dust*.10)+mix(vec3(.35,.75,1.),vec3(.75,1.,1.),sat(uCore))*line*(.035+uCore*.42)*(1.-.5*h); s.emi+=irrAt(N)*vec3(.05,.17,.22)*(.35+fr*.6); s.ao=.7+.3*nv;` });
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
    vec3 b=pow(abs(N),vec3(4.)); b/=b.x+b.y+b.z; vec4 a=tri(tRock,vP/15.,b),d=tri(tRock,vP/3.4,b); float far=smoothstep(80.,320.,length(uCamPos-vP)); s.n=normalize(N+vec3(a.r-.5,(a.g-.5)*.6,a.b-.5)*.55+vec3(d.r-.5,d.g-.5,d.b-.5)*.30*(1.-far)); float sn=smoothstep(.40,.62,s.n.y+(a.b-.45)*.55); vec3 V=normalize(uCamPos-vP); float nv=sat(dot(s.n,V));
    float cr=smoothstep(.52,.16,a.a); float lay=.5+.5*sin(vP.y*1.15+a.b*8.+vO.x*3.); lay=smoothstep(.15,.9,lay); vec3 deep=vec3(.012,.115,.235),pale=vec3(.40,.62,.74); s.alb=mix(deep,pale,sat(.10+.62*a.b+.24*lay-.55*cr)); s.alb=mix(s.alb,vec3(.90,.93,.97),sn); s.rough=mix(.13+.22*d.b,.7,sn); s.F0=vec3(.035); s.trans=mix(vec3(.05,.34,.55)*(.5+1.1*cr),vec3(.30),sn);
    float wl=smoothstep(3.0,.0,vP.y-a.b*1.4); s.alb=mix(s.alb,vec3(.02,.24,.36),wl*.8); vec3 ir=irrAt(vec3(0.,1.,0.)); s.emi=ir*(vec3(.012,.075,.115)*(.4+1.3*cr+.6*lay)+vec3(.02,.17,.22)*wl+vec3(.05,.12,.14)*pow(1.-nv,3.))*(1.-sn); if(uCore>0.){ float r2=dot(vO.xz,vO.xz),k=exp(-r2*2.6); s.emi+=uCore*(vec3(.06,.42,.80)*k*(.45+1.1*cr+.5*lay)+vec3(.22,.75,1.)*exp(-r2*9.)*(.7+.6*a.b)+vec3(.05,.3,.5)*pow(1.-nv,2.)*.25)*(1.-.35*sn); } s.ao=mix(.42,1.,smoothstep(.12,.62,a.b))*mix(.75,1.,sat(vP.y/5.));` });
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
    if (kind) for (let i = 0; i < 5; i++) { const k = 0.42 + 0.62 * i / 4, c = T(Math.min(k, 1.02)), b = R() * 6.28, d = h * (0.30 * (1.15 - k) + 0.08) * (0.6 + R() * 0.7); c.x += Math.cos(b) * d; c.z += Math.sin(b) * d; const s = h * 0.30 * (0.75 + R() * 0.5), f = 0.8 + R() * 0.45; this.add(c, s * 1.15, s * 0.34, s * 1.15, tint.map((x) => x * f), 1, base); }
    else { // 阔叶：一圈下枝托着浑圆的树冠
      const c0 = T(1), n = 9, b0 = R() * 6.28; for (let i = 0; i < n; i++) { const up = i / (n - 1), b = b0 + i * 2.4, rr = h * 0.33 * Math.sqrt(Math.max(0, 1 - Math.pow(up * 1.55 - 0.62, 2))) * (0.75 + R() * 0.45), c = new THREE.Vector3(c0.x + Math.cos(b) * rr, p.y + h * (0.60 + 0.52 * up + (R() - 0.5) * 0.10), c0.z + Math.sin(b) * rr); const s = h * (0.27 - 0.07 * up) * (0.85 + R() * 0.35), f = 0.72 + R() * 0.35 + 0.22 * up; this.add(c, s * 1.12, s * 0.84, s * 1.12, tint.map((x) => x * f), 0, base); if (i < 3) this.trunks.push([T(0.42 + i * 0.08), T(0.5 + i * 0.08).lerp(c, 0.35), T(0.6 + i * 0.06).lerp(c, 0.7), c, h * 0.014, base]); }
    }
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
