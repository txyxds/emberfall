import { clamp, E } from './core.js';

const CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

export class UI {
  constructor() {
    const $ = id => document.getElementById(id);
    this.el = {
      hud: $('hud'), touch: $('touch'), hpbar: $('hpbar'), hpfill: $('hpfill'), hplabel: $('hplabel'),
      waveN: $('waveN'), waveT: $('waveT'), bossbar: $('bossbar'), bossfill: $('bossfill'), bossnm: $('bossnm'),
      title: $('title'), go: $('go'), result: $('result'), rTitle: $('rTitle'), rDesc: $('rDesc'), again: $('again'),
      load: $('load'), hint: $('hint'), fade: $('fade'),
    };
    this.hintT = 0; this.hpShown = 1;
    this.onStart = null; this.onAgain = null;
    this.el.go.addEventListener('click', () => { this.onStart && this.onStart(); });
    this.el.again.addEventListener('click', () => { this.onAgain && this.onAgain(); });
  }
  loadingDone() { this.el.load.classList.add('hide'); setTimeout(() => this.el.load.style.display = 'none', 900); }
  showTitle(on) { this.el.title.classList.toggle('hide', !on); }
  showHud(on) { this.el.hud.classList.toggle('on', on); this.el.touch.classList.toggle('on', on); }
  showResult(on, win, stats) {
    this.el.result.classList.toggle('hide', !on);
    if (!on) return;
    this.el.rTitle.textContent = win ? '钟 已 停' : '灯 灭 了';
    const s = stats || {};
    this.el.rDesc.innerHTML = win
      ? `守夜完成 · 命中 ${s.hits || 0} · 格挡 ${s.parries || 0} · 收烬 ${s.kills || 0}`
      : `第 ${s.wave || 1} 夜 · 命中 ${s.hits || 0} · 格挡 ${s.parries || 0}`;
  }
  wave(n, name) {
    this.el.waveN.textContent = CN[n] || n;
    this.el.waveT.textContent = name;
  }
  hp(hp, max) {
    const k = clamp(hp / max, 0, 1);
    this.el.hpfill.style.transform = `scaleX(${k})`;
    this.el.hpbar.classList.toggle('hit', true);
    clearTimeout(this._hpT);
    this._hpT = setTimeout(() => this.el.hpbar.classList.remove('hit'), 120);
    this.el.hplabel.style.color = k < .3 ? '#ff8a6a' : '';
  }
  boss(on, k = 1, name = '钟 守') {
    this.el.bossbar.classList.toggle('on', on);
    if (name) this.el.bossnm.textContent = name;
    this.el.bossfill.style.transform = `scaleX(${clamp(k, 0, 1)})`;
  }
  hint(text, ms = 2200) {
    this.el.hint.textContent = text;
    this.el.hint.classList.add('on');
    clearTimeout(this._hintT);
    this._hintT = setTimeout(() => this.el.hint.classList.remove('on'), ms);
  }
  fade(on) { this.el.fade.classList.toggle('on', on); }
}
