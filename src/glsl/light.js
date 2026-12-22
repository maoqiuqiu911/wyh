// 光照：太阳/月亮 + 阴影、灯笼点光、灯塔光束、天空环境光、与天空一致的空气透视
export const NL = 10, NB = 3;
export const LIGHT = /* glsl */ `
#define NL ${NL}
#define NB ${NB}
uniform vec3 uCamPos,uKeyDir,uKeyCol,uDeep; uniform vec4 uFog; uniform float uTime;
uniform vec4 uLP[NL]; uniform vec3 uLC[NL]; uniform int uLN;
uniform vec4 uBP[NB],uBD[NB]; uniform vec3 uBC[NB];
uniform sampler2D tIrr; uniform sampler2DShadow tSh0,tSh1; uniform mat4 uShM0,uShM1; uniform vec4 uShP;
float shTap(sampler2DShadow t,vec3 q,float r,vec2 fc){ float a=ign(fc)*TAU,s=0.; for(int i=0;i<8;i++){ float k=sqrt((float(i)+.5)/8.)*r; float b=a+float(i)*2.39996; s+=textureLod(t,vec3(q.xy+vec2(cos(b),sin(b))*k,q.z),0.); } return s/8.; }
float shadowAt(vec3 P,vec3 N,vec2 fc){
  if(uShP.w<.5) return 1.;
  float nl=sat(dot(N,uKeyDir)); vec3 q=(uShM0*vec4(P+N*(.02+.05*(1.-nl)),1.)).xyz; vec3 a=abs(q-.5); float m=max(a.x,max(a.y,a.z)); float s0=1.;
  if(m<.495){ s0=shTap(tSh0,vec3(q.xy,q.z-.0006),uShP.x,fc); }
  float f=smoothstep(.42,.49,m); if(f<=0.) return s0;
  vec3 q1=(uShM1*vec4(P+N*(.35+.9*(1.-nl)),1.)).xyz; vec3 a1=abs(q1-.5); float s1=1.; if(max(a1.x,max(a1.y,a1.z))<.495) s1=shTap(tSh1,vec3(q1.xy,q1.z-.0012),uShP.y,fc);
  return mix(s0,s1,f); }
vec3 irrAt(vec3 n){ return textureLod(tIrr,vec2(atan(n.z,n.x)/TAU+.5,acos(clamp(n.y,-1.,1.))/PI),0.).rgb; }
float ggx(float nh,float r){ float a=r*r,a2=a*a,d=nh*nh*(a2-1.)+1.; return a2/(PI*d*d+1e-7); }
float visG(float nl,float nv,float r){ float k=r*r*.5; return .25/((nl*(1.-k)+k)*(nv*(1.-k)+k)); }
vec3 envB(vec3 F0,float r,float nv){ vec4 q=r*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a=min(q.x*q.x,exp2(-9.28*nv))*q.x+q.y; vec2 ab=vec2(-1.04,1.04)*a+q.zw; return F0*ab.x+ab.y; }
vec3 brdf(vec3 alb,vec3 F0,float r,vec3 N,vec3 V,vec3 L){ float nl=dot(N,L); if(nl<=0.) return vec3(0.); vec3 H=normalize(L+V); float nv=max(dot(N,V),.02),nh=sat(dot(N,H)),vh=sat(dot(V,H)); vec3 F=F0+(1.-F0)*pow(1.-vh,5.); return (alb/PI*(1.-F)+F*min(ggx(nh,r)*visG(nl,nv,r),40.))*nl; }
vec3 beamAt(int i,vec3 P,out vec3 L){ vec3 v=P-uBP[i].xyz; float d=max(length(v),.1); L=-v/d; if(uBD[i].w<=.001) return vec3(0.); float c=abs(dot(v/d,uBD[i].xyz)); return uBC[i]*uBD[i].w*smoothstep(uBP[i].w,mix(uBP[i].w,1.,.75),c)/(1.+sq(d/140.))*smoothstep(3.,14.,d); }
vec3 skyEnv(vec3 R,float lod){ vec3 u=skyFull(vec3(R.x,max(R.y,.01),R.z),lod); if(R.y>.12) return u; vec3 s=skyFull(vec3(R.x,max(-R.y,.02),R.z),lod+1.)*(.03+.6*pow(1.-min(1.,abs(R.y)),5.))+uDeep*irrAt(vec3(0.,1.,0.))*.25; return mix(s,u,smoothstep(-.12,.12,R.y)); }
float fogOD(vec3 a,vec3 b){ vec3 v=b-a; float H=uFog.y,dy=v.y/H; float f=abs(dy)>1e-3?(1.-exp(-dy))/dy:1.; return uFog.x*length(v)*exp(-max(a.y,0.)/H)*f; }
vec3 fogCol(vec3 d){ return skyFull(normalize(vec3(d.x,abs(d.y)*.6+.012,d.z)),5.); }
vec3 applyFog(vec3 c,vec3 P){ vec3 v=P-uCamPos; float od=fogOD(uCamPos,P); vec3 T=exp(-od*vec3(.86,1.,1.18)); return c*T+fogCol(normalize(v))*(1.-T); }
struct Surf{ vec3 alb; vec3 n; float rough; vec3 F0; vec3 emi; float ao; vec3 trans; };
vec3 shadeSurf(Surf s,vec3 P,vec2 fc){
  vec3 V=normalize(uCamPos-P); float nv=max(dot(s.n,V),.02); vec3 c=s.emi;
  float sh=shadowAt(P,s.n,fc); c+=uKeyCol*sh*brdf(s.alb,s.F0,max(s.rough,.05),s.n,V,uKeyDir);
  if(s.trans.x+s.trans.y+s.trans.z>0.){ float b=sat(dot(-s.n,uKeyDir)*.6+.4)*(.35+.65*pow(sat(dot(-V,uKeyDir)),3.)*1.6); c+=uKeyCol*sh*s.trans*b/PI; c+=irrAt(-s.n)*s.trans*.5; }
  for(int i=0;i<NL;i++){ if(i>=uLN) break; vec3 v=uLP[i].xyz-P; float d2=dot(v,v),r=uLP[i].w; if(d2>r*r*900.) continue; float d=sqrt(d2); vec3 L=v/max(d,1e-3); float at=1./(d2+r*r*.35)*sq(sat(1.-sq(d2/(r*r*900.)))); vec3 lc=uLC[i]*at; c+=lc*(brdf(s.alb,s.F0,max(s.rough,.12),s.n,V,L)+s.alb*.03+s.trans/PI*sat(dot(-s.n,L)*.8+.2)); }
  for(int i=0;i<NB;i++){ vec3 L; vec3 b=beamAt(i,P,L); if(b.x+b.y+b.z>0.) c+=b*(brdf(s.alb,s.F0,max(s.rough,.1),s.n,V,L)+s.trans/PI*sat(dot(-s.n,L))); }
  c+=irrAt(s.n)*s.alb*s.ao;
  vec3 R=reflect(-V,s.n); c+=skyEnv(R,s.rough*7.5)*envB(s.F0,s.rough,nv)*mix(s.ao,1.,.25)*sat(1.+R.y*1.2+.3);
  return c; }
`;
