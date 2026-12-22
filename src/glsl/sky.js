// 天空采样：任何着色器都可以用它得到“某个方向的天空颜色”，保证反射、雾和天空完全一致
export const SKY = /* glsl */ `
uniform sampler2D tSkyR,tSkyM,tCloudA,tCloudB,tAurora;
uniform vec3 uSunDir,uMoonDir,uMoonTint,uNightZen,uNightHor,uFlashDir,uFlashCol;
uniform vec2 uCloudShA,uCloudShB; uniform float uCloudMix,uAurora;
vec3 skyRad(vec3 d){
  d.y=max(d.y,0.); float el=asin(min(d.y,1.));
  vec2 uv=vec2(atan(d.z,d.x)/TAU+.5,(sqrt(el/(.5*PI))*127.+.5)/128.);
  vec3 r=textureLod(tSkyR,uv,0.).rgb; vec4 m=textureLod(tSkyM,uv,0.);
  r+=m.rgb*phaseM(dot(d,uSunDir),.78)+m.a*uMoonTint*phaseM(dot(d,uMoonDir),.78);
  return r+mix(uNightHor,uNightZen,pow(d.y,.4));
}
vec2 panoUV(vec3 d){ float e=asin(clamp(d.y,0.,1.))/(.5*PI); return vec2(atan(d.z,d.x)/TAU+.5,(-.25+sqrt(.0625+3.*e))/1.5); }
vec3 panoDir(vec2 uv){ float e=(.25*uv.y+.75*uv.y*uv.y)*.5*PI; float a=(uv.x-.5)*TAU; return vec3(cos(a)*cos(e),sin(e),sin(a)*cos(e)); }
vec4 cloudAt(vec3 d,float lod){
  float k=max(d.y,0.)/2.2;
  vec4 a=textureLod(tCloudA,panoUV(normalize(vec3(d.x+uCloudShA.x*k,d.y,d.z+uCloudShA.y*k))),lod);
  vec4 b=textureLod(tCloudB,panoUV(normalize(vec3(d.x+uCloudShB.x*k,d.y,d.z+uCloudShB.y*k))),lod);
  vec4 c=mix(a,b,uCloudMix);
  float f=dot(d,uFlashDir); c.rgb+=uFlashCol*(1.-c.a)*(exp((f-1.)*22.)+.12*exp((f-1.)*3.));
  return c;
}
vec3 auroraAt(vec3 d,float lod){ return uAurora>.001?textureLod(tAurora,panoUV(d),lod).rgb*uAurora:vec3(0.); }
vec3 skyFull(vec3 d,float lod){ d.y=max(d.y,.0); d=normalize(d); vec4 c=cloudAt(d,lod); return (skyRad(d)+auroraAt(d,lod*.5))*c.a+c.rgb; }
`;
