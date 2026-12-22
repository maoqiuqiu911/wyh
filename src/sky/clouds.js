import * as THREE from 'three';
import { Pass, rt } from '../core/pass.js';
import { SKY } from '../glsl/sky.js';
import { ATM, TRANS_SAMPLE } from './atmosphere.js';

const TILE_NOISE = /* glsl */ `
vec3 th(ivec3 c,int f){ c=((c%f)+f)%f; return h33(c+ivec3(f*3)); }
float worley(vec3 p,int f){ p*=float(f); ivec3 i=ivec3(floor(p)); vec3 q=fract(p); float m=1e4;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){ vec3 o=vec3(x,y,z); vec3 r=o+th(i+ivec3(x,y,z),f)-q; m=min(m,dot(r,r)); }
  return 1.-min(1.,sqrt(m)); }
float gdot(ivec3 c,vec3 f,int fr){ return dot(normalize(th(c,fr)*2.-1.+1e-4),f); }
float perlin(vec3 p,int f){ p*=float(f); ivec3 i=ivec3(floor(p)); vec3 w=fract(p); vec3 u=w*w*w*(w*(w*6.-15.)+10.);
  return mix(mix(mix(gdot(i,w,f),gdot(i+ivec3(1,0,0),w-vec3(1,0,0),f),u.x),mix(gdot(i+ivec3(0,1,0),w-vec3(0,1,0),f),gdot(i+ivec3(1,1,0),w-vec3(1,1,0),f),u.x),u.y),
             mix(mix(gdot(i+ivec3(0,0,1),w-vec3(0,0,1),f),gdot(i+ivec3(1,0,1),w-vec3(1,0,1),f),u.x),mix(gdot(i+ivec3(0,1,1),w-vec3(0,1,1),f),gdot(i+ivec3(1,1,1),w-vec3(1,1,1),f),u.x),u.y),u.z); }
float pfbm(vec3 p,int f,int o){ float a=1.,s=0.; for(int i=0;i<o;i++){ s+=a*perlin(p,f); f*=2; a*=.55; } return s; }
`;

