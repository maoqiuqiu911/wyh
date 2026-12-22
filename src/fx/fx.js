import * as THREE from 'three';
import { HEAD, COMMON } from '../glsl/common.js';
import { SKY } from '../glsl/sky.js';
import { LIGHT } from '../glsl/light.js';
import { DISP } from '../ocean/ocean.js';
import { makeMat, reg } from '../world/material.js';
import { lotusGeo, skyLanternGeo } from '../world/arch.js';
import { rng } from '../core/noise.js';

const PREMUL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };

/** 所有光点、火星、水花共用的精灵池（一次绘制） */
export class Sprites {
  constructor(G, max = 1600) {
    this.max = max; const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new Float32Array(max * 4); this.b = new Float32Array(max * 4); this.c = new Float32Array(max * 4); this.A = new THREE.InstancedBufferAttribute(this.a, 4); this.B = new THREE.InstancedBufferAttribute(this.b, 4); this.C = new THREE.InstancedBufferAttribute(this.c, 4); for (const x of [this.A, this.B, this.C]) x.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aA', this.A); g.setAttribute('aB', this.B); g.setAttribute('aC', this.C); g.instanceCount = 0;
    this.mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, ...PREMUL, uniforms: { ...G.all, tDep: { value: null } },
      vertexShader: HEAD + COMMON + `in vec3 position; in vec4 aA,aB,aC; uniform mat4 viewMatrix,projectionMatrix; out vec2 vU; out vec4 vB,vC; out float vZ; out vec3 vW; void main(){ vec4 v=viewMatrix*vec4(aA.xyz,1.); float c=cos(aC.y),s=sin(aC.y); vec2 q=mat2(c,s,-s,c)*(position.xy*vec2(1.,1.+aC.z)); if(aC.x>4.5){ vec3 l=(viewMatrix*vec4(aC.yzw,0.)).xyz; float sp=length(l.xy); vec2 d=sp>1e-3?l.xy/sp:vec2(0.,1.); v.xy+=vec2(d.y,-d.x)*position.x*aA.w+d*(position.y-.55)*(aA.w+sp*.055); } else v.xy+=q*aA.w; v.z+=min(aA.w*.5,.6); vZ=-v.z; vU=position.xy; vB=aB; vC=aC; vW=aA.xyz; gl_Position=projectionMatrix*v; }`,
      fragmentShader: HEAD + COMMON + SKY + LIGHT + `in vec2 vU; in vec4 vB,vC; in float vZ; in vec3 vW; out vec4 o; uniform sampler2D tDep,tGrain; uniform vec4 uRes; uniform vec2 uClip; float lin(float z){ return uClip.x*uClip.y/(uClip.y-min(z,1.)*(uClip.y-uClip.x)); }
      void main(){ float r=length(vU); int t=int(vC.x+.5); if(r>1.&&t!=5) discard; float sf=1.; float F=exp(-fogOD(uCamPos,vW)); vec3 c=vB.rgb;
        if(t==0){ float g=exp(-r*r*7.)*.35+.02/(r*r+.012)*(1.-r)*(1.-r); o=vec4(c*g*vB.a*F,0.); }
        else if(t==1){ vec2 a=abs(vU); float g=exp(-r*r*30.)*2.+max(0.,1.-r)*(.012/(a.x+.012)*exp(-a.y*0.)*exp(-a.y*22.)+.012/(a.y+.012)*exp(-a.x*22.)); o=vec4(c*g*vB.a*F,0.); }
        else if(t==2){ float n=texture(tGrain,vU*.23+vC.w).r; float a=smoothstep(1.,.1,r+(n-.5)*.9)*vB.a; vec3 l=(irrAt(vec3(0.,1.,0.))*.9+uKeyCol*.13)*c; for(int i=0;i<NL;i++){ if(i>=uLN) break; vec3 v=uLP[i].xyz-vW; l+=c*uLC[i]/(dot(v,v)+1.)*.16; } o=vec4(applyFog(l,vW)*a,a); }
        else if(t==3){ float g=exp(-r*r*5.); o=vec4(c*g*vB.a*F,0.); }
        else if(t==5){ float y=vU.y*.5+.5,x=vU.x; float g=exp(-x*x*(4.+7.*(1.-y)))*y*y*smoothstep(1.,.8,y)*1.6; o=vec4(mix(c,c*c*vec3(1.,.8,.7),1.-y)*g*vB.a*F,0.); }
        else { float g=smoothstep(.18,0.,abs(r-.8))*(1.-r*.2); o=vec4(c*g*vB.a*F,0.); }
        o.rgb=max(o.rgb,vec3(0.)); }` });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.layers.enable(2); this.n = 0; this.parts = []; this.R = rng(99);
  }
  begin() { this.n = 0; }
  put(x, y, z, size, r, g, b, a = 1, type = 0, rot = 0, st = 0, sd = 0) { if (this.n >= this.max) return; const i = this.n++ * 4; const A = this.a, B = this.b, C = this.c; A[i] = x; A[i + 1] = y; A[i + 2] = z; A[i + 3] = size; B[i] = r; B[i + 1] = g; B[i + 2] = b; B[i + 3] = a; C[i] = type; C[i + 1] = rot; C[i + 2] = st; C[i + 3] = sd; }
  emit(o) { if (this.parts.length < this.max - 300) this.parts.push(Object.assign({ vx: 0, vy: 0, vz: 0, t: 0, life: 1, size: 0.1, grow: 0, g: 0, drag: 0, r: 1, gg: 0.6, b: 0.25, a: 1, type: 0, rot: 0, sd: Math.random(), tgt: null, sw: 0 }, o)); }
  burst(x, y, z, n, o) { const R = Math.random; for (let i = 0; i < n; i++) { const a = R() * 6.283, u = R() * 2 - 1, s = Math.sqrt(1 - u * u), v = (o.v || 3) * (0.35 + R() * 0.8); this.emit({ x: x + (R() - 0.5) * (o.sp || 0.2), y: y + (R() - 0.5) * (o.sp || 0.2), z: z + (R() - 0.5) * (o.sp || 0.2), ...o, vx: Math.cos(a) * s * v + (o.vx || 0), vy: u * v * (o.fl ?? 1) + (o.vy || 0), vz: Math.sin(a) * s * v + (o.vz || 0), life: (o.life || 1) * (0.55 + R() * 0.8), size: (o.size || 0.1) * (0.6 + R() * 0.9), rot: R() * 6.28 }); } }
  update(dt, wx, wz) {
    const P = this.parts; let j = 0; for (let i = 0; i < P.length; i++) { const p = P[i]; p.t += dt; if (p.t >= p.life) continue; P[j++] = p; const d = Math.exp(-p.drag * dt); p.vx = p.vx * d + wx * p.sw * dt; p.vz = p.vz * d + wz * p.sw * dt; p.vy = p.vy * d - p.g * dt; if (p.tgt) { const k = Math.min(1, p.t / p.life); const f = k * k * 26 * dt; p.vx += (p.tgt.x - p.x) * f; p.vy += (p.tgt.y - p.y) * f; p.vz += (p.tgt.z - p.z) * f; const e = Math.exp(-k * 7 * dt); p.vx *= e; p.vy *= e; p.vz *= e; } p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const k = p.t / p.life, f = Math.min(1, k * 8) * (1 - k) ** (p.type === 2 ? 1.3 : 1); if (p.type === 5) this.put(p.x, p.y, p.z, p.size, p.r, p.gg, p.b, p.a * f, 5, p.vx, p.vy, p.vz); else this.put(p.x, p.y, p.z, p.size * (1 + p.grow * k), p.r, p.gg, p.b, p.a * f, p.type, p.rot + p.t * 0.3, 0, p.sd); } P.length = j;
  }
  flush() { this.g.instanceCount = this.n; for (const x of [this.A, this.B, this.C]) { x.clearUpdateRanges(); x.addUpdateRange(0, this.n * 4); x.needsUpdate = true; } }
}

