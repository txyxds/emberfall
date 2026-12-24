import { rnd, clamp } from './core.js';

/* ==================================================================
   三层混音：底噪(amb) / 动作(sfx) / 音乐(mus)
   全部 WebAudio 实时合成（外部音频库不可达）
   按手机外放调音：切 60Hz 以下、提 2.6k 存在感、限制动态
   ================================================================== */
export class Audio {
  constructor() {
    this.ready = false; this.ctx = null;
    this.layers = { amb: 0.5, sfx: 0.95, mus: 0.5 };
    this.musicIntensity = 0; this.lastStep = 0;
    this.leadMs = 34;
  }
  async init() {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') try { await ctx.resume(); } catch (e) { }
    // master chain
    const master = this.master = ctx.createGain(); master.gain.value = 0.82;
    const comp = this.comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.knee.value = 24; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .22;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 62; hp.Q.value = .6;
    const lowcut = ctx.createBiquadFilter(); lowcut.type = 'lowshelf'; lowcut.frequency.value = 180; lowcut.gain.value = -3.2;
    const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 2700; presence.Q.value = .9; presence.gain.value = 2.6;
    const air = ctx.createBiquadFilter(); air.type = 'highshelf'; air.frequency.value = 7200; air.gain.value = -1.5;
    master.connect(lowcut); lowcut.connect(hp); hp.connect(presence); presence.connect(air); air.connect(comp); comp.connect(ctx.destination);
    // buses
    this.bus = {};
    for (const k of ['amb', 'sfx', 'mus']) {
      const g = ctx.createGain(); g.gain.value = this.layers[k]; g.connect(master); this.bus[k] = g;
    }
    this.noiseBuf = this.makeNoise(2.4);
    this.startAmbience();
    this.startMusic();
    this.ready = true;
    window.__qa.audioLayers = { ...this.layers, leadMs: this.leadMs, synth: 'WebAudio', sampleRate: ctx.sampleRate };
  }
  makeNoise(sec) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = (last + .02 * w) / 1.02; d[i] = w * .6 + last * 3.2; }
    return b;
  }
  noise() {
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    s.playbackRate.value = rnd(.85, 1.2); return s;
  }
  /* ---------------- 底噪层 ---------------- */
  startAmbience() {
    const ctx = this.ctx, now = ctx.currentTime;
    // 风：带通噪声 + 缓慢摆动
    const wind = this.noise(); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = .55;
    const wg = ctx.createGain(); wg.gain.value = .055;
    wind.connect(bp); bp.connect(wg); wg.connect(this.bus.amb); wind.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = .07; const lfoG = ctx.createGain(); lfoG.gain.value = 240;
    lfo.connect(lfoG); lfoG.connect(bp.frequency); lfo.start();
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = .13; const lfo2g = ctx.createGain(); lfo2g.gain.value = .026;
    lfo2.connect(lfo2g); lfo2g.connect(wg.gain); lfo2.start();
    // 低频地鸣
    const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = 41;
    const sub2 = ctx.createOscillator(); sub2.type = 'sine'; sub2.frequency.value = 55.5;
    const sg = ctx.createGain(); sg.gain.value = .05;
    sub.connect(sg); sub2.connect(sg); sg.connect(this.bus.amb); sub.start(); sub2.start();
    const slfo = ctx.createOscillator(); slfo.frequency.value = .045; const slg = ctx.createGain(); slg.gain.value = .025;
    slfo.connect(slg); slg.connect(sg.gain); slfo.start();
    // 远处钟声（不定时）
    this.bellTimer = setInterval(() => {
      if (!this.ready) return;
      if (Math.random() < .55) this.distantBell();
    }, 9000);
  }
  distantBell() {
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'sine'; o.frequency.value = rnd(120, 190);
    f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 7;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.045, t + .02); g.gain.exponentialRampToValueAtTime(.0006, t + 4.4);
    o.connect(f); f.connect(g); g.connect(this.bus.amb); o.start(t); o.stop(t + 4.6);
    // 泛音
    const o2 = ctx.createOscillator(), g2 = ctx.createGain();
    o2.type = 'sine'; o2.frequency.value = o.frequency.value * 2.73;
    g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(.018, t + .03); g2.gain.exponentialRampToValueAtTime(.0004, t + 3.2);
    o2.connect(g2); g2.connect(this.bus.amb); o2.start(t); o2.stop(t + 3.3);
  }
  /* ---------------- 音乐层 ---------------- */
  bellToll(power = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + .001;
    const partials = [[98, .5, 1.7], [196, .32, 1.25], [294, .2, .9], [441, .1, .55]];
    for (const [f, a, d] of partials) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f, t);
      const g = ctx.createGain(); this.env(g, t, .005, d, a * .55 * power);
      o.connect(g); g.connect(this.bus.sfx); o.start(t); o.stop(t + d + .15);
    }
    const n = this.noise(); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 640; bp.Q.value = .7;
    const ng = ctx.createGain(); this.env(ng, t, .002, .24, .32 * power);
    n.connect(bp); bp.connect(ng); ng.connect(this.bus.sfx); n.start(t); n.stop(t + .32);
  }
  startMusic() {
    const ctx = this.ctx, t = ctx.currentTime;
    this.musNodes = [];
    const freqs = [73.42, 110.0, 146.83, 174.61]; // D2 A2 D3 F3
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 460; lp.Q.value = 1.1;
    const mg = ctx.createGain(); mg.gain.value = .085;
    lp.connect(mg); mg.connect(this.bus.mus);
    this.musLP = lp; this.musGain = mg;
    for (const fr of freqs) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr * rnd(.998, 1.002);
      const og = ctx.createGain(); og.gain.value = .22;
      o.connect(og); og.connect(lp); o.start(t);
      this.musNodes.push(o);
    }
    // 缓慢滤波摆动
    const lfo = ctx.createOscillator(); lfo.frequency.value = .035;
    const lg = ctx.createGain(); lg.gain.value = 150;
    lfo.connect(lg); lg.connect(lp.frequency); lfo.start(t);
    // 弦乐高频偶发
    this.stringTimer = setInterval(() => {
      if (!this.ready) return;
      if (Math.random() < .4 + this.musicIntensity * .5) this.stringNote();
    }, 2600);
    // 低鼓脉冲（强度驱动）
    this.pulseTimer = setInterval(() => {
      if (!this.ready) return;
      const k = this.musicIntensity;
      if (k > .05) this.pulse(0.05 + k * .1);
    }, 1180);
  }
  stringNote() {
    const ctx = this.ctx, t = ctx.currentTime;
    const scale = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66];
    const f = scale[(Math.random() * scale.length) | 0];
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.002;
    const g = ctx.createGain(); const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 1800;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.02 + this.musicIntensity * .022, t + .35);
    g.gain.exponentialRampToValueAtTime(.0005, t + 2.6);
    o.connect(g); o2.connect(g); g.connect(bp); bp.connect(this.bus.mus);
    o.start(t); o2.start(t); o.stop(t + 2.7); o2.stop(t + 2.7);
  }
  pulse(gain = .1) {
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(96, t); o.frequency.exponentialRampToValueAtTime(44, t + .16);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .012); g.gain.exponentialRampToValueAtTime(.0006, t + .34);
    o.connect(g); g.connect(this.bus.mus); o.start(t); o.stop(t + .36);
  }
  setMusicIntensity(k) {
    this.musicIntensity = clamp(k, 0, 1);
    if (!this.ready) return;
    const lp = this.musLP, mg = this.musGain;
    lp.frequency.setTargetAtTime(380 + k * 900, this.ctx.currentTime, .8);
    mg.gain.setTargetAtTime(.07 + k * .05, this.ctx.currentTime, .8);
  }
  /* ---------------- 动作层 ---------------- */
  env(g, t, a, d, peak) {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(.0006, t + a + d);
  }
  hit(power = 1, kind = 'light') {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + .001;
    // 低频冲击
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(kind === 'heavy' ? 150 : 190, t);
    o.frequency.exponentialRampToValueAtTime(kind === 'heavy' ? 38 : 52, t + (kind === 'heavy' ? .2 : .13));
    const g = ctx.createGain(); this.env(g, t, .003, kind === 'heavy' ? .26 : .15, .5 * power);
    o.connect(g); g.connect(this.bus.sfx); o.start(t); o.stop(t + .4);
    // 金属/骨裂噪声
    const n = this.noise(); const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = kind === 'heavy' ? 1500 : 2400; hp.Q.value = 1.1;
    const ng = ctx.createGain(); this.env(ng, t, .002, .1, .34 * power);
    n.connect(hp); hp.connect(ng); ng.connect(this.bus.sfx); n.start(t); n.stop(t + .16);
    // 高频"叮"
    if (kind === 'heavy' || power > 1.1) {
      const p = ctx.createOscillator(); p.type = 'triangle'; p.frequency.setValueAtTime(1450, t); p.frequency.exponentialRampToValueAtTime(980, t + .1);
      const pg = ctx.createGain(); this.env(pg, t, .002, .16, .11);
      p.connect(pg); pg.connect(this.bus.sfx); p.start(t); p.stop(t + .2);
    }
  }
  swing(kind = 'wraith') {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this.noise(); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(kind === 'heavy' ? 900 : 1500, t);
    bp.frequency.exponentialRampToValueAtTime(kind === 'heavy' ? 260 : 420, t + .26);
    const g = ctx.createGain(); this.env(g, t, .006, .24, .16);
    n.connect(bp); bp.connect(g); g.connect(this.bus.sfx); n.start(t); n.stop(t + .3);
  }
  blade() { this.swing('light'); }
  parry() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // 金属 FM 鸣响
    for (const [f, a, d] of [[620, .18, .5], [1345, .1, .42], [2180, .06, .3]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const m = ctx.createOscillator(); m.frequency.value = f * 2.41;
      const mg = ctx.createGain(); mg.gain.setValueAtTime(f * .9, t); mg.gain.exponentialRampToValueAtTime(1, t + d);
      m.connect(mg); mg.connect(o.frequency);
      const g = ctx.createGain(); this.env(g, t, .002, d, a);
      o.connect(g); g.connect(this.bus.sfx); o.start(t); m.start(t); o.stop(t + d + .05); m.stop(t + d + .05);
    }
    const n = this.noise(); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3800;
    const ng = ctx.createGain(); this.env(ng, t, .001, .06, .2);
    n.connect(hp); hp.connect(ng); ng.connect(this.bus.sfx); n.start(t); n.stop(t + .1);
  }
  playerHurt() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(70, t + .22);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const g = ctx.createGain(); this.env(g, t, .004, .3, .3);
    o.connect(lp); lp.connect(g); g.connect(this.bus.sfx); o.start(t); o.stop(t + .36);
    const n = this.noise(); const np = ctx.createBiquadFilter(); np.type = 'bandpass'; np.frequency.value = 900;
    const ng = ctx.createGain(); this.env(ng, t, .002, .16, .2);
    n.connect(np); np.connect(ng); ng.connect(this.bus.sfx); n.start(t); n.stop(t + .2);
  }
  death(kind) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const big = kind === 'boss';
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(big ? 130 : 300, t);
    o.frequency.exponentialRampToValueAtTime(big ? 28 : 60, t + (big ? 1.6 : .7));
    const g = ctx.createGain(); this.env(g, t, .01, big ? 1.8 : .8, big ? .5 : .26);
    o.connect(g); g.connect(this.bus.sfx); o.start(t); o.stop(t + 2);
    const n = this.noise(); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(1600, t); bp.frequency.exponentialRampToValueAtTime(220, t + .9);
    const ng = ctx.createGain(); this.env(ng, t, .01, 1.0, .2);
    n.connect(bp); bp.connect(ng); ng.connect(this.bus.sfx); n.start(t); n.stop(t + 1.1);
  }
  telegraph(kind) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle';
    const f0 = kind === 'boss' ? 180 : 320;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 2.4, t + .5);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.09, t + .45); g.gain.exponentialRampToValueAtTime(.0005, t + .6);
    o.connect(g); g.connect(this.bus.sfx); o.start(t); o.stop(t + .62);
  }
  pickup() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [f, d] of [[880, .5], [1320, .4], [1760, .28]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = ctx.createGain(); this.env(g, t, .004, d, .07);
      o.connect(g); g.connect(this.bus.sfx); o.start(t); o.stop(t + d + .05);
    }
  }
  footstep(soft = false) {
    if (!this.ready) return;
    const now = performance.now();
    if (now - this.lastStep < 90) return; this.lastStep = now;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this.noise(); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = soft ? 320 : 520;
    const g = ctx.createGain(); this.env(g, t, .002, .07, soft ? .05 : .1);
    n.connect(lp); lp.connect(g); g.connect(this.bus.sfx); n.start(t); n.stop(t + .1);
  }
  dodge() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this.noise(); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(2400, t); bp.frequency.exponentialRampToValueAtTime(500, t + .3);
    const g = ctx.createGain(); this.env(g, t, .004, .28, .13);
    n.connect(bp); bp.connect(g); g.connect(this.bus.sfx); n.start(t); n.stop(t + .32);
  }
  ui() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(760, t + .07);
    const g = ctx.createGain(); this.env(g, t, .003, .12, .08);
    o.connect(g); g.connect(this.bus.sfx); o.start(t); o.stop(t + .14);
  }
  waveStart() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // 沉闷钟击 + 上扬气流
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 88;
    const g = ctx.createGain(); this.env(g, t, .01, 1.4, .3); o.connect(g); g.connect(this.bus.sfx); o.start(t); o.stop(t + 1.5);
    const n = this.noise(); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(2600, t + .7);
    const ng = ctx.createGain(); this.env(ng, t, .2, .8, .1); n.connect(bp); bp.connect(ng); ng.connect(this.bus.sfx); n.start(t); n.stop(t + 1.0);
  }
  setLayer(k, v) { if (this.bus && this.bus[k]) this.bus[k].gain.setTargetAtTime(v, this.ctx.currentTime, .2); }
}
