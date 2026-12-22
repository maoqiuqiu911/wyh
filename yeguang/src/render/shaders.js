import { HEAD, COMMON } from '../core/glsl.js';
export const NS = 6; // 带阴影的路灯数量
export const ND = 6; // 动态点光数量

/** 全局光照采样 + 路灯 + 动态光 */
export const LIGHT = /* glsl */ `
uniform sampler3D tG0,tG1,tG2,tH0,tH1,tH2; uniform vec3 uGMin,uGInv; uniform vec4 uWave; uniform vec3 uAmbA,uAmbB; uniform float uGiK;
uniform vec4 uSP[6],uSD[6]; uniform vec3 uSC[6]; uniform mat4 uSM[6]; uniform highp sampler2DShadow tSh;
uniform vec4 uDP[6]; uniform vec3 uDC[6]; uniform vec4 uCat;
struct SH{ vec4 r,g,b; };
SH giAt(vec3 p){ vec3 q=(p-uGMin)*uGInv; float w=uWave.y<=0.?0.:smoothstep(uWave.x-uWave.y,uWave.x+uWave.y,p.z); SH s; // w: 已经切换到新一份光照的比例
  if(w<.999){ s.r=textureLod(tG0,q,0.); s.g=textureLod(tG1,q,0.); s.b=textureLod(tG2,q,0.); } else s=SH(vec4(0.),vec4(0.),vec4(0.));
  if(w>.001){ s.r=mix(s.r,textureLod(tH0,q,0.),w); s.g=mix(s.g,textureLod(tH1,q,0.),w); s.b=mix(s.b,textureLod(tH2,q,0.),w); }
  float f=smoothstep(.5,.455,abs(q.x-.5))*smoothstep(1.06,.97,q.y)*smoothstep(.5,.49,abs(q.z-.5)); // 体素范围外过渡到固定的环境光
  vec3 A=uAmbA*4.+uAmbB*1.2; vec3 st=vec3(0.); if(f<.999){ vec2 g=vec2(mod(p.x+7.,14.)-7.,min(abs(p.z+61.),abs(p.z+73.))); st=vec3(.9,.95,1.1)*2.6/(1.+dot(g,g)*.3+max(p.y-5.,0.)*max(p.y-5.,0.)); }
  s.r=mix(vec4(A.r+st.r,0.,A.r*.4,0.),s.r,f); s.g=mix(vec4(A.g+st.g,0.,A.g*.4,0.),s.g,f); s.b=mix(vec4(A.b+st.b,0.,A.b*.4,0.),s.b,f); return s; }
float shE(vec4 s,vec3 n){ float r=min(length(s.yzw)/max(s.x,1e-4),.96); float q=.5+.5*dot(n,s.yzw)/max(length(s.yzw),1e-5); float p=1.+2.*r,a=(1.-r)/(1.+r); return s.x*.25*(a+(1.-a)*(p+1.)*pow(q,p)); }
vec3 giE(SH s,vec3 n){ return vec3(shE(s.r,n),shE(s.g,n),shE(s.b,n))*uGiK; }
vec3 giA(vec3 p){ SH s=giAt(p); return vec3(s.r.x,s.g.x,s.b.x)*uGiK; }
float spotSh(int i,vec3 p){ vec4 h=uSM[i]*vec4(p,1.); vec3 q=h.xyz/h.w; vec2 c=vec2(i%3,i/3); vec2 u=(clamp(q.xy,.004,.996)+c)/vec2(3.,2.); return texture(tSh,vec3(u,q.z)); }
float spotAt(int i,vec3 p,out vec3 w){ vec3 v=uSP[i].xyz-p; float d2=dot(v,v),D=sqrt(d2); w=v/D; if(D>uSP[i].w) return 0.; float ca=dot(-w,uSD[i].xyz); float f=smoothstep(uSD[i].w,mix(uSD[i].w,1.,.6),ca); float win=sat(1.-pow(D/uSP[i].w,4.)); return f*win*win/(d2+.1); }
`;