/** 环绕相机的天气粒子：雨 / 雪 / 花瓣 / 流萤，完全在 GPU 上循环 */
export class Field {
  constructor(G, n = 5000) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(n * 4), R = rng(4); for (let i = 0; i < a.length; i++) a[i] = R(); g.setAttribute('aS', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n; this.n = n; this.g = g;
    this.u = { ...G.all, uMode: { value: 0 }, uAmt: { value: 0 }, uFall: { value: new THREE.Vector3() }, uBox: { value: 30 }, uCol: { value: new THREE.Vector3(1, 1, 1) } };
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, ...PREMUL, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: HEAD + COMMON + `in vec3 position; in vec4 aS; uniform mat4 viewMatrix,projectionMatrix; uniform vec3 uCamPos,uFall,uCol; uniform float uTime,uAmt,uBox; uniform int uMode; uniform vec4 uWind; out vec2 vU; out vec3 vW; out float vA; flat out vec4 vS;
        void main(){ vS=aS; vU=position.xy; vec3 v=uFall*(.75+.5*aS.w); vec3 b=vec3(uBox,uBox*.6,uBox); vec3 p=aS.xyz*b+v*uTime; if(uMode>0) p+=vec3(sin(uTime*(.6+aS.x)+aS.y*40.),sin(uTime*(.4+aS.z)+aS.x*30.)*.6,cos(uTime*(.5+aS.y)+aS.z*50.))*(uMode==3?1.4:.7); vec3 c=uCamPos+vec3(0.,b.y*.12,0.); p=mod(p-c+b*.5,b)-b*.5+c; vW=p; float d=length(p-uCamPos); vA=smoothstep(.5,2.5,d)*smoothstep(uBox*.5,uBox*.36,d)*step(aS.w*.999,uAmt); if(p.y<.02&&uMode!=0) vA=0.;
          vec3 X,Y; vec3 f=normalize(p-uCamPos); if(uMode==0){ Y=normalize(v); X=normalize(cross(Y,f)); p+=X*position.x*.008*(1.+d*.05)+Y*position.y*.42; } else { X=normalize(cross(vec3(0.,1.,0.),f)); Y=cross(f,X); if(uMode==2){ float a=uTime*(1.5+aS.x*3.)+aS.y*6.; vec3 n=normalize(vec3(sin(a),cos(a*.7),cos(a))); X=normalize(cross(n,vec3(.2,1.,.1))); Y=cross(n,X); } float s=uMode==1?.018+.022*aS.x:(uMode==2?.05+.035*aS.x:.06); p+=(X*position.x+Y*position.y*(uMode==2?.7:1.))*s; } if(vA<.003) p=vec3(0.,-1e4,0.); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: HEAD + COMMON + SKY + LIGHT + `in vec2 vU; in vec3 vW; in float vA; flat in vec4 vS; out vec4 o; uniform int uMode; uniform vec3 uCol; void main(){ vec3 l=irrAt(vec3(0.,1.,0.))+uKeyCol*.12*(uMode==0?phaseHG(dot(normalize(vW-uCamPos),uKeyDir),.6)*6.:1.); for(int i=0;i<NL;i++){ if(i>=uLN) break; vec3 v=uLP[i].xyz-vW; l+=uLC[i]/(dot(v,v)+.6)*.22; } for(int i=0;i<NB;i++){ vec3 L; l+=beamAt(i,vW,L)*.35; }
        if(uMode==0){ float a=(1.-abs(vU.x))*(1.-vU.y*vU.y)*vA*.34; o=vec4(l*uCol*a*1.5,a*.25); } else if(uMode==3){ float r=dot(vU,vU); float tw=pow(.5+.5*sin(uTime*(1.+vS.z*2.)+vS.x*60.),3.); o=vec4(uCol*exp(-r*6.)*vA*tw,0.); } else { float r=uMode==1?length(vU):max(abs(vU.x)*1.1+vU.y*vU.y*.5,abs(vU.y)); float a=smoothstep(1.,uMode==1?.2:.85,r)*vA; vec3 c=uMode==2?mix(uCol,uCol*vec3(1.1,.75,.8),vS.x):uCol; o=vec4(l*c*a,a); } }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 15; this.mesh.visible = false; this.mode = 0;
  }
  set(mode, amt, o = {}) { this.u.uMode.value = mode; this.u.uAmt.value = amt; this.mesh.visible = amt > 0.002; if (o.fall) this.u.uFall.value.fromArray(o.fall); if (o.col) this.u.uCol.value.fromArray(o.col); if (o.box) this.u.uBox.value = o.box; this.g.instanceCount = Math.max(1, Math.round(this.n * Math.min(1, amt + 0.02))); }
}

