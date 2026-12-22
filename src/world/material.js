import * as THREE from 'three';
import { HEAD, COMMON } from '../glsl/common.js';
import { SKY } from '../glsl/sky.js';
import { LIGHT } from '../glsl/light.js';

/** 统一的 PBR 材质工厂：主着色 + 阴影深度共用同一套顶点变形 */
export function makeMat(G, o) {
  const defs = (o.inst ? '#define INST\n' : '') + (o.defs || '');
  const vs = (depth) => HEAD + defs + COMMON + /* glsl */ `
    in vec3 position,normal; in vec2 uv; in vec4 color; in vec4 aMat;
    #ifdef INST
    in mat4 instanceMatrix; in vec4 aInst;
    #else
    const vec4 aInst=vec4(1.);
    #endif
    uniform mat4 modelMatrix,viewMatrix,projectionMatrix; uniform float uTime; uniform vec4 uWind;
    out vec3 vP,vN,vO; out vec2 vUv; out vec4 vC,vM,vI;
    ${o.vertHead || ''}
    void main(){
      #ifdef INST
      mat4 M=modelMatrix*instanceMatrix;
      #else
      mat4 M=modelMatrix;
      #endif
      vec3 p=position,n=normal; vUv=uv; vC=color; vM=aMat; vI=aInst; ${o.vert || ''}
      vec4 w=M*vec4(p,1.); vec3 wn=mat3(M)*(n/vec3(dot(M[0].xyz,M[0].xyz),dot(M[1].xyz,M[1].xyz),dot(M[2].xyz,M[2].xyz))); ${o.vertW || ''}
      vP=w.xyz; vN=wn; vO=p; gl_Position=projectionMatrix*viewMatrix*w; }`;
  const cut = o.cut || '';
  const uniforms = { ...G.all, ...(o.uniforms || {}) };
  const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, side: o.side ?? THREE.FrontSide, vertexShader: vs(false), alphaToCoverage: !!o.a2c,
    fragmentShader: HEAD + defs + COMMON + SKY + LIGHT + /* glsl */ `
      in vec3 vP,vN,vO; in vec2 vUv; in vec4 vC,vM,vI; out vec4 o; uniform float uClipY,uWet; uniform sampler2D tRock,tGrain; uniform vec4 uWind;
      vec3 bumpN(vec3 N,float h,float k){ vec3 dx=dFdx(vP),dy=dFdy(vP); float hx=dFdx(h)*k,hy=dFdy(h)*k; vec3 r1=cross(dy,N),r2=cross(N,dx); float det=dot(dx,r1); vec3 g=sign(det)*(hx*r1+hy*r2); return normalize(abs(det)*N-g); }
      vec4 tri(sampler2D t,vec3 p,vec3 b){ return texture(t,p.zy)*b.x+texture(t,p.xz)*b.y+texture(t,p.xy)*b.z; }
      ${o.fragHead || ''}
      void main(){ if(vP.y<uClipY) discard; ${cut} vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N; Surf s; s.alb=vec3(.5); s.n=N; s.rough=.8; s.F0=vec3(.04); s.emi=vec3(0.); s.ao=1.; s.trans=vec3(0.);
        ${o.frag}
        // 靠近水线的湿润
        float wet=max(smoothstep(.9,.05,vP.y+.35*texture(tGrain,vP.xz*.21).r-.25),uWet*.75*sat(N.y*.6+.5))*${o.noWet ? '0.' : '1.'}; s.alb*=mix(1.,.52,wet); s.rough=mix(s.rough,.22,wet*.8);
        vec3 c=shadeSurf(s,vP,gl_FragCoord.xy); c=applyFog(c,vP); if(!(c.x+c.y+c.z>=0.)) c=vec3(0.); o=vec4(min(c,vec3(3000.)),${o.a2c ? 'alpha' : '1.'}); }` });
  m.userData.depth = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, side: o.depthSide ?? THREE.DoubleSide, vertexShader: vs(true),
    fragmentShader: HEAD + `in vec3 vP,vN,vO; in vec2 vUv; in vec4 vC,vM,vI; out vec4 o; ${o.cutHead || ''} void main(){ ${o.cut ? cut.replace(/alpha/g, 'alpha') : ''} o=vec4(1.); }` });
  return m;
}
/** 网格统一注册：阴影层、反射层 */
export function reg(mesh, { cast = true, refl = true } = {}) { if (cast && mesh.material.userData.depth) { mesh.userData.depth = mesh.material.userData.depth; mesh.layers.enable(1); } if (refl) mesh.layers.enable(2); return mesh; }

