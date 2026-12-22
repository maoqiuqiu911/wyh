// 所有着色器共享的基础函数
export const COMMON = /* glsl */ `
#define PI 3.14159265359
#define TAU 6.28318530718
#define sat(x) clamp(x, 0.0, 1.0)
float sq(float x){ return x*x; }
float lum(vec3 c){ return dot(c, vec3(0.2126,0.7152,0.0722)); }
float remap(float v,float a,float b,float c,float d){ return c+(v-a)/(b-a)*(d-c); }
float remap01(float v,float a,float b){ return clamp((v-a)/(b-a),0.0,1.0); }
uint uhash(uint x){ x^=x>>16u; x*=0x7feb352du; x^=x>>15u; x*=0x846ca68bu; x^=x>>16u; return x; }
uvec3 pcg3(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v; }
vec3 h33(ivec3 p){ return vec3(pcg3(uvec3(p+ivec3(32768))))*(1.0/4294967295.0); }
vec3 h32(ivec2 p){ return h33(ivec3(p,7)); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*0.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float h11(float p){ p=fract(p*0.1031); p*=p+33.33; p*=p+p; return fract(p); }
vec2 h12(float p){ vec3 q=fract(vec3(p)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
float vnoise(vec2 p){ ivec2 i=ivec2(floor(p)); vec2 f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  float a=h32(i).x,b=h32(i+ivec2(1,0)).x,c=h32(i+ivec2(0,1)).x,d=h32(i+ivec2(1,1)).x; return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float vnoise3(vec3 p){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h33(i).x,h33(i+ivec3(1,0,0)).x,f.x),mix(h33(i+ivec3(0,1,0)).x,h33(i+ivec3(1,1,0)).x,f.x),f.y),
             mix(mix(h33(i+ivec3(0,0,1)).x,h33(i+ivec3(1,0,1)).x,f.x),mix(h33(i+ivec3(0,1,1)).x,h33(i+ivec3(1,1,1)).x,f.x),f.y),f.z); }
float fbm(vec2 p,int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+17.3; a*=.5; } return s; }
float fbm3(vec3 p,int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*vnoise3(p); p=p*2.03+vec3(11.7,5.3,8.1); a*=.5; } return s; }
float phaseHG(float c,float g){ float g2=g*g; return (1.-g2)/(4.*PI*pow(max(1.+g2-2.*g*c,1e-4),1.5)); }
float phaseM(float c,float g){ float g2=g*g; return 3./(8.*PI)*((1.-g2)*(1.+c*c))/((2.+g2)*pow(max(1.+g2-2.*g*c,1e-4),1.5)); }
float phaseR(float c){ return 3./(16.*PI)*(1.+c*c); }
`;

export const FSQ_VS = /* glsl */ `
precision highp float;
in vec3 position; out vec2 vUv;
void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }
`;

export const HEAD = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp sampler2DArray; precision highp sampler2DShadow;
`;
