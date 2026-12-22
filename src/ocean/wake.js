import * as THREE from 'three';
import { Pass, rt } from '../core/pass.js';

/** 船行波：跟随小船的二维波动方程 + 泡沫 / 荧光拖尾 */
export class Wake {
  constructor(renderer, G, n = 384, size = 84) {
    this.r = renderer; this.G = G; this.n = n; this.size = size; this.tx = size / n;
    this.a = [0, 1].map(() => rt(n, n)); this.k = 0;
    this.ox = 0; this.oz = 0; this.acc = 0;
    this.u = { tP: { value: null }, uShift: { value: new THREE.Vector2() }, uOrg: { value: new THREE.Vector2() }, uTx: { value: this.tx },
      uB0: { value: new THREE.Vector4() }, uB1: { value: new THREE.Vector4() }, uSpd: { value: 0 }, uReset: { value: 1 },
      uSp: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 1, 0)) }, uTime: G.uTime };
    this.splashes = [];
    this.pass = new Pass(/* glsl */ `
      uniform sampler2D tP; uniform vec2 uShift,uOrg; uniform float uTx,uSpd,uReset,uTime; uniform vec4 uB0,uB1,uSp[6]; out vec4 o;
      vec4 f(ivec2 p){ ivec2 s=textureSize(tP,0); if(p.x<0||p.y<0||p.x>=s.x||p.y>=s.y) return vec4(0.); return texelFetch(tP,p,0); }
      float hull(vec2 p,vec4 b){ vec2 d=p-b.xy; float x=dot(d,b.zw),y=dot(d,vec2(-b.w,b.z)); float w=.95*sqrt(max(0.,1.-pow(abs(x+.15)/3.25,2.6))); float e=w-abs(y); return abs(x+.15)>3.25?0.:smoothstep(-.12,.3,e); }
      void main(){ if(uReset>.5){ o=vec4(0.); return; }
        ivec2 q=ivec2(gl_FragCoord.xy)+ivec2(uShift); vec4 c=f(q); vec4 n=f(q+ivec2(0,1)),s=f(q-ivec2(0,1)),e=f(q+ivec2(1,0)),w=f(q-ivec2(1,0)); vec4 g=f(q+ivec2(1,1))+f(q+ivec2(-1,1))+f(q+ivec2(1,-1))+f(q+ivec2(-1,-1));
        const float dt=1./60.; float lap=((n.x+s.x+e.x+w.x)*.6667+g.x*.16667-c.x*3.3333)/(uTx*uTx); float v=c.y+lap*12.*dt; v+=((n.y+s.y+e.y+w.y)*.25-c.y)*.12; v*=.9925; // 中间一项是粘性：抹掉过于细密的同心波纹
        float h=(c.x+v*dt)*.9975;
        vec2 P=uOrg+(gl_FragCoord.xy-vec2(textureSize(tP,0))*.5)*uTx;
        float a=hull(P,uB1),b=hull(P,uB0); h+=clamp((a-b)*.34,-.12,.12); h-=a*.012*min(uSpd*.12,1.);
        vec2 d=P-uB1.xy; float x=dot(d,uB1.zw),y=dot(d,vec2(-uB1.w,uB1.z)); float edge=a*(1.-a)*4.; float spd=sat((uSpd-1.2)/8.);
        float nz=vnoise(P*3.1+uTime*1.3)*.6+vnoise(P*8.3-uTime*2.1)*.4;
        float st=exp(-sq((x+3.5)/.9))*smoothstep(1.1,.2,abs(y)); float fo=(edge*(.35+.65*smoothstep(-1.,2.8,x))+st*1.4)*spd*nz*1.9;
        float foam=max(c.z,0.); foam=mix(foam,(n.z+s.z+e.z+w.z)*.25,.10); foam=foam*exp(-dt/3.6)-dt*.012; foam=max(foam,0.)+fo*dt*5.; 
        float gl=max(c.w*exp(-dt/1.9),sat(abs(v)*.20-.10)+(a>.01?spd*.75*(.4+.9*nz):0.)); gl=mix(gl,(n.w+s.w+e.w+w.w)*.25,.05);
        for(int i=0;i<6;i++){ if(uSp[i].w!=0.){ float r=length(P-uSp[i].xy)/uSp[i].z; float k=exp(-r*r*2.); h+=k*uSp[i].w*(1.-r*r*1.4)*dt*6.; foam+=k*abs(uSp[i].w)*dt*3.*(.4+nz); gl=max(gl,k*min(1.,abs(uSp[i].w))); } }
        vec2 m=abs(gl_FragCoord.xy/vec2(textureSize(tP,0))-.5); float ed=smoothstep(.5,.44,max(m.x,m.y)); o=vec4(h*ed,v*ed,min(foam,1.6)*ed,gl*ed); }`, this.u);
    G.tWake.value = this.a[0].texture; this._prev = null;
  }
  splash(x, z, r, s, t = 0.25) { this.splashes.push({ x, z, r, s, t }); if (this.splashes.length > 6) this.splashes.shift(); }
  reset() { this._reset = true; this._prev = null; }
  update(dt, bx, bz, fx, fz, speed) {
    this.acc = Math.min(this.acc + dt, 0.05); const h = 1 / 60;
    const steps = Math.floor(this.acc / h); this.acc -= steps * h; if (!steps) return;
    const p = this._prev || { bx, bz, fx, fz };
    for (let i = 0; i < steps; i++) {
      const f0 = i / steps, f1 = (i + 1) / steps, L = (a, b, f) => a + (b - a) * f;
      const cx = Math.round((L(p.bx, bx, f1) - fx * this.size * 0.2) / this.tx), cz = Math.round((L(p.bz, bz, f1) - fz * this.size * 0.2) / this.tx);
      const u = this.u; u.uReset.value = (this._reset || !this._prev && i === 0) ? 1 : 0; this._reset = false;
      u.uShift.value.set(cx - this.ox, cz - this.oz); this.ox = cx; this.oz = cz; u.uOrg.value.set(cx * this.tx, cz * this.tx);
      u.uB0.value.set(L(p.bx, bx, f0), L(p.bz, bz, f0), L(p.fx, fx, f0), L(p.fz, fz, f0)); u.uB1.value.set(L(p.bx, bx, f1), L(p.bz, bz, f1), L(p.fx, fx, f1), L(p.fz, fz, f1)); u.uSpd.value = speed;
      for (let j = 0; j < 6; j++) { const s = this.splashes[j]; if (s) { u.uSp.value[j].set(s.x, s.z, s.r, s.s); s.t -= h; } else u.uSp.value[j].w = 0; }
      this.splashes = this.splashes.filter((s) => s.t > 0);
      u.tP.value = this.a[this.k].texture; this.k = 1 - this.k; this.pass.render(this.r, this.a[this.k]); this._prev = p;
    }
    this._prev = { bx, bz, fx, fz };
    this.G.tWake.value = this.a[this.k].texture; this.G.uWakeR.value.set(this.ox * this.tx, this.oz * this.tx, this.size, 1);
  }
}
