const h = (tag, cls, html, p) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; p?.appendChild(e); return e; };
/** 界面：标题、任务、字幕、分电盘谜题、相机取景框、相册与设置 */
export class UI {
  constructor() {
    const r = this.root = h('div', 'ui', '', document.body); this.load = h('div', 'load', '<div class="lt">夜光小巷</div><div class="lb"><i></i></div><div class="ls">正在下雨</div>', r);
    this.title = h('div', 'title hide', '<div class="tj">夜光通り　三丁目</div><h1>夜光小巷</h1><p>雨夜里，跟着一只黑猫，把整条街的灯点亮。</p><div class="menu"></div><div class="keys">W A S D 走路　　鼠标 环顾　　Shift 小跑　　E 互动　　P 拍照　　L 切换蓝调 / 紫调　　F 自动漫步</div>', r);
    this.hud = h('div', 'hud hide', '', r); this.obj = h('div', 'obj', '', this.hud); this.dot = h('div', 'dot', '', this.hud); this.prompt = h('div', 'prompt', '', this.hud); this.mark = h('div', 'mark', '<i></i><span></span>', this.hud); this.sub = h('div', 'sub', '', this.hud); this.note = h('div', 'note', '', this.hud); this.auto = h('div', 'auto', '自动漫步中，按任意方向键接管', this.hud); this.stat = h('div', 'stat', '', r);
    this.photo = h('div', 'photo hide', '<b></b><b></b><b></b><b></b><div class="pm"></div><div class="ph"></div>', r); this.flash = h('div', 'flash', '', r); this.panel = h('div', 'modal hide', '', r); this.black = h('div', 'black', '', r); this.end = h('div', 'end hide', '', r); this.joy = h('div', 'joy', '<i></i>', r); this.touchB = h('div', 'tb hide', '<button data-k="KeyE">互动</button><button data-k="KeyP">拍照</button><button data-k="KeyF">漫步</button><button data-k="Escape">菜单</button>', r);
    this.sq = []; this.st = 0;
  }
  show(e, v) { e.classList.toggle('hide', !v); }
  objective(t) { if (this.obj._t === t) return; this.obj._t = t; this.obj.classList.remove('in'); void this.obj.offsetWidth; this.obj.textContent = t || ''; if (t) this.obj.classList.add('in'); }
  say(...a) { this.sq.push(...a); } sayNow(t, d) { this.sq = []; this.st = 0; this.sub.textContent = t; this.sub.classList.add('on'); this.st = d || 1.6 + t.length * 0.14; }
  toast(t) { this.note.innerHTML = t; this.note.classList.remove('on'); void this.note.offsetWidth; this.note.classList.add('on'); }
  update(dt) { if (this.st > 0) { this.st -= dt; if (this.st <= 0) this.sub.classList.remove('on'); } else if (this.sq.length && (this.st -= dt) < -0.35) { const t = this.sq.shift(); this.sub.textContent = t; this.sub.classList.add('on'); this.st = 1.7 + t.length * 0.15; } }
  setPrompt(t, touch) { if (this.prompt._t === t) return; this.prompt._t = t; this.prompt.innerHTML = t ? `<kbd>${touch ? '点' : 'E'}</kbd>${t}` : ''; this.prompt.classList.toggle('on', !!t); this.dot.classList.toggle('hot', !!t); }
  menu(items, title) { const p = this.panel; p.innerHTML = ''; const b = h('div', 'box', '', p); if (title) h('h2', '', title, b); for (const it of items) { if (it.row) { const r = h('label', 'row', `<span>${it.row}</span>`, b); if (it.range) { const i = h('input', '', undefined, r); i.type = 'range'; i.min = it.range[0]; i.max = it.range[1]; i.step = 0.01; i.value = it.get(); i.oninput = () => it.set(+i.value); } else { const g = h('div', 'seg', '', r); it.opts.forEach(([v, n]) => { const q = h('button', it.get() === v ? 'on' : '', n, g); q.onclick = () => { it.set(v); g.querySelectorAll('button').forEach((x) => x.classList.remove('on')); q.classList.add('on'); }; }); } } else if (it.html) h('div', 'txt', it.html, b); else { const q = h('button', 'mi', it.name, b); q.onclick = it.fn; } } this.show(p, true); return b; }
  close() { this.show(this.panel, false); this.panel.innerHTML = ''; }
  /** 分电盘：五个开关，拨动一个会连带相邻的 */
  puzzle(state, onDone, onFlip, onClose, later) {
    const p = this.panel; p.innerHTML = ''; const b = h('div', 'box brk', '<div class="bl">街灯　分电盘</div><p>拨动一个开关，旁边的也会跟着动。<br>让五盏指示灯全部亮起来。</p>', p); const row = h('div', 'sw', '', b); const s = state, bs = s.map((_, i) => { const d = h('button', '', '<i></i><u></u>', row); d.onclick = () => flip(i); return d; }); const dr = () => bs.forEach((d, i) => d.classList.toggle('on', !!s[i])); let done = false; const flip = (i) => { if (done) return; for (const k of [i - 1, i, i + 1]) if (k >= 0 && k < 5) s[k] ^= 1; dr(); onFlip(); if (s.every(Boolean)) { done = true; b.classList.add('ok'); later(0.65, () => { this.close(); onDone(); }); } }; this.flip = flip; dr(); h('div', 'hint', '数字键 1 到 5 也可以拨动　　Esc 离开', b); const c = h('button', 'mi sm', '先不弄了', b); c.onclick = () => { this.close(); onClose(); }; this.show(p, true);
  }
}
