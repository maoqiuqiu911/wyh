import * as THREE from 'three';
import { HEAD, COMMON } from '../glsl/common.js';
import { SKY } from '../glsl/sky.js';
import { LIGHT } from '../glsl/light.js';
import { Pass, rt } from '../core/pass.js';
import { LEN } from './fft.js';

const LG = `const float L[4]=float[4](${LEN.map((x) => x.toFixed(3)).join(',')});\n`;

/** 供海面与漂浮物（河灯等）共用的位移采样 */
export const DISP = LG + /* glsl */ `
uniform sampler2DArray tDisp; uniform float uOceanN; uniform sampler2D tWake; uniform vec4 uWakeR;
vec4 wakeAt(vec2 p){ vec2 u=(p-uWakeR.xy)/uWakeR.z+.5; if(u.x<=0.||u.y<=0.||u.x>=1.||u.y>=1.) return vec4(0.); return textureLod(tWake,u,0.)*uWakeR.w; }
vec3 dispAt(vec2 x,float sp){ vec3 d=vec3(0.); for(int c=0;c<4;c++){ float lod=max(0.,log2(sp*uOceanN/L[c])); if(lod>6.) continue; d+=textureLod(tDisp,vec3(x/L[c]+.5/uOceanN,float(c)),lod).xyz*(1.-smoothstep(4.,6.,lod)); } return d; }
`;

