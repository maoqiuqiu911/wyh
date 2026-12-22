import { CHAPTERS } from './chapters.js';

const HTML = /* html */ `
<div class="bar t"></div><div class="bar b"></div>
<div class="mark hide"><i></i><span></span></div>
<div class="hud hide">
  <div class="goal"><b></b><span></span><div class="pips"></div></div>
</div>
<div class="flame hide"><svg viewBox="0 0 40 54"><path d="M20 1v7M12 8h16M12 46h16M20 46v7" stroke="#e8c48c" stroke-width="2" fill="none"/><path d="M12 9C2 16 2 38 12 45h16c10-7 10-29 0-36z" fill="rgba(255,150,60,.16)" stroke="#e8c48c" stroke-width="1.6"/><path class="fl" d="M20 17c5 7 7 10 7 15a7 7 0 0 1-14 0c0-5 3-8 7-15z" fill="#ffb14a"/></svg><div></div></div>
<div class="act hide" data-hold="act"><svg viewBox="-32 -32 64 64"><circle r="26"/><circle r="26"/><text>E</text></svg><span></span></div>
<div class="say hide"></div>
<div class="keys hide"></div>
<div class="card"><span class="n"></span><h2></h2><span class="p"></span><span class="a"></span></div>
<div class="toast hide"></div>
<div class="fps hide"></div>
<div class="pad"><div class="joy hide"><i></i></div><button class="b1" data-hold="act">点灯</button><button class="b2" data-hold="boost">御风</button><button class="b3" data-go="pause">停</button></div>
<div class="title hide">
  <div class="name"><h1>灯海</h1><div class="sub">长夜将至<br>把光还给海<span class="seal">守灯</span></div>
    <nav></nav></div>
  <div class="foot">建议全屏并佩戴耳机</div>
</div>
<div class="credits hide"><div>
  <h2>灯海</h2><p>五座灯塔都亮着<br>天亮了</p>
  <h4>诗句</h4><p>王勃　滕王阁序<br>辛弃疾　青玉案·元夕<br>唐温如　题龙阳县青草湖<br>苏轼　六月二十七日望湖楼醉书<br>李白　北风行<br>王湾　次北固山下</p>
  <h4>天空 云海 波浪 音乐</h4><p>全部由程序实时生成</p>
  <h4>字体</h4><p>霞鹜文楷　马善政楷书</p>
  <h4>图形库</h4><p>three.js</p>
  <h4>献给</h4><p>每一个在夜里提灯的人</p>
</div></div>
<div class="end hide"></div>
<div class="photo hide">
  <div class="tip"></div>
  <label>视野<input type="range" data-ph="fov" min="18" max="80" step="1"></label>
  <label>景深<input type="range" data-ph="dof" min="0" max="1" step="0.01"></label>
  <label>明暗<input type="range" data-ph="ev" min="-1.5" max="1.5" step="0.05"></label>
  <button class="item" data-go="ph-time">时间流动</button><button class="item" data-go="ph-save">保存照片</button><button class="item" data-go="ph-exit">返回</button>
</div>
<div class="menu hide"></div>
<div class="fade"></div>
<div class="load"><b>灯海</b><i></i><span></span><p class="note"></p></div>`;

const cn = ['一', '二', '三', '四', '五', '六'];

