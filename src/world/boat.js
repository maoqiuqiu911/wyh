import * as THREE from 'three';
import { Builder, propMat, makeMat, reg } from './material.js';

const HL = 3.18, OFF = -0.12; // 与海面裁剪、船行波里的船形一致
const halfW = (z) => 0.98 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs((z - OFF) / HL)), 2.7)));
const sheer = (z) => { const t = (z - OFF) / HL; return t > 0 ? 0.52 + 0.95 * Math.pow(t, 2.6) : 0.52 + 0.62 * Math.pow(-t, 2.2); };
const keel = (z) => { const t = Math.abs((z - OFF) / HL); return -0.46 + 0.9 * Math.pow(t, 5); };

/** 船壳放样：搭接船板，每一道板都有真实的厚度台阶 */
function hull(inner) {
  const NZ = 56, ST = 8, NS = ST * 3; const pos = [], uv = [], idx = [];
  const pt = (z, s, side) => { const w = halfW(z), yk = keel(z), ys = sheer(z); const f = Math.pow(1 - Math.pow(1 - s, 2.1), 1 / 2.1); const st = s * ST, lap = inner ? 0 : 0.022 * (1 - (st - Math.floor(st - 1e-6))) * Math.min(1, w * 3); let x = w * f * (0.86 + 0.14 * s) + lap - (inner ? 0.05 : 0); const y = yk + (ys - yk) * Math.pow(s, 1.25) + (inner ? 0.03 : 0); x = Math.max(0.012, x); return [x * side, y, z]; };
  for (const side of [1, -1]) { const base = pos.length / 3; for (let i = 0; i <= NZ; i++) { const t = -Math.cos(Math.PI * i / NZ); const z = OFF + HL * t * 0.999; for (let j = 0; j <= NS; j++) { const k = Math.floor(j / 3), r = j % 3; const s = Math.min(1, r === 0 ? k / ST : r === 1 ? (k + 0.5) / ST : (k + 0.999) / ST); pos.push(...pt(z, s, side)); uv.push(z, s * 1.2); } }
    const W = NS + 1; for (let i = 0; i < NZ; i++) for (let j = 0; j < NS; j++) { const a = base + i * W + j, b = a + 1, c = a + W, d = c + 1; (side > 0) !== inner ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function deck(y, z0, z1, inset) { const n = 26, pos = [], uv = [], idx = [], nor = []; for (let i = 0; i <= n; i++) { const z = z0 + (z1 - z0) * i / n; const w = Math.max(0.01, halfW(z) * (0.80 + 0.12 * y) - inset); for (const s of [-1, 1]) { pos.push(s * w, y, z); uv.push(z, s * w + 3); nor.push(0, 1, 0); } } for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g; }

const LANT = [[0.03, 0.30], [0.085, 0.285], [0.135, 0.235], [0.16, 0.17], [0.165, 0.12], [0.155, 0.06], [0.12, 0.0], [0.07, -0.03], [0.03, -0.035]];
export function lantern(B, x, y, z, s = 1, emi = 6, a = 0) { // 灯笼（v 从上到下）
  B.push(x, y - 0.13 * s, z, 0, 0, 0, s); const pts = LANT.slice().reverse(); const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), 18); B.add(g, { color: '#e8a05a', type: 5, rough: 0.7, emi, a });
  B.cyl(0.075, 0.06, 0.035, 0, 0.30, 0, { color: '#2a1408', type: 1 }); B.cyl(0.06, 0.075, 0.035, 0, -0.045, 0, { color: '#2a1408', type: 1 }); B.cyl(0.008, 0.008, 0.16, 0, 0.39, 0, { color: '#4a3018', seg: 5 });
  B.cyl(0.028, 0.006, 0.05, 0, -0.085, 0, { color: '#b01810', seg: 6 }); B.cyl(0.035, 0.012, 0.17, 0, -0.19, 0, { color: '#a01410', type: 6, seg: 8 }); B.pop();
}

export class Boat {
  constructor(G, tex) {
    this.G = G; this.root = new THREE.Group(); this.root.rotation.order = 'YXZ'; const W1 = '#7a4a28', W2 = '#54301a', W3 = '#a06a3c';
    const B = new Builder();
    B.add(hull(false), { color: W2, type: 1, rough: 0.55 }); B.add(hull(true), { color: W1, type: 1, rough: 0.75 });
    B.add(deck(0.27, -2.75, 2.35, 0.05), { color: W3, type: 1, rough: 0.7 }); B.add(deck(0.62, -2.95, -2.02, 0.03), { color: W3, type: 1, rough: 0.65 }); B.box(1.55, 0.36, 0.05, 0, 0.44, -2.02, { color: W1, type: 1 }); B.add(deck(0.72, 1.75, 2.72, 0.02), { color: W3, type: 1, rough: 0.65 }); B.box(1.25, 0.46, 0.05, 0, 0.50, 1.76, { color: W1, type: 1 });
    // 舷缘
    for (const s of [1, -1]) { const pts = []; for (let i = 0; i <= 22; i++) { const z = OFF + HL * 0.996 * (-Math.cos(Math.PI * i / 22)); pts.push([s * (halfW(z) + 0.015), sheer(z) + 0.02, z]); } B.tube(pts, 0.045, { color: '#8a5428', type: 1, rough: 0.5, n: 70, seg: 8 }); const p2 = pts.map(([x, y, z]) => [x * 1.02 + s * 0.01, y - 0.19, z]); B.tube(p2, 0.028, { color: '#3a1f10', type: 1, rough: 0.5, n: 60, seg: 6 }); }
    // 船艏柱与鹤颈灯钩
    B.tube([[0, -0.25, 2.72], [0, 0.35, 3.0], [0, 1.05, 3.14], [0, 1.72, 3.34], [0, 2.12, 3.72], [0, 2.16, 4.12], [0, 1.96, 4.34]], 0.075, { color: '#6a3c1e', type: 1, rough: 0.5, n: 48, seg: 9, taper: 0.38 });
    B.tube([[0, -0.2, -3.0], [0, 0.4, -3.22], [0, 1.05, -3.36], [0, 1.42, -3.58]], 0.07, { color: '#6a3c1e', type: 1, rough: 0.5, n: 24, seg: 8, taper: 0.5 });
    for (const y of [0.98, 1.10, 1.22]) B.cyl(0.088, 0.088, 0.05, 0, y, 3.14 + (y - 1.05) * 0.2, { color: '#b08d57', type: 4, seg: 10 });
    // 横梁与缆绳
    for (const z of [1.15, -0.05]) B.box(halfW(z) * 1.72, 0.05, 0.24, 0, 0.47, z, { color: W1, type: 1, swap: false });
    for (let i = 0; i < 4; i++) { const g = new THREE.TorusGeometry(0.17 - i * 0.012, 0.022, 6, 22); B.add(g, { color: '#b79a68', type: 4, us: 6, m: new THREE.Matrix4().compose(new THREE.Vector3(0.42, 0.30 + i * 0.036, 0.62), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), new THREE.Vector3(1, 1, 1)) }); }
    // 鱼篓与木桶
    B.push(-0.48, 0.27, 0.55, 0.4); B.lathe([[0.02, 0], [0.17, 0.01], [0.21, 0.12], [0.18, 0.27], [0.12, 0.33], [0.14, 0.37], [0.12, 0.37], [0.10, 0.31]], { color: '#a8834e', type: 2, us: 1.2, vs: 0.5, seg: 16 }); B.pop();
    B.push(0.5, 0.27, 1.32); B.lathe([[0, 0], [0.15, 0], [0.17, 0.16], [0.15, 0.33], [0.13, 0.33], [0.13, 0.28], [0, 0.28]], { color: '#6b4424', type: 1, us: 1.1, vs: 0.33, seg: 14 }); B.pop();
    // 乌篷
    { const n = 22, L = 1.55, z0 = -1.86, R = 0.86, pos = [], uv = [], idx = []; for (const o of [0, 1]) { const b = pos.length / 3; for (let i = 0; i <= 8; i++) for (let j = 0; j <= n; j++) { const a = Math.PI * j / n; const r = R - o * 0.035 + 0.02 * Math.sin(i * 2.1); pos.push(Math.cos(a) * r, 0.44 + Math.sin(a) * r * 0.92, z0 + L * i / 8); uv.push(L * i / 8, a * R); } const W = n + 1; for (let i = 0; i < 8; i++) for (let j = 0; j < n; j++) { const a = b + i * W + j; o ? idx.push(a, a + W, a + 1, a + 1, a + W, a + W + 1) : idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); B.add(g, { color: '#5c4a30', type: 2, rough: 0.8 });
      for (const z of [z0, z0 + L]) { const pts = []; for (let j = 0; j <= 14; j++) { const a = Math.PI * j / 14; pts.push([Math.cos(a) * R, 0.44 + Math.sin(a) * R * 0.92, z]); } B.tube(pts, 0.03, { color: '#8a6a3c', type: 1, n: 30, seg: 6 }); } }
    // 桅杆
    this.mastZ = 0.62; B.tube([[0, 0.1, 0.62], [0, 2.6, 0.60], [0, 5.1, 0.54], [0, 6.35, 0.50]], 0.075, { color: '#8a5a30', type: 1, rough: 0.55, n: 20, seg: 10, taper: 0.55 }); for (const y of [0.55, 0.62]) B.cyl(0.095, 0.095, 0.05, 0, y, 0.62, { color: '#b08d57', type: 4 });
    B.add(new THREE.SphereGeometry(0.06, 10, 8), { color: '#c99a45', type: 7, rough: 0.3, m: new THREE.Matrix4().makeTranslation(0, 6.4, 0.5) });
    // 支索
    const rope = (a, b, sag = 0.05) => B.tube([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag, (a[2] + b[2]) / 2], b], 0.013, { color: '#9b8258', type: 4, n: 8, seg: 4 }); rope([0, 6.1, 0.5], [0, 1.55, 3.25], 0.12); rope([0.02, 5.6, 0.52], [0.9, 0.66, 0.1], 0.05); rope([-0.02, 5.6, 0.52], [-0.9, 0.66, 0.1], 0.05);
    lantern(B, 0, 1.52, 4.36, 1.55, 9); // 船头主灯
    B.tube([[0.0, 1.35, -3.52], [0.0, 1.75, -3.72], [0.0, 1.8, -3.95]], 0.018, { color: '#4a2a14', type: 1, seg: 5 }); lantern(B, 0, 1.48, -3.96, 0.72, 3);
    this.mat = propMat(G, { noWet: true }); this.mat.uniforms.uGlow.value = 1; this.body = reg(new THREE.Mesh(B.build(), this.mat)); this.root.add(this.body);

    // 帆：竹骨硬帆，逆光时透出暖色
    this.sail = new THREE.Group(); this.sail.position.set(0, 0, 0.6); this.root.add(this.sail);
    const NU = 22, NV = 48, pos = [], uv = [], idx = []; const edge = (v) => { const y = 1.45 + v * 4.55; const lu = 0.42 - v * 0.10; const le = -(2.55 - v * 0.25 - 1.15 * Math.pow(v, 3.2)); return [y, lu, le]; };
    for (let i = 0; i <= NV; i++) for (let j = 0; j <= NU; j++) { const v = i / NV, u = j / NU; const [y, a, b] = edge(v); pos.push(0, y + (1 - v) * u * 0.10 + v * u * 0.42 * (1 - u * 0.35), a + (b - a) * u); uv.push(u, v); }
    for (let i = 0; i < NV; i++) for (let j = 0; j < NU; j++) { const a = i * (NU + 1) + j; idx.push(a, a + 1, a + NU + 1, a + 1, a + NU + 2, a + NU + 1); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); sg.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 0 ? 1 : 0)), 3)); sg.setIndex(idx); sg.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3.5, -1), 5);
    this.sailU = { uBel: { value: 0.5 }, uFlap: { value: 0.1 }, tMark: { value: tex.mark }, uHoist: { value: 1 } };
    const bel = `uniform float uBel,uFlap,uHoist; float sailX(vec2 q){ float pan=fract(q.y*6.); float b=uBel*(.62*sin(3.14159*pow(q.x,.8))*(.55+.45*sin(3.14159*min(q.y*1.05,1.))))+uBel*.10*sin(3.14159*pan)*sin(3.14159*min(1.,q.x*1.1)); b+=uFlap*(.10*sin(q.x*9.-uTime*7.+q.y*4.)*q.x+.05*sin(q.x*17.-uTime*12.3+q.y*9.)*q.x*q.x); return b; }`;
    const sailMat = makeMat(G, { side: THREE.DoubleSide, noWet: true, uniforms: this.sailU, vertHead: bel, vert: `float x0=sailX(uv); float e=.01; float xu=(sailX(uv+vec2(e,0.))-x0)/e, xv=(sailX(uv+vec2(0.,e))-x0)/e; p.x+=x0; float hy=mix(.18,1.,uHoist); p.y=1.45+(p.y-1.45)*hy; p.x+=(1.-hy)*.12*sin(uv.y*75.); n=normalize(vec3(1.,-xv/(4.55*hy),xu/2.7));`,
      fragHead: 'uniform sampler2D tMark;', frag: `vec2 u=vUv; float pan=u.y*6.; float bt=abs(fract(pan+.5)-.5)/6.*4.55; float seam=abs(fract(u.x*4.+.02)-.5); vec4 g=texture(tGrain,u*vec2(1.4,2.3)); vec4 g2=texture(tGrain,u*vec2(9.,14.)); vec3 base=mix(vec3(.62,.27,.12),vec3(.72,.40,.20),g.r); base=mix(base,vec3(.40,.15,.075),smoothstep(.55,.8,g.g)*.6); base*=.86+.28*g2.b; float mu=u.x*1.25-.10; float mi=step(0.,mu)*step(mu,1.); if(!gl_FrontFacing) mu=1.-mu; float mk=textureLod(tMark,vec2(mu,(u.y-.36)*2.05),clamp(log2(max(length(dFdx(u)),length(dFdy(u)))*300.),0.,5.)).r; mk*=mi*step(.36,u.y)*step(u.y,.36+1./2.05); base=mix(base,vec3(.045,.022,.018),mk*(.72+.3*g2.r)); float st=smoothstep(.020,.012,abs(seam-.48)); s.alb=base*(1.-.25*st); s.trans=vec3(.95,.44,.17)*(.55+.35*g.r)*(1.-mk*.8)*(1.-.35*st); float bam=smoothstep(.040,.028,bt); if(bam>0.){ s.alb=mix(s.alb,vec3(.20,.11,.05),bam); s.trans*=1.-bam; s.n=normalize(s.n+vec3(0.,(fract(pan+.5)-.5)*18.*bam,0.)); } s.rough=.85; s.n=bumpN(s.n,g2.g*.006+g.b*.01,1.);` });
    this.sailMesh = reg(new THREE.Mesh(sg, sailMat)); this.sail.add(this.sailMesh);
    const Y = new Builder(); Y.tube([[0.02, 5.92, 0.34], [0.02, 6.25, -0.7], [0.02, 6.32, -1.42]], 0.035, { color: '#7a4c26', type: 1, seg: 7 }); Y.tube([[0.02, 1.43, 0.46], [0.02, 1.47, -1.0], [0.02, 1.53, -2.2]], 0.035, { color: '#7a4c26', type: 1, seg: 7 }); this.yard = reg(new THREE.Mesh(Y.build(), this.mat)); this.sail.add(this.yard);

    // 守灯人：斗笠、蓑衣、摇橹
    const K = new Builder(); const face = '#b98660';
    K.lathe([[0.30, 0], [0.31, 0.05], [0.27, 0.35], [0.22, 0.62], [0.19, 0.80]], { color: '#2c3a4a', type: 3, us: 3, vs: 1, seg: 20 }); // 下摆
    { const g = new THREE.LatheGeometry([[0.40, 0.52], [0.385, 0.60], [0.35, 0.78], [0.30, 0.96], [0.235, 1.12], [0.14, 1.24], [0.08, 1.28]].map((p) => new THREE.Vector2(...p)), 34); K.add(g, { color: '#8d7142', type: 6, us: 4, vs: 1, fn: (v) => { const a = Math.atan2(v.z, v.x); const k = 1 + 0.05 * Math.sin(a * 11) + 0.03 * Math.sin(a * 23 + 1); v.x *= k; v.z *= k * 0.86; if (v.y < 0.62) v.y += 0.05 * Math.sin(a * 17) + 0.03 * Math.sin(a * 31); } }); }
    K.add(new THREE.SphereGeometry(0.105, 16, 12), { color: face, rough: 0.6, m: new THREE.Matrix4().makeTranslation(0, 1.40, 0.02) }); K.cyl(0.055, 0.05, 0.1, 0, 1.29, 0, { color: face }); K.add(new THREE.SphereGeometry(0.112, 14, 8, 0, 6.3, 0, 1.5), { color: '#1c130e', rough: 0.6, m: new THREE.Matrix4().makeTranslation(0, 1.415, -0.012) });
    { const g = new THREE.LatheGeometry([[0.35, 1.405], [0.345, 1.42], [0.20, 1.515], [0.085, 1.60], [0.02, 1.655], [0.0, 1.66]].map((p) => new THREE.Vector2(...p)), 30); K.add(g, { color: '#c79f5c', type: 6, us: 5, vs: 1 }); const g2 = new THREE.LatheGeometry([[0.0, 1.62], [0.2, 1.495], [0.347, 1.403]].map((p) => new THREE.Vector2(...p)), 30); K.add(g2, { color: '#7a5c30', type: 6, us: 5 }); }
    K.tube([[0.20, 1.17, 0.02], [0.33, 0.98, 0.10], [0.30, 0.86, 0.32]], 0.058, { color: '#33465a', type: 3, seg: 8 }); K.tube([[-0.20, 1.17, 0.02], [-0.20, 0.96, 0.18], [0.08, 0.90, 0.36]], 0.058, { color: '#33465a', type: 3, seg: 8 }); K.add(new THREE.SphereGeometry(0.045, 8, 6), { color: face, m: new THREE.Matrix4().makeTranslation(0.29, 0.86, 0.35) }); K.add(new THREE.SphereGeometry(0.045, 8, 6), { color: face, m: new THREE.Matrix4().makeTranslation(0.10, 0.90, 0.39) });
    K.tube([[-0.02, 1.30, 0.0], [-0.03, 1.24, -0.15], [-0.05, 1.05, -0.30], [-0.03, 0.78, -0.36]], 0.035, { color: '#a32a1c', type: 3, seg: 6 });
    this.keeper = reg(new THREE.Mesh(K.build(), this.mat)); this.keeper.position.set(-0.12, 0.62, -2.52); this.root.add(this.keeper);
    const O = new Builder(); O.tube([[0.42, 0.98, 0.62], [0.12, 0.72, -0.4], [-0.1, 0.12, -1.7], [-0.16, -0.42, -2.6]], 0.03, { color: '#7a4a26', type: 1, seg: 7 }); O.box(0.17, 0.035, 0.9, -0.165, -0.55, -2.85, { color: '#6a3e1e', type: 1, rx: -0.42 }); this.oar = reg(new THREE.Mesh(O.build(), this.mat)); this.oar.position.set(0.0, 0.62, -2.5); this.root.add(this.oar);
    this.lampLocal = new THREE.Vector3(0, 1.55, 4.36); this.tailLocal = new THREE.Vector3(0, 1.5, -3.96);
  }
}