const _m = new THREE.Matrix4(), _n = new THREE.Matrix3(), _v = new THREE.Vector3(), _c = new THREE.Color();
/** 把许多小零件合并成一个几何体；顶点里带颜色与材质编号 */
export class Builder {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.m = []; this.i = []; this.stack = [new THREE.Matrix4()]; }
  get top() { return this.stack[this.stack.length - 1]; }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) { const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s)); this.stack.push(this.top.clone().multiply(m)); return this; }
  pop() { this.stack.pop(); return this; }
  add(g, { color = '#888', a = 0, type = 0, rough = 0.8, emi = 0, us = 1, vs = 1, m = null, fn = null } = {}) {
    const M = m ? _m.copy(this.top).multiply(m) : _m.copy(this.top); _n.getNormalMatrix(M); const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, off = this.p.length / 3; _c.set(color); const cc = _c; // 已转为线性
    for (let i = 0; i < P.count; i++) { _v.fromBufferAttribute(P, i); if (fn) fn(_v, i); _v.applyMatrix4(M); this.p.push(_v.x, _v.y, _v.z); _v.fromBufferAttribute(N, i).applyMatrix3(_n).normalize(); this.n.push(_v.x, _v.y, _v.z); this.u.push(U ? U.getX(i) * us : 0, U ? U.getY(i) * vs : 0); this.c.push(cc.r, cc.g, cc.b, a); this.m.push(type, rough, emi, 0); }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.i.push(g.index.getX(i) + off); else for (let i = 0; i < P.count; i++) this.i.push(i + off); return this;
  }
  box(w, h, d, x, y, z, o = {}) { const g = new THREE.BoxGeometry(w, h, d); const U = g.attributes.uv, P = g.attributes.position, N = g.attributes.normal; for (let i = 0; i < P.count; i++) { const nx = Math.abs(N.getX(i)), ny = Math.abs(N.getY(i)); const px = P.getX(i), py = P.getY(i), pz = P.getZ(i); if (nx > 0.5) U.setXY(i, pz, py); else if (ny > 0.5) U.setXY(i, d > w ? pz : px, d > w ? px : pz); else U.setXY(i, px, py); if (o.swap) U.setXY(i, U.getY(i), U.getX(i)); } return this.add(g, { ...o, m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ')), new THREE.Vector3(1, 1, 1)) }); }
  cyl(r0, r1, h, x, y, z, o = {}) { const g = new THREE.CylinderGeometry(r1, r0, h, o.seg || 12, o.hs || 1, !!o.open); return this.add(g, { us: (o.seg ? 1 : 1) * 6.28 * r0, vs: h, ...o, m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ')), new THREE.Vector3(1, 1, 1)) }); }
  tube(pts, r, o = {}) { const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))); const g = new THREE.TubeGeometry(c, o.n || pts.length * 5, r, o.seg || 7, false); if (o.taper) { const P = g.attributes.position, S = (o.seg || 7) + 1; for (let i = 0; i < P.count; i++) { const k = Math.floor(i / S) / (P.count / S - 1); const q = c.getPointAt(Math.min(1, k)); const f = 1 + (o.taper - 1) * k; P.setXYZ(i, q.x + (P.getX(i) - q.x) * f, q.y + (P.getY(i) - q.y) * f, q.z + (P.getZ(i) - q.z) * f); } } return this.add(g, { us: c.getLength(), vs: 6.28 * r, ...o }); }
  lathe(pts, o = {}) { const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), o.seg || 24); return this.add(g, o); }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 4)); g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.m, 4)); g.setIndex(this.i); g.computeBoundingSphere(); return g; }
}