export class Ocean {
  constructor(renderer, G, q) {
    this.G = G; this.group = new THREE.Group();
    this.foam = rt(512, 512, { type: THREE.UnsignedByteType, wrap: THREE.RepeatWrapping, mips: true, min: THREE.LinearMipmapLinearFilter }); this.foam.texture.anisotropy = 8;
    new Pass(/* glsl */ `out vec4 o;
      vec3 th(ivec2 c,int f){ c=((c%f)+f)%f; return h32(c+f*5); }
      vec2 cell(vec2 p,int f){ p*=float(f); ivec2 i=ivec2(floor(p)); vec2 q=fract(p); float a=9.,b=9.; for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){ vec2 r=vec2(x,y)+th(i+ivec2(x,y),f).xy-q; float d=dot(r,r); if(d<a){ b=a; a=d; } else b=min(b,d); } return sqrt(vec2(a,b)); }
      float tn(vec2 p,int f){ p*=float(f); ivec2 i=ivec2(floor(p)); vec2 q=fract(p); q=q*q*(3.-2.*q); return mix(mix(th(i,f).z,th(i+ivec2(1,0),f).z,q.x),mix(th(i+ivec2(0,1),f).z,th(i+ivec2(1,1),f).z,q.x),q.y); }
      void main(){ vec2 u=vUv; vec2 w=vec2(tn(u,6)+tn(u,14)*.5,tn(u+.37,6)+tn(u+.71,14)*.5)-.75; u+=w*.045;
        vec2 a=cell(u,7),b=cell(u+.13,17),c=cell(u,41),d=cell(vUv,83); float web=1.-smoothstep(.0,.24,a.y-a.x); float w2=1.-smoothstep(0.,.3,b.y-b.x); float w3=1.-smoothstep(0.,.42,c.y-c.x);
        float bub=smoothstep(.5,.1,c.x)*.6+smoothstep(.42,.12,d.x)*.5; float n=tn(vUv,5)*.5+tn(vUv,11)*.3+tn(vUv,29)*.2;
        o=vec4(sat(web*.55+w2*.5+w3*.32)*(.55+.45*n),sat(bub),n,sat(w3*.7+bub*.4)); }`).render(renderer, this.foam);
    G.tFoam.value = this.foam.texture;

    // 以相机为中心的极坐标网格：屏幕空间密度均匀，按间距选位移贴图层级，所以远处不会抖动
    const SEC = 12, M = Math.round((q.oceanSeg || 288) / SEC) * SEC, per = M / SEC, R = [0]; // 每个扇区的格数必须是整数，否则扇区之间会裂开
    const ratio = 1 + TAU / M; for (let r = 0.45; r < 30000; r *= ratio * (r > 1500 ? 1.03 : 1)) R.push(r);
    this.mat = this._material(G, q);
    this.sectors = [];
    for (let s = 0; s < SEC; s++) {
      const pos = [], idx = [], W = per + 1;
      for (let i = 0; i < R.length; i++) for (let j = 0; j <= per; j++) { const a = ((s * per + j) / M) * TAU; pos.push(Math.cos(a) * R[i], R[i] * TAU / M, Math.sin(a) * R[i]); }
      for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < per; j++) { const a = i * W + j, b = a + 1, c = a + W, d = c + 1; if (i > 0) idx.push(a, b, c); idx.push(b, d, c); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; m.userData.a = ((s + 0.5) / SEC) * TAU; this.sectors.push(m); this.group.add(m);
    }
  }
  cull(cam) { const e = cam.matrixWorld.elements, fx = -e[8], fz = -e[10], l = Math.hypot(fx, fz); const up = l < 0.75; const half = Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect) + 0.42 + (1 - l) * 1.4; for (const m of this.sectors) { const c = (Math.cos(m.userData.a) * fx + Math.sin(m.userData.a) * fz) / Math.max(l, 1e-3); m.visible = up || Math.acos(Math.min(1, Math.max(-1, c))) < half; } }
  _material(G, q) {
    this.u = { ...G.all, tRefl: { value: null }, uReflVP: { value: new THREE.Matrix4() }, tOpq: { value: null }, tDep: { value: null }, uBoatInv: { value: new THREE.Matrix4() }, uBoatOn: { value: 1 },
      uAbs: { value: new THREE.Vector3(0.38, 0.1, 0.075) }, uScat: { value: new THREE.Vector3(0.006, 0.045, 0.055) }, uSss: { value: 1 }, uFoamP: { value: new THREE.Vector4(0.55, 1.25, 1, 0) }, uMicro: { value: 0.0016 }, uBio: { value: new THREE.Vector4(0.1, 0.55, 1, 0) }, uRain: { value: 0 }, uReflK: { value: 1 }, uWhale: { value: new THREE.Vector4(0, 0, 0, 0) }, uWhaleD: { value: new THREE.Vector4(1, 0, 0, 0) } };
    return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, side: THREE.DoubleSide, defines: { REFLN: q.reflN || 6 },
      vertexShader: HEAD + COMMON + DISP + /* glsl */ `
        in vec3 position; uniform mat4 viewMatrix,projectionMatrix; uniform vec3 uCamPos; centroid out vec3 vP; centroid out vec2 vX; centroid out float vH;
        void main(){ vec2 x=position.xz+uCamPos.xz; float r=length(position.xz); vec3 d=dispAt(x,position.y*1.1)*(1.-smoothstep(5000.,9000.,r)); vec3 p=vec3(x.x,0.,x.y)+d; if(r<60.){ // 船尾浪按网格间距先做低通，浪脊不会变成锯齿
            float w=max(position.y*1.3,.12); vec2 e=vec2(w,0.),g=vec2(w,-w)*.7; float h=wakeAt(p.xz).x*2.+wakeAt(p.xz+e).x+wakeAt(p.xz-e).x+wakeAt(p.xz+e.yx).x+wakeAt(p.xz-e.yx).x+wakeAt(p.xz+g).x+wakeAt(p.xz-g).x+wakeAt(p.xz+abs(g)).x+wakeAt(p.xz-abs(g)).x; p.y+=h*.1*(1.-smoothstep(30.,60.,r)); }
           vP=p; vX=x; vH=d.y; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: HEAD + COMMON + SKY + LIGHT + DISP + /* glsl */ `
        centroid in vec3 vP; centroid in vec2 vX; centroid in float vH; out vec4 o;
        uniform sampler2DArray tSlope; uniform sampler2D tRefl,tOpq,tDep,tFoam; uniform mat4 uReflVP,uBoatInv; uniform vec4 uRes,uFoamP,uBio,uWhale,uWhaleD; uniform vec2 uClip; uniform vec3 uAbs,uScat; uniform float uSss,uMicro,uRain,uBoatOn,uReflK;
        float lin(float z){ return uClip.x*uClip.y/(uClip.y-min(z,1.)*(uClip.y-uClip.x)); }
        float farD(vec2 u){ vec2 e=uRes.zw*1.2; float z=textureLod(tDep,u,0.).r; z=max(z,max(textureLod(tDep,u+vec2(e.x,e.y),0.).r,textureLod(tDep,u-vec2(e.x,e.y),0.).r)); z=max(z,max(textureLod(tDep,u+vec2(e.x,-e.y),0.).r,textureLod(tDep,u-vec2(e.x,-e.y),0.).r)); return lin(z); } // 取邻域最远深度：石峰轮廓处不会漏出背后的亮天空
        float gs(vec2 d,vec2 v){ return exp(-.5*(d.x*d.x/v.x+d.y*d.y/v.y))/(TAU*sqrt(v.x*v.y)); }
        vec3 specL(vec3 V,vec3 L,vec3 N,vec2 sl,vec2 va,float nv){ vec3 H=normalize(L+V); if(H.y<=.2) return vec3(0.); vec2 h=-H.xz/H.y; float p=gs(h-sl,va); float vh=sat(dot(V,H)); float F=.02+.98*pow(1.-vh,5.); return vec3(p*F/(4.*sq(sq(H.y))*max(nv,.07))*smoothstep(-.02,.06,L.y)*smoothstep(.2,.55,H.y)); }
        vec2 ripples(vec2 p,out float a){ vec2 s=vec2(0.); a=0.; for(int k=0;k<3;k++){ float sc=k==0?1.7:(k==1?2.9:4.3); vec2 q=p*sc+float(k)*7.3; ivec2 c=ivec2(floor(q)); for(int x=0;x<2;x++)for(int y=0;y<2;y++){ ivec2 cc=c+ivec2(x,y)-ivec2(step(fract(q),vec2(.5))); vec3 r=h32(cc+k*91); float t=fract(uTime*(1.1+r.z*.5)+r.x*7.); vec2 d=q-(vec2(cc)+.25+.5*r.xy); float l=length(d); float R=t*.72; float w=exp(-sq((l-R)*13.))*(1.-t)*(1.-t); s+=d/max(l,1e-3)*w*cos((l-R)*34.); a+=exp(-l*l*320.)*smoothstep(.12,0.,t); } } return s; }
        void main(){
          if(uBoatOn>.5){ vec3 b=(uBoatInv*vec4(vP,1.)).xyz; float t=(b.z+.12)/3.18,a=abs(t); if(a<1.){ float w=.98*sqrt(max(0.,1.-pow(a,2.7))); float ys=.52+(t>0.?.95*pow(a,2.6):.62*pow(a,2.2)), yk=-.46+.9*pow(a,5.); float s=pow(sat((b.y-yk)/(ys-yk)),.8); w*=pow(1.-pow(1.-s,2.1),.476)*(.86+.14*s); if(b.y>yk+.03&&b.y<1.5&&abs(b.x)<w-.035) discard; } }
          vec3 V=uCamPos-vP; float dist=length(V); V/=dist; vec2 fc=gl_FragCoord.xy, suv=fc*uRes.zw;
          vec2 sl=vec2(0.),va=vec2(uMicro); float fw=0.;
          for(int c=0;c<4;c++){ vec3 u=vec3(vX/L[c]+.5/uOceanN,float(c)); vec4 s=texture(tSlope,u); float k=c==3?.85:1.; sl+=s.xy*k; va+=max(s.zw-s.xy*s.xy,0.)*k*k; fw+=texture(tDisp,u).a*(c==3?.12:(c==2?.45:1.)); }
          vec4 wk=wakeAt(vP.xz); { float e=uWakeR.z/float(textureSize(tWake,0).x)*1.2; vec2 g=vec2(wakeAt(vP.xz+vec2(e,0.)).x-wakeAt(vP.xz-vec2(e,0.)).x,wakeAt(vP.xz+vec2(0.,e)).x-wakeAt(vP.xz-vec2(0.,e)).x)/(2.*e); g*=min(1.,.9/max(length(g),1e-3)); sl+=g*1.1; }
          float drop=0.; if(uRain>.01){ vec2 r=ripples(vP.xz,drop)*uRain*exp(-dist/26.); sl+=r*.5; va+=uRain*.006; drop*=uRain*exp(-dist/30.); }
          vec3 N=normalize(vec3(-sl.x,1.,-sl.y)); float nv=dot(N,V); if(nv<.03){ N=normalize(N+V*(.03-nv)*1.05); nv=.03; }
          float sig=sqrt(.5*(va.x+va.y)); float ct=max(nv,.0);
          float F=.02+.98*pow(1.-ct,5.*exp(-2.69*sig))/(1.+22.7*pow(sig,1.5)); F=min(F,1.);
          vec3 R=reflect(-V,N); R.y=abs(R.y)+sig*.55*pow(1.-ct,3.); R=normalize(R);
          float W=float(textureSize(tCloudA,0).x); vec3 rs=skyFull(R,clamp(log2(1.+sig*W*.38),0.,7.));
          // 平面反射：沿多个微表面方向取样，得到被波浪拉长的倒影
          vec4 pr=vec4(0.); { float a0=ign(fc)*TAU; float ws=0.; vec2 rsz=vec2(textureSize(tRefl,0)); for(int i=0;i<REFLN;i++){ float t=(float(i)+.5)/float(REFLN); float a=a0+float(i)*2.39996; vec2 j=vec2(cos(a),sin(a))*sqrt(-2.*log(1.-t*.93))*sqrt(va)*.8; vec3 n=normalize(vec3(-sl.x+j.x,1.,-sl.y+j.y)); vec3 r=reflect(-V,n); r.y=abs(r.y)+.004; vec3 X=vP+r*mix(14.,90.,sat(dist/160.)); vec4 q=uReflVP*vec4(X,1.); vec2 u=q.xy/max(q.w,1e-3)*.5+.5; float in_=step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.); u=clamp(u,vec2(.002),vec2(.998)); pr+=textureLod(tRefl,u,clamp(log2(1.+sig*rsz.x*.075),0.,4.5))*mix(.35,1.,in_); ws+=1.; } pr/=ws; pr*=uReflK; }
          vec3 refl=rs*(1.-pr.a)+pr.rgb;
          // 折射与水体散射
          float d0=lin(gl_FragCoord.z); float dS=farD(suv); float th=max(0.,dS-d0); vec2 off=N.xz*vec2(1.,-1.)*.06*sat(th*.35)*min(1.,14./dist); 
          vec3 vx=vec3(0.); vec2 ruv=clamp(suv+off,vec2(.001),vec2(.999)); float d2=lin(textureLod(tDep,ruv,0.).r); if(d2<d0){ ruv=suv; d2=dS; } else d2=farD(ruv); float tk=max(0.,d2-d0); tk*=length(vP-uCamPos)/d0;
          vec3 irr=irrAt(vec3(0.,1.,0.)); float shd=shadowAt(vP+vec3(0.,.05,0.),vec3(0.,1.,0.),fc);
          vec3 T=exp(-uAbs*min(tk,400.)); vec3 key=uKeyCol*shd;
          vec3 sc=uScat*(irr+key*max(uKeyDir.y,.03)*.8/PI*2.);
          float cr=max(0.,vH+.25); float fwd=pow(sat(dot(uKeyDir,-V)),4.); vec3 sssC=normalize(uScat+vec3(1e-4))*vec3(.6,.88,1.2); sc+=sssC*key*uSss*(min(cr,2.6)*.085*fwd*pow(sat(.5-.5*dot(uKeyDir,N)),2.)*4.+.012*sq(nv));
          vec3 under=textureLod(tOpq,ruv,0.).rgb*T+sc*(1.-T);
          // 鲲：水下的巨大光影
          if(uWhale.w>0.){ vec2 p=vP.xz-uWhale.xy; float x=dot(p,uWhaleD.xy),y=dot(p,vec2(-uWhaleD.y,uWhaleD.x)); float g=exp(-(x*x/420.+y*y/70.)); under+=vec3(.05,.42,.8)*uWhale.w*g*exp(-max(0.,-uWhale.z)*.09); }
          for(int i=0;i<NL;i++){ if(i>=uLN) break; vec3 v=uLP[i].xyz-vP; float q=dot(v,v); float r=uLP[i].w; if(q>r*r*2500.) continue; float d=sqrt(q); vec3 l=v/d; vec3 lc=uLC[i]*sq(sat(1.-sq(q/(r*r*2500.))))/(q+r*r*.35); refl+=lc*specL(V,l,N,sl,va+.0035,nv)/max(F,.03); under+=lc*(uScat*2.+.004)*sat(l.y+.2); }
          for(int i=0;i<NB;i++){ vec3 l; vec3 b=beamAt(i,vP,l); if(b.x+b.y+b.z>0.){ refl+=b*specL(V,l,N,sl,va+.004,nv)/max(F,.03); under+=b*(uScat*1.5+.006); } }
          vec3 sun=key*specL(V,uKeyDir,N,sl,va,nv); sun=min(sun,vec3(900.));
          vec3 c=mix(under,refl,F)+sun;
          // 泡沫
          float f=smoothstep(uFoamP.x,uFoamP.y,fw)*uFoamP.z; vec2 fu=vX; vec4 ft=texture(tFoam,fu/7.3),f2=texture(tFoam,fu.yx/2.1+.3),f3=texture(tFoam,fu/31.);
          float wf=sat(wk.z); vec4 fb=texture(tFoam,vP.xz/5.1); vec4 fc2=texture(tFoam,vP.zx/1.7);
          float vth=th*sat(V.y+.12); float sh=smoothstep(.9,0.,vth)*step(.01,th); float band=.5+.5*sin(vth*7.-uTime*1.4+f3.b*9.); sh*=(.35+.65*band)*uFoamP.w;
          float m=sat(f*1.3)*smoothstep(1.02-f,1.35-f*.8,ft.r*.8+f2.a*.4+f3.b*.35)+smoothstep(1.-wf*.95,1.35-wf*.55,fb.r*.75+fc2.a*.45+.12)*sat(wf*1.6)+smoothstep(.95-sh*.7,1.3-sh*.5,fb.r*.7+fc2.a*.5)*sat(sh*1.5); m=sat(m); float thin=sat(f*.35+wf*.3+sh*.2)*(ft.g*.35+.15);
          float fo=sat(m*.9+thin*.5)*mix(1.,.55,smoothstep(150.,900.,dist)); fo=sat(fo+drop*.5);
          if(fo>.003){ vec3 nf=normalize(vec3(-sl.x*.6,1.,-sl.y*.6)); vec3 lf=irrAt(nf)+key/PI*(sat(dot(nf,uKeyDir))*.8+.12*sat(uKeyDir.y+.2)); for(int i=0;i<NL;i++){ if(i>=uLN) break; vec3 v=uLP[i].xyz-vP; float q=dot(v,v); lf+=uLC[i]/(q+.5)*sat(v.y/sqrt(q))/PI; } for(int i=0;i<NB;i++){ vec3 l; lf+=beamAt(i,vP,l)*.12; } c=mix(c,lf*.82,fo); }
          // 夜光藻
          if(uBio.w>.001){ float e=sat(wk.w); float n1=ft.g*.5+fc2.g*.8; float web=fb.r*.65+fc2.r*.55; float gl=e*(.10+e*.35)*(.25+1.1*n1)+pow(e,1.4)*smoothstep(.62-.5*e,1.05,web)*1.9+wf*.8*(fb.r+.15)+f*.8*ft.r; vec2 g=vP.xz*1.6; ivec2 gi=ivec2(floor(g)); vec3 r=h32(gi); float tw=pow(sat(sin(uTime*(.5+r.z*1.4)+r.x*40.)),10.)*smoothstep(.16,.0,length(fract(g)-.2-.6*r.xy)); gl+=tw*.9*exp(-dist/45.)*smoothstep(-.4,.5,vH+.2); gl+=smoothstep(.25,.9,fw)*.22*f3.b; c+=uBio.rgb*uBio.w*gl*(1.-F*.5); }
          c=mix(textureLod(tOpq,suv,0.).rgb,c,smoothstep(0.,.07,th)); 
          c=applyFog(c,vP); if(!(c.x+c.y+c.z>=0.)) c=vec3(0.); o=vec4(min(c,vec3(2000.)),1.); }` });
  }
}
const TAU = Math.PI * 2;