/** 不透明物体的通用材质 */
export const VERT = HEAD + COMMON + /* glsl */ `
in vec3 position; in vec4 normal; in vec2 uv; in vec4 aC,aA,aQ;
uniform mat4 modelMatrix,viewMatrix,projectionMatrix; uniform float uTime,uWind; uniform vec3 uCam;
out vec3 vP,vN; out vec2 vU; out vec4 vC; flat out ivec4 vA; out vec4 vQ; out vec3 vL;
void main(){ vec3 p=position; vL=p; vC=vec4(pow(aC.rgb,vec3(2.2)),aC.a); vA=ivec4(aA+.5); vQ=aQ; vU=uv; vec4 w=modelMatrix*vec4(p,1.); vec3 n=normalize(mat3(modelMatrix)*normal.xyz);
  if(aC.a>.004){ float k=aC.a*aC.a*.32; float ph=dot(floor(w.xyz*.7),vec3(1.7,.6,2.3)); float a=sin(uTime*1.7+ph)*.6+sin(uTime*3.1+ph*1.7+w.y*2.)*.4; w.xyz+=vec3(a,-.12*abs(a),sin(uTime*1.3+ph*2.)*.7)*k*uWind; n=normalize(n+vec3(a,0.,a)*k*.8); }
  vP=w.xyz; vN=n; gl_Position=projectionMatrix*viewMatrix*w; }`;

