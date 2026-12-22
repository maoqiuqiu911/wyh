// 开发用：无头浏览器截图。node tools/shot.mjs out.jpg "js 表达式" [query]
import { createRequire } from 'module';
import http from 'http'; import fs from 'fs'; import path from 'path';
const require = createRequire(process.env.PW_ROOT || '/usr/lib/node_modules/x.js'); const { chromium } = require('playwright');
const root = path.resolve('dist'); const srv = http.createServer((q, s) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); s.end(d); }); }).listen(0);
const [out, js, query = ''] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const W = +(process.env.W || 1280), H = +(process.env.H || 720);
const p = await b.newPage({ viewport: { width: W, height: H } });
p.on('console', (m) => console.log('[' + m.type() + ']', m.text().slice(0, 4000))); p.on('pageerror', (e) => console.log('ERR', e.message, (e.stack || '').slice(0, 600)));
await p.goto(`http://localhost:${srv.address().port}/?test&w=${W}&h=${H}&${query}`); await p.waitForFunction('window.ready', null, { timeout: 300000 });
const t = Date.now(); const r = await p.evaluate(js); const brief = (v) => JSON.stringify(v, (k, x) => typeof x === 'string' && x.length > 400 ? x.slice(0, 24) + '…' : x); console.log('ms', Date.now() - t, brief(r) || '');
const shots = Array.isArray(r) ? r : [r]; shots.forEach((d, i) => { if (typeof d === 'string' && d.startsWith('data:')) fs.writeFileSync(i ? out.replace(/\.(\w+)$/, `_${i}.$1`) : out, Buffer.from(d.split(',')[1], 'base64')); });
if (process.env.PAGE) { await p.waitForTimeout(+(process.env.WAIT || 1900)); await p.screenshot({ path: out.replace(/\.(\w+)$/, '_page.$1'), type: 'jpeg', quality: 90 }); }
await b.close(); srv.close();
