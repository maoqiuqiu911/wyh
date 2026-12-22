import * as THREE from 'three';
import { NL, NB } from '../glsl/light.js';
const v2 = (x = 0, y = 0) => ({ value: new THREE.Vector2(x, y) }), v3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) }), v4 = (x = 0, y = 0, z = 0, w = 0) => ({ value: new THREE.Vector4(x, y, z, w) }), f = (x = 0) => ({ value: x });

/** 全局 uniform：所有材质共享同一份引用 */
export function makeGlobals() {
  const sky = { tSkyR: f(null), tSkyM: f(null), tCloudA: f(null), tCloudB: f(null), tAurora: f(null), uSunDir: v3(0, 1, 0), uMoonDir: v3(0, -1, 0), uMoonTint: v3(1, 1, 1),
    uNightZen: v3(), uNightHor: v3(), uFlashDir: v3(0, 1, 0), uFlashCol: v3(), uCloudShA: v2(), uCloudShB: v2(), uCloudMix: f(0), uAurora: f(0) };
  const G = { ...sky, tTrans: f(null), uMie: f(1), uOzone: f(1), tNoise3: f(null), tDetail3: f(null), tWeather: f(null),
    uTime: f(0), uCamPos: v3(), uKeyDir: v3(0, 1, 0), uKeyCol: v3(), uDeep: v3(0.01, 0.05, 0.06), uFog: v4(0.0004, 60, 0, 0),
    uLP: { value: Array.from({ length: NL }, () => new THREE.Vector4()) }, uLC: { value: Array.from({ length: NL }, () => new THREE.Vector3()) }, uLN: { value: 0 },
    uBP: { value: Array.from({ length: NB }, () => new THREE.Vector4(0, 0, 0, 1)) }, uBD: { value: Array.from({ length: NB }, () => new THREE.Vector4(1, 0, 0, 0)) }, uBC: { value: Array.from({ length: NB }, () => new THREE.Vector3()) },
    tIrr: f(null), tSh0: f(null), tSh1: f(null), uShM0: { value: new THREE.Matrix4() }, uShM1: { value: new THREE.Matrix4() }, uShP: v4(0.0012, 0.0008, 0, 1),
    tDisp: f(null), tSlope: f(null), uOceanN: f(128), tWake: f(null), uWakeR: v4(0, 0, 80, 0), tFoam: f(null),
    uRes: v4(), uClip: v2(0.2, 30000), uClipY: f(-1e5), uWind: v4(1, 0, 6, 0), tRock: f(null), tGrain: f(null), uWet: f(0) };
  G.sky = Object.fromEntries(Object.keys(sky).map((k) => [k, G[k]]));
  G.all = { ...G }; delete G.all.sky;
  G.sync = () => { for (const k of Object.keys(G.all)) if (G[k] && G[k] !== G.all[k]) G.all[k] = G[k]; };
  return G;
}