const FCOMMON = HEAD + COMMON + LIGHT + /* glsl */ `
uniform sampler2DArray tTex; uniform sampler2D tAtlas,tNoise,tRefl; uniform highp samplerCube tEnv; uniform vec3 uCam; uniform mat4 viewMatrix,uReflVP; uniform float uTime,uWet,uRain,uRefl,uGL[16],uTS[16],uEnvK; uniform vec3 uHaze; uniform vec4 uRes;
in vec3 vP,vN; in vec2 vU; in vec4 vC; flat in ivec4 vA; in vec4 vQ; in vec3 vL;
`;
export const FRAG = FCOMMON + /* glsl */ `
layout(location=0) out vec4 o;
// 雨滴落在水面上的涟漪：每格一圈，向外扩散并衰减
vec2 ripple(vec2 p,float s,float sp){ vec2 r=vec2(0.); for(int k=0;k<2;k++){ vec2 q=p*s+float(k)*vec2(.37,.71); vec2 i=floor(q),f=fract(q); vec3 h=h32(ivec2(i)+k*91); float t=fract(uTime*sp*(.7+.5*h.z)+h.x*7.3); vec3 h2=h32(ivec2(i)+ivec2(floor(uTime*sp*(.7+.5*h.z)+h.x*7.3))*13+k*37); if(h2.z>uRain*.85) continue; vec2 d=f-(.3+.4*h2.xy); float l=length(d); float w=sin((l-t*.34)*70.)*smoothstep(.05,.0,abs(l-t*.34))*(1.-t)*(1.-t); r+=d/max(l,.01)*w; } return r; }
vec3 bump(vec3 N,vec3 P,vec2 uv,float layer,float k){ // 由高度差求法线
  vec3 px=dFdx(P),py=dFdy(P); vec2 ux=dFdx(uv),uy=dFdy(uv); vec3 T=normalize(px*uy.y-py*ux.y+1e-6),B=normalize(py*ux.x-px*uy.x+1e-6); if(ux.x*uy.y-ux.y*uy.x<0.){ T=-T; B=-B; }
  float e=1./700.; float h=texture(tTex,vec3(uv,layer)).a; vec2 g=vec2(texture(tTex,vec3(uv+vec2(e,0.),layer)).a-h,texture(tTex,vec3(uv+vec2(0.,e),layer)).a-h); float fw=max(length(ux),length(uy)); k*=smoothstep(.02,.002,fw); return normalize(N-(T*g.x+B*g.y)*k); }
vec3 warmPick(float h,float cool){ vec3 c=h<.5?vec3(1.,.62,.27):h<.78?vec3(1.,.74,.42):h<.9?vec3(.95,.9,.78):vec3(.55,.85,1.); return mix(c,vec3(.6,.86,1.),cool); }
// 窗户里的“假房间”：按视线方向与房间盒子求交
vec3 roomCol(vec2 uv,vec2 sz,vec3 vt,float seed,vec3 lc,out float em){ vec3 h=h32(ivec2(int(seed*255.),17)); vec3 h2=h32(ivec2(int(seed*255.),51)); vec3 ro=vec3(uv*sz,0.),rd=vt; float dep=1.7+h.x*1.6; vec3 bx=vec3(sz.x,sz.y+.35,dep); ro.y+=.05; vec3 t3=(step(0.,rd)*bx-ro)/(rd+1e-5*sign(rd)); float t=min(t3.x,min(t3.y,t3.z)); vec3 q=ro+rd*t; vec3 c;
  if(t==t3.z){ c=vec3(.78,.72,.64); vec2 b=q.xy; if(h2.x<.45){ vec2 s=vec2(.42,.3); vec2 i=floor(b/s),f=fract(b/s); if(b.x>sz.x*.45){ c=vec3(.42,.27,.17); vec3 r=h32(ivec2(i)+int(seed*99.)); if(f.y>.12&&f.y<.55+.35*r.y) c=mix(vec3(.75,.25,.2),vec3(.25,.45,.55),r.x)*(.6+.4*step(.15,fract(f.x*5.+r.z))); } } else if(h2.x<.8){ if(abs(b.x-sz.x*.35)<.28&&abs(b.y-bx.y*.62)<.2) c=mix(vec3(.3,.45,.6),vec3(.85,.5,.3),h2.y)*(.7+.5*fract(b.y*7.)); } }
  else if(t==t3.y) c=rd.y>0.?vec3(.85,.82,.78):vec3(.45,.3,.2); else c=vec3(.7,.66,.6);
  vec3 lp=vec3(sz.x*.5,bx.y-.25,dep*.5); float d=length(q-lp); c*=1.1/(.35+d*d*.8); vec3 pl=ro+rd*((lp.z)/max(rd.z,.05)); float lampd=length((pl-lp).xy*vec2(1.,1.6)); c+=smoothstep(.2,.14,lampd)*4.;
  float cur=h2.z; float cu=min(uv.x,1.-uv.x); float cw=cur<.35?.5:cur<.75?.12+.16*h.y:0.; float fold=.75+.25*sin(uv.x*sz.x*46.+h.x*9.); if(cu<cw){ c=mix(vec3(.9,.78,.62),vec3(.62,.72,.8),step(.6,h.z))*fold*(.35+.5*smoothstep(0.,1.,uv.y))*(cur<.35?.85:.7); } 
  if(cur>.9){ float sl=fract(uv.y*sz.y*16.); c*=mix(.25,1.,smoothstep(.35,.5,sl)); }
  em=1.; return c*lc; }
vec3 envAt(vec3 R,float rough,vec3 L0){ vec3 e=textureLod(tEnv,vec3(-R.x,R.yz),rough*6.).rgb; return e*uEnvK*mix(vec3(1.),clamp(L0*2.2+.25,0.,1.6),.5); }
vec4 stdShade(){
  int L=vA.x,K=vA.y; vec3 V=normalize(uCam-vP); float dist=length(uCam-vP); vec3 N=normalize(vN); if(dot(N,V)<-.12) N=-N; vec3 Ng=N; float G=uGL[vA.z];
  if(vA.z==1) G*=smoothstep(uWave.z-1.2,uWave.z+1.2,vP.z); else if(vA.z==2) G*=smoothstep(uWave.w-1.2,uWave.w+1.2,vP.z); // 点灯时一盏接一盏亮起
  vec3 alb=vC.rgb,em=vec3(0.); float rough=vQ.x,metal=vQ.y,e=vQ.z*vQ.z*16.; vec4 tx=vec4(1.,1.,1.,.5); vec2 uv=vU;
  if(K==2){ vec4 a=texture(tAtlas,vU); vec3 c=pow(a.rgb,vec3(2.2)); if(e==0.&&c.g<.3) discard; alb=c*vC.rgb*.75; em=c*vC.rgb*e*G; rough=mix(rough,.35,.5);  }
  else if(K==1){ vec3 T=normalize(vec3(N.z,0.,-N.x)); vec3 vt=vec3(-dot(V,T),-V.y,dot(V,N)); float on=e>0.05?1.:0.; float emi; vec2 sz=vec2(vQ.x*4.,vQ.y*4.); vec3 r=roomCol(vU,sz,vt,vQ.w,vC.rgb,emi); em=r*e*G; alb=vec3(.02,.03,.05); rough=.08; metal=0.; }
  else if(K==6){ // 远处楼房：整面程序化窗格
    vec2 g=vU*vec2(1./1.6,1./3.1); vec2 i=floor(g),f=fract(g); vec3 h=h32(ivec2(i)+int(vQ.w*255.)*77); float fr=step(.16,f.x)*step(f.x,.84)*step(.24,f.y)*step(f.y,.8); fr*=1.-step(.47,f.x)*step(f.x,.53)*.8; float lit=step(h.x,vQ.z*.9); float fl=step(.93,h.y); float aa=smoothstep(.6,.2,max(fwidth(g.x),fwidth(g.y))); vec3 wc=warmPick(h.y,step(.72,h.z)); float gr=.55+.45*smoothstep(.2,.8,f.y); em=mix(vec3(1.,.72,.45)*vQ.z*.32,wc*fr*lit*gr*1.25,aa)*mix(1.,.6,step(.5,h.z)); alb*=mix(1.,.35,fr*aa); alb*=.85+.15*step(.06,f.y); rough=.6; }
  else {
    float layer=float(L); uv/=uTS[L]; tx=texture(tTex,vec3(uv,layer)); vec3 t=pow(tx.rgb,vec3(2.2)); alb*=t*1.18; if(K!=3&&K!=7&&dist<26.) N=bump(N,vP,uv,layer,L==1?1.6:L==11?.0:1.0);
    if(e>0.) em=vC.rgb*e*G;
    if(K==7){ float r=.5+.5*cos(vU.y*PI*2.*11.); float v=vU.y; em=vC.rgb*e*G*(.35+.65*smoothstep(0.,.35,v)*smoothstep(1.,.45,v))*(.72+.28*r)*mix(vec3(1.),vec3(1.25,1.5,1.4),exp(-sq((v-.42)*3.4))); alb*=.9; }
    if(K==8) em*=1.+.0*V.x;
    if(K==9){ rough=.62; }
  }
  // 大范围的明暗起伏、雨水冲刷的痕迹与墙根的湿痕，让大面积平涂不死板
  if(K==0||K==4||K==5){ vec2 nu=abs(Ng.y)>.6?vP.xz:vec2(vP.x+vP.z,vP.y); vec4 n=texture(tNoise,nu*.045); alb*=.8+.4*n.r; if(abs(Ng.y)<.5&&L!=12&&L!=0&&K==0){ float st=texture(tNoise,vec2(nu.x*.55,nu.y*.028)).g; alb*=1.-.2*smoothstep(.5,.75,st); float ba=smoothstep(1.1,0.,vP.y-n.g*.6); alb*=1.-.28*ba; } }
  vec3 Lp=vP+Ng*.17; SH sh=giAt(Lp); vec3 A=vec3(sh.r.x,sh.g.x,sh.b.x)*.25*uGiK;
  float exposed=smoothstep(.2,.8,Ng.y); float wet=uWet*(.35+.65*exposed)*step(-.3,Ng.y);
  vec3 E=giE(sh,N); if(K==3) E=E*.72+giE(sh,-N)*.5; vec3 spec=vec3(0.);
  if(K!=4&&K!=5){ rough=mix(rough,rough*.55,wet); alb*=1.-.22*wet; }
  float a2=sq(max(rough*rough,.02));
  for(int i=0;i<6;i++){ if(uSC[i].r+uSC[i].g+uSC[i].b<=0.) continue; vec3 w; float f=spotAt(i,vP,w); if(f<=1e-4) continue; float nl=dot(N,w); float dn=K==3?abs(nl)*.6+.25:max(nl,0.); if(dn<=0.) continue; f*=spotSh(i,vP+Ng*.05+w*.03); vec3 H=normalize(w+V); float nh=max(dot(N,H),0.); float D=a2/(PI*sq(nh*nh*(a2-1.)+1.)); E+=uSC[i]*f*dn; spec+=uSC[i]*f*max(nl,0.)*min(D,40.)*.045; }
  for(int i=0;i<6;i++){ if(uDP[i].w<=0.) continue; vec3 v=uDP[i].xyz-vP; float d2=dot(v,v); float win=sat(1.-sq(d2/sq(uDP[i].w))); if(win<=0.) continue; vec3 w=v/sqrt(d2); float f=win*win/(d2+.06); float nl=K==3?.6:max(dot(N,w),0.); vec3 H=normalize(w+V); float nh=max(dot(N,H),0.); float D=a2/(PI*sq(nh*nh*(a2-1.)+1.)); E+=uDC[i]*f*nl; spec+=uDC[i]*f*nl*min(D,20.)*.045; }
  if(uCat.w>0.){ vec3 d=vP-uCat.xyz; d.y*=.5; E*=1.-.6*uCat.w*exp(-dot(d,d)*22.)*step(-.02,uCat.y+.4-vP.y)*float(K!=9); }
  vec3 col=vec3(0.); float NV=max(dot(N,V),1e-3); vec3 R=reflect(-V,N);
  if((K==4||K==5)&&uRefl<.5){
    // 湿地：细颗粒的沥青 + 不均匀的水膜 + 低洼处的积水
    vec4 n1=texture(tNoise,vP.xz*.052),n2=texture(tNoise,vP.xz*.31+.3),n3=texture(tNoise,vP.xz*2.7); float curb=K==4?smoothstep(1.5,2.25,abs(vP.x))*step(-60.5,vP.z)+smoothstep(1.5,2.25,abs(vP.x))*step(vP.z,-73.5):0.;
    float pu=n1.r*.72+n2.g*.28+curb*.09-(tx.a-.5)*(K==5?.22:.1); float puddle=smoothstep(.50,.585,pu)*(K==5?.75:1.)*uWet; float film=uWet*(.45+.55*smoothstep(.3,.62,n2.r*.6+n1.g*.4));
    rough=mix(mix(.5,K==4?.19:.24,film),.035,puddle); float grain=(n3.b-.5)*.5+(tx.a-.5); alb*=mix(1.,K==4?.24:.4,film*.85)*mix(1.,.9,puddle);
    vec3 nn=normalize(mix(N,Ng,puddle*.96)); vec2 rp=(ripple(vP.xz,3.2,1.5)+ripple(vP.zx+3.7,5.1,1.9)*.7)*uRain*smoothstep(16.,3.,dist)*(.25+.75*puddle); vec2 wv=(texture(tNoise,vP.xz*.21+uTime*.013).rg-.5+texture(tNoise,vP.xz*.37-uTime*.017).gr-.5)*.012*puddle; nn=normalize(nn+vec3(rp.x*.34+wv.x,0.,rp.y*.34+wv.y));
    vec3 Vr=V; float nv=max(dot(nn,Vr),.02); float F=.02+.98*pow(1.-nv,5.); F=mix(F*mix(.8,3.6,film)+(K==4?.11:.07)*film,max(F*1.15,.075),puddle); F=min(F,.9); 
    float ang=ign(gl_FragCoord.xy)*TAU; float sp=rough*rough; vec3 rc=vec3(0.); float wt=0.; vec3 R0=reflect(-Vr,nn); R0.y=max(R0.y,.02); 
    vec4 cp=uReflVP*vec4(vP+R0*6.,1.); vec4 b0=textureLod(tRefl,cp.xy/cp.w*.5+.5,3.); float hh=clamp(b0.a,.15,14.); float t0=clamp(hh/max(R0.y,.03),.3,60.);
    for(int i=0;i<RS;i++){ float u=(float(i)+fract(ang*3.7+float(i)*.618))/float(RS); float th=sqrt(sp*sp*u/max(1.-u*.985,.02)); th=min(th,.9); float ph=float(i)*2.399963+ang; vec3 h=normalize(nn+vec3(cos(ph),0.,sin(ph))*th); vec3 r=reflect(-Vr,h); if(r.y<.01) r.y=.01; vec3 hp=vP+r*t0; vec4 c=uReflVP*vec4(hp,1.); if(c.w<=0.) continue; vec2 q=c.xy/c.w*.5+.5; vec2 cq=clamp(q,.002,.998); float ed=1.-.6*smoothstep(0.,.12,max(abs(q.x-cq.x),abs(q.y-cq.y))); float ld=clamp(log2(1.+th*0.+sp*t0*uRes.y*.22/max(dist+t0,1.)),0.,4.5); vec3 s=textureLod(tRefl,cq,ld).rgb; s=s/(1.+lum(s)*.06); rc+=s*ed; wt+=1.; }
    rc/=max(wt,1.); float occ=mix(.55+.45*smoothstep(-.35,.15,grain),1.,puddle); vec3 sheen=A*(.05+.10*film)*(.5+n3.b); col=alb*E*(1.-F)+rc*F*occ*1.25+sheen*alb*2.+spec*mix(.35,.1,puddle)*(.4+grain);
    return vec4(col,1.); }
  if(K==4||K==5){ col=alb*E*.7; return vec4(col,1.); }
  float F0=mix(.04,.7,metal); float gl=1.-rough; float Fr=F0+(max(gl,F0)-F0)*pow(1.-NV,5.); vec3 sc=metal>.3?mix(vec3(1.),alb*1.6+.1,metal):vec3(1.);
  vec3 env=envAt(R,rough,A*4.); vec3 glossy=giE(sh,R)*.35; vec3 Rs=mix(env,glossy,smoothstep(.35,.7,rough));
  col=alb*E*(1.-metal*.85)+sc*Fr*Rs*(K==3?.4:1.)+spec*sc*(1.+metal*3.)+em;
  if(K==1){ float drops=texture(tNoise,vec2(vU.x*3.,vU.y*1.2)).b; col+=env*(.03+.4*pow(1.-NV,4.))*(.7+.6*drops); }
  if(K==9){ float rim=pow(1.-NV,2.5); col=alb*E+A*4.*rim*.16+spec*.6+em; }
  return vec4(col,em.r+em.g+em.b>.12||K==6?0.:1.); }
void main(){
  if(uRefl>.5&&vP.y<.02) discard;
  vec4 c=stdShade();
  if(uRefl>.5){ float d=length(uCam-vP); float f=1.-exp(-d*.012); c.rgb=mix(min(c.rgb,vec3(9.)),uHaze,f); o=vec4(c.rgb,clamp(vP.y,0.,30.)); }
  else o=vec4(min(c.rgb,vec3(40.)),c.a);
}`;

