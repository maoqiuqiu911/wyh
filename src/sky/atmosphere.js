import * as THREE from 'three';
import { Pass, rt } from '../core/pass.js';

// 基于 Hillaire 2020 的物理大气：透射率 / 多次散射 / 天空视图三张查找表
export const ATM = /* glsl */ `
const float Rg=6360., Rt=6460.;
const vec3 bR=vec3(5.802,13.558,33.1)*1e-3; const vec3 bO=vec3(.650,1.881,.085)*1e-3;
uniform float uMie, uOzone;
vec3 atmDens(float h){ return vec3(exp(-max(h,0.)/8.), exp(-max(h,0.)/1.2)*uMie, max(0.,1.-abs(h-25.)/15.)*uOzone); }
vec3 atmExt(vec3 d){ return bR*d.x + vec3(8.4e-3*d.y) + bO*d.z; }
float toTop(float r,float mu){ return max(0.,-r*mu+sqrt(max(0.,r*r*(mu*mu-1.)+Rt*Rt))); }
`;
export const TRANS_SAMPLE = /* glsl */ `
uniform sampler2D tTrans;
vec3 getT(float r,float mu){
  float H=sqrt(Rt*Rt-Rg*Rg), rho=sqrt(max(0.,r*r-Rg*Rg));
  float d=toTop(r,mu), a=Rt-r, b=rho+H;
  vec2 uv=vec2((d-a)/(b-a), rho/H);
  float muH=-sqrt(max(0.,1.-sq(Rg/r)));
  return textureLod(tTrans,(uv*vec2(255.,63.)+.5)/vec2(256.,64.),0.).rgb*smoothstep(-.0075,.0075,mu-muH);
}
`;

const SKYVIEW_H = 128;

