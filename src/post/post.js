import * as THREE from 'three';
import { Pass, rt } from '../core/pass.js';
import { SKY } from '../glsl/sky.js';
import { LIGHT, NL, NB } from '../glsl/light.js';

const VOL = SKY + LIGHT + /* glsl */ `
uniform sampler2D tC,tZ,tHist; uniform sampler3D tNoise3; uniform vec2 uClip; uniform mat4 uInvVP; uniform vec4 uMist,uVol; uniform float uFrame,uLG[NL]; uniform vec4 uWind;
out vec4 o;
float lin(float z){ return uClip.x*uClip.y/(uClip.y-min(z,1.)*(uClip.y-uClip.x)); }
float erfa(float x){ return tanh(clamp(1.2*x,-9.,9.)); } // 限幅：部分驱动上 tanh 大参数会溢出成 NaN
void main(){
  float z=textureLod(tZ,vUv,0.).r; vec4 a=uInvVP*vec4(vUv*2.-1.,1.,1.); vec3 d=a.xyz/a.w-uCamPos; d=normalize(d); vec4 b=uInvVP*vec4(vUv*2.-1.,min(z,.9999999)*2.-1.,1.); float D=z>=1.?20000.:length(b.xyz/b.w-uCamPos);
  vec3 L=vec3(0.); float T=1.;
  #if STEPS>0
  if(uMist.x>0.){ float mx=min(D,uMist.w); float j=fract(ign(gl_FragCoord.xy)+uFrame*.618034); vec3 amb=irrAt(vec3(0.,1.,0.))*.5+fogCol(d)*.6; float c=dot(d,uKeyDir); float ph=mix(phaseHG(c,.72),phaseHG(c,.1),.45)*1.0; float pt=0.;
    for(int i=0;i<STEPS;i++){ float f=(float(i)+1.)/float(STEPS); float t1=mx*pow(f,1.7); float t=mix(pt,t1,j); float dt=t1-pt; pt=t1; vec3 p=uCamPos+d*t; if(p.y>uMist.y*5.||p.y<-2.) continue;
      vec3 q=p*vec3(.011,.022,.011)+vec3(uWind.x,0.,uWind.y)*uTime*-.012; float n=textureLod(tNoise3,q*.55,0.).r*.6+textureLod(tNoise3,q*1.7+.4,0.).g*.4; n=smoothstep(uVol.x,uVol.x+.38,n);
      float de=uMist.x*exp(-max(p.y,0.)/uMist.y)*n; if(de<1e-5) continue; float sh=1.; vec3 q1=(uShM1*vec4(p,1.)).xyz; if(uShP.w>.5&&all(lessThan(abs(q1-.5),vec3(.495)))) sh=textureLod(tSh1,vec3(q1.xy,q1.z-.001),0.);
      vec3 S=uKeyCol*sh*ph+amb; for(int k=0;k<NL;k++){ if(k>=uLN) break; vec3 v=uLP[k].xyz-p; S+=uLC[k]*.08/(dot(v,v)+uLP[k].w*uLP[k].w*2.+.6); }
      float st=exp(-de*dt); L+=T*S*(1.-st); T*=st; } }
  #endif
  // 点光辉光：解析积分
  for(int k=0;k<NL;k++){ if(k>=uLN) break; vec3 v=uLP[k].xyz-uCamPos; float tp=dot(v,d); float h=sqrt(max(dot(v,v)-tp*tp,0.)+sq(uLP[k].w*.8)+.02); float g=(atan((D-tp)/h)+atan(tp/h))/h; float hr=uLP[k].w*3.+3.; L+=uLC[k]*uLG[k]*g*uVol.y*(.045+.955/(1.+sq(h/hr)))*exp(-uFog.x*length(v)*1.2); }
  // 灯塔光束：高斯截面解析积分，无噪点
  for(int k=0;k<NB;k++){ if(uBD[k].w<=.001) continue; vec3 A=uBP[k].xyz,X=uBD[k].xyz; vec3 w0=uCamPos-A; float bb=dot(d,X),dd=dot(d,w0),e=dot(X,w0); float den=max(1.-bb*bb,1e-4); float t=(bb*e-dd)/den; float s=(e-bb*dd)/den; t=clamp(t,0.,min(D,9000.)); s=dot(uCamPos+d*t-A,X); vec3 p=uCamPos+d*t; float del=length(p-(A+X*s)); float wd=1.3+abs(s)*sqrt(1./sq(uBP[k].w)-1.)*.85; float sp=sqrt(den); float st=min(wd/max(sp,.02),500.);
    float ca=dot(-d,X)*sign(s); float ph=.55+9.*pow(sat(ca),24.)+1.2*pow(sat(ca),4.); float n=textureLod(tNoise3,p*.006+vec3(uTime*.004,0.,uTime*.003),0.).r; float n2=textureLod(tNoise3,p*.021+vec3(uTime*.012,0.,0.),0.).g; n=.35+1.1*smoothstep(.2,.95,n*.65+n2*.45);
    float oc=.5*(erfa((D-t)/st)+erfa(t/st+.02)); float dq=sq(del/wd); float I=(exp(-dq*1.1)*.55+exp(-dq*7.)*.75)*st*(3.2/(wd*wd+6.))*(.18+.82*exp(-abs(s)/210.))*sat(oc)*ph*n; L+=uBC[k]*uBD[k].w*I*uVol.z*exp(-fogOD(uCamPos,p)*.55); }
  o=vec4(max(L,vec3(0.)),T);
}`;