export class UI {
  constructor() {
    const el = this.el = document.createElement('div'); el.id = 'ui'; el.innerHTML = HTML; document.body.append(el);
    const $ = this.$ = (s) => el.querySelector(s);
    this.n = Object.fromEntries(['load', 'title', 'hud', 'mark', 'flame', 'act', 'say', 'keys', 'card', 'toast', 'menu', 'photo', 'credits', 'end', 'fade', 'fps', 'joy'].map((k) => [k, $('.' + k)]));
    this.on = () => {};
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b && !b.disabled) { this.on(b.dataset.go, b.dataset.v); b.blur(); } });
    el.addEventListener('input', (e) => { const d = e.target.dataset; if (d.ph) this.on('photo', d.ph, +e.target.value); if (d.set) this.on('set', d.set, +e.target.value); });
    const hold = (v) => (e) => { const b = e.target.closest?.('[data-hold]'); if (b) { this.onHold?.(b.dataset.hold, v); if (v) e.preventDefault(); } else if (!v) { this.onHold?.('act', false); this.onHold?.('boost', false); } };
    el.addEventListener('pointerdown', hold(true)); addEventListener('pointerup', hold(false)); addEventListener('pointercancel', hold(false));
    this._sayT = 0; this._q = [];
  }
  _show(k, v) { this.n[k].classList.toggle('hide', !v); }

  /* 载入 */
  loading(p, text) { this.n.load.style.setProperty('--p', p); if (text !== undefined) this.n.load.querySelector('span').textContent = text; }
  loadNote(t) { this.n.load.querySelector('.note').textContent = t; }
  loaded() { this._show('load', false); }

  /* 标题与菜单 */
  title(v, save) {
    this._show('title', v); this.el.classList.toggle('titled', v); if (!v) return;
    const nav = this.$('.title nav'); const ch = save?.ch ?? 0; const items = [];
    if (ch > 0 && !save.done) { const c = CHAPTERS[Math.min(5, save.now ?? ch)]; items.push(`<button class="item" data-go="continue">继续<small>${c.n}　${c.t}</small></button>`); }
    items.push(`<button class="item" data-go="new">${ch > 0 || save?.done ? '重新启程' : '启程'}</button>`);
    if (save?.done) items.push('<button class="item" data-go="free">自由航行</button>');
    items.push('<button class="item" data-go="chapters">章节</button>', '<button class="item" data-go="settings">设置</button>');
    nav.innerHTML = items.join('');
  }
  menu(kind, o = {}) {
    const m = this.n.menu; this.kind = kind; this.el.classList.toggle('menuing', !!kind); if (!kind) { this._show('menu', false); return; } this._show('menu', true); const S = o.set || {};
    if (kind === 'pause') m.innerHTML = `<section><h3>暂泊</h3><button class="item" data-go="resume">继续航行</button><button class="item" data-go="photo-on">拍照</button>${o.auto !== undefined ? `<button class="item" data-go="auto">自动航行<small>${o.auto ? '开' : '关'}</small></button>` : ''}<button class="item" data-go="chapters">章节</button><button class="item" data-go="settings">设置</button><button class="item" data-go="home">回到标题</button><claude-share class="share"></claude-share></section>`;
    if (kind === 'chapters') m.innerHTML = `<section><h3>章节</h3><div class="chaps">${CHAPTERS.map((c, i) => `<button data-go="chapter" data-v="${i}" ${i > (o.max ?? 0) ? 'disabled' : ''}><b>${c.t}</b><span>${i > (o.max ?? 0) ? '尚未抵达' : c.d}</span></button>`).join('')}</div><button class="item" data-go="back">返回</button></section>`;
    if (kind === 'settings') {
      const seg = (k, L) => `<div class="seg">${L.map(([v, t]) => `<button data-go="opt" data-v="${k}:${v}" class="${String(S[k]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
      const rng = (k, a, b, st) => `<input type="range" data-set="${k}" min="${a}" max="${b}" step="${st}" value="${S[k]}" aria-label="${k}">`;
      m.innerHTML = `<section><h3>设置</h3><div class="rows"><div class="row"><span>画质</span>${seg('q', [['auto', '自动'], ['low', '流畅'], ['mid', '均衡'], ['high', '精美'], ['ultra', '极致']])}</div><div class="row"><span>动态分辨率</span>${seg('dyn', [[1, '开'], [0, '关']])}</div><div class="row"><span>总音量</span>${rng('vol', 0, 1, 0.01)}</div><div class="row"><span>音乐</span>${rng('mus', 0, 1, 0.01)}</div><div class="row"><span>镜头灵敏度</span>${rng('sens', 0.3, 2.5, 0.05)}</div><div class="row"><span>镜头晃动</span>${seg('shake', [[1, '开'], [0, '关']])}</div><div class="row"><span>全屏</span>${seg('full', [[1, '开'], [0, '关']])}</div></div><p class="note" style="margin-top:1.2em">${o.note || ''}</p><button class="item" data-go="back">返回</button></section>`;
    }
    m.scrollTop = 0; m.querySelector('button')?.focus({ preventScroll: true });
  }
  /** 方向键在菜单里移动焦点 */
  nav(d) { const root = this.kind ? this.n.menu : !this.n.end.classList.contains('hide') ? this.n.end : this.n.title; const L = [...root.querySelectorAll('button:not(:disabled)')]; if (!L.length) return; const i = L.indexOf(document.activeElement); L[(i + d + L.length) % L.length].focus(); }

  /* 平视信息 */
  hud(v) { this._show('hud', v); }
  goal(t, text, n = 0, total = 0) {
    const k = [t, text, n, total].join('|'); if (k === this._g) return; this._g = k; this.$('.goal b').textContent = t; this.$('.goal span').textContent = text;
    const p = this.$('.pips'); if (p.childElementCount !== total) p.innerHTML = '<i></i>'.repeat(total); [...p.children].forEach((e, i) => e.classList.toggle('on', i < n));
  }
  mark(x, y, d, v) { this._show('mark', v); if (!v) return; this.n.mark.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; const t = d > 0 ? `${Math.round(d)} 米` : ''; if (t !== this._mt) { this._mt = t; this.n.mark.lastElementChild.textContent = t; } }
  flame(v) { this._show('flame', v !== null); if (v === null) return; this.n.flame.style.setProperty('--v', v); this.n.flame.classList.toggle('low', v < 0.28); this.$('.fl').style.transform = `translate(0,${(1 - v) * 14}px) scale(1,${0.35 + v * 0.65})`; this.$('.fl').style.transformOrigin = '20px 40px'; }
  act(text, p = 0) { this._show('act', !!text); if (!text) return; this.n.act.style.setProperty('--p', p); if (text !== this._a) { this._a = text; this.n.act.lastElementChild.textContent = text; } }
  keys(html) { if (html && html !== this._k) this.n.keys.innerHTML = this._k = html; this._show('keys', !!html); }
  say(text, dur = 5, now = false) { if (now) { this._q.length = 0; this._sayT = Math.min(this._sayT, 0.01); } this._q.push([text, dur]); }
  hush() { this._q.length = 0; this._sayT = 0; this._show('say', false); }
  toast(text, dur = 2.6) { this.n.toast.textContent = text; this._show('toast', true); clearTimeout(this._tt); this._tt = setTimeout(() => this._show('toast', false), dur * 1000); }
  card(i, v = true) { const c = this.n.card; if (!v) { c.classList.remove('on'); return; } const C = CHAPTERS[i]; c.querySelector('.n').textContent = C.n; c.querySelector('h2').textContent = C.t; c.querySelector('.p').innerHTML = C.p.replace(/，/g, '<br>').replace(/[。]/g, ''); c.querySelector('.a').textContent = C.a; c.classList.add('on'); }
  bars(v) { this.el.classList.toggle('cine', v); }
  fade(v, text = '', sec = 1.2) { this.n.fade.style.transitionDuration = sec + 's'; this.n.fade.innerHTML = text; this.n.fade.classList.toggle('on', v); }
  credits(v) { this._show('credits', v); this.n.credits.classList.toggle('roll', v); }
  end(v) { this._show('end', v); if (v) this.n.end.innerHTML = '<button class="item" data-go="free">继续航行</button><button class="item" data-go="chapters">章节</button><button class="item" data-go="photo-on">拍照</button><button class="item" data-go="home">回到标题</button>'; }
  photo(v, o = {}) { this._show('photo', v); this.el.classList.toggle('shooting', v); if (v) this.$('.photo .tip').innerHTML = this.el.classList.contains('touch') ? '左侧拖动移动镜头　右侧拖动取景　双指缩放' : '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>移动镜头　<kbd>R</kbd><kbd>F</kbd>升降　拖动取景　滚轮缩放'; if (v) for (const k of ['fov', 'dof', 'ev']) this.$(`[data-ph=${k}]`).value = o[k]; }
  stick(x0, y0, x, y, v) { this._show('joy', v); if (v) { this.n.joy.style.left = x0 + 'px'; this.n.joy.style.top = y0 + 'px'; this.n.joy.firstElementChild.style.transform = `translate(${x * 2.1}em,${y * 2.1}em)`; } }
  touch(v) { this.el.classList.toggle('touch', v); this.$('.act text').textContent = v ? '灯' : 'E'; }
  stats(t) { this._show('fps', !!t); if (t) this.n.fps.textContent = t; }

  update(dt) {
    if (this._sayT > 0) { this._sayT -= dt; if (this._sayT <= 0) { this._show('say', false); this._gap = 0.65; } }
    else if ((this._gap = (this._gap || 0) - dt) <= 0 && this._q.length) { const [t, d] = this._q.shift(); this.n.say.textContent = t; this._show('say', true); this._sayT = d; }
  }
  get talking() { return this._sayT > 0 || this._q.length > 0; }
}
export { cn };
