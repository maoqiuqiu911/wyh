import * as THREE from 'three';
import { HEAD, COMMON } from '../glsl/common.js';
import { SKY } from '../glsl/sky.js';
import { Pass, rt } from '../core/pass.js';

/** 直接可见的天空：太阳圆盘、月亮、银河、极光，以及逐点绘制的星星 */
export class SkyDome {
  constructor(r, G, q) {
    this.G = G; this.r = r; this.group = new THREE.Group();
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    // 银河贴图
    this.milky = rt(1024, 512, { type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, mips: true, min: THREE.LinearMipmapLinearFilter });
    new Pass(`out vec4 o; void main(){ float az=vUv.x*TAU,el=(vUv.y-.5)*PI; vec3 d=vec3(cos(az)*cos(el),sin(el),sin(az)*cos(el)); vec3 n=normalize(vec3(.55,.62,-.56)); float b=dot(d,n); vec3 t=normalize(cross(n,vec3(0,1,0))),bt=cross(n,t); float a=atan(dot(d,t),dot(d,bt)); vec3 q=d*3.1;
      float w=fbm3(q+3.,5)-.5; float core=exp(-sq((b+w*.22)/.17)); float wide=exp(-sq((b+w*.2)/.42)); float bulge=exp(-sq(a-.6)/.5); float dust=smoothstep(.36,.66,fbm3(d*6.+vec3(4.,1.,7.)+w,6))*exp(-sq((b+w*.12-.02)/.11)); float cl=fbm3(d*9.+11.,5); float v=core*(.5+.8*bulge)*(.45+1.1*cl)+wide*.22; v*=1.-dust*.85;
      vec3 c=mix(vec3(.42,.56,1.),vec3(1.,.72,.5),sat(bulge*core*.9))*v; c+=vec3(.9,.25,.42)*pow(sat(fbm3(d*7.+31.,5)-.42)*2.6,2.)*core*.6; o=vec4(sqrt(sat(c*.62)),1.); }`).render(r, this.milky);
    // 极光贴图（全景，每帧更新）
    this.aur = rt(q.aurora || 768, (q.aurora || 768) / 4, { wrapS: THREE.RepeatWrapping, mips: true, min: THREE.LinearMipmapLinearFilter }); G.tAurora.value = this.aur.texture;
    this.pAur = new Pass(SKY + /* glsl */ `uniform float uTime; out vec4 o; mat2 rr(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
      float ridge(vec2 p){ float t=uTime*.045; vec2 w=vec2(fbm(p*.55+vec2(t,-t*.6),3),fbm(p*.55+vec2(5.2-t*.7,1.3+t),3))-.5; p+=w*2.6; float a=0.; float v=vnoise(p*.62+vec2(t*.5,0.)); a=pow(1.-abs(v*2.-1.),9.); float b=vnoise(p*.38+vec2(7.1,t*.4)); a+=.7*pow(1.-abs(b*2.-1.),11.); return a*smoothstep(.25,.75,vnoise(p*.16+t*.3)); }
      void main(){ vec3 d=panoDir(vUv); if(d.y<.015){ d.y=.015; d=normalize(d); } vec3 c=vec3(0.); const int N=36; float j=ign(gl_FragCoord.xy+uTime*37.); for(int i=0;i<N;i++){ float h=(float(i)+j)/float(N); float y=95.+h*h*190.; float R=6360.; float mu=d.y; float t=-R*mu+sqrt(R*R*mu*mu+2.*R*y+y*y); vec2 p=(d.xz*t)/105.; float a=ridge(p); float st=.55+.45*vnoise(vec2(dot(p,vec2(9.,3.)),uTime*.4)*1.7+w0(p)); a*=st;
          float pr=smoothstep(0.,.04,h)*exp(-h*3.2); vec3 col=mix(vec3(.10,1.,.42),vec3(.08,.75,.72),smoothstep(.05,.32,h)); col=mix(col,vec3(.52,.22,.95),smoothstep(.28,.62,h)); col=mix(col,vec3(.95,.2,.42),smoothstep(.62,1.,h)); col+=vec3(.9,.25,.6)*exp(-h*42.)*.35; c+=col*a*pr/(.22+mu)*exp(-t*.00075); }
        c*=3.1/float(N); c+=vec3(.05,.30,.17)*.07*smoothstep(0.,.25,d.y); o=vec4(c,1.); }`.replace('w0(p)', 'p.x*2.'), { ...G.sky, uTime: G.uTime });
    this.u = { ...G.all, uInvVP: { value: new THREE.Matrix4() }, tMilky: { value: this.milky.texture }, uStar: { value: 0 }, uSunDisc: { value: new THREE.Vector3() }, uMoonDisc: { value: new THREE.Vector3() }, uSkyRot: { value: new THREE.Matrix3() }, uMoonR: { value: 0.021 } };
    this.mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, depthWrite: false, depthFunc: THREE.LessEqualDepth, side: THREE.DoubleSide,
      vertexShader: HEAD + `in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,1.,1.); }`,
      fragmentShader: HEAD + COMMON + SKY + /* glsl */ `
      // 云图放大到屏幕时用双三次（B 样条）采样，边缘柔和、没有方块感
      vec4 bic(sampler2D t,vec2 u){ vec2 z=vec2(textureSize(t,0)),p=u*z-.5,f=fract(p); p-=f; vec2 g=1.-f,f2=f*f,f3=f2*f,w0=g*g*g/6.,w1=(4.-6.*f2+3.*f3)/6.,w3=f3/6.,g0=w0+w1,g1=1.-g0,h0=(p+w1/g0-.5)/z,h1=(p+w3/g1+1.5)/z; return (textureLod(t,h0,0.)*g0.x+textureLod(t,vec2(h1.x,h0.y),0.)*g1.x)*g0.y+(textureLod(t,vec2(h0.x,h1.y),0.)*g0.x+textureLod(t,h1,0.)*g1.x)*g1.y; }
      vec4 cloudHQ(vec3 d){ float k=max(d.y,0.)/2.2; vec4 c=mix(bic(tCloudA,panoUV(normalize(vec3(d.x+uCloudShA.x*k,d.y,d.z+uCloudShA.y*k)))),bic(tCloudB,panoUV(normalize(vec3(d.x+uCloudShB.x*k,d.y,d.z+uCloudShB.y*k)))),uCloudMix); float f=dot(d,uFlashDir); c.rgb+=uFlashCol*(1.-c.a)*(exp((f-1.)*22.)+.12*exp((f-1.)*3.)); return c; }
      in vec2 vUv; out vec4 o; uniform mat4 uInvVP; uniform vec3 uCamPos,uSunDisc,uMoonDisc; uniform sampler2D tMilky; uniform float uStar,uMoonR; uniform mat3 uSkyRot;
      void main(){ vec4 a=uInvVP*vec4(vUv*2.-1.,1.,1.); vec3 d=normalize(a.xyz/a.w-uCamPos); float hz=d.y; d.y=max(d.y,.0008); d=normalize(d); vec4 c=cloudHQ(d); vec3 s=skyRad(d)+(uAurora>.001?bic(tAurora,panoUV(d)).rgb*uAurora:vec3(0.));
        if(uStar>.001){ vec3 q=uSkyRot*d; vec2 u=vec2(atan(q.z,q.x)/TAU+.5,asin(clamp(q.y,-1.,1.))/PI+.5); vec3 m=textureLod(tMilky,u,0.).rgb; s+=m*m*uStar*.5*smoothstep(-.02,.35,d.y); }
        float cs=dot(d,uSunDir); float r=acos(clamp(cs,-1.,1.))/.0075; if(r<1.35){ float l=sqrt(max(0.,1.-r*r*.9)); s+=uSunDisc*smoothstep(1.03,.97,r)*(.35+.65*l); } s+=uSunDisc*(.0022/(1.+r*r*.22)+.0004/(1.+r*.35));
        float cm=dot(d,uMoonDir); if(cm>.995&&uMoonDisc.y>0.){ vec3 x=normalize(cross(vec3(0,1,0),uMoonDir)),y=cross(uMoonDir,x); vec2 p=vec2(dot(d,x),dot(d,y))/uMoonR; float R=length(p); if(R<1.02){ float z=sqrt(max(0.,1.-R*R)); vec3 n=vec3(p,z); float mr=fbm3(n*2.1+4.3,5); float cr=fbm3(n*7.+9.,4); float al=mix(1.,.5,smoothstep(.42,.62,mr))*(.82+.36*cr); s+=uMoonDisc*al*smoothstep(1.01,.97,R)*(.55+.45*z); } }
        s+=uMoonDisc*(.012*exp(-acos(clamp(cm,-1.,1.))*26.)+.0032*exp(-acos(clamp(cm,-1.,1.))*7.));
        vec3 k=s*c.a+c.rgb; o=vec4(k,0.); }` });
    this.quad = new THREE.Mesh(geo, this.mat); this.quad.frustumCulled = false; this.quad.renderOrder = 1000; this.group.add(this.quad);
    // 星星
    const N = 5200, pos = new Float32Array(N * 3), at = new Float32Array(N * 4); let s = 77; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; const mn = new THREE.Vector3(0.55, 0.62, -0.56).normalize(), v = new THREE.Vector3();
    for (let i = 0; i < N; i++) { do { v.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1); } while (v.length() > 1 || v.length() < 0.1); v.normalize(); if (i > 2200) { const b = v.dot(mn); v.addScaledVector(mn, -b * (0.72 + 0.2 * rnd())).normalize(); } pos.set([v.x, v.y, v.z], i * 3); const m = Math.pow(rnd(), 5.5); const t = rnd(); at.set([0.25 + m * 6.5, t, rnd() * 6.28, 0.6 + rnd() * 2.2], i * 4); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('aS', new THREE.BufferAttribute(at, 4));
    this.stars = new THREE.Points(sg, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...this.u, uPx: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: HEAD + COMMON + SKY + `in vec3 position; in vec4 aS; uniform mat4 viewMatrix,projectionMatrix; uniform mat3 uSkyRot; uniform vec3 uCamPos; uniform float uStar,uTime,uPx; out vec3 vC; void main(){ vec3 d=transpose(uSkyRot)*position; vec4 c=cloudAt(max(d,vec3(-1.,.001,-1.)),1.); float ext=smoothstep(.0,.22,d.y); float tw=1.-.45*(1.-ext*.6)*(.5+.5*sin(uTime*aS.w*3.+aS.z)); vec3 col=mix(vec3(1.,.72,.5),vec3(.62,.78,1.),aS.y); col=mix(col,vec3(1.),.35); vC=col*aS.x*tw*ext*c.a*c.a*uStar; gl_Position=projectionMatrix*viewMatrix*vec4(uCamPos+d*9000.,1.); gl_Position.z=gl_Position.w*.99999; if(uStar<.001||d.y<0.) gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=uPx*(1.6+min(aS.x*.45,2.2)); }`,
      fragmentShader: HEAD + `in vec3 vC; out vec4 o; void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); o=vec4(vC*exp(-r*3.2),0.); }` }));
    this.stars.frustumCulled = false; this.stars.renderOrder = 1001; this.group.add(this.stars);
    // 天空辐照度图
    this.irr = [0, 1].map(() => rt(32, 16, { wrapS: THREE.RepeatWrapping })); this.ik = 0; G.tIrr.value = this.irr[0].texture;
    this.pIrr = new Pass(SKY + `uniform sampler2D tP; uniform vec3 uDeep; uniform float uMix; out vec4 o; void main(){ float az=(vUv.x-.5)*TAU,th=vUv.y*PI; vec3 n=vec3(cos(az)*sin(th),cos(th),sin(az)*sin(th)); vec3 up=abs(n.y)<.9?vec3(0,1,0):vec3(1,0,0); vec3 t=normalize(cross(up,n)),b=cross(n,t); vec3 s=vec3(0.); const int N=56; for(int i=0;i<N;i++){ float u=(float(i)+.5)/float(N); float r=sqrt(u),a=float(i)*2.399963; vec3 d=normalize(t*cos(a)*r+b*sin(a)*r+n*sqrt(1.-u)); vec3 c; if(d.y>0.) c=skyFull(d,6.); else { float f=.03+.5*pow(1.-min(1.,-d.y),5.); c=skyFull(vec3(d.x,-d.y,d.z),6.)*f+uDeep*.5*skyFull(vec3(0.,1.,0.),6.); } s+=min(c,vec3(60.)); } s/=float(N); vec4 p=textureLod(tP,vUv,0.); o=vec4(mix(p.rgb,s,uMix),1.); }`, { ...G.sky, tP: { value: null }, uDeep: G.uDeep, uMix: { value: 1 } });
  }
  sim(k = 0.25) {
    if (this.G.uAurora.value > 0.001) this.pAur.render(this.r, this.aur);
    const p = this.pIrr.uniforms; p.tP.value = this.irr[this.ik].texture; p.uMix.value = k; this.ik = 1 - this.ik; this.pIrr.render(this.r, this.irr[this.ik]); this.G.tIrr.value = this.irr[this.ik].texture;
  }
  setCam(cam) { this.u.uInvVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert(); }
}
