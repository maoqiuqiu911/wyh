import './style.css';
import { Engine, QUALITY } from './render/engine.js';
import { World } from './world/world.js';
import { Cat } from './world/cat.js';
import { Weather } from './world/weather.js';
import { Game } from './game/game.js';
import { Perf, pickQuality } from './core/perf.js';

const Q = new URLSearchParams(location.search), test = Q.has('test'), canvas = document.getElementById('c'); const bar = document.createElement('div'); bar.className = 'ui boot'; bar.innerHTML = '<div class="load"><div class="lt">夜光小巷</div><div class="lb"><i></i></div><div class="ls">正在点灯</div></div>'; document.body.appendChild(bar);
const nap = () => new Promise((r) => (document.hidden ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0)))), prog = async (f, t) => { bar.querySelector('i').style.width = f * 100 + '%'; if (t) bar.querySelector('.ls').textContent = t; if (!test) await nap(); };
const fail = (t) => { bar.querySelector('.ls').innerHTML = t; bar.querySelector('.lb').remove(); };
async function boot() {
  const probe = document.createElement('canvas').getContext('webgl2'); if (!probe) return fail('这个浏览器没有开启 WebGL 2。<br>请换新版 Chrome 或 Edge，并在设置里打开“硬件加速”。'); const hw = pickQuality(probe); probe.getExtension('WEBGL_lose_context')?.loseContext(); let saved = 'auto'; try { saved = JSON.parse(localStorage.getItem('yg.set') || '{}').q || 'auto'; } catch { /* 存储不可用 */ }
  const qn = Q.get('q') || (saved === 'auto' ? hw.q : saved), q = QUALITY[qn] || QUALITY.mid; await prog(0.04, '正在铺石板路'); const E = new Engine(canvas, { ...q, preserve: true, debug: test }); E.init(); await prog(0.14, '正在挂招牌'); await Promise.all(['YG Dela', 'YG Yuji', 'YG Maru', 'YG Antique', 'YG Serif'].map((f) => document.fonts.load(`40px "${f}"`, '夜光あ')));
  const W = new World(E); let i = 0; for (const _ of W.build()) { void _; await prog(0.2 + 0.05 * i++); } const cat = new Cat(E), wx = new Weather(E, W); await prog(0.5, '正在接电线'); E.baker.voxelize(W.vox); E.setSpots(W.spots); const G = new Game(E, W, cat, wx); await prog(0.56, '正在点灯'); if (!(test && Q.has('nobake'))) { E.baker.setLights(G.allLights(), (l) => G.gain(l)); E.baker.start('a'); const st = test ? 1e9 : hw.soft ? 24 : 60; while (!E.baker.step(st)) await prog(0.56 + 0.36 * E.baker.progress); } E._bind('a', 'a'); await prog(0.94, '雨下起来了');
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2); E.resize(Math.max(2, Math.round(innerWidth * d)), Math.max(2, Math.round(innerHeight * d))); }; addEventListener('resize', size); size(); G.update(0.016); E.capture(E.cam.position.clone().set(0, 2.2, -10)); const perf = new Perf(E); if (test) perf.on = false; E.render(null); window.__yg = { E, W, G, cat, wx, perf, step: (dt, n = 1) => { for (let k = 0; k < n; k++) G.update(dt); }, draw: () => { E.render(null); return canvas.toDataURL('image/jpeg', 0.92); } }; await prog(1); bar.querySelector('.load').style.opacity = 0; setTimeout(() => bar.remove(), 1300); G.ui.show(G.ui.load, false); G.ready(); window.ready = true;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); G.ui.sayNow('显卡刚刚重置了，请刷新页面继续。', 60); }); if (test) return; let last = performance.now(); const loop = (now) => { requestAnimationFrame(loop); const raw = Math.min(0.25, (now - last) / 1000); last = now; G.update(Math.min(raw, 0.05)); perf.begin(); E.render(null); perf.end(); if (G.wantSnap) G.doSnap(); const s = perf.tick(raw); if (s) { E.scale = s; size(); } if (G.set.stats) G.ui.stat.textContent = perf.text(); }; requestAnimationFrame(loop);
}
boot().catch((e) => { console.error(e); fail('载入时出错了，请刷新页面再试一次。<br>' + String(e.message || e).slice(0, 160)); });