/** 水面河灯：顶点着色器直接读取海浪位移，严丝合缝地随波起伏 */
export class Lotus {
  constructor(G, list) { // list: [x,z,scale,phase]
    const n = list.length, g = lotusGeo(); this.at = new Float32Array(n * 4); const m = this.mesh = new THREE.InstancedMesh(g, Lotus.mat || (Lotus.mat = Lotus.make(G)), n); const M = new THREE.Matrix4(); list.forEach((l, i) => { M.makeRotationY(l[3] * 9).scale(new THREE.Vector3(l[2], l[2], l[2])).setPosition(l[0], 0, l[1]); m.setMatrixAt(i, M); this.at.set([0, l[3], l[4] || 0, l[2]], i * 4); }); this.attr = new THREE.InstancedBufferAttribute(this.at, 4); this.attr.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aInst', this.attr); m.computeBoundingSphere(); reg(m, { cast: false }); this.lit = new Float32Array(n); this.goal = new Float32Array(n); this.list = list;
  }
  static make(G) { return makeMat(G, { inst: true, side: THREE.DoubleSide, noWet: true, uniforms: {}, vertHead: DISP, vertW: `{ vec2 c=M[3].xz; vec3 d=dispAt(c,.35); vec2 e=vec2(.6,0.); float hx=dispAt(c+e.xy,.35).y-d.y,hz=dispAt(c+e.yx,.35).y-d.y; vec3 r=w.xyz-vec3(c.x,0.,c.y); w.xyz=vec3(c.x,0.,c.y)+d+r; w.y+=(r.x*hx+r.z*hz)/.6+wakeAt(c+d.xz).x; }`,
    frag: `int ty=int(vM.x+.5); float L=vI.x; float fl=.85+.15*sin(uTime*8.+vI.y*50.)*sin(uTime*5.3+vI.y*31.); s.alb=vC.rgb; if(ty==20){ float d=length(vO-vec3(0.,.2,0.)); float tip=sat(d*2.6-.35); s.alb=mix(vec3(.86,.58,.52),vec3(.74,.10,.20),tip); s.alb=mix(s.alb,vec3(.80,.40,.08),vI.z*.8); s.trans=s.alb*.7; vec3 e0=mix(vec3(1.,.50,.17),vec3(1.,.16,.12),tip); e0=mix(e0,vec3(1.,.42,.08),vI.z*.8); s.emi=e0*L*fl*2.6*exp(-d*3.6); } else if(ty==22){ s.emi=vec3(1.,.55,.18)*L*fl*42.*step(.01,L); s.alb=vec3(0.); if(L<.02) discard; } else if(ty==21) s.emi=vec3(1.,.5,.2)*L*1.2;` }); }
  update(dt) { let ch = false; for (let i = 0; i < this.lit.length; i++) if (this.lit[i] !== this.goal[i]) { this.lit[i] = Math.min(this.goal[i], this.lit[i] + dt * 0.9); this.at[i * 4] = this.lit[i]; ch = true; } if (ch) this.attr.needsUpdate = true; }
}

