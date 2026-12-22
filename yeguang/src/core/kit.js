import * as THREE from 'three';

/** 贴图层编号，对应 render/textures.js */
export const T = { plain: 0, brick: 1, plaster: 2, concrete: 3, corr: 4, siding: 5, wood: 6, tile: 7, paving: 8, asphalt: 9, shutter: 10, leaf: 11, cloth: 12, metal: 13, floor: 14, tactile: 15 };
/** 材质类型，对应 render/shaders.js 里的分支 */
export const KD = { std: 0, window: 1, sign: 2, soft: 3, road: 4, pave: 5, city: 6, lantern: 7, bulb: 8, fur: 9 };

const hex = new Map();
export function rgb(c) { if (Array.isArray(c)) return c; let v = hex.get(c); if (!v) { v = [(c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255]; hex.set(c, v); } return v; }
export const lin = (c) => rgb(c).map((x) => Math.pow(x, 2.2));
/** 材质：层、颜色、粗糙度，m 金属度，e 自发光 0..1，k 类型，g 灯组，s 随风摆动 */
export const M = (l, c, r = 0.75, o = {}) => ({ l, c: rgb(c), r, m: 0, e: 0, k: 0, g: 0, s: 0, w: 0.4, ...o });
export const glow = (c, e = 0.5, g = 0, o = {}) => M(0, c, 0.6, { e, g, ...o });

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m3 = new THREE.Matrix3();

/** 把大量简单形体合并进一个网格，同时登记体素（供全局光照）与碰撞盒 */
export class Kit {
  constructor(world) { this.w = world; this.P = []; this.N = []; this.U = []; this.C = []; this.A = []; this.Q = []; this.I = []; this.m = new THREE.Matrix4(); this.st = []; this.off = 0; }
  /** 在局部坐标系里执行 fn；ry 为绕竖直轴的角度 */
  at(x, y, z, ry, fn, rx = 0, rz = 0, s = 1) {
    this.st.push(this.m.clone()); const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry || 0, rz, 'YXZ'));
    this.m.multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s))); this._nm = null; fn(this); this.m = this.st.pop(); this._nm = null; return this;
  }
  pt(x, y, z) { return new THREE.Vector3(x, y, z).applyMatrix4(this.m); }
  dir(x, y, z) { return new THREE.Vector3(x, y, z).transformDirection(this.m); }
  vert(x, y, z, nx, ny, nz, u, v, t, tint) {
    if (!this._nm) this._nm = _m3.getNormalMatrix(this.m).clone();
    _v.set(x, y, z).applyMatrix4(this.m); _n.set(nx, ny, nz).applyMatrix3(this._nm).normalize();
    this.P.push(_v.x, _v.y, _v.z); this.N.push(_n.x * 127, _n.y * 127, _n.z * 127, 0); this.U.push(u, v);
    const c = t.c, k = tint ?? 1; this.C.push(Math.min(255, c[0] * 255 * k), Math.min(255, c[1] * 255 * k), Math.min(255, c[2] * 255 * k), t.s * 255);
    this.A.push(t.l, t.k, t.g, 0); this.Q.push(t.r * 255, t.m * 255, t.e * 255, t.w * 255); return this.P.length / 3 - 1;
  }
  tri(a, b, c) { this.I.push(a, b, c); }
  /** 四边形，逆时针；uv 默认按米 */
  quad(p, n, uv, t) { const i = p.map((q, k) => this.vert(q[0], q[1], q[2], n[0], n[1], n[2], uv[k][0], uv[k][1], t)); this.tri(i[0], i[1], i[2]); this.tri(i[0], i[2], i[3]); }
  vox(x0, y0, z0, x1, y1, z1, c, cov = 1) {
    const b = new THREE.Box3(); for (let i = 0; i < 8; i++) b.expandByPoint(this.pt(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0));
    const e = this.m.elements; const al = Math.max(Math.abs(e[0]), Math.abs(e[2])) / Math.hypot(e[0], e[1], e[2]); if (al < 0.98) cov *= 0.55; this.w.vox.push([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, c, cov]);
  }
  /** 碰撞盒（局部坐标，中心 x/z、底 y） */
  col(x, y, z, w, h, d) { const b = new THREE.Box3(); for (let i = 0; i < 8; i++) b.expandByPoint(this.pt(x + (i & 1 ? w : -w) / 2, y + (i & 2 ? h : 0), z + (i & 4 ? d : -d) / 2)); this.w.cols.push(b); return b; }
  /** 盒子：x、z 为中心，y 为底。b 倒角，col 碰撞，nv 不进体素，skip 省略的面 */
  box(x, y, z, w, h, d, t, o = {}) {
    const b = Math.min(o.b ?? 0, w * 0.45, h * 0.45, d * 0.45), X = w / 2, Z = d / 2, y0 = y, y1 = y + h, T3 = Array.isArray(t) ? t : [t, t, t]; // [侧面, 顶面, 正面]
    const sk = o.skip || '';
    const f = (key, p, n, uv, m) => { if (!sk.includes(key)) this.quad(p, n, uv, m); };
    const xa = x - X, xb = x + X, za = z - Z, zb = z + Z;
    f('f', [[xa + b, y0 + b, zb], [xb - b, y0 + b, zb], [xb - b, y1 - b, zb], [xa + b, y1 - b, zb]], [0, 0, 1], [[xa + b, y0 + b], [xb - b, y0 + b], [xb - b, y1 - b], [xa + b, y1 - b]], T3[2]);
    f('b', [[xb - b, y0 + b, za], [xa + b, y0 + b, za], [xa + b, y1 - b, za], [xb - b, y1 - b, za]], [0, 0, -1], [[-xb + b, y0 + b], [-xa - b, y0 + b], [-xa - b, y1 - b], [-xb + b, y1 - b]], T3[2]);
    f('r', [[xb, y0 + b, zb - b], [xb, y0 + b, za + b], [xb, y1 - b, za + b], [xb, y1 - b, zb - b]], [1, 0, 0], [[-zb + b, y0 + b], [-za - b, y0 + b], [-za - b, y1 - b], [-zb + b, y1 - b]], T3[0]);
    f('l', [[xa, y0 + b, za + b], [xa, y0 + b, zb - b], [xa, y1 - b, zb - b], [xa, y1 - b, za + b]], [-1, 0, 0], [[za + b, y0 + b], [zb - b, y0 + b], [zb - b, y1 - b], [za + b, y1 - b]], T3[0]);
    f('t', [[xa + b, y1, zb - b], [xb - b, y1, zb - b], [xb - b, y1, za + b], [xa + b, y1, za + b]], [0, 1, 0], [[xa + b, -zb + b], [xb - b, -zb + b], [xb - b, -za - b], [xa + b, -za - b]], T3[1]);
    f('u', [[xa + b, y0, za + b], [xb - b, y0, za + b], [xb - b, y0, zb - b], [xa + b, y0, zb - b]], [0, -1, 0], [[xa + b, za + b], [xb - b, za + b], [xb - b, zb - b], [xa + b, zb - b]], T3[1]);
    if (b > 0) {
      const s = Math.SQRT1_2, q = (p, n) => this.quad(p, n, p.map((v) => [v[0] + v[2], v[1]]), T3[0]);
      for (const a of [-1, 1]) for (const c of [-1, 1]) { // 三个方向各四条棱
        const xo = x + a * X, xi = xo - a * b, zo = z + c * Z, zi = zo - c * b, yo = c > 0 ? y1 : y0, yi = yo - c * b, yo2 = a > 0 ? y1 : y0, yi2 = yo2 - a * b;
        const e1 = [[xo, y0 + b, zi], [xi, y0 + b, zo], [xi, y1 - b, zo], [xo, y1 - b, zi]]; q(a * c > 0 ? [e1[1], e1[0], e1[3], e1[2]] : e1, [a * s, 0, c * s]);
        const e2 = [[xo, yi, za + b], [xi, yo, za + b], [xi, yo, zb - b], [xo, yi, zb - b]]; q(a * c > 0 ? e2 : [e2[1], e2[0], e2[3], e2[2]], [a * s, c * s, 0]);
        const e3 = [[xa + b, yi2, zo], [xa + b, yo2, zi], [xb - b, yo2, zi], [xb - b, yi2, zo]]; q(a * c > 0 ? [e3[3], e3[2], e3[1], e3[0]] : e3, [0, a * s, c * s]);
      }
    }
    if (!o.nv && t && !(T3[0].e > 0.02) && w * h * d > 0.004) this.vox(xa, y0, za, xb, y1, zb, T3[0].c, o.cov ?? 1);
    if (o.col) this.col(x, y, z, w, h, d); return this;
  }
  /** 从 a 到 b 的圆柱或圆台 */
  cyl(a, b, r0, r1, seg, t, o = {}) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length() || 1e-4; d.divideScalar(L); const u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), v = d.clone().cross(u), s0 = this.P.length / 3, sl = (r0 - r1) / L;
    for (let i = 0; i <= seg; i++) { const f = (i / seg) * Math.PI * 2, c = Math.cos(f), s = Math.sin(f), nx = u.x * c + v.x * s, ny = u.y * c + v.y * s, nz = u.z * c + v.z * s; for (const [q, r, h] of [[A, r0, 0], [B, r1, L]]) this.vert(q.x + nx * r, q.y + ny * r, q.z + nz * r, nx + d.x * sl, ny + d.y * sl, nz + d.z * sl, o.uv1 ? i / seg : f * Math.max(r0, r1), o.uv1 ? h / L : h, t); }
    for (let i = 0; i < seg; i++) { const k = s0 + i * 2; this.tri(k, k + 2, k + 1); this.tri(k + 1, k + 2, k + 3); }
    if (o.cap !== false) for (const [q, r, k] of [[A, r0, -1], [B, r1, 1]]) if (r > 0.004) { const c0 = this.vert(q.x, q.y, q.z, d.x * k, d.y * k, d.z * k, 0, 0, t); let pr; for (let i = 0; i <= seg; i++) { const f = (i / seg) * Math.PI * 2, c = Math.cos(f) * r, s = Math.sin(f) * r; const n = this.vert(q.x + u.x * c + v.x * s, q.y + u.y * c + v.y * s, q.z + u.z * c + v.z * s, d.x * k, d.y * k, d.z * k, c, s, t); if (i) k > 0 ? this.tri(c0, pr, n) : this.tri(c0, n, pr); pr = n; } }
    if (o.vox) this.vox(Math.min(a[0], b[0]) - r0 * 0.8, Math.min(a[1], b[1]), Math.min(a[2], b[2]) - r0 * 0.8, Math.max(a[0], b[0]) + r0 * 0.8, Math.max(a[1], b[1]), Math.max(a[2], b[2]) + r0 * 0.8, t.c, 0.8); return this;
  }
  /** 旋转体：pr 为 [半径, 高度] 列表，自下而上 */
  lathe(x, y, z, pr, seg, t, o = {}) {
    const s0 = this.P.length / 3, n = pr.length, H = pr[n - 1][1] - pr[0][1] || 1;
    for (let j = 0; j < n; j++) { const a = pr[Math.max(0, j - 1)], b = pr[Math.min(n - 1, j + 1)]; let nr = b[1] - a[1], ny = a[0] - b[0]; const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l; for (let i = 0; i <= seg; i++) { const f = (i / seg) * Math.PI * 2, c = Math.cos(f), s = Math.sin(f); this.vert(x + c * pr[j][0], y + pr[j][1], z + s * pr[j][0], c * nr, ny, s * nr, i / seg * (o.ur ?? 1), (pr[j][1] - pr[0][1]) / (o.vm ? 1 : H), t); } }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < seg; i++) { const k = s0 + j * (seg + 1) + i; this.tri(k, k + seg + 1, k + 1); this.tri(k + 1, k + seg + 1, k + seg + 2); } return this;
  }
  ball(x, y, z, r, t, seg = 10, sy = 1) { const p = []; for (let i = 0; i <= seg; i++) { const a = -Math.PI / 2 + Math.PI * i / seg; p.push([Math.cos(a) * r, (Math.sin(a) + 1) * r * sy]); } return this.lathe(x, y - r * sy, z, p, seg + 4, t); }
  /** 沿折线的管子，pts 为局部坐标 */
  tube(pts, r, seg, t) { for (let i = 0; i < pts.length - 1; i++) this.cyl(pts[i], pts[i + 1], r, r, seg, t, { cap: false }); return this; }
  /** 两点之间下垂的电线 */
  wire(a, b, sag, r, t, n = 14, seg = 4) { const p = []; for (let i = 0; i <= n; i++) { const f = i / n; p.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - sag * 4 * f * (1 - f), a[2] + (b[2] - a[2]) * f]); } this.tube(p, r, seg, t); return p; }
  /** 朝 +Z 的贴图面片，x 为中心、y 为底 */
  panel(x, y, z, w, h, rect, t, back) {
    const X = w / 2, [u0, v0, u1, v1] = rect; this.quad([[x - X, y, z], [x + X, y, z], [x + X, y + h, z], [x - X, y + h, z]], [0, 0, 1], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], t);
    if (back) this.quad([[x + X, y, z], [x - X, y, z], [x - X, y + h, z], [x + X, y + h, z]], [0, 0, -1], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], t);
  }
  geometry() {
    const g = new THREE.BufferGeometry(); const F = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n);
    g.setAttribute('position', F(this.P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.N), 4, true)); g.setAttribute('uv', F(this.U, 2));
    g.setAttribute('aC', new THREE.BufferAttribute(new Uint8Array(this.C), 4, true)); g.setAttribute('aA', new THREE.BufferAttribute(new Uint8Array(this.A), 4, false)); g.setAttribute('aQ', new THREE.BufferAttribute(new Uint8Array(this.Q), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.I), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
