import * as THREE from 'three';
import { Pass } from '../core/pass.js';

/** 每层一张手绘感的可平铺贴图：rgb 为色调，a 为高度。全部由着色器画出。 */
export const LAYERS = 16;
/** 每层一张贴图覆盖多少米 */
export const SCALE = [4, 2, 4, 3.6, 2, 2, 1.6, 1, 1.2, 3, 1, 1, 0.8, 2, 1.2, 1.2];

const FS = /* glsl */ `
uniform int uL; out vec4 o;
float hp(vec2 i,float per,float s){ i=mod(i,per); return h33(ivec3(ivec2(i),int(s))).x; }
float pn(vec2 p,float per,float s){ p*=per; vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hp(i,per,s),hp(i+vec2(1,0),per,s),f.x),mix(hp(i+vec2(0,1),per,s),hp(i+1.,per,s),f.x),f.y); }
float pf(vec2 p,float per,float s){ float a=.5,r=0.; for(int i=0;i<5;i++){ r+=a*pn(p,per,s+float(i)); per*=2.; a*=.5; } return r/.97; }
// 笔触：两层被拉伸、错开的噪声，边缘偏硬
float brush(vec2 u,vec2 st,float per,float s){ vec2 q=u+vec2(pn(u,4.,s+9.)-.5,pn(u,4.,s+19.)-.5)*.05; vec2 p=q*per*st; vec2 i=floor(p),f=fract(p); vec2 pr=per*st; float a=0.,w=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec3 h=h33(ivec3(ivec2(mod(i+g,pr)),int(s))); vec2 d=(g+h.xy-f); float k=exp(-dot(d,d)*5.); k*=k; a+=h.z*k; w+=k; } return a/w; }
float edge(float d,float w){ return smoothstep(0.,w,d); }
vec3 tone(vec3 c,float n,float k){ return c*(1.+(n-.5)*k)*mix(vec3(.97,.99,1.05),vec3(1.04,1.,.95),n); } // 暗处偏冷、亮处偏暖
void main(){
  vec2 u=vUv; vec3 c=vec3(.8); float h=.5; float b1=brush(u,vec2(1.,1.),12.,3.),b2=brush(u,vec2(1.,3.),10.,5.),lo=pf(u,3.,7.),hi=pf(u,48.,11.);
  if(uL==0){ c=tone(c,mix(b1,lo,.5),.16); h=.5+hi*.04; }
  else if(uL==1){ vec2 p=u*vec2(8.,24.); float r=floor(p.y); p.x+=mod(r,2.)*.5+(hp(vec2(r,1.),24.,2.)-.5)*.06; vec2 i=vec2(mod(floor(p.x),8.),r),f=fract(p); vec2 d=min(f,1.-f)*vec2(.25,.0833); float n1=h33(ivec3(ivec2(i),4)).x,n2=h33(ivec3(ivec2(i),4)).y; float wob=(hi-.5)*.006; float m=edge(min(d.x,d.y)-.0042+wob,.004); vec3 br=mix(vec3(.62,.56,.56),vec3(.98,.9,.84),n1); br=tone(br,b1,.3); if(n2>.9) br*=.66; vec3 mo=vec3(.42,.42,.47)*(.85+.3*hi); c=mix(mo,br,m); c*=1.+.12*smoothstep(.0,.012,d.y)*step(.5,f.y)*m; h=m*(.7+.2*n1)+hi*.12; }
  else if(uL==2){ c=tone(vec3(.86,.86,.86),mix(b1,lo,.4),.22); float st=smoothstep(.62,.8,pf(u*vec2(1.,1.),5.,21.)); c*=1.-.12*st; h=.5+.18*b1+hi*.15; }
  else if(uL==3){ vec2 p=u*vec2(4.,2.); vec2 f=fract(p),i=floor(p); vec2 d=min(f,1.-f)*vec2(.9,1.8); float jn=edge(min(d.x,d.y),.012); float n=h33(ivec3(ivec2(i),6)).x; c=tone(vec3(.8,.82,.84),mix(b1,lo,.6),.24)*(.92+.14*n); vec2 q=(fract(f*vec2(2.,2.))-.5)*vec2(.45,.9); float hole=edge(length(q)-.018,.008); c*=mix(.62,1.,jn)*mix(.55,1.,hole); h=.5*jn*hole+.1*b2+hi*.08; }
  else if(uL==4){ float x=u.x*20.; float w=abs(fract(x)-.5)*2.; float pr=smoothstep(.25,.5,w); c=tone(vec3(.84),b2,.18)*(.8+.22*pr); float stain=pf(vec2(u.x,u.y*.25),24.,31.); c*=1.-.16*smoothstep(.55,.8,stain); h=pr; }
  else if(uL==5){ float y=u.y*8.; float f=fract(y),r=floor(y); float jx=hp(vec2(r,3.),8.,8.); float x=fract(u.x+jx); float jn=edge(min(x,1.-x)*2.,.006); c=tone(vec3(.86),brush(u,vec2(1.,4.),8.,40.+r),.2); c*=mix(.62,1.,smoothstep(0.,.1,f))*(1.-.12*f); c*=mix(.7,1.,jn); h=(1.-f)*.9*smoothstep(0.,.06,f); }
  else if(uL==6){ float x=u.x*8.; float i=floor(x),f=fract(x); float n=hp(vec2(i,1.),8.,12.); float jn=edge(min(f,1.-f)*.2,.004); float gr=pf(vec2(u.x*1.+n,u.y*.125+n),40.,50.+i); float ln=smoothstep(.45,.6,gr); c=mix(vec3(.72,.68,.66),vec3(.96,.92,.86),n)*mix(.82,1.06,ln); c=tone(c,b2,.16)*mix(.45,1.,jn); h=jn*(.7+.2*ln); }
  else if(uL==7){ vec2 p=u*10.; vec2 i=floor(p),f=fract(p); vec2 d=min(f,1.-f)*.1; float n=h33(ivec3(ivec2(i),13)).x; float m=edge(min(d.x,d.y)-.003,.003); c=mix(vec3(.55,.56,.6),tone(vec3(.8+.2*n),b1,.12),m); h=m*.9; }
  else if(uL==8){ vec2 p=u*4.; vec2 i=floor(p),f=fract(p); vec2 d=min(f,1.-f)*.3; float n=h33(ivec3(ivec2(i),14)).x; float m=edge(min(d.x,d.y)-.0035,.006); vec3 k=mix(vec3(.74,.76,.8),vec3(.94,.92,.9),n); k=tone(k,brush(u,vec2(1.),24.,15.),.16); float sp=pf(u,96.,16.); k*=.9+.22*sp; c=mix(vec3(.36,.37,.42),k,m); h=m*(.65+.12*n)+sp*.18; }
  else if(uL==9){ float s1=pn(u,220.,17.),s2=pn(u,110.,18.); float ag=smoothstep(.62,.9,s1)*.6+smoothstep(.66,.95,s2)*.5; c=tone(vec3(.52,.53,.56),lo,.3); c+=ag*vec3(.22,.22,.24); c*=.86+.28*pf(u,16.,19.); h=.35+.5*s2*s2+.3*s1; }
  else if(uL==10){ float f=fract(u.y*12.); c=tone(vec3(.84),b2,.14)*(.72+.34*smoothstep(0.,.35,f)*(1.-.5*smoothstep(.7,1.,f))); h=sin(f*PI); }
  else if(uL==11){ float v=abs(u.x-.5); float ve=abs(fract((u.y+v*1.2)*7.)-.5); c=tone(vec3(.84),b1,.3)*(1.-.18*smoothstep(.44,.5,ve)); c*=mix(1.25,1.,smoothstep(0.,.035,v)); h=.5; }
  else if(uL==12){ vec2 p=u*64.; float wv=sin(p.x*PI)*sin(p.y*PI); c=tone(vec3(.84),b2,.14)*(.97+.05*wv); h=.5+.1*wv; }
  else if(uL==13){ c=tone(vec3(.86),mix(b1,lo,.5),.14); float ch=smoothstep(.74,.8,pf(u,14.,23.)); c=mix(c,vec3(.44,.34,.3),ch*.6); h=.6-.3*ch+hi*.05; }
  else if(uL==14){ vec2 p=u*4.; vec2 i=floor(p),f=fract(p); float ck=mod(i.x+i.y,2.); vec2 d=min(f,1.-f)*.3; float m=edge(min(d.x,d.y),.003); c=tone(mix(vec3(.72,.76,.8),vec3(.97),ck),b1,.08)*mix(.7,1.,m); h=m; }
  else { vec2 p=u*4.; vec2 f=fract(p); vec2 d=min(f,1.-f)*.3; float m=edge(min(d.x,d.y),.005); vec2 q=(fract(f*5.)-.5)*.06; float dt=1.-smoothstep(.011,.017,length(q)); c=tone(vec3(.82),b1,.18)*mix(.5,1.,m)*(1.+.16*dt); h=m*.4+dt*.6; }
  o=vec4(clamp(c,0.,1.),clamp(h,0.,1.));
}`;