/** 孔明灯群：释放后逐盏升空，随风漂移 */
export class SkyLanterns {
  constructor(G, cx, cy, cz, n, o = {}) {
    const g = skyLanternGeo(), R = rng(o.seed || 8); const at = new Float32Array(n * 4); this.u = { uT0: { value: -1 }, uLoop: { value: o.loop || 95 }, uDrift: { value: new THREE.Vector2(o.dx ?? 0.7, o.dz ?? 0.2) } }; const mat = makeMat(G, { inst: true, side: THREE.DoubleSide, noWet: true, uniforms: this.u, vertHead: 'uniform float uT0,uLoop; uniform vec2 uDrift;',
      vert: '', vertW: `{ float t=uT0-aInst.y; vec3 c=M[3].xyz; float a=0.; if(uT0<0.||t<0.){ w.xyz=vec3(0.,-9999.,0.); } else { t=mod(t,uLoop); a=smoothstep(0.,2.5,t)*smoothstep(uLoop,uLoop-12.,t); vec3 r=(w.xyz-c)*(.15+.85*smoothstep(0.,2.,t)); float ti=.12*sin(uTime*.9+aInst.x*50.); r.x+=r.y*ti; vec3 q=c; q.y+=aInst.z*t*(1.-exp(-t*.35)); q.xz+=uDrift*t*(.5+aInst.x)+vec2(sin(t*.23+aInst.x*40.),cos(t*.19+aInst.x*70.))*(2.+t*.12); w.xyz=q+r; } vI.x=a; vI.y=aInst.x; }`,
      frag: `float h=sat(vO.y/1.55); float fl=.85+.15*sin(uTime*9.+vI.y*90.)*sin(uTime*4.7+vI.y*37.); float v=pow(1.-h,1.6); vec3 V=normalize(uCamPos-vP); float nl=abs(dot(N,V)); float seam=smoothstep(.06,.0,abs(fract(atan(vO.z,vO.x)*4./TAU+.5)-.5)); s.alb=vec3(.35,.18,.09); s.emi=mix(vec3(1.,.20,.03),vec3(1.,.50,.14),v)*(1.1+6.5*v)*(.45+.55*nl)*fl*vI.x*(1.-seam*.35); if(vO.y<.06) s.emi+=vec3(1.,.6,.22)*18.*vI.x;` });
    const m = this.mesh = new THREE.InstancedMesh(g, mat, n), M = new THREE.Matrix4(); for (let i = 0; i < n; i++) { const a = R() * 6.283, r = (o.r0 ?? 8) + Math.sqrt(R()) * (o.r || 60); const s = 0.8 + R() * 0.7; M.makeRotationY(R() * 6).scale(new THREE.Vector3(s, s, s)).setPosition(cx + Math.cos(a) * r, cy + R() * (o.hy ?? 2), cz + Math.sin(a) * r); m.setMatrixAt(i, M); at.set([R(), R() * (o.spread || 60), 1.1 + R() * 1.5, 1], i * 4); } g.setAttribute('aInst', new THREE.InstancedBufferAttribute(at, 4)); m.frustumCulled = false; m.visible = false; reg(m, { cast: false });
  }
  release(pre = 0) { this.u.uT0.value = pre; this.mesh.visible = true; }
  update(dt) { if (this.u.uT0.value >= 0) this.u.uT0.value += dt; }
}

