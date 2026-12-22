// 六个章节的“光照配方”。所有数值都会在章节切换时平滑过渡，形成延时摄影般的天色变化。
const base = {
  sunAz: 180, sunEl: 6.4, moonAz: 287, moonEl: -18, sunE: 22, moonE: 0, sunDisc: 90, moonDisc: 0, moonR: 0.021, mie: 1.0, ozone: 1.15, keyK: 1, skyA: 0,
  nightZen: [0.002, 0.004, 0.010], nightHor: [0.004, 0.005, 0.010], stars: 0, aurora: 0,
  cloud: { cov: 0.52, base: 1.3, top: 4.4, dens: 26, type: 0.55, cirrus: 0.75 }, cloudSpeed: 0.008, wind: [200, 7],
  sea: [6.5, 60, 0.3, 0.85, 8, 300, 0.22, 235, 1.05], abs: [0.40, 0.105, 0.085], scat: [0.004, 0.036, 0.058], foam: [0.62, 1.35, 0.9, 1], micro: 0.0012, sss: 1.2, bio: 0, rain: 0,
  fog: [0.0007, 90], mist: [0, 10, 0.45, 420], vol: [0.010, 0.02],
  grade: [1.38, 1.14], shadowTint: [0.94, 0.98, 1.08], lightTint: [1.03, 1.0, 0.96], expo: [0.21, 0.05, 3.5, 1.4], bloom: 0.17, rays: 0.22, vig: 0.3,
  lamp: 1, storm: 0, field: 0, sound: [0.5, 0.35, 0],
};
const mk = (o) => ({ ...base, ...o, cloud: { ...base.cloud, ...(o.cloud || {}) } });
export const ENVS = [
  // 一 · 落霞
  mk({}),
  // 二 · 千灯：日落后的蓝紫余晖
  mk({ sunAz: 212, sunEl: -2.6, moonEl: -4, moonE: 0.25, moonDisc: 4, moonR: 0.026, mie: 1.05, ozone: 2.0, stars: 0.3, nightZen: [0.0065, 0.012, 0.036], nightHor: [0.011, 0.012, 0.030], cloud: { cov: 0.46, base: 1.6, top: 3.8, dens: 20, type: 0.4, cirrus: 0.95 }, sea: [3.2, 40, 0.3, 0.7, 6, 200, 0.12, 250, 0.9], fog: [0.0007, 60], mist: [0.0028, 5.5, 0.40, 380], vol: [0.0085, 0.026], scat: [0.004, 0.028, 0.055], foam: [0.7, 1.4, 0.7, 0.7], micro: 0.0009,
    grade: [1.42, 1.14], shadowTint: [0.92, 0.96, 1.14], lightTint: [1.06, 0.99, 0.95], expo: [0.155, 0.05, 7, 1.2], bloom: 0.21, rays: 0.12, vig: 0.34, lamp: 1.0, sound: [0.35, 0.2, 0] }),
  // 三 · 星河：月光与荧海
  mk({ sunAz: 230, sunEl: -28, moonAz: 287, moonEl: 15, moonE: 0.62, moonDisc: 9, moonR: 0.026, skyA: 0.35, nightZen: [0.0045, 0.010, 0.031], nightHor: [0.009, 0.021, 0.044], stars: 0.9, cloud: { cov: 0.33, base: 1.5, top: 3.4, dens: 18, type: 0.35, cirrus: 0.55 }, sea: [2.4, 30, 0.3, 0.6, 6, 260, 0.09, 262, 0.8], fog: [0.00042, 80], mist: [0.0035, 6, 0.45, 380], vol: [0.018, 0.028], abs: [0.30, 0.075, 0.05], scat: [0.003, 0.030, 0.062], foam: [0.7, 1.4, 0.7, 0.6], micro: 0.0005, bio: 1.15,
    grade: [1.36, 1.13], shadowTint: [0.86, 0.97, 1.20], lightTint: [1.0, 1.0, 1.02], expo: [0.115, 0.05, 11, 1.1], bloom: 0.20, rays: 0.16, vig: 0.36, lamp: 0.85, sound: [0.28, 0.15, 0] }),
  // 四 · 惊涛：雷雨
  mk({ sunAz: 250, sunEl: -14, moonAz: 322, moonEl: 24, moonE: 2.6, moonDisc: 5.0, moonR: 0.024, skyA: 0.5, nightZen: [0.010, 0.016, 0.026], nightHor: [0.020, 0.030, 0.038], stars: 0.15, cloud: { cov: 0.73, base: 0.9, top: 4.3, dens: 25, type: 0.9, cirrus: 0.3 }, cloudSpeed: 0.03, wind: [300, 17], sea: [17, 130, 0.5, 0.95, 15, 280, 0.95, 285, 1.15], fog: [0.0009, 120], mist: [0.0030, 14, 0.34, 420], vol: [0.008, 0.05], abs: [0.34, 0.10, 0.09], scat: [0.006, 0.044, 0.052], foam: [0.52, 1.30, 1.0, 1], micro: 0.0035, sss: 2.4, rain: 1,
    grade: [1.18, 1.18], shadowTint: [0.92, 1.0, 1.10], lightTint: [1.0, 1.0, 1.0], expo: [0.12, 0.05, 9, 1.8], bloom: 0.22, rays: 0.0, vig: 0.42, lamp: 1.3, storm: 1, field: 1, sound: [1, 0.95, 1] }),
  // 五 · 寒夜：极光与冰
  mk({ sunAz: 300, sunEl: -30, moonAz: 60, moonEl: 10, moonE: 0.10, moonDisc: 1.2, skyA: 1.05, nightZen: [0.0035, 0.009, 0.024], nightHor: [0.006, 0.020, 0.036], stars: 1.0, aurora: 1.0, cloud: { cov: 0.20, base: 1.6, top: 3.0, dens: 14, type: 0.3, cirrus: 0.35 }, cloudSpeed: 0.004, wind: [330, 3], sea: [1.7, 20, 0.3, 0.5, 5, 200, 0.05, 330, 0.7], fog: [0.00050, 70], mist: [0.0045, 7, 0.42, 400], vol: [0.016, 0.030], abs: [0.28, 0.06, 0.045], scat: [0.004, 0.042, 0.070], foam: [0.8, 1.5, 0.5, 0.5], micro: 0.00025, bio: 0.12,
    grade: [1.34, 1.12], shadowTint: [0.88, 0.99, 1.14], lightTint: [1.0, 1.0, 1.0], expo: [0.125, 0.05, 10, 1.1], bloom: 0.21, rays: 0.0, vig: 0.36, lamp: 0.9, field: 2, sound: [0.18, 0.4, 0] }),
  // 六 · 破晓
  mk({ sunAz: 5, sunEl: -2.6, moonAz: 200, moonEl: -20, skyA: 1.25, mie: 1.15, ozone: 1.4, stars: 0.16, nightZen: [0.005, 0.009, 0.026], nightHor: [0.010, 0.012, 0.022], cloud: { cov: 0.50, base: 1.5, top: 4.2, dens: 22, type: 0.5, cirrus: 0.95 }, wind: [20, 6], sea: [4.6, 60, 0.3, 0.8, 8, 300, 0.2, 10, 1.0], fog: [0.00055, 70], mist: [0.0030, 6, 0.42, 420], vol: [0.0095, 0.024], expo: [0.165, 0.05, 7, 1.2], bloom: 0.19, rays: 0.24, grade: [1.42, 1.13], shadowTint: [0.93, 0.97, 1.12], lightTint: [1.05, 1.0, 0.96], lamp: 1, sound: [0.45, 0.3, 0] }),
];
/** 结局：旭日东升 */
export const SUNRISE = mk({ sunAz: 5, sunEl: 5.4, skyA: 1.5, mie: 1.0, stars: 0, wind: [20, 6], cloud: { cov: 0.54, base: 1.4, top: 4.4, dens: 24, type: 0.55, cirrus: 0.95 }, sea: [4.6, 60, 0.3, 0.8, 8, 300, 0.2, 10, 1.0], fog: [0.0006, 90], mist: [0.0016, 6, 0.42, 420], vol: [0.0065, 0.022], grade: [1.42, 1.14], rays: 0.30, expo: [0.21, 0.05, 4, 1.2], bloom: 0.20 });

/** 方位角走最短弧线的环境插值 */
const arc = (a, b, t) => { let d = ((b - a) % 360 + 540) % 360 - 180; return a + d * t; };
export function mixEnv(lerp, a, b, t) {
  const e = lerp(a, b, t);
  e.sunAz = arc(a.sunAz, b.sunAz, t); e.moonAz = arc(a.moonAz, b.moonAz, t);
  e.wind[0] = arc(a.wind[0], b.wind[0], t); e.sea[7] = arc(a.sea[7], b.sea[7], t);
  return e;
}