export class Clouds {
  constructor(renderer, G, q) {
    this.G = G; this.r = renderer;
    const n = q.cloudNoise || 128;
    this.n3 = new THREE.WebGL3DRenderTarget(n, n, n, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.d3 = new THREE.WebGL3DRenderTarget(32, 32, 32, { type: THREE.UnsignedByteType, depthBuffer: false });
    for (const t of [this.n3.texture, this.d3.texture]) { t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; }
    this.weather = rt(512, 512, { type: THREE.UnsignedByteType, wrap: THREE.RepeatWrapping, mips: true, min: THREE.LinearMipmapLinearFilter });
    G.tNoise3.value = this.n3.texture; G.tDetail3.value = this.d3.texture; G.tWeather.value = this.weather.texture;
    const uz = { uZ: { value: 0 } };
    this.pBase = new Pass(TILE_NOISE + `uniform float uZ; out vec4 o; void main(){ vec3 p=vec3(vUv,uZ);
      float a=worley(p,4),b=worley(p,8),c=worley(p,16),d=worley(p,32),e=worley(p,64);
      float g=a*.625+b*.25+c*.125, h=b*.625+c*.25+d*.125, k=c*.625+d*.25+e*.125;
      float pf=sat(pfbm(p,4,5)*.62+.5); pf=abs(mix(1.,pf,.5)*2.-1.);
      o=vec4(remap(pf,0.,1.,g,1.),g,h,k); }`, uz);
    this.pDet = new Pass(TILE_NOISE + `uniform float uZ; out vec4 o; void main(){ vec3 p=vec3(vUv,uZ);
      float b=worley(p,3),c=worley(p,6),d=worley(p,12); o=vec4(b*.55+c*.3+d*.15,sat(pfbm(p,4,3)*.7+.5),c*.6+d*.4,d); }`, uz);
    this.pWea = new Pass(TILE_NOISE + `out vec4 o; void main(){ vec3 p=vec3(vUv,.37);
      float a=sat(pfbm(p,4,5)*.75+.5); float w=worley(vec3(vUv,.11),7)*.6+worley(vec3(vUv,.71),15)*.4;
      vec2 q=vUv+vec2(pfbm(vec3(vUv,.2),3,3),pfbm(vec3(vUv,.8),3,3))*.06;
      float ci=pfbm(vec3(q.x,q.y*4.,.5),3,6); ci=sat(ci*.9+.42);
      o=vec4(sat(remap(a,-.15,1.,0.,1.)*.62+w*.38),sat(pfbm(vec3(vUv,.63),3,3)*.9+.5),ci,sat(pfbm(p.yxz+.3,8,5)*.75+.5)); }`, {});
    this._gen(renderer, n);

    const [W, H] = q.cloudMap || [2048, 512];
    this.W = W; this.H = H;
    this.maps = [0, 1, 2].map(() => rt(W, H, { wrapS: THREE.RepeatWrapping, mips: true, min: THREE.LinearMipmapLinearFilter }));
    this.meta = [0, 1, 2].map(() => ({ x: 0, z: 0 }));
    this.p = { cov: 0.45, base: 1.4, top: 4.2, dens: 32, type: 0.5, cirrus: 0.5, soft: 0 };
    this.wind = new THREE.Vector2(0.006, 0.003); // km/s
    this.offset = new THREE.Vector2();
    this.u = {
      tNoise3: G.tNoise3, tDetail3: G.tDetail3, tWeather: G.tWeather, tTrans: G.tTrans, uMie: G.uMie, uOzone: G.uOzone,
      uP0: { value: new THREE.Vector4() }, uP1: { value: new THREE.Vector4() }, uOff: { value: new THREE.Vector2() },
      uKDir: { value: new THREE.Vector3() }, uKE: { value: new THREE.Vector3() }, uSeed: { value: 0 }, tHist: { value: null }, uHist: { value: new THREE.Vector4() }, uAmbT: { value: new THREE.Vector3(1, 1, 1) }, uMapSize: { value: new THREE.Vector2(W, H) },
      ...G.sky,
    };
    this.pMap = new Pass(SKY + ATM + TRANS_SAMPLE + /* glsl */ `
      uniform sampler3D tNoise3,tDetail3; uniform sampler2D tWeather; uniform vec4 uP0,uP1; uniform vec2 uOff; uniform vec3 uKDir,uKE; uniform float uSeed; uniform vec2 uMapSize; uniform vec3 uAmbT; uniform sampler2D tHist; uniform vec4 uHist;
      out vec4 o;
      float dens(vec3 p,float hn,float lod){
        vec2 q=p.xz+uOff; vec4 w=textureLod(tWeather,q/52.,0.); float ty=sat(uP1.x+(w.g-.5)*1.1);
        float cov=smoothstep(0.,1.,(w.r-(1.-uP0.x))/.55)*.86; if(cov<=.01) return 0.;
        float hg=smoothstep(0.,.09,hn)*(1.-smoothstep(mix(.18,.62,ty),mix(.4,1.,ty),hn));
        vec4 n=textureLod(tNoise3,vec3(q.x,p.y*1.25,q.y)/6.1+vec3(0.,0.,.13),lod);
        float wf=n.g*.625+n.b*.25+n.a*.125; float b=sat(remap(n.r,wf-1.,1.,0.,1.));
        float c=1.-cov*hg; b=sat((b-c)/(1.-c+1e-3)); if(b<=0.) return 0.;
        float dt=textureLod(tDetail3,vec3(q.x,p.y,q.y)/1.35+vec3(uOff.x*.35,-uOff.y*.2,0.),max(lod-1.,0.)).r;
        float d2=textureLod(tDetail3,vec3(q.x,p.y,q.y)/.47+vec3(0.,uOff.y*.3,.5),lod).r; dt=dt*.68+d2*.32; float er=mix(dt,1.-dt,sat(hn*5.))*.62; b=sat((b-er*(1.-b)*.95)/(1.-er*.55)); return smoothstep(0.,.55,b)*uP0.w; }
      vec2 shell(float r,float mu,float R){ float d=r*r*(mu*mu-1.)+R*R; return d<0.?vec2(-1.):vec2(-r*mu-sqrt(d),-r*mu+sqrt(d)); }
      void main(){
        vec3 d=panoDir(gl_FragCoord.xy/uMapSize); d.y=max(d.y,1e-4); d=normalize(d);
        float r=Rg+.02; vec3 ro=vec3(0.,r,0.);
        float t0=shell(r,d.y,Rg+uP0.y).y, t1=shell(r,d.y,Rg+uP0.z).y; float len=min(t1-t0,30.);
        float jit=fract(ign(gl_FragCoord.xy)+uSeed*.618);
        float c=dot(d,uKDir);
        vec3 top=skyRad(vec3(0.,1.,0.)); vec3 hz=(skyRad(normalize(vec3(1.,.12,0.)))+skyRad(normalize(vec3(-1.,.12,0.)))+skyRad(normalize(vec3(0.,.12,1.)))+skyRad(normalize(vec3(0.,.12,-1.))))*.25;
        vec3 aT=(top*1.05+hz*.28)*uAmbT, aB=(hz*.26+top*.34)*uAmbT;
        float T=1.; vec3 L=vec3(0.); float mD=0.,mW=0.; float H=uP0.z-uP0.y;
        float dC=len/float(CSTEP), dF=len/217., t=t0+jit*dC, tE=t0+len; bool fine=false; int miss=0;
        float pa=mix(phaseHG(c,.62),phaseHG(c,-.18),.32)+.55*phaseHG(c,.93)*.25; float pb=mix(phaseHG(c,.35),phaseHG(c,-.1),.4); float pc=1./(4.*PI);
        for(int i=0;i<CSTEP+110;i++){
          if(t>tE||T<.012) break; vec3 p=ro+d*t; float pr=length(p); float hn=(pr-Rg-uP0.y)/H; vec3 q=vec3(p.x,pr-Rg,p.z); float lod=clamp(log2(t/9.),0.,3.);
          float de=(hn<0.||hn>1.)?0.:dens(q,hn,fine?lod:lod+1.);
          if(!fine){ if(de>1e-3){ fine=true; miss=0; t-=dC*(.98-.24*jit); t=max(t,t0); continue; } t+=dC; continue; }
          if(de>1e-3){ miss=0; float od=0.,s0=0.;
            for(int j=0;j<6;j++){ float s1=.09*pow(1.95,float(j)); float sm=.5*(s0+s1); vec3 k=q+uKDir*sm; float hk=(k.y-uP0.y)/H; if(hk<=1.&&hk>=0.) od+=dens(k,hk,lod+float(j)*.35)*(s1-s0); s0=s1; }
            vec3 E=uKE*getT(pr,dot(p,uKDir)/pr); float ms=exp(-od)*pa+.62*exp(-od*.28)*pb+.42*exp(-od*.075)*pc;
            float pw=1.-exp(-de*.12-.35); vec3 S=E*ms*mix(pw*1.25,1.,sat(c*.5+.5))*1.3+mix(aB,aT,sqrt(sat(hn)))*mix(.55,1.,exp(-de*.05));
            float st=exp(-de*dF); L+=T*S*(1.-st); mD+=t*T*(1.-st); mW+=T*(1.-st); T*=st; }
          else if(++miss>6) fine=false;
          t+=dF; }
        if(T<.013) T=0.;
        // 空气透视
        vec3 sky=skyRad(d); if(mW>0.){ float D=mD/mW; vec3 ap=exp(-D*vec3(.0105,.0145,.021)*(1.+.8*uMie*.4)); L=L*ap+sky*(1.-ap)*(1.-T); }
        // 高空卷云
        float t2=shell(r,d.y,Rg+9.).y; vec2 cq=(d*t2).xz+uOff*1.7; vec4 w1=textureLod(tWeather,cq/95.,clamp(log2(t2/40.),0.,4.)); vec4 w2=textureLod(tWeather,cq.yx/37.+.4,clamp(log2(t2/20.),0.,4.));
        float ci=sat((w1.b*.72+w2.b*.36-(1.-uP1.y*.62))*1.9); ci=ci*ci*(3.-2.*ci)*.85; ci*=exp(-max(0.,t2-60.)/140.);
        if(ci>.002){ vec3 p=ro+d*t2; float pr=length(p); vec3 E=uKE*getT(pr,dot(p,uKDir)/pr); float ph=mix(phaseHG(c,.75),phaseHG(c,-.05),.45);
          vec3 S=(E*ph*1.5+top*.6+hz*.25); vec3 ap=exp(-t2*vec3(.0085,.0125,.019)); S=S*ap+sky*(1.-ap); L+=T*S*ci; T*=1.-ci*.8; }
        o=vec4(L,T); if(uHist.z>.001){ float k=d.y/2.2; vec3 hd=normalize(vec3(d.x+uHist.x*k,d.y,d.z+uHist.y*k)); o=mix(o,textureLod(tHist,panoUV(hd),0.),uHist.z); } }`, this.u, { defines: { CSTEP: q.cloudStep || 60 } });
    this.tiles = []; const nx = 8, ny = 4;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) this.tiles.push([x * W / nx, y * H / ny, W / nx, H / ny]);
    this.cur = 2; this.tile = 0; this.rate = 1; this.acc = 0; this.first = true;
    G.tCloudA.value = this.maps[0].texture; G.tCloudB.value = this.maps[1].texture;
    this.cam = new THREE.Vector2();
  }
  _gen(r, n) {
    for (const [t, p, s] of [[this.n3, this.pBase, n], [this.d3, this.pDet, 32]]) {
      t.texture.generateMipmaps = false;
      for (let z = 0; z < s; z++) { p.uniforms.uZ.value = (z + 0.5) / s; if (z === s - 1) t.texture.generateMipmaps = true; p.render(r, t, z); }
    }
    this.pWea.render(r, this.weather);
  }
  _params(m) {
    const p = this.p, u = this.u;
    u.uP0.value.set(p.cov, p.base, p.top, p.dens); u.uP1.value.set(p.type, p.cirrus, 0, 0);
    m.x = this.offset.x + this.cam.x; m.z = this.offset.y + this.cam.y;
    u.uOff.value.set(m.x, m.z); const h = this.maps.findIndex((t) => t.texture === this.G.tCloudB.value), hm = this.meta[h]; u.tHist.value = this.maps[h].texture; u.uHist.value.set(m.x - hm.x, m.z - hm.z, this.hist ?? 0, 0); u.uSeed.value = (u.uSeed.value + 1) % 64;
  }
  _tile(i) {
    const t = this.maps[this.cur], [x, y, w, h] = this.tiles[i];
    const last = i === this.tiles.length - 1;
    t.texture.generateMipmaps = last;
    t.viewport.set(x, y, w, h); t.scissor.set(x, y, w, h); t.scissorTest = true;
    this.pMap.render(this.r, t);
  }
  _rotate() {
    const G = this.G, c = this.cur; // A<-B, B<-C
    const iB = this.maps.findIndex((m) => m.texture === G.tCloudB.value), iA = this.maps.findIndex((m) => m.texture === G.tCloudA.value);
    G.tCloudA.value = this.maps[iB].texture; G.tCloudB.value = this.maps[c].texture; this.cur = iA; this.tile = 0;
  }
  /** 立即刷新整张云图（切换场景时用） */
  refresh() {
    for (let k = 0; k < 3; k++) { this.hist = k ? 0.5 : 0; this._params(this.meta[this.cur]); for (let i = 0; i < this.tiles.length; i++) this._tile(i); this._rotate(); if (k === 0) { /* 两张都要是新的 */ } }
    this.G.uCloudMix.value = 1; this._shift();
  }
  _shift() {
    const G = this.G, f = (t) => this.meta[this.maps.findIndex((m) => m.texture === t)];
    const a = f(G.tCloudA.value), b = f(G.tCloudB.value), x = this.offset.x + this.cam.x, z = this.offset.y + this.cam.y;
    G.uCloudShA.value.set(x - a.x, z - a.z); G.uCloudShB.value.set(x - b.x, z - b.z);
  }
  update(dt, camX, camZ) {
    this.offset.addScaledVector(this.wind, dt); this.cam.set(camX / 1000, camZ / 1000);
    this.hist = this.rate > 2 ? 0 : 0.55; this.acc += this.rate; let n = Math.floor(this.acc); this.acc -= n;
    while (n-- > 0) {
      if (this.tile === 0) this._params(this.meta[this.cur]);
      this._tile(this.tile++);
      if (this.tile >= this.tiles.length) this._rotate();
    }
    this.G.uCloudMix.value = this.tile / this.tiles.length;
    this._shift();
  }
}