/** 透明玻璃与霓虹灯管 */
export const GLASS_FS = FCOMMON + /* glsl */ `
layout(location=0) out vec4 o;
void main(){ if(uRefl>.5&&vP.y<.02) discard; vec3 V=normalize(uCam-vP),N=normalize(vN); if(dot(N,V)<0.) N=-N; float G=uGL[vA.z]; if(vA.z==1) G*=smoothstep(uWave.z-1.2,uWave.z+1.2,vP.z); else if(vA.z==2) G*=smoothstep(uWave.w-1.2,uWave.w+1.2,vP.z); float e=vQ.z*vQ.z*16.;
  if(vA.y==2){ vec4 a=texture(tAtlas,vU); vec3 c=pow(a.rgb,vec3(2.2))*vC.rgb; o=vec4(c*e*G+c*.04,max(c.r,max(c.g,c.b))*.25); return; } // 霓虹：加色
  float NV=max(dot(N,V),.01); vec2 q=vec2(dot(vP,normalize(vec3(N.z,1e-4,-N.x))),vP.y); vec2 g=q*vec2(26.,18.); vec2 i=floor(g),f=fract(g)-.5; vec3 h=h32(ivec2(i)); float dr=smoothstep(.2*h.z+.04,.02,length(f-(h.xy-.5)*.5))*step(.55,h.z)*uWet; vec2 dn=(f-(h.xy-.5)*.5)*dr*3.; // 玻璃上的水珠
  float run=smoothstep(.72,.8,texture(tNoise,vec2(q.x*1.3,q.y*.12+uTime*.012*uRain)).b)*uRain*.35; vec3 n=normalize(N+vec3(dn.x,dn.y,dn.x)*.8); vec3 R=reflect(-V,n); float F=.04+.6*pow(1.-NV,4.);
  SH sh=giAt(vP+N*.17); vec3 A=vec3(sh.r.x,sh.g.x,sh.b.x)*.25*uGiK; vec3 c=textureLod(tEnv,vec3(-R.x,R.yz),1.2).rgb*uEnvK*F*mix(.5,1.,sat(lum(A)*4.)); c+=A*(dr*.35+run*.12)+vC.rgb*A*.04; for(int k=0;k<6;k++){ if(uSC[k].r<=0.) continue; vec3 w; float s=spotAt(k,vP,w); c+=uSC[k]*s*(dr*.12+run*.03); }
  o=vec4(c+vC.rgb*e*G,vQ.w*.5+F*.5+dr*.1); if(uRefl>.5) o.rgb=min(o.rgb,vec3(6.)); }`;