export function makeTextures(r, size) {
  const t = new THREE.WebGLArrayRenderTarget(size, size, LAYERS, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false });
  t.texture.anisotropy = 8; t.texture.minFilter = THREE.LinearMipmapLinearFilter; const p = new Pass(FS, { uL: { value: 0 } });
  for (let i = 0; i < LAYERS; i++) { p.uniforms.uL.value = i; if (i === LAYERS - 1) t.texture.generateMipmaps = true; p.render(r, t, i); }
  r.setRenderTarget(null); return t.texture;
}
/** 可平铺的二维噪声：r 低频云状，g 中频，b 细颗粒，a 蓝噪近似 */
export function makeNoise(r) {
  const t = new THREE.WebGLRenderTarget(512, 512, { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true });
  const p = new Pass(`out vec4 o; float hp(vec2 i,float per,float s){ i=mod(i,per); return h33(ivec3(ivec2(i),int(s))).x; }
  float pn(vec2 p,float per,float s){ p*=per; vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hp(i,per,s),hp(i+vec2(1,0),per,s),f.x),mix(hp(i+vec2(0,1),per,s),hp(i+1.,per,s),f.x),f.y); }
  float pf(vec2 p,float per,float s){ float a=.5,r=0.; for(int i=0;i<5;i++){ r+=a*pn(p,per,s+float(i)); per*=2.; a*=.5; } return r/.97; }
  void main(){ vec2 w=vUv+vec2(pf(vUv,4.,60.),pf(vUv,4.,70.))*.12; o=vec4(pf(w,4.,1.),pf(w,12.,2.),pf(vUv,64.,3.),h33(ivec3(ivec2(gl_FragCoord.xy),9)).x); }`);
  p.render(r, t); r.setRenderTarget(null); t.texture.anisotropy = 4; return t.texture;
}
