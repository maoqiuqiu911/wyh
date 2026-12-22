import * as THREE from 'three';
import { Pass, rt } from '../core/pass.js';

const T = /* glsl */ `
vec3 th(ivec2 c,ivec2 f){ c=((c%f)+f)%f; return h32(c+f*5+ivec2(uSd*31)); }
float tn(vec2 p,ivec2 f){ p*=vec2(f); ivec2 i=ivec2(floor(p)); vec2 q=fract(p); q=q*q*q*(q*(q*6.-15.)+10.); return mix(mix(th(i,f).x,th(i+ivec2(1,0),f).x,q.x),mix(th(i+ivec2(0,1),f).x,th(i+ivec2(1,1),f).x,q.x),q.y); }
float tf(vec2 p,ivec2 f,int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*tn(p,f); f*=2; a*=.5; } return s; }
vec2 cell(vec2 p,ivec2 f){ p*=vec2(f); ivec2 i=ivec2(floor(p)); vec2 q=fract(p); float a=9.,b=9.; for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){ vec2 r=vec2(x,y)+th(i+ivec2(x,y),f).yz-q; float d=dot(r,r); if(d<a){ b=a; a=d; } else b=min(b,d); } return sqrt(vec2(a,b)); }
`;
/** 程序化贴图：岩石法线/高度、通用噪声、树叶 */
export function makeTextures(r, G) {
  const mip = { type: THREE.UnsignedByteType, wrap: THREE.RepeatWrapping, mips: true, min: THREE.LinearMipmapLinearFilter };
  const rock = rt(1024, 1024, mip); rock.texture.anisotropy = 8;
  new Pass(`const int uSd=1; ${T} out vec4 o;
    float H(vec2 u){ vec2 w=vec2(tf(u+.1,ivec2(4,3),4),tf(u+.6,ivec2(4,3),4))-.47; vec2 p=u+w*.07; float fl=1.-abs(tf(p,ivec2(9,2),5)*2.-.97); fl=pow(sat(fl),1.6); float fl2=1.-abs(tf(p+.4,ivec2(26,5),4)*2.-.95); vec2 c=cell(p+w*.05,ivec2(5,4)); vec2 c2=cell(p*1.+.3,ivec2(13,9)); float cr=smoothstep(0.,.07,c.y-c.x), cr2=smoothstep(0.,.10,c2.y-c2.x); float bed=.5+.5*sin((u.y*7.+tf(u,ivec2(3,2),4)*1.3)*TAU); bed=smoothstep(.0,.35,bed);
      float h=fl*.40+fl2*.16+tf(p,ivec2(8,8),6)*.40; h*=mix(.80,1.,cr)*mix(.93,1.,cr2)*mix(.88,1.,bed); float pit=smoothstep(.30,.12,cell(p,ivec2(38,34)).x)*tn(u,ivec2(7,7)); return h-pit*.08; }
    void main(){ float e=1./1024.; float a=H(vUv),b=H(vUv+vec2(e,0.)),c=H(vUv+vec2(0.,e)); vec2 n=vec2(a-b,a-c)*1024./26.; n/=sqrt(1.+dot(n,n)); float cv=sat(.5+(a-tf(vUv,ivec2(8,8),2)*.4-.35)*1.6); o=vec4(n*.5+.5,sat(a),cv); }`).render(r, rock);
  const grain = rt(512, 512, mip); grain.texture.anisotropy = 4;
  new Pass(`const int uSd=2; ${T} out vec4 o; void main(){ vec2 c=cell(vUv,ivec2(24)); o=vec4(tf(vUv,ivec2(4),6),tf(vUv+.3,ivec2(16),5),tf(vUv+.7,ivec2(64),3),sat(c.x)); }`).render(r, grain);
  // 树叶图集：左半阔叶，右半松针
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const x = cv.getContext('2d'); let s = 9; const R = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  x.clearRect(0, 0, 1024, 512);
  for (let i = 0; i < 230; i++) { const a = R() * 6.283, d = Math.sqrt(R()) * 205; const px = 256 + Math.cos(a) * d, py = 256 + Math.sin(a) * d * 0.95; const L = 17 + R() * 19, v = 120 + R() * 135 | 0; x.save(); x.translate(px, py); x.rotate(a + (R() - 0.5) * 2.4); x.fillStyle = `rgb(${v},${v},${v})`; x.beginPath(); x.moveTo(-L, 0); x.quadraticCurveTo(-L * 0.1, -L * 0.62, L, 0); x.quadraticCurveTo(-L * 0.1, L * 0.62, -L, 0); x.fill(); x.strokeStyle = `rgba(40,40,40,.35)`; x.lineWidth = 1.5; x.beginPath(); x.moveTo(-L, 0); x.lineTo(L, 0); x.stroke(); x.restore(); }
  for (let i = 0; i < 46; i++) { const a = R() * 6.283, d = Math.sqrt(R()) * 165; const px = 768 + Math.cos(a) * d, py = 256 + Math.sin(a) * d; const n = 26; for (let j = 0; j < n; j++) { const b = R() * 6.283, L = 34 + R() * 40, v = 100 + R() * 155 | 0; x.strokeStyle = `rgb(${v},${v},${v})`; x.lineWidth = 2.6; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(b) * L * 0.6, py + Math.sin(b) * L * 0.6 + 3, px + Math.cos(b) * L, py + Math.sin(b) * L); x.stroke(); } }
  const leaf = new THREE.CanvasTexture(cv); leaf.generateMipmaps = true; leaf.minFilter = THREE.LinearMipmapLinearFilter; leaf.anisotropy = 4; leaf.colorSpace = THREE.NoColorSpace; leaf.premultiplyAlpha = false;
  G.tRock.value = rock.texture; G.tGrain.value = grain.texture; return { rock, grain, leaf };
}