/** 只写深度（路灯阴影） */
export const DEPTH_FS = HEAD + 'out vec4 o; void main(){ o=vec4(1.); }';

export const SKY_FS = HEAD + COMMON + /* glsl */ `
uniform sampler2D tNoise; uniform vec3 uZen,uHor,uMoonD,uCloud; uniform float uTime,uClear,uRefl; in vec3 vD; out vec4 o;
void main(){ vec3 d=normalize(vD); float y=max(d.y,0.); vec3 c=mix(uHor,uZen,pow(y,.55)); vec2 p=d.xz/(d.y+.28)*.11; vec2 w=(texture(tNoise,p*.7+uTime*.0004).rg-.5)*.16; float n=textureLod(tNoise,p+w+uTime*.0011,1.).r*.62+textureLod(tNoise,p*2.6+w*2.-uTime*.0007,1.).g*.38;
  float th=mix(.34,.56,uClear); float cl=smoothstep(th,th+.2,n)*smoothstep(-.02,.2,d.y); float ed=smoothstep(th,th+.09,n)-smoothstep(th+.09,th+.26,n); float md=max(dot(d,uMoonD),0.);
  float st=0.; { vec2 q=d.xz/(d.y+.6)*90.; vec2 i=floor(q); vec3 h=h32(ivec2(i)); vec2 f=fract(q)-.2-.6*h.xy; st=step(.93,h.z)*smoothstep(.09,.0,length(f))*(.4+.6*sin(uTime*2.+h.x*40.)*.5+.3); } c+=st*vec3(.7,.85,1.)*uClear*smoothstep(.05,.4,d.y)*1.4;
  vec3 cc=uCloud*(.55+.9*smoothstep(.25,.75,n))+uHor*.5*(1.-y); cc+=vec3(.55,.7,1.)*(pow(md,18.)*.5+pow(md,90.)*1.4)*uClear*(1.-cl*.55); c=mix(c,cc,cl*.92); c+=ed*uCloud*.35+ed*vec3(.6,.75,1.)*pow(md,8.)*uClear*.5;
  float disc=smoothstep(.99925,.9994,md); float cr=texture(tNoise,(d.xy-uMoonD.xy)*3.).r; c+=(disc*vec3(1.,.96,.86)*5.*(.75+.4*cr)+vec3(.35,.5,.85)*pow(md,220.)*.8)*uClear*(1.-cl*.88);
  o=vec4(c,uRefl>.5?30.:0.); }`;