const TONE = /* glsl */ `
vec3 agx(vec3 v,vec4 gr){ const mat3 A=mat3(0.842479062253094,0.0423282422610123,0.0423756549057051,0.0784335999999992,0.878468636469772,0.0784336,0.0792237451477643,0.0791661274605434,0.879142973793104);
  const mat3 B=mat3(1.19687900512017,-0.0528968517574562,-0.0529716355144438,-0.0980208811401368,1.15190312990417,-0.0980434501171241,-0.0990297440797205,-0.0989611768448433,1.15107367264116);
  v=A*max(v,vec3(1e-7)); v=clamp((log2(v)+12.47393)/16.5,0.,1.); vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232; v=max(v,0.);
  float l=lum(v); v=pow(v,vec3(gr.y)); v=l+gr.x*(v-l); v=max(v,0.); return clamp(B*v,0.,1.); }
`;

export class Post {
  constructor(r, G, q) {
    this.r = r; this.G = G; this.q = q; const A = G.all;
    this.grade = { value: new THREE.Vector4(1.25, 1.12, 0, 0) }; this.expo = { value: new THREE.Vector4(0.16, 0.05, 8, 1.6) };
    this.shT = { value: new THREE.Vector3(1, 1, 1) }; this.hiT = { value: new THREE.Vector3(1, 1, 1) };
    this.vig = { value: 0.32 }; this.fade = { value: 0 }; this.dof = { value: new THREE.Vector4(12, 0, 0, 0) };
    this.u = { ...A, tC: { value: null }, tZ: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uMist: { value: new THREE.Vector4(0, 12, 0, 420) }, uVol: { value: new THREE.Vector4(0.45, 0.012, 0.02, 0) }, uFrame: { value: 0 }, tHist: { value: null }, uLG: { value: new Float32Array(NL).fill(1) } };
    this.pVol = new Pass(VOL, this.u, { defines: { STEPS: q.volSteps ?? 22 } });
    this.pVolT = new Pass(`uniform sampler2D tA,tB,tZ; uniform vec4 uP; uniform vec2 uClip; uniform mat4 uInvVP,uPrevVP; out vec4 o; float lin(float z){ return uClip.x*uClip.y/(uClip.y-min(z,1.)*(uClip.y-uClip.x)); } void main(){ ivec2 p=ivec2(gl_FragCoord.xy),sz=textureSize(tA,0); float z0=lin(textureLod(tZ,(vec2(p)+.5)/vec2(sz),0.).r),wt=0.; vec4 c=texelFetch(tA,p,0),mn=c,mx=c,av=vec4(0.); for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){ ivec2 q=clamp(p+ivec2(x,y),ivec2(0),sz-1); vec4 s=texelFetch(tA,q,0); float k=x==0&&y==0?1.:exp(-min(abs(lin(textureLod(tZ,(vec2(q)+.5)/vec2(sz),0.).r)-z0)/z0*9.,40.)); if(k>.2){ mn=min(mn,s); mx=max(mx,s); } av+=s*k; wt+=k; } av/=wt; // 只与深度相近的邻居平均，轮廓外不会出现暗边
      float z=textureLod(tZ,vUv,0.).r; vec4 w=uInvVP*vec4(vUv*2.-1.,min(z,.99999)*2.-1.,1.); w/=w.w; vec4 h=uPrevVP*w; vec2 u=h.xy/h.w*.5+.5; vec4 hs=textureLod(tB,u,0.); hs=clamp(hs,mn-(mx-mn)*.25,mx+(mx-mn)*.25); float k=uP.x; if(u.x<0.||u.y<0.||u.x>1.||u.y>1.) k=1.; o=mix(hs,mix(c,av,.6),k); }`,
      { tA: { value: null }, tB: { value: null }, tZ: { value: null }, uP: { value: new THREE.Vector4(0.12, 0, 0, 0) }, uClip: G.uClip, uInvVP: this.u.uInvVP, uPrevVP: { value: new THREE.Matrix4() } });
    this.pComp = new Pass(`uniform sampler2D tC,tV,tZ; uniform vec2 uClip; out vec4 o; float lin(float z){ return uClip.x*uClip.y/(uClip.y-min(z,1.)*(uClip.y-uClip.x)); }
      void main(){ float z=lin(textureLod(tZ,vUv,0.).r); vec2 s=vec2(textureSize(tV,0)); vec2 p=vUv*s-.5; vec2 f=fract(p); ivec2 b=ivec2(floor(p)); vec4 c=vec4(0.); float w=0.; for(int x=0;x<2;x++)for(int y=0;y<2;y++){ ivec2 q=clamp(b+ivec2(x,y),ivec2(0),ivec2(s)-1); float zz=lin(textureLod(tZ,(vec2(q)+.5)/s,0.).r); float k=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y); k*=1./(1e-3+abs(zz-z)/z); k+=1e-6; c+=texelFetch(tV,q,0)*k; w+=k; } c/=w; o=vec4(max(textureLod(tC,vUv,0.).rgb*c.a+c.rgb,vec3(0.)),1.); }`,
      { tC: { value: null }, tV: { value: null }, tZ: { value: null }, uClip: G.uClip });
    this.pDown = new Pass(`uniform sampler2D tA; uniform float uK; out vec4 o; vec3 s(vec2 u){ return min(textureLod(tA,u,0.).rgb,vec3(600.)); } 
      void main(){ vec2 t=1./vec2(textureSize(tA,0)); vec3 a=s(vUv+t*vec2(-2,2)),b=s(vUv+t*vec2(0,2)),c=s(vUv+t*vec2(2,2)),d=s(vUv+t*vec2(-2,0)),e=s(vUv),f=s(vUv+t*vec2(2,0)),g=s(vUv+t*vec2(-2,-2)),h=s(vUv+t*vec2(0,-2)),i=s(vUv+t*vec2(2,-2)),j=s(vUv+t*vec2(-1,1)),k=s(vUv+t*vec2(1,1)),l=s(vUv+t*vec2(-1,-1)),m=s(vUv+t*vec2(1,-1));
      if(uK>.5){ vec3 g0=(a+b+d+e)*.25,g1=(b+c+e+f)*.25,g2=(d+e+g+h)*.25,g3=(e+f+h+i)*.25,g4=(j+k+l+m)*.25; float w0=.125/(1.+lum(g0)),w1=.125/(1.+lum(g1)),w2=.125/(1.+lum(g2)),w3=.125/(1.+lum(g3)),w4=.5/(1.+lum(g4)); o=vec4((g0*w0+g1*w1+g2*w2+g3*w3+g4*w4)/(w0+w1+w2+w3+w4),1.); }
      else o=vec4(e*.125+(a+c+g+i)*.03125+(b+d+f+h)*.0625+(j+k+l+m)*.125,1.); o.rgb=max(o.rgb,vec3(0.)); }`, { tA: { value: null }, uK: { value: 0 } });
    this.pUp = new Pass(`uniform sampler2D tA; uniform float uR,uI; out vec4 o; void main(){ vec2 t=uR/vec2(textureSize(tA,0)); vec3 c=textureLod(tA,vUv,0.).rgb*4.; c+=(textureLod(tA,vUv+vec2(-t.x,0),0.).rgb+textureLod(tA,vUv+vec2(t.x,0),0.).rgb+textureLod(tA,vUv+vec2(0,t.y),0.).rgb+textureLod(tA,vUv+vec2(0,-t.y),0.).rgb)*2.; c+=textureLod(tA,vUv+t,0.).rgb+textureLod(tA,vUv-t,0.).rgb+textureLod(tA,vUv+vec2(t.x,-t.y),0.).rgb+textureLod(tA,vUv+vec2(-t.x,t.y),0.).rgb; o=vec4(c/16.*uI,1.); }`, { tA: { value: null }, uR: { value: 1 }, uI: { value: 1 } }, { blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    // 上帝光
    this.sun = { value: new THREE.Vector4(0.5, 0.5, 0, 1) };
    this.pRay0 = new Pass(`uniform sampler2D tA,tZ; uniform vec4 uSun; out vec4 o; void main(){ float z=textureLod(tZ,vUv,0.).r; vec3 c=min(textureLod(tA,vUv,0.).rgb,vec3(60.)); vec2 d=(vUv-uSun.xy)*vec2(uSun.w,1.); float r=length(d); o=vec4(z>=.9999999?c*smoothstep(.75,.0,r):vec3(0.),1.); }`, { tA: { value: null }, tZ: { value: null }, uSun: this.sun });
    this.pRay1 = new Pass(`uniform sampler2D tA; uniform vec4 uSun; uniform float uS; out vec4 o; void main(){ vec2 d=(uSun.xy-vUv)*uS; float j=ign(gl_FragCoord.xy); vec3 c=vec3(0.); float w=0.; for(int i=0;i<14;i++){ float f=(float(i)+j)/14.; float k=1.-f*.55; c+=textureLod(tA,vUv+d*f,0.).rgb*k; w+=k; } o=vec4(c/w,1.); }`, { tA: { value: null }, uSun: this.sun, uS: { value: 0.3 } });
    // 自动曝光
    this.ex = [0, 1].map(() => rt(1, 1, { type: THREE.FloatType, min: THREE.NearestFilter, mag: THREE.NearestFilter })); this.ek = 0;
    this.pExp = new Pass(`uniform sampler2D tA,tB; uniform vec4 uE; uniform float uDt; out vec4 o; void main(){ float s=0.,w=0.; for(int x=0;x<12;x++)for(int y=0;y<12;y++){ vec2 u=(vec2(x,y)+.5)/12.; float l=lum(textureLod(tA,u,0.).rgb); vec2 d=u-vec2(.5,.45); float k=exp(-dot(d,d)*4.); s+=log2(max(l,1e-5))*k; w+=k; } float a=exp2(s/w); float e=clamp(uE.x/pow(a,.82),uE.y,uE.z); float p=texelFetch(tB,ivec2(0),0).r; if(!(p>0.)||uDt<0.) p=e; o=vec4(mix(p,e,1.-exp(-max(uDt,0.)*uE.w)),a,0.,1.); }`, { tA: { value: null }, tB: { value: null }, uE: this.expo, uDt: { value: 0 } });
    this.pDof = new Pass(`uniform sampler2D tA,tZ; uniform vec4 uD; uniform vec2 uClip; out vec4 o; float lin(float z){ return uClip.x*uClip.y/(uClip.y-min(z,1.)*(uClip.y-uClip.x)); } float coc(float z){ return clamp(uD.y*(1.-uD.x/z),-1.,1.); }
      void main(){ vec2 s=1./vec2(textureSize(tA,0)); float z=lin(textureLod(tZ,vUv,0.).r); float c0=abs(coc(z)); vec3 c=textureLod(tA,vUv,0.).rgb; float w=1.; float a=ign(gl_FragCoord.xy)*TAU; float R=uD.z; for(int i=0;i<40;i++){ float r=sqrt((float(i)+.5)/40.); float b=a+float(i)*2.39996; vec2 u=vUv+vec2(cos(b),sin(b))*r*R*s; float zz=lin(textureLod(tZ,u,0.).r); float cc=abs(coc(zz)); if(zz>z+.2) cc=min(cc,c0*1.5); float k=smoothstep(r-.12,r+.12,cc); c+=min(textureLod(tA,u,0.).rgb,vec3(80.))*k; w+=k; } o=vec4(c/w,1.); }`, { tA: { value: null }, tZ: { value: null }, uD: this.dof, uClip: G.uClip });
    this.pTone = new Pass(TONE + `uniform sampler2D tA,tB,tR,tX; uniform vec4 uG,uSun; uniform vec3 uShT,uHiT; uniform float uBloom,uRay,uVig,uCA,uExK; out vec4 o;
      void main(){ vec2 c=vUv-.5; float r2=dot(c,c); vec2 ca=c*r2*uCA; vec3 h=vec3(textureLod(tA,vUv-ca,0.).r,textureLod(tA,vUv,0.).g,textureLod(tA,vUv+ca,0.).b); vec3 b=textureLod(tB,vUv,0.).rgb; h=mix(h,b*.145,uBloom); h+=textureLod(tR,vUv,0.).rgb*uRay;
        float e=texelFetch(tX,ivec2(0),0).r*uExK; h*=e; float l=lum(h); h*=mix(uShT,uHiT,smoothstep(.02,1.1,l)); h*=1.-uVig*smoothstep(.12,.75,r2*1.6); vec3 g=agx(h,uG); o=vec4(g,sqrt(max(lum(g),0.))); }`, { tA: { value: null }, tB: { value: null }, tR: { value: null }, tX: { value: null }, uG: this.grade, uSun: this.sun, uShT: this.shT, uHiT: this.hiT, uBloom: { value: 0.06 }, uRay: { value: 0.0 }, uVig: this.vig, uCA: { value: 0.003 }, uExK: { value: 1 } });
    // 抗锯齿：在内部分辨率的像素网格上沿边缘搜索（FXAA 3.11 质量版的思路），小光点不会被拉成十字星
    this.pAA = new Pass(`uniform sampler2D tA; out vec4 o; vec4 s(vec2 u){ return textureLod(tA,u,0.); } float sa(vec2 u){ return textureLod(tA,u,0.).a; }
      const float Q[8]=float[8](1.,1.5,2.,2.,2.,2.,4.,8.);
      void main(){ vec2 t=1./vec2(textureSize(tA,0)),u=vUv; vec4 M=s(u); float m=M.a,n=sa(u-vec2(0,t.y)),d=sa(u+vec2(0,t.y)),e=sa(u+vec2(t.x,0)),w=sa(u-vec2(t.x,0)); float mx=max(m,max(max(n,d),max(e,w))),mn=min(m,min(min(n,d),min(e,w))),rg=mx-mn; o=M; if(rg<max(.028,mx*.11)) return;
        float nw=sa(u-t),se=sa(u+t),ne=sa(u+vec2(t.x,-t.y)),sw=sa(u+vec2(-t.x,t.y)); float H=abs(nw+sw-2.*w)+2.*abs(n+d-2.*m)+abs(ne+se-2.*e),V=abs(nw+ne-2.*n)+2.*abs(w+e-2.*m)+abs(sw+se-2.*d); bool hz=H>=V;
        float l1=hz?n:w,l2=hz?d:e,g1=l1-m,g2=l2-m,gs=.25*max(abs(g1),abs(g2)),L=hz?t.y:t.x,la; if(abs(g1)>=abs(g2)){ L=-L; la=.5*(l1+m); } else la=.5*(l2+m);
        vec2 c=u+(hz?vec2(0.,L*.5):vec2(L*.5,0.)),of=hz?vec2(t.x,0.):vec2(0.,t.y),p1=c,p2=c; float e1=0.,e2=0.; bool r1=false,r2=false;
        for(int i=0;i<8;i++){ if(!r1){ p1-=of*Q[i]; e1=sa(p1)-la; r1=abs(e1)>=gs; } if(!r2){ p2+=of*Q[i]; e2=sa(p2)-la; r2=abs(e2)>=gs; } if(r1&&r2) break; }
        float d1=hz?u.x-p1.x:u.y-p1.y,d2=hz?p2.x-u.x:p2.y-u.y; bool k=d1<d2; float px=-min(d1,d2)/(d1+d2)+.5; bool ok=((k?e1:e2)<0.)!=(m<la); float f=ok?px:0.;
        float av=(2.*(n+d+e+w)+nw+ne+sw+se)/12.,q=sat(abs(av-m)/rg); q=(-2.*q+3.)*q*q; f=max(f,q*q*.62); o=s(u+(hz?vec2(0.,f*L):vec2(f*L,0.))); }`, { tA: { value: null } });
    // 放大到屏幕：双三次重建 + 限幅锐化 + 胶片颗粒
    this.pFinal = new Pass(`uniform sampler2D tA; uniform float uT,uFade,uGrain; out vec4 o; vec3 s(vec2 u){ return textureLod(tA,u,0.).rgb; }
      vec3 cr(vec2 u,vec2 z){ vec2 p=u*z,c=floor(p-.5)+.5,f=p-c; vec2 a=f*(-.5+f*(1.-.5*f)),b=1.+f*f*(-2.5+1.5*f),g=f*(.5+f*(2.-1.5*f)),d=f*f*(-.5+.5*f),m=b+g; vec2 q0=(c-1.)/z,q3=(c+2.)/z,q=(c+g/m)/z; vec4 r=vec4(s(vec2(q.x,q0.y)),1.)*(m.x*a.y)+vec4(s(vec2(q0.x,q.y)),1.)*(a.x*m.y)+vec4(s(q),1.)*(m.x*m.y)+vec4(s(vec2(q3.x,q.y)),1.)*(d.x*m.y)+vec4(s(vec2(q.x,q3.y)),1.)*(m.x*d.y); return r.rgb/r.a; }
      void main(){ vec2 z=vec2(textureSize(tA,0)),t=1./z; vec3 m=s(vUv),a=s(vUv+vec2(0,t.y)),b=s(vUv-vec2(0,t.y)),c=s(vUv+vec2(t.x,0)),d=s(vUv-vec2(t.x,0)),lo=min(m,min(min(a,b),min(c,d))),hi=max(m,max(max(a,b),max(c,d))),col=cr(vUv,z); col=clamp(col+(col-(a+b+c+d)*.25)*.36,lo,hi);
        float g=h21(gl_FragCoord.xy+fract(uT*7.13)*311.)-.5; col+=g*uGrain*(1.-.6*lum(col)); col*=1.-uFade; o=vec4(col,1.); }`, { tA: { value: null }, uT: G.uTime, uFade: this.fade, uGrain: { value: 0.028 } });
    this.prev = new THREE.Matrix4(); this.first = true; this.rayK = 0.0;
  }
  resize(w, h) {
    for (const t of this.all || []) t.dispose(); const f = (d) => [Math.max(1, Math.round(w / d)), Math.max(1, Math.round(h / d))];
    this.vol = [0, 1, 2].map(() => rt(...f(this.q.volDiv || 2))); this.bl = []; let d = 2; for (let i = 0; i < 7; i++) { this.bl.push(rt(...f(d))); d *= 2; }
    this.ray = [0, 1].map(() => rt(...f(4))); this.dofT = rt(w, h); this.hdr = rt(w, h); this.ldr = rt(w, h, { type: THREE.UnsignedByteType }); this.aa = rt(w, h, { type: THREE.UnsignedByteType }); this.all = [...this.vol, ...this.bl, ...this.ray, this.dofT, this.hdr, this.ldr, this.aa]; this.first = true; this.asp = w / h;
  }
  render(main, cam, dt, out) {
    const r = this.r, G = this.G, u = this.u; const z = main.depthTexture; u.uFrame.value = (u.uFrame.value + 1) % 64;
    const vp = this._vp || (this._vp = new THREE.Matrix4()); vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.uInvVP.value.copy(vp).invert();
    // 体积光
    u.tC.value = main.texture; u.tZ.value = z; this.pVol.render(r, this.vol[0]); const T = this.pVolT.uniforms; this.vk = this.vk === 1 ? 2 : 1; const cur = this.vol[this.vk], old = this.vol[3 - this.vk];
    T.tA.value = this.vol[0].texture; T.tB.value = old.texture; T.tZ.value = z; T.uPrevVP.value.copy(this.prev); T.uP.value.x = this.first || dt < 0 ? 1 : 0.14; this.pVolT.render(r, cur); this.prev.copy(vp);
    this.pComp.uniforms.tC.value = main.texture; this.pComp.uniforms.tV.value = cur.texture; this.pComp.uniforms.tZ.value = z; this.pComp.render(r, this.hdr);
    let src = this.hdr.texture; if (this.dof.value.y > 0.001) { this.pDof.uniforms.tA.value = src; this.pDof.uniforms.tZ.value = z; this.pDof.render(r, this.dofT); src = this.dofT.texture; }
    // 泛光
    const n = this.bl.length; for (let i = 0; i < n; i++) { this.pDown.uniforms.tA.value = i ? this.bl[i - 1].texture : src; this.pDown.uniforms.uK.value = i ? 0 : 1; this.pDown.render(r, this.bl[i]); }
    const E = this.pExp.uniforms; E.tA.value = this.bl[4].texture; E.tB.value = this.ex[this.ek].texture; E.uDt.value = this.first ? -1 : dt; this.ek = 1 - this.ek; this.pExp.render(r, this.ex[this.ek]);
    const W = [1, 1, 1, 1.05, 1.1, 1.2, 1.3]; for (let i = n - 1; i > 0; i--) { this.pUp.uniforms.tA.value = this.bl[i].texture; this.pUp.uniforms.uI.value = W[i]; this.pUp.render(r, this.bl[i - 1]); }
    this.pTone.uniforms.uBloom.value = this.bloom ?? 0.055;
    // 太阳方向的径向光
    const s = G.uKeyDir.value, p = this._p || (this._p = new THREE.Vector4()); p.set(cam.position.x + s.x * 5000, cam.position.y + s.y * 5000, cam.position.z + s.z * 5000, 1).applyMatrix4(vp); let k = 0;
    if (p.w > 0) { const x = p.x / p.w, y = p.y / p.w; this.sun.value.set(x * 0.5 + 0.5, y * 0.5 + 0.5, 0, this.asp); k = this.rayK * THREE.MathUtils.smoothstep(1.7 - Math.max(Math.abs(x), Math.abs(y)), 0, 0.7); }
    if (k > 0.001) { this.pRay0.uniforms.tA.value = src; this.pRay0.uniforms.tZ.value = z; this.pRay0.render(r, this.ray[0]); this.pRay1.uniforms.tA.value = this.ray[0].texture; this.pRay1.uniforms.uS.value = 0.5; this.pRay1.render(r, this.ray[1]); this.pRay1.uniforms.tA.value = this.ray[1].texture; this.pRay1.uniforms.uS.value = 0.12; this.pRay1.render(r, this.ray[0]); }
    const t = this.pTone.uniforms; t.uRay.value = k; t.tA.value = src; t.tB.value = this.bl[0].texture; t.uBloom.value = (this.bloom ?? 0.055); t.tR.value = this.ray[0].texture; t.tX.value = this.ex[this.ek].texture; this.pTone.render(r, this.ldr);
    this.pAA.uniforms.tA.value = this.ldr.texture; this.pAA.render(r, this.aa); this.pFinal.uniforms.tA.value = this.aa.texture; this.pFinal.render(r, out || null); this.first = false;
  }
}