export class Atmosphere {
  constructor(G) {
    this.G = G;
    this.u = { uMie: { value: 1 }, uOzone: { value: 1 }, tTrans: { value: null }, tMS: { value: null },
      uSunDir: G.uSunDir, uMoonDir: G.uMoonDir, uSunE: { value: new THREE.Vector3(20, 19, 18) }, uMoonE: { value: new THREE.Vector3() } };
    this.trans = rt(256, 64);
    this.ms = rt(32, 32);
    this.view = rt(256, SKYVIEW_H, { count: 2, wrapS: THREE.RepeatWrapping });
    this.pTrans = new Pass(ATM + /* glsl */ `
      out vec4 o;
      void main(){ vec2 uv=(gl_FragCoord.xy-.5)/vec2(255.,63.);
        float H=sqrt(Rt*Rt-Rg*Rg), rho=H*uv.y, r=sqrt(rho*rho+Rg*Rg);
        float a=Rt-r,b=rho+H,d=a+uv.x*(b-a);
        float mu=d<=0.?1.:clamp((H*H-rho*rho-d*d)/(2.*r*d),-1.,1.);
        vec3 od=vec3(0.); const int N=48; float dt=d/float(N);
        for(int i=0;i<N;i++){ float t=(float(i)+.5)*dt; float ri=sqrt(r*r+t*t+2.*r*mu*t); od+=atmExt(atmDens(ri-Rg))*dt; }
        o=vec4(exp(-od),1.); }`, this.u);
    this.pMS = new Pass(ATM + TRANS_SAMPLE + /* glsl */ `
      out vec4 o;
      void main(){ vec2 uv=(gl_FragCoord.xy-.5)/31.; float mus=uv.x*2.-1.; float r=Rg+.01+uv.y*(Rt-Rg-.02);
        vec3 S=vec3(sqrt(max(0.,1.-mus*mus)),mus,0.); vec3 L2=vec3(0.),F=vec3(0.);
        for(int k=0;k<64;k++){ float a=(float(k)+.5)/64.; float cy=1.-2.*a; float ph=float(k)*2.399963; float sy=sqrt(max(0.,1.-cy*cy)); vec3 d=vec3(cos(ph)*sy,cy,sin(ph)*sy);
          float disc=r*r*(cy*cy-1.)+Rg*Rg; bool gnd=cy<0.&&disc>0.; float tm=gnd?(-r*cy-sqrt(disc)):toTop(r,cy);
          vec3 T=vec3(1.); float dt=tm/20.;
          for(int i=0;i<20;i++){ vec3 p=vec3(0.,r,0.)+d*((float(i)+.4)*dt); float pr=length(p); vec3 dn=atmDens(pr-Rg); vec3 e=atmExt(dn); vec3 sc=bR*dn.x+vec3(3.996e-3*dn.y);
            vec3 st=exp(-e*dt); vec3 Ts=getT(pr,dot(p,S)/pr); vec3 si=(vec3(1.)-st)/max(e,vec3(1e-9));
            L2+=T*sc*Ts*si/(4.*PI); F+=T*sc*si; T*=st; }
          if(gnd){ vec3 p=vec3(0.,r,0.)+d*tm; L2+=T*getT(Rg+.001,dot(p,S)/length(p))*max(0.,dot(normalize(p),S))*.06/PI; } }
        L2/=64.; F/=64.; o=vec4(L2/(1.-min(F,vec3(.98))),1.); }`, this.u);
    this.pView = new Pass(ATM + TRANS_SAMPLE + /* glsl */ `
      uniform sampler2D tMS; uniform vec3 uSunDir,uMoonDir,uSunE,uMoonE;
      layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
      vec3 ms(float mu,float h){ return textureLod(tMS,(vec2(mu*.5+.5,sat(h/(Rt-Rg)))*31.+.5)/32.,0.).rgb; }
      void main(){ float az=(vUv.x-.5)*TAU; float v=(gl_FragCoord.y-.5)/${(SKYVIEW_H - 1).toFixed(1)}; float el=v*v*.5*PI;
        vec3 d=vec3(cos(az)*cos(el),sin(el),sin(az)*cos(el)); float r=Rg+.15; float tm=toTop(r,d.y);
        vec3 T=vec3(1.),A=vec3(0.),M=vec3(0.),N=vec3(0.); float cs=dot(d,uSunDir),cm=dot(d,uMoonDir); float pt=0.; const int S=44;
        for(int i=0;i<S;i++){ float f=(float(i)+1.)/float(S); float t1=tm*f*f; float t=mix(pt,t1,.45); float dt=t1-pt; pt=t1;
          vec3 p=vec3(0.,r,0.)+d*t; float pr=length(p),h=pr-Rg; vec3 dn=atmDens(h); vec3 e=atmExt(dn); vec3 sr=bR*dn.x; float sm=3.996e-3*dn.y; vec3 sc=sr+sm;
          float mu=dot(p,uSunDir)/pr, mm=dot(p,uMoonDir)/pr; vec3 Ts=getT(pr,mu)*uSunE, Tm=getT(pr,mm)*uMoonE;
          vec3 st=exp(-e*dt); vec3 si=T*(vec3(1.)-st)/max(e,vec3(1e-9));
          A+=si*(sr*(phaseR(cs)*Ts+phaseR(cm)*Tm)+sc*(ms(mu,h)*uSunE+ms(mm,h)*uMoonE));
          M+=si*sm*Ts; N+=si*sm*Tm; T*=st; }
        o0=vec4(A,1.); o1=vec4(M,lum(N)); }`, this.u);
    this.u.tTrans.value = this.trans.texture; this.u.tMS.value = this.ms.texture;
    G.tSkyR.value = this.view.textures[0]; G.tSkyM.value = this.view.textures[1]; G.tTrans.value = this.trans.texture;
    G.uMie = this.u.uMie; G.uOzone = this.u.uOzone;
    this._k = '';
  }
  update(r) {
    const k = this.u.uMie.value.toFixed(3) + this.u.uOzone.value.toFixed(3);
    if (k !== this._k) { this._k = k; this.pTrans.render(r, this.trans); this.pMS.render(r, this.ms); }
    this.pView.render(r, this.view);
  }
  /** CPU 版透射率：给定高度(km)与天顶角余弦，返回 RGB */
  transmittance(h, mu, out = new THREE.Vector3()) {
    const Rg = 6360, Rt = 6460, r = Rg + h, mie = this.u.uMie.value, oz = this.u.uOzone.value;
    const muH = -Math.sqrt(Math.max(0, 1 - (Rg / r) ** 2));
    const vis = THREE.MathUtils.smoothstep(mu - muH, -0.0075, 0.0075);
    const m = Math.max(mu, muH + 0.0005);
    const D = -r * m + Math.sqrt(Math.max(0, r * r * (m * m - 1) + Rt * Rt));
    let a = 0, b = 0, c = 0; const N = 32;
    let pt = 0;
    for (let i = 0; i < N; i++) {
      const f = (i + 1) / N, t1 = D * f * f, t = (pt + t1) / 2, dt = t1 - pt; pt = t1;
      const h2 = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * m * t) - Rg);
      a += Math.exp(-h2 / 8) * dt; b += Math.exp(-h2 / 1.2) * dt; c += Math.max(0, 1 - Math.abs(h2 - 25) / 15) * dt;
    }
    const M = 8.4e-3 * mie * b;
    out.set(Math.exp(-(5.802e-3 * a + M + 0.650e-3 * oz * c)), Math.exp(-(13.558e-3 * a + M + 1.881e-3 * oz * c)), Math.exp(-(33.1e-3 * a + M + 0.085e-3 * oz * c)));
    return out.multiplyScalar(vis);
  }
}