export const SKY_VS = HEAD + `in vec3 position; uniform mat4 viewMatrix,projectionMatrix; out vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }`;

/** 雨丝：跟随镜头的循环盒子，亮度取自所在位置的真实光照 */
export const RAIN_VS = HEAD + COMMON + LIGHT + /* glsl */ `
in vec3 position; in vec4 aS; uniform sampler2D tRoof; uniform mat4 viewMatrix,projectionMatrix; uniform vec3 uCam,uBox; uniform float uTime,uRain,uFwd; uniform vec4 uRes; out float vY; out vec3 vCo; out float vX;
void main(){ vec3 sl=vec3(.07,-1.,.03); vec3 p=aS.xyz*uBox; float sp=9.+aS.w*3.; p+=sl*uTime*sp; vec3 o=uCam-uBox*.5; p=mod(p-o,uBox)+o; float len=.34+.3*aS.w; vec3 v=p-uCam; float D=length(v); vec3 sd=normalize(cross(sl,v)); float wd=max(.0022,D*1.1*uRes.w); vec3 q=p+sl*(position.y-.5)*len+sd*position.x*wd; vY=position.y; vX=position.x;
  vec3 A=giA(p); vec3 c=A*.055; for(int i=0;i<6;i++){ vec3 w; float s=spotAt(i,p,w); if(s>0.) c+=uSC[i]*s*.085*spotSh(i,p); } for(int i=0;i<6;i++){ if(uDP[i].w<=0.) continue; vec3 t=uDP[i].xyz-p; c+=uDC[i]*.05/(dot(t,t)+.2)*step(dot(t,t),sq(uDP[i].w)); }
  float ex=step(fract(aS.w*17.3+aS.x*5.),uRain); vCo=min(c,vec3(1.6))*smoothstep(.5,1.6,D)*smoothstep(uBox.x*.5,uBox.x*.32,D)*(.0022/wd*.6+.4)*ex;
  gl_Position=projectionMatrix*viewMatrix*vec4(q,1.); vec2 ru=(p.xz-vec2(-16.,-124.))/vec2(32.,140.); float rf=all(lessThan(abs(ru-.5),vec2(.5)))?textureLod(tRoof,ru,0.).r:0.; if(q.y<max(.02,rf)||ex<.5) gl_Position=vec4(2.,2.,2.,1.); }`;
