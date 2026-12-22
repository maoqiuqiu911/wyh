/** 动态分辨率：按显卡真实耗时（没有计时扩展时按帧间隔）微调渲染比例，尽量稳定在流畅帧率 */
export class Perf {
  constructor(E) {
    this.E = E; this.gl = E.r.getContext(); this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.q = []; this.gpu = 0; this.cpu = 0; this.frame = 16.7; this.wait = 2.5; this.on = true; this.min = 0.5; this.max = 1; this.bad = 0; this.cap = 1;
  }
  begin() { this.t0 = performance.now(); if (!this.ext || this.q.length > 4 || this.cur) return; this.cur = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.cur); }
  end() {
    this.cpu += (performance.now() - this.t0 - this.cpu) * 0.05; if (this.cur) { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.q.push(this.cur); this.cur = null; }
    while (this.q.length && this.gl.getQueryParameter(this.q[0], this.gl.QUERY_RESULT_AVAILABLE)) { const q = this.q.shift(), ms = this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) / 1e6; this.gl.deleteQuery(q); if (!this.gl.getParameter(this.ext.GPU_DISJOINT_EXT) && ms > 0 && ms < 400) this.gpu = this.gpu ? this.gpu + (ms - this.gpu) * 0.06 : ms; }
  }
  /** 返回新的比例；不需要变化时返回 0 */
  tick(raw) {
    this.frame += (Math.min(raw * 1000, 200) - this.frame) * 0.05; this.wait -= raw; if (!this.on || this.wait > 0) return 0;
    const s = this.E.scale, ms = this.gpu || (this.frame > 18.5 ? this.frame : 0), late = this.frame > 18.8; let n = s;
    if (this.gpu) { if (ms > 14.6 && late) n = s * Math.sqrt(13 / ms); else if (ms < 9.8 && s < this.max) n = Math.min(this.max, s * Math.min(1.18, Math.sqrt(12.4 / ms))); }
    else if (ms) { n = s * 0.88; this.cap = Math.max(this.min, s * 0.94); } else if (s < Math.min(this.max, this.cap)) n = s * 1.06;
    n = Math.max(this.min, Math.min(this.max, n)); if (s <= this.min + 0.01 && this.frame > 34) this.bad += 1; this.wait = 1.6; if (Math.abs(n - s) < 0.035) return 0; return n;
  }
  text() { return `${(1000 / this.frame).toFixed(0)} 帧/秒　画面 ${this.E.main.width}×${this.E.main.height}\n显卡 ${this.gpu ? this.gpu.toFixed(1) + ' ms' : '—'}　处理器 ${this.cpu.toFixed(1)} ms`; }
}

/** 根据显卡型号挑一个合适的默认画质 */
export function pickQuality(gl) {
  const x = gl.getExtension('WEBGL_debug_renderer_info'); const n = String((x && gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
  const touch = matchMedia('(pointer:coarse)').matches && !matchMedia('(pointer:fine)').matches; let q = 'mid', soft = false;
  if (/SwiftShader|llvmpipe|Basic Render|Software/i.test(n)) { q = 'low'; soft = true; } else if (touch) q = /Apple|Adreno.*[78]\d\d|Mali-G7[1-9]|Immortalis/i.test(n) ? 'mid' : 'low';
  else if (/RTX|GTX 1[06][5-8]0|GTX (9[78]0)|Radeon.*RX|Radeon Pro|Arc.*(A[57]|B[57])|Apple M\d.*(Pro|Max|Ultra)|Apple M[2-9]|Quadro|Tesla/i.test(n)) q = 'high'; else if (/Intel.*(HD|UHD)|Mali|Adreno|PowerVR/i.test(n)) q = 'low'; else if (/NVIDIA|GeForce/i.test(n)) q = 'mid';
  return { q, soft, name: n };
}
