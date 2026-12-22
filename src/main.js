import './style.css';
import * as THREE from 'three';
import { Engine, QUALITY } from './core/engine.js';
import { Input } from './core/input.js';
import { Perf, pickQuality } from './core/perf.js';
import { Pass } from './core/pass.js';
import { makeTextures } from './world/textures.js';
import { Boat } from './world/boat.js';
import { World } from './world/world.js';
import { Kun } from './world/kun.js';
import { Sprites, Field, Lightning } from './fx/fx.js';
import { UI } from './game/ui.js';
import { Sound } from './game/audio.js';
import { Game } from './game/game.js';
import { ENVS } from './game/envs.js';

const qs = new URLSearchParams(location.search), TEST = qs.has('test');
const KEY = 'denghai.v1';
const store = { ch: 0, now: 0, done: false, set: { q: 'auto', dyn: 1, vol: 0.8, mus: 0.8, sens: 1, shake: 1 } };
try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); Object.assign(store, s, { set: { ...store.set, ...(s.set || {}) } }); } catch { /* 隐私模式下没有存档也能玩 */ }
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* 同上 */ } };

const canvas = document.getElementById('c'), ui = new UI();
/** 让出一帧，好让进度条更新；页面在后台时定时器会被浏览器限流，改走消息通道继续加载 */
const nextFrame = () => new Promise((r) => { if (document.hidden) { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); return; } let d = false; const f = () => { if (!d) { d = true; setTimeout(r, 0); } }; requestAnimationFrame(f); setTimeout(f, 120); });