export const RAIN_FS = HEAD + `in float vY,vX; in vec3 vCo; uniform sampler2D tMask; uniform float uShel; out vec4 o; void main(){ float a=smoothstep(0.,.25,vY)*smoothstep(1.,.6,vY)*(1.-vX*vX); o=vec4(vCo*a*uShel,0.); }`;

/** 溅起的水花、蒸汽、火花：面向镜头的软片 */
export const PUFF_VS = HEAD + COMMON + LIGHT + /* glsl */ `
in vec3 position; in vec4 aP,aK,aCo; uniform mat4 viewMatrix,projectionMatrix; out vec2 vU; out vec4 vCo; flat out float vK;
void main(){ vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); float c=cos(aK.x),s=sin(aK.x); vec2 q=mat2(c,s,-s,c)*position.xy; if(aK.z>.5&&aK.z<1.5){ u=vec3(0.,1.,0.); q=position.xy; q.y+=.5; } vec3 p=aP.xyz+(r*q.x+u*q.y)*aP.w; vU=position.xy; vK=aK.z; vec3 A=vec3(1.); if(aK.w>.5){ A=giA(aP.xyz)*.12; for(int i=0;i<6;i++){ vec3 w; A+=uSC[i]*spotAt(i,aP.xyz,w)*.1; } } vCo=vec4(aCo.rgb*A,aCo.a*aK.y); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
export const PUFF_FS = HEAD + COMMON + /* glsl */ `
uniform sampler2D tNoise,tZ; uniform vec2 uClip; uniform vec4 uRes; uniform float uTime; in vec2 vU; in vec4 vCo; flat in float vK; out vec4 o; float ln(float z){ return uClip.x*uClip.y/(uClip.y-z*(uClip.y-uClip.x)); }
void main(){ float r=length(vU); if(r>1.) discard; float a; if(vK<.5){ float n=texture(tNoise,vU*.17+vCo.a*.6).r; a=smoothstep(1.,.1,r)*smoothstep(.25,.75,n+.25*(1.-r)); float z=ln(texelFetch(tZ,ivec2(gl_FragCoord.xy),0).r)-ln(gl_FragCoord.z); a*=clamp(z*1.6,0.,1.); }
  else if(vK<1.5){ vec2 q=vU; float y=q.y*.5+.5; float cr=abs(q.x)-y*.55; a=smoothstep(.16,.0,abs(cr))*smoothstep(1.,.2,y)*smoothstep(0.,.1,y); } else a=exp(-r*r*7.)-.0009; o=vec4(vCo.rgb*vCo.a*a,vK<.5?vCo.a*a*.35:0.); }`;