/** 闪电：分形折线带 */
export class Lightning {
  constructor(G) { this.G = G; this.max = 560; this.g = new THREE.BufferGeometry(); this.p = new Float32Array(this.max * 12); this.s = new Float32Array(this.max * 8); this.g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); this.g.setAttribute('aS', new THREE.BufferAttribute(this.s, 2)); const ix = []; for (let i = 0; i < this.max; i++) ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2); this.g.setIndex(ix); this.u = { uI: { value: 0 } }; this.mesh = new THREE.Mesh(this.g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, ...PREMUL, side: THREE.DoubleSide, uniforms: this.u, vertexShader: HEAD + 'in vec3 position; in vec2 aS; uniform mat4 viewMatrix,projectionMatrix; out vec2 vS; void main(){ vS=aS; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', fragmentShader: HEAD + 'in vec2 vS; out vec4 o; uniform float uI; void main(){ float x=abs(vS.x); float c=exp(-x*x*50.)*34.+exp(-x*4.)*(1.-x)*1.6; o=vec4(vec3(.62,.75,1.)*c*uI*vS.y,0.); }' })); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.layers.enable(2); this.mesh.renderOrder = 10; this.t = 9; this.dir = new THREE.Vector3(); }
  /** 中点位移法生成主干与分叉，越细越淡 */
  strike(x, z, cam, top = 900) {
    const R = Math.random, seg = []; const V = (a, b, c) => new THREE.Vector3(a, b, c);
    const path = (a, b, lv, k) => { let P = [a, b]; for (let l = 0; l < lv; l++) { const Q = [P[0]]; for (let i = 0; i < P.length - 1; i++) { const d = P[i].distanceTo(P[i + 1]) * k; Q.push(P[i].clone().lerp(P[i + 1], 0.4 + R() * 0.2).add(V((R() - 0.5) * d, (R() - 0.5) * d * 0.35, (R() - 0.5) * d)), P[i + 1]); } P = Q; } return P; };
    const main = path(V(x + (R() - 0.5) * 320, top, z + (R() - 0.5) * 320), V(x, 0, z), 6, 0.42); let tr = main; for (let l = 0; l < 3; l++) { const Q = [tr[0]]; for (let i = 0; i < tr.length - 1; i++) { const A = tr[i], B = tr[i + 1], L = A.distanceTo(B); if (Math.min(A.distanceTo(cam), B.distanceTo(cam)) < 260 >> l && L > 0.8) { const d = L * 0.34; Q.push(A.clone().lerp(B, 0.4 + R() * 0.2).add(V((R() - 0.5) * d, (R() - 0.5) * d * 0.3, (R() - 0.5) * d))); } Q.push(B); } tr = Q; } // 靠近镜头的一段再细分
    tr.forEach((p, i) => { if (i) seg.push([tr[i - 1], p, 3.4, 1]); });
    const fork = (P, w, d, n, len, depth) => { for (let k = 0; k < n; k++) { const i = Math.floor(P.length * (0.12 + 0.7 * R())), a = P[i], a2 = P[Math.min(P.length - 1, i + 3)]; const dir = a2.clone().sub(a).normalize().add(V((R() - 0.5) * 1.7, -0.15, (R() - 0.5) * 1.7)).normalize(); const L = len * (0.45 + R() * 0.8); const b = path(a, a.clone().addScaledVector(dir, L), 4, 0.40); b.forEach((p, q) => { if (q) seg.push([b[q - 1], p, w * (1 - 0.7 * q / b.length), d * (1 - 0.6 * q / b.length)]); }); if (depth) fork(b, w * 0.6, d * 0.55, 2, L * 0.45, depth - 1); } };
    fork(main, 1.8, 0.45, 5, 260, 1);
    const n = Math.min(seg.length, this.max), s = V(0, 0, 0), f = V(0, 0, 0);
    for (let i = 0; i < n; i++) { const [a, b, w, d] = seg[i]; f.subVectors(a, cam); const W = w * Math.min(1.6, Math.max(0.05, f.length() / 420)); s.subVectors(b, a).cross(f).normalize().multiplyScalar(W); const o = i * 12; this.p.set([a.x - s.x, a.y - s.y, a.z - s.z, a.x + s.x, a.y + s.y, a.z + s.z, b.x - s.x, b.y - s.y, b.z - s.z, b.x + s.x, b.y + s.y, b.z + s.z], o); this.s.set([-1, d, 1, d, -1, d, 1, d], i * 8); }
    this.g.setDrawRange(0, n * 6); this.g.attributes.position.needsUpdate = true; this.g.attributes.aS.needsUpdate = true; this.t = 0; this.mesh.visible = true; this.x = x; this.z = z; this.dir.set(x - cam.x, 420, z - cam.z).normalize(); this.near = Math.hypot(x - cam.x, z - cam.z);
  }
  update(dt) { this.t += dt; const t = this.t; let i = 0; if (t < 0.9) i = Math.max(Math.exp(-t * 16), t > 0.12 ? 0.85 * Math.exp(-(t - 0.12) * 13) : 0, t > 0.30 ? 0.5 * Math.exp(-(t - 0.3) * 9) : 0); else this.mesh.visible = false; this.u.uI.value = i > 0.02 ? i : 0; const F = this.G.uFlashCol.value; const k = i * (1.6 + 2.2 * Math.exp(-(this.near || 900) / 500)); F.set(0.62 * k, 0.72 * k, 1.0 * k).multiplyScalar(1.5); this.G.uFlashDir.value.copy(this.dir.lengthSq() ? this.dir : this.G.uFlashDir.value); return i; }
}