/** 用毛笔字生成贴图：帆上的“灯”、天门的匾额 */
function brush(text, w, h, px, dy = 0) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = `${px}px "DH Brush", KaiTi, STKaiti, serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + dy);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
}

/** 把浏览器给出的一长串显卡描述缩成型号 */
const gpuName = (s) => { const m = s.match(/^ANGLE \([^,]+, (.+?)(?: Direct3D|, | \(0x|\)$)/); return (m ? m[1] : s).replace(/ ?\(0x[0-9a-f]+\)/i, '').replace(/^ANGLE Metal Renderer: /, '').slice(0, 60); };

/** 提前并行编译所有着色器，避免航行途中卡顿 */
async function compileAll(E, onProgress) {
  const S = new THREE.Scene(), g = new THREE.BufferGeometry(), seen = new Set(); const add = (m) => { if (m && !seen.has(m)) { seen.add(m); S.add(new THREE.Mesh(g, m)); } };
  for (const s of [E.scene, E.sceneT]) s.traverse((o) => { if (o.material) { add(o.material); add(o.material.userData?.depth); } }); for (const p of Pass.all) add(p.material);
  E.r.compile(S, E.cam); const P = [...new Set([...seen].map((m) => E.r.properties.get(m).currentProgram).filter(Boolean))], t0 = performance.now();
  for (;;) { const n = P.filter((p) => p.isReady()).length; onProgress(n / P.length); if (n >= P.length || performance.now() - t0 > 60000) break; await new Promise((r) => setTimeout(r, 40)); }
}

async function boot() {
  ui.loading(0.02, '');
  const probe = document.createElement('canvas').getContext('webgl2'); if (!probe || !probe.getExtension('EXT_color_buffer_float')) { ui.loadNote('这台设备的浏览器没有开启 WebGL 2，请换用新版 Chrome 或 Edge，并在浏览器设置里打开“硬件加速”。'); return; }
  const auto = pickQuality(probe); probe.getExtension('WEBGL_lose_context')?.loseContext();
  const qn = qs.get('q') || (store.set.q === 'auto' ? store.autoQ || auto.q : store.set.q), q = { ...(QUALITY[qn] || QUALITY.mid) }; if (TEST) { Object.assign(q, { preserve: true, debug: true }); if (qs.has('fast')) Object.assign(q, { cloudMap: [1024, 256], cloudNoise: 48 }); }
  if (auto.soft && !TEST) ui.loadNote('没有检测到显卡加速，画面会比较慢。请在浏览器设置里打开“硬件加速”后刷新。');
  await Promise.race([Promise.all(['DH Kai', 'DH Brush'].map((f) => document.fonts.load(`20px "${f}"`, '灯海'))), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});

  const E = new Engine(canvas, q), G = E.G; let tex, boat, world, spr, field, bolt, kun;
  const steps = [...E.steps, ['研磨山石', () => { tex = makeTextures(E.r, G); G.sync(); tex.mark = brush('灯', 512, 512, 430, 16); tex.gate = brush('天门', 768, 340, 270, 8); }], ['扎好帆与灯', () => { boat = new Boat(G, tex); E.scene.add(boat.root); }]];
  const run = async (list, a, b) => { for (let i = 0; i < list.length; i++) { ui.loading(a + (b - a) * i / list.length, list[i][0]); await nextFrame(); list[i][1](); } };
  await run(steps, 0.04, 0.3); world = new World(G, tex, E.scene, E.sceneT, q); await run(world.steps(), 0.3, 0.5); E.lights.push(...world.lights); E.beams.push(...world.beams);
  await run([['点燃灯芯', () => { spr = new Sprites(G); E.sceneT.add(spr.mesh); E.soft.push(spr.mat.uniforms); field = new Field(G, Math.round(5000 * Math.min(1, q.density))); E.sceneT.add(field.mesh); bolt = new Lightning(G); E.sceneT.add(bolt.mesh); kun = new Kun(G); E.scene.add(kun.root); }]], 0.5, 0.52);

  const input = new Input(canvas), snd = new Sound(), perf = new Perf(E); const game = new Game({ E, world, boat, spr, field, bolt, kun, ui, input, snd, save: store, onSave: persist });
  const S = store.set; const apply = () => { snd.setVol(S.vol, S.mus); input.sens = S.sens; game.rig.shakeOn = S.shake; perf.on = !!S.dyn; if (!S.dyn) { E.scale = 1; } };
  const size = () => { const d = TEST ? 1 : Math.min(devicePixelRatio || 1, qn === 'ultra' ? 2 : qn === 'high' ? 1.5 : 1.25); const w = TEST ? +(qs.get('w') || innerWidth) : innerWidth, h = TEST ? +(qs.get('h') || innerHeight) : innerHeight; E.resize(Math.max(64, Math.round(w * d)), Math.max(64, Math.round(h * d))); dirty = true; }; let dirty = true;
  const coarse = matchMedia('(pointer:coarse)').matches && !matchMedia('(pointer:fine)').matches; const setTouch = (v) => { game.touch = v; ui.touch(v); }; setTouch(coarse); canvas.addEventListener('pointerdown', (e) => setTouch(e.pointerType === 'touch'));
  size(); addEventListener('resize', size); E.setEnv(ENVS[0]); ui.loading(0.54, '调校光线'); await nextFrame(); await compileAll(E, (k) => ui.loading(0.54 + 0.38 * k, '调校光线')); ui.loading(0.94, '等待日落'); await nextFrame();
  apply(); game.title(); for (let i = 0; i < 2; i++) { game.update(0.016); E.sim(0.016); E.render(-1); await nextFrame(); } ui.loading(1, '');

  // ── 菜单逻辑 ──
  let parent = null, q0 = S.q; const back = () => { if (S.q !== q0) { persist(); location.reload(); return; } const k = ui.kind; if (parent === 'pause' && k !== 'pause') { open('pause'); } else { ui.menu(null); parent = null; if (game.paused) resume(); } };
  const open = (k) => { if (k === 'pause') { parent = 'pause'; ui.menu('pause', game.freeRoam ? {} : { auto: game.auto === true }); } else if (k === 'chapters') ui.menu(k, { max: store.done ? 5 : store.ch }); else ui.menu(k, { set: { ...S, full: document.fullscreenElement ? 1 : 0 }, note: `${gpuName(auto.name)}<br>当前画质：${QUALITY[qn]?.name || qn}${S.q !== q0 ? '　返回后将重新载入以应用新画质' : ''}` }); };
  const pause = () => { if (game.mode !== 'play' || game.paused) return; game.paused = true; snd.pause(true); open('pause'); }, resume = () => { game.paused = false; snd.pause(false); ui.menu(null); parent = null; };
  ui.onHold = (k, v) => { input.btn[k] = v; }; input.onStick = (...a) => ui.stick(...a);
  ui.on = (go, v, x) => {
    snd.start(); if (!['photo', 'set'].includes(go)) snd.click(); const f = {
      new: () => { store.now = 0; game.depart(); }, continue: () => game.jump(Math.min(5, store.now ?? store.ch)), free: () => { if (game.ended) { game.ended = false; game.roam(true); } else game.roam(false); },
      chapters: () => open('chapters'), chapter: () => { game.paused = false; game.ended = false; snd.pause(false); parent = null; game.jump(+v); }, settings: () => open('settings'), back, resume, pause, home: () => { game.paused = false; game.ended = false; snd.pause(false); parent = null; ui.menu(null); ui.fade(true, '', 0.6); setTimeout(() => game.title(), 700); },
      auto: () => { game.auto = !(game.auto === true); open('pause'); }, 'photo-on': () => { resume(); ui.end(false); game.photo(true); }, 'ph-exit': () => { game.photo(false); if (game.ended) ui.end(true); }, 'ph-time': () => { game.frozen = !game.frozen; ui.toast(game.frozen ? '时间静止' : '时间流动'); }, 'ph-save': savePhoto, photo: () => game.setPhoto(v, x),
      opt: () => { const [k, val] = v.split(':'); if (k === 'full') { val === '1' ? document.documentElement.requestFullscreen?.().catch(() => ui.toast('当前页面不允许全屏，可以按 F11')) : document.exitFullscreen?.().catch(() => {}); setTimeout(() => ui.kind === 'settings' && open('settings'), 400); return; } S[k] = k === 'q' ? val : +val; if (k === 'dyn' && !S.dyn) size(); apply(); persist(); open('settings'); }, set: () => { S[v] = x; apply(); persist(); },
    }[go]; f?.();
  };
  let dl = null; try { window.claude?.use?.('downloads').then((d) => { dl = d; }, () => {}); } catch { /* 不在 Claude 页面里 */ }
  async function savePhoto() {
    game.preRender(0); E.render(0); const blob = await new Promise((r) => canvas.toBlob(r, 'image/png')); if (!blob) { ui.toast('没能生成照片'); return; } const d = new Date(), name = `灯海_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}.png`;
    try { if (dl) await dl.save({ filename: name, data: blob }); else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } ui.toast('照片已保存'); } catch { ui.toast('照片没有保存'); }
  }
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => snd.start(), { capture: true });
  addEventListener('keydown', (e) => {
    if (e.repeat && !/^Arrow/.test(e.code)) return; const menu = !!ui.kind, list = menu || game.mode === 'title' || game.ended && game.mode !== 'photo';
    if (list && /^Arrow(Up|Down)$/.test(e.code) && e.target.type !== 'range') { ui.nav(e.code === 'ArrowDown' ? 1 : -1); return; }
    if (e.code === 'Escape') { if (game.mode === 'photo') ui.on('ph-exit'); else if (menu) back(); else pause(); }
    else if (e.code === 'KeyP' && !menu) { if (game.mode === 'photo') ui.on('ph-exit'); else if (game.mode === 'play') ui.on('photo-on'); }
    else if (e.code === 'KeyM') { S.vol = S.vol > 0 ? 0 : 0.8; apply(); ui.toast(S.vol ? '声音　开' : '声音　关'); } else if (e.code === 'KeyG') { stats = !stats; if (!stats) ui.stats(''); } else if (e.code === 'KeyH' && !menu) ui.el.style.opacity = ui.el.style.opacity === '0' ? '' : '0'; else if (game.freeRoam && !menu && /^Digit[1-7]$/.test(e.code)) game.sky(+e.code[5] - 1);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); snd.pause(true); } else if (!game.paused) snd.pause(false); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); persist(); ui.fade(true, '显卡暂时失去了响应，正在重新载入……', 0.3); setTimeout(() => location.reload(), 1500); });

  // ── 主循环 ──
  let stats = qs.has('stats'), last = performance.now(), sc = 0;
  const step = (raw) => { const dt = game.update(raw); if (dt > 0) { E.sim(dt); const b = game.S; E.wake.update(dt, b.p.x, b.p.z, b.fx, b.fz, Math.abs(b.v)); } game.preRender(raw); E.render(game.cut ? -1 : raw); game.cut = false; dirty = false; };
  if (TEST || qs.has('dev')) Object.assign(window, { E, G, game, world, boat, spr, kun, field, bolt, ui, snd, input, perf, Pass, THREE, step, ready: true, shot: () => canvas.toDataURL('image/jpeg', 0.92) }); // 开发调试用
  if (TEST) { ui.loaded(); return; }
  const loop = (now) => {
    requestAnimationFrame(loop); const raw = Math.max(0.001, Math.min(0.1, (now - last) / 1000)); last = now; if (game.paused && !dirty) { game.update(raw); return; }
    perf.begin(); step(raw); perf.end(); const n = perf.tick(raw); if (n) { E.scale = n; E.resize(E.cw, E.ch); } if (perf.bad > 4 && !store.autoQ && S.q === 'auto' && qn !== 'low') { store.autoQ = qn === 'high' ? 'mid' : 'low'; persist(); ui.toast('已为这台电脑调低默认画质，下次打开时生效', 5); }
    if (stats && (sc = (sc + 1) % 20) === 0) ui.stats(perf.text());
  };
  requestAnimationFrame((t) => { last = t; loop(t); ui.loaded(); });
}
boot().catch((e) => { console.error(e); ui.loadNote('载入时出了点问题：' + (e?.message || e)); });
