import { Engine, QUALITY } from './core/engine.js';
import { ENVS } from './game/envs.js';
import * as THREE from 'three';
import { makeTextures } from './world/textures.js';
import { Boat } from './world/boat.js';
import { World } from './world/world.js';
import { Sprites, Field, Lightning } from './fx/fx.js';
import { Kun } from './world/kun.js';
const qs = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const q = { ...QUALITY[qs.get('q') || 'high'], preserve: true, debug: true }; if (qs.has('fast')) Object.assign(q, { cloudMap: [1024, 256], cloudNoise: 48 });
const E = new Engine(canvas, q);
for (const [n, f] of E.steps) { const t = performance.now(); f(); E.r.getContext().finish(); console.log(n, Math.round(performance.now() - t)); }
const tex = makeTextures(E.r, E.G); E.G.sync(); { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#fff'; x.font = '200px KaiTi, serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('灯', 128, 134); tex.mark = new THREE.CanvasTexture(c); tex.mark.colorSpace = THREE.NoColorSpace; }
const boat = window.boat = new Boat(E.G, tex); E.scene.add(boat.root);
const lamp = { p: new THREE.Vector3(), c: new THREE.Color(1, 0.52, 0.2), k: 6, r: 0.25, on: 1 }; E.lights.push(lamp);
window.place = (x = 0, z = 0, h = Math.PI / 2 * -1, sp = 6) => { const y = E.fft.height(x, z); boat.root.position.set(x, y, z); boat.root.rotation.y = h; boat.root.updateMatrixWorld(true); E.ocean.u.uBoatInv.value.copy(boat.root.matrixWorld).invert(); E.focus.set(x, y + 2.5, z); E.reflY = y; lamp.p.copy(boat.lampLocal).applyMatrix4(boat.root.matrixWorld); for (let i = 0; i < 70; i++) { const k = i - 70; E.G.uTime.value += 1 / 60; E.wake.update(1 / 60, x + Math.sin(h) * k * sp / 60, z + Math.cos(h) * k * sp / 60, Math.sin(h), Math.cos(h), sp); } };
const t0 = performance.now(); const world = window.world = new World(E.G, tex, E.scene, E.sceneT, q); for (const [n, f] of world.steps()) f(); console.log('world ms', Math.round(performance.now() - t0)); E.lights.push(...world.lights); E.beams.push(...world.beams);
const spr = window.spr = new Sprites(E.G); E.sceneT.add(spr.mesh); E.soft.push(spr.mat.uniforms); const kun = window.kun = new Kun(E.G); E.scene.add(kun.root); const field = window.field = new Field(E.G); E.sceneT.add(field.mesh); const bolt = window.bolt = new Lightning(E.G); E.sceneT.add(bolt.mesh);
window.E = E; window.ENVS = ENVS;
E.resize(+(qs.get('w') || 1280), +(qs.get('h') || 720));
E.setEnv(ENVS.sunset);
E.cam.position.set(0, 3.2, 0); E.cam.lookAt(-10, 3.0, 0);
window.ready = true;
window.shot = (n = 2, dt = 0.016) => { for (let i = 0; i < n; i++) { world.update(dt, E.cam.position, E.fft); spr.begin(); spr.update(dt, 0, 0); spr.flush(); E.render(i ? dt : -1); } return E.r.domElement.toDataURL('image/jpeg', 0.92); };
window.cam = (x, y, z, tx, ty, tz) => { E.cam.position.set(x, y, z); E.cam.lookAt(tx, ty, tz); };
window.warm = () => { E.sim(-1); E.clouds.refresh(); for (let i = 0; i < 3; i++) E.sim(0.05); };