/** 道具通用材质：木纹、竹篷、瓦片、石砖、灯笼纸、花窗…按顶点编号切换 */
export const PROP_FRAG = /* glsl */ `
  int ty=int(vM.x+.5); vec2 u=vUv; s.alb=vC.rgb; s.rough=vM.y; vec4 g0=texture(tGrain,vO.xz*.13+vO.y*.07); float fw=max(length(dFdx(u)),length(dFdy(u))); float lit=uLit>50.?1.:smoothstep(vC.a-.6,vC.a+.35,uLit);
  if(ty==1||ty==12){ float bw=ty==1?.15:.5; float b=u.y/bw; float id=floor(b),f=fract(b); vec4 g=texture(tGrain,vec2(u.x*.16+id*.37,u.y*1.7+id*.13)); vec4 g2=texture(tGrain,vec2(u.x*.55+id*.21,u.y*6.)); float gr=g.r*.5+g2.g*.5; float sm=smoothstep(0.,.05,min(f,1.-f)); float k=smoothstep(.14,.02,fw); if(ty==12) sm=1.; s.alb*=(.62+.76*gr)*mix(.82,1.15,h11(id*3.1+1.)*(ty==1?1.:.5)); s.alb*=mix(1.,mix(.28,1.,sm),k); s.n=bumpN(N,sm*.004+gr*.003,smoothstep(.05,.012,fw)); s.rough=mix(s.rough,s.rough*.85,gr); if(ty==12) s.alb=mix(s.alb,vec3(.16,.11,.08),smoothstep(.60,.78,g2.r*.6+g0.g*.5)*.7); }
  else if(ty==2){ vec2 q=u*15.; vec2 f=fract(q),c=floor(q); float ch=mod(c.x+c.y,2.); vec2 l=ch<.5?f:f.yx; float hh=sin(l.y*3.14159)*(.75+.25*sin(l.x*3.14159)); float k=smoothstep(.09,.02,fw); float gg=texture(tGrain,ch<.5?u*vec2(.6,3.):u*vec2(3.,.6)).g; s.alb*=mix(.78,.42+.62*hh,k)*(.7+.7*gg); s.n=bumpN(N,hh*.006,smoothstep(.05,.01,fw)); float rib=smoothstep(.05,.0,abs(fract(u.x*2.1)-.5)-.015); s.alb=mix(s.alb,vec3(.16,.10,.055),rib*.7); }
  else if(ty==3){ float w=texture(tGrain,u*vec2(.35,2.2)).r; s.alb*=.72+.55*w; s.n=bumpN(N,w*.02,1.); s.trans=s.alb*.25; }
  else if(ty==4){ float a=sin((u.x*22.+u.y*30.)*3.14)*smoothstep(.03,.006,fw); s.alb*=.7+.3*a; }
  else if(ty==5){ float r=abs(fract(u.y*9.)-.5); float rib=smoothstep(.42,.48,r); float v=1.-abs(u.y-.42)*1.35; float nl=sat(dot(N,normalize(uCamPos-vP))); vec3 e=mix(vec3(1.,.30,.05),vec3(1.,.66,.26),sat(v)*nl); s.emi=e*vM.z*(.35+1.1*sat(v))*(1.-rib*.55)*(.55+.45*nl)*lit*uGlow; s.alb*=1.-rib*.5; s.trans=s.alb*.6; }
  else if(ty==6){ float a=texture(tGrain,vec2(u.x*3.,u.y*.12)).g*.6+texture(tGrain,vec2(u.x*9.,u.y*.35)).b*.4; float ring=smoothstep(.35,.5,abs(fract(u.y*7.)-.5)); s.alb*=.5+.95*a; s.alb*=1.-ring*.18; s.n=bumpN(N,a*.02,smoothstep(.2,.02,fw)); }
  else if(ty==7){ s.F0=s.alb; s.alb*=.05; float a=g0.g; s.rough=mix(s.rough,.75,smoothstep(.45,.7,a)); s.F0=mix(s.F0,vec3(.09,.12,.09),smoothstep(.5,.72,a)*.7); }
  else if(ty==8){ float cx=u.x/.30,cy=u.y/.36; float k=smoothstep(.30,.05,fw); float px=fract(cx)-.5; float cover=step(.28,abs(px)); float hh=mix(.35+.4*px*px*4.,sqrt(max(0.,1.-sq((abs(px)-.5)/.22)))*1.25,cover); float ry=fract(cy); hh+=ry*.35*(1.-cover*.4); float id=h21(floor(vec2(cx+.5*cover,cy))); s.alb*=(.55+.7*id)*mix(.45,1.1,sat(hh)); s.alb=mix(s.alb,vec3(.10,.13,.05),smoothstep(.55,.75,g0.r+.15*(1.-ry))*.6); s.n=bumpN(N,hh*.055,k); s.rough=mix(.75,s.rough,k)*mix(1.,1.5,smoothstep(.5,.7,g0.g)); s.ao=mix(1.,.55+.45*sat(hh),k); }
  else if(ty==9){ vec2 b=u/vec2(.62,.31); float row=floor(b.y); b.x+=.5*mod(row,2.); vec2 f=fract(b); float e=min(min(f.x,1.-f.x)*.62,min(f.y,1.-f.y)*.31); float jt=smoothstep(.004,.022,e); vec4 rk=texture(tRock,u*.37+h21(vec2(floor(b.x),row))*.7); float id=h21(vec2(floor(b.x),row)+3.); float k=smoothstep(.16,.02,fw); s.alb*=mix(.62,1.18,id)*(.55+.8*rk.b)*mix(1.,mix(.35,1.,jt),k); s.n=bumpN(N,jt*.018+rk.b*.03,k); s.alb=mix(s.alb,vec3(.055,.075,.03),smoothstep(.52,.72,g0.r+(1.-jt)*.12)*.75); }
  else if(ty==10){ vec2 q=u; vec2 f=abs(fract(q*vec2(5.,5.))-.5); float l1=smoothstep(.40,.44,max(f.x,f.y)); vec2 r=abs(fract(mat2(.7071,.7071,-.7071,.7071)*q*vec2(7.07))-.5); float l2=smoothstep(.42,.46,max(r.x,r.y)); float la=max(l1,l2*.85); float k=smoothstep(.22,.05,fw); la=mix(.42,la,k); s.alb=mix(vec3(.42,.36,.26),vec3(.07,.035,.02),la); float fl=.85+.15*sin(uTime*7.+vC.a*9.+vO.x)*sin(uTime*3.1+vO.z); s.emi=mix(vec3(1.,.52,.17),vec3(1.,.70,.36),sat(1.-length(fract(q)-.5)*1.2))*vM.z*(1.-la)*lit*fl*uGlow; s.n=bumpN(N,la*.02,k); }
  else if(ty==11){ vec4 rk=texture(tRock,u*.21); s.alb*=.72+.4*rk.b; s.alb=mix(s.alb,s.alb*vec3(.62,.58,.5),smoothstep(.4,.7,g0.r)); s.n=bumpN(N,rk.b*.012,1.); }
  else if(ty==13){ s.emi=vC.rgb*vM.z*lit*uGlow; }
  else if(ty==14){ vec4 rk=texture(tRock,u*.45); vec4 r2=texture(tRock,u*1.9+.3); s.alb*=.4+.9*rk.b*(.7+.6*r2.b); s.n=bumpN(N,rk.b*.05+r2.b*.012,smoothstep(.3,.03,fw)); s.alb=mix(s.alb,vec3(.05,.07,.025),smoothstep(.5,.7,g0.r)*sat(N.y+.4)*.8); }
`;
export function propMat(G, extra = {}) {
  const uniforms = { uLit: { value: 99 }, uGlow: { value: 1 }, ...(extra.uniforms || {}) };
  return makeMat(G, { side: THREE.DoubleSide, ...extra, uniforms, fragHead: 'uniform float uLit,uGlow;' + (extra.fragHead || ''), frag: (extra.inst ? PROP_FRAG.replace(/uLit/g, '(vI.x*1.7)') : PROP_FRAG) + (extra.frag || '') }); // 实例化时由 aInst.x 控制明灭
}
