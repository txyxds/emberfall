import * as THREE from 'three';
import { clamp, lerp, damp, E, TAU, rnd, rndIn, Input, CameraRig, makeRenderer, resizeRenderer, makeComposer, applyFov } from './core.js';
import { ParticlePool, Tex } from './fx.js';
import { loadAssets, buildLevel } from './art.js';
import { Player, Enemy, PL } from './actors.js';
import { Combat } from './combat.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';

const QS = new URLSearchParams(location.search);
const QA = QS.has('qa');
const log = (...a) => { if (!QA) console.log(...a); else window.__log && window.__log.push(a.map(String).join(' ')); };
window.__qa = window.__qa || {};
const postLog = (s) => { try { fetch('/log', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: String(s) }).catch(() => { }); } catch (e) { } };
addEventListener('error', e => postLog('ERR ' + e.message + ' @ ' + (e.filename || '').split('/').pop() + ':' + e.lineno + ':' + e.colno));
addEventListener('unhandledrejection', e => postLog('REJ ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));

const WAVES = [
  { n: 1, name: '熄灭的中庭', kill: 3 },
  { n: 2, name: '钟声走调', kill: 5 },
  { n: 3, name: '余烬复燃', kill: 6, affix: 'ember' },
  { n: 4, name: '铁与灰', kill: 10 },
  { n: 5, name: '终夜 · 钟守', kill: 9, boss: true },
];

class Game {
  constructor() {
    if (!Tex.gobo) Tex.init();
    this.canvas = document.getElementById('c');
    this.renderer = makeRenderer(this.canvas, 1);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(41, innerWidth / innerHeight, .1, 220);
    this.camera.position.set(0, 12, 20);
    this.rig = new CameraRig(this.camera, new THREE.Vector3(0, 0, 5));
    const post = makeComposer(this.renderer, this.scene, this.camera);
    this.composer = post.composer; this.bloom = post.bloom; this.grade = post.grade;
    this.input = new Input();
    this.audio = new Audio();
    this.ui = new UI();
    this.state = 'loading';
    this.t = 0; this.wave = 0; this.waveState = 'idle'; this.waveT = 0;
    this.firePool = new ParticlePool(this.scene, 900, true);
    this.quality = 1; this.frameAcc = 0; this.frameN = 0;
    this.spawnIdx = 0;
    this.boss = null;
    this.hitstopLog = [];
  }

  async boot() {
    let steps = 0; const total = 26;
    const A = await loadAssets(() => { steps++; });
    this.A = A;
    this.level = await buildLevel(this.scene, A, this.renderer);
    this.M = this.level.M;
    this.player = new Player(this.scene, A, this.M);
    this.combat = new Combat(this.scene, this.camera, this.audio, {
      onKill: e => this.onKill(e),
    });
    this.combat.player = this.player;
    this.player.fx = this.combat;
    // 玩家脚步 → 音效 + 脚印
    this.player.onStep = () => {
      this.audio.footstep(false);
      this.combat.footstep(this.player.pos.x - Math.sin(this.player.facing) * .12, this.player.pos.z - Math.cos(this.player.facing) * .12, this.player.facing + Math.PI);
    };
    this.ui.onStart = () => this.start();
    this.ui.onAgain = () => this.restart();
    this.rig.setTarget(new THREE.Vector3(this.player.pos.x, 0, this.player.pos.z));
    this.ready = true;
    this.resize();
    addEventListener('resize', () => this.resize());
    this.render();
    this.ui.loadingDone();
    this.state = 'title';
    if (QA) this.qaBoot();
    else this.loop();
  }

  resize() {
    const s = this.quality;
    this.size = resizeRenderer(this.renderer, this.camera, s);
    this.composer.setSize(innerWidth, innerHeight);
    this.grade.uniforms.uRes.value.set(innerWidth, innerHeight);
  }

  async start() {
    this.audio.init().catch(() => { });
    this.audio.setMusicIntensity(.25);
    this.ui.showTitle(false);
    this.ui.fade(true);
    this.state = 'playing';
    this.ui.showHud(true);
    this.startWave(0);
    setTimeout(() => this.ui.fade(false), 420);
    this.audio.ui();
  }

  restart() {
    this.ui.showResult(false, false);
    this.ui.fade(true);
    setTimeout(() => {
      for (const e of this.combat.enemies) { this.scene.remove(e.root); }
      this.combat.enemies.length = 0;
      this.combat.embers.clear();
      this.boss = null;
      this.player.hp = this.player.maxHp; this.player.dead = false;
      this.player.state = 'idle'; this.player.t = 0;
      this.player.pos.set(0, 0, 6); this.player.facing = Math.PI;
      this.ui.boss(false);
      this.ui.fade(false);
      this.startWave(0);
    }, 500);
  }

  startWave(i) {
    this.wave = i; this.waveState = 'fight'; this.waveT = 0;
    const w = WAVES[i];
    this.ui.wave(w.n, w.name);
    // 夜进环境：雾色/密度＋主光随夜数递进（淡入过渡瞬间应用）
    const ATM = [
      { fog: 0x0b1620, dens: .0185, key: 2.5 },
      { fog: 0x0c131f, dens: .02, key: 2.3 },
      { fog: 0x120f1a, dens: .0225, key: 2.1 },
      { fog: 0x150f16, dens: .025, key: 1.9 },
      { fog: 0x1c0d10, dens: .028, key: 1.65 },
    ];
    const at = ATM[Math.min(i, ATM.length - 1)];
    if (this.scene.fog) { this.scene.fog.color.setHex(at.fog); this.scene.fog.density = at.dens; }
    this.scene.traverse(o => { if (o.isDirectionalLight) o.intensity = at.key; });
    if (this.combat.bolts) { for (const bo of this.combat.bolts) if (bo.mesh) bo.mesh.visible = false; this.combat.bolts.length = 0; }
    this.combat.emberHeal = w.affix === 'ember' ? 4 : 0;
    this.ui.hint(w.boss ? '钟 守 · 拾 起 你 的 灯' : w.affix === 'ember' ? '余 烬 复 燃 · 拾 烬 回 生' : '第 ' + '一二三四五'[i] + ' 夜', 2600);
    this.audio.waveStart();
    this.audio.setMusicIntensity(.35 + i * .18);
    const counts = this.spawnTable(i);
    for (const [kind, n] of counts) for (let k = 0; k < n; k++) this.spawn(kind);
    if (w.boss) this.spawnBoss();
    window.__qa.wave = i + 1;
    window.__qa.enemies = this.combat.enemies.length;
  }
  spawnTable(i) {
    if (i === 0) return [['wraith', 3]];
    if (i === 1) return [['wraith', 3], ['brute', 2], ['spitter', 1]];
    if (i === 2) return [['wraith', 3], ['brute', 2], ['ashen', 2], ['spitter', 2]];
    if (i === 3) return [['wraith', 3], ['brute', 2], ['ashen', 3], ['bonepicker', 2], ['spitter', 2]];
    return [['wraith', 2], ['ashen', 2]];
  }
  spawn(kind) {
    const ang = rnd(TAU);
    const r = rnd(9.5, 13.5);
    const x = this.player.pos.x + Math.cos(ang) * r, z = this.player.pos.z + Math.sin(ang) * r;
    const lim = this.level.bounds - 1.2;
    const e = new Enemy(this.scene, kind, new THREE.Vector3(clamp(x, -lim, lim), 0, clamp(z, -lim, lim)), this.A, this.M);
    e.pos.y = 0;
    this.combat.enemies.push(e);
    this.combat.sparks(new THREE.Vector3(e.pos.x, .4, e.pos.z), new THREE.Vector3(0, 0, 1), .7, false);
    return e;
  }
  spawnBoss() {
    const e = new Enemy(this.scene, 'boss', new THREE.Vector3(0, 0, -11), this.A, this.M);
    e.boss = true; this.boss = e; this.combat.enemies.push(e);
    this.ui.boss(true, 1, '钟 守');
    this.audio.setMusicIntensity(1);
    this.combat.addTrauma(.8);
    this.audio.death('boss');
    return e;
  }

  onKill(e) {
    this.combat.deathBurst(e);
    this.audio.death(e.kind);
    this.combat.stats.kills++;
    const w = WAVES[this.wave];
    let n = e.kind === 'boss' ? 5 : (e.kind === 'brute' || e.kind === 'ashen' || e.kind === 'bonepicker' || e.kind === 'spitter' ? 2 : 1);
    if (w && w.affix === 'ember') n *= 2;
    if (this.combat.combo.n >= 8) n += 1;
    for (let i = 0; i < n; i++) this.combat.embers.spawn(e.pos.x + rnd(-.6, .6), e.pos.z + rnd(-.6, .6));
    this.combat.addTrauma(e.kind === 'boss' ? 1 : .35);
    window.__qa.kills = (window.__qa.kills || 0) + 1;
    if (e === this.boss) {
      // 钟碎演出：金色冲击波两连＋余烬雨＋震屏＋全奏钟鸣
      this.combat.rings.spawn(e.pos.x, e.pos.z, 9.5, .9, 0xffc44a);
      setTimeout(() => { try { this.combat.rings.spawn(e.pos.x, e.pos.z, 6, .7, 0xff8a3a); } catch (err) { } }, 260);
      for (let i = 0; i < 14; i++) { const a = rnd(TAU), rr = rnd(1, 4.5); this.combat.embers.spawn(e.pos.x + Math.cos(a) * rr, e.pos.z + Math.sin(a) * rr); }
      this.combat.addTrauma(1);
      this.audio.bellToll(1.4);
      this.ui.boss(false);
      this.state = 'won';
      this.audio.setMusicIntensity(0);
      setTimeout(() => this.finish(true), 2600);
    } else {
      this.combat.slowmo(.35, .1);
    }
  }

  finish(win) {
    this.state = win ? 'won' : 'dead';
    try {
      const rec = JSON.parse(localStorage.getItem('emberfall_best') || '{"night":0,"kills":0,"win":false}');
      const cur = { night: this.wave + 1, kills: (this.combat.stats && this.combat.stats.kills) || 0, win: !!win };
      if ((cur.win && !rec.win) || cur.night > rec.night || (cur.night === rec.night && cur.kills > rec.kills)) {
        localStorage.setItem('emberfall_best', JSON.stringify(cur));
      }
    } catch (err) { }
    this.ui.showHud(false);
    this.ui.showResult(true, win, { ...this.combat.stats, wave: this.wave + 1 });
    this.ui.boss(false);
    if (win) this.audio.setMusicIntensity(.05);
  }

  /* ---------------- 主循环 ---------------- */
  loop() {
    this.last = performance.now();
    const frame = (now) => {
      const raw = Math.min(.05, (now - this.last) / 1000);
      this.last = now;
      this.tick(raw);
      this.render();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  tick(raw) {
    if (this.state === 'loading') return;
    this.t += raw;
    this.frameAcc += raw; this.frameN++;
    // 自适应分辨率
    if (this.frameN > 90) {
      const avg = this.frameAcc / this.frameN;
      if (avg > .026 && this.quality > .62) { this.quality = Math.max(.62, this.quality - .1); this.resize(); }
      else if (avg < .0135 && this.quality < 1) { this.quality = Math.min(1, this.quality + .06); this.resize(); }
      this.frameAcc = 0; this.frameN = 0;
    }
    if (this.state === 'title') {
      this.updateWorld(raw * .35, raw * .35);
      return;
    }
    // 顿帧：模拟冻结，VFX 慢放继续
    let simDt = raw * this.combat.timeScale;
    let fxDt = raw;
    if (this.combat.hitstop > 0) {
      this.combat.hitstop -= raw;
      simDt = 0; fxDt = raw * .28;
      this.hitstopLog.push(raw);
    }
    if (this.state === 'playing' || this.state === 'dead' || this.state === 'won') this.updateWorld(simDt, fxDt);
    this.updateHud();
  }

  updateHud() {
    const p = this.player;
    this.ui.hp(p.hp, p.maxHp);
    if (this.boss && !this.boss.dead) this.ui.boss(true, this.boss.hp / this.boss.maxHp);
    const b = this.boss;
    if (b && !b.dead) {
      if (b.phase2 && !this._p2) { this._p2 = true; this.audio.bellToll(.8); this.combat.addTrauma(1); this.ui.hint('钟 守 · 共 鸣', 2200); }
      if (b.phase3 && !this._p3) { this._p3 = true; this.audio.bellToll(1.2); this.combat.addTrauma(1); this.ui.hint('钟 守 · 狂 暴', 2200); }
      if (b.state === 'bellWindup' && this._bs !== 'w') { this._bs = 'w'; this.audio.bellToll(.3); }
      else if (b.state === 'bellBlast' && this._bs !== 'b') { this._bs = 'b'; this.audio.bellToll(1); this.combat.addTrauma(.7); }
      if (b.state !== 'bellWindup' && b.state !== 'bellBlast') this._bs = '';
    }
    this._comboEl = this._comboEl || document.getElementById('combo');
    const cb = this._comboEl;
    if (cb) {
      const cn = this.combat.combo.n;
      if (cn !== this._cn) {
        this._cn = cn;
        if (cn >= 2) { cb.textContent = 'COMBO ×' + cn; cb.style.opacity = '1'; cb.style.transform = 'translateX(-50%) scale(1.4)'; }
        else cb.style.opacity = '0';
      } else if (cn >= 2) {
        const mm = cb.style.transform.match(/scale\(([\d.]+)\)/);
        const cur = mm ? parseFloat(mm[1]) : 1;
        const nx = cur + (1 - cur) * .16;
        cb.style.transform = 'translateX(-50%) scale(' + nx.toFixed(3) + ')';
      }
    }
    const g = this.grade.uniforms;
    g.uEvent.value = this.combat.eventFx;
    g.uFlash.value = this.combat.flash;
    g.uLowHp.value = p.hp / p.maxHp < .32 ? (1 - p.hp / p.maxHp) * 1.4 : 0;
    g.uTime.value = this.t;
    g.uWarm.value = .55;
    this.rig.trauma = Math.min(1, this.rig.trauma + (this.camera.userData.trauma || 0) * 0);
  }

  updateWorld(dt, fxDt) {
    const p = this.player;
    // 输入
    if (this.state === 'playing' && !p.dead) {
      if (this.input.wasPressed('attack')) p.attack();
      if (this.input.wasPressed('dodge')) { if (p.dodge()) { this.audio.dodge(); this.combat.slowmo(.92, .08); } }
      if (this.input.wasPressed('parry')) { if (p.parry()) this.audio.blade(); }
    }
    p.update(dt, this.state === 'playing' ? this.input : null, this.level, this.combat, this.camera);
    // 脚步声
    if (p.fxPendingStep) { p.fxPendingStep = null; if (p.onStep) p.onStep(); }
    for (const e of this.combat.enemies) e.update(dt, p, this.level, this.combat, this.combat.enemies);
    // 清理死亡
    for (let i = this.combat.enemies.length - 1; i >= 0; i--) {
      const e = this.combat.enemies[i];
      if (e.dead && e.deathT > 1.15) { this.scene.remove(e.root); this.combat.enemies.splice(i, 1); }
    }
    this.combat.update(dt, fxDt);
    // 镜头
    const focus = new THREE.Vector3(p.pos.x, 0, p.pos.z);
    if (this.boss && !this.boss.dead) focus.lerp(this.boss.pos, .18);
    this.rig.target.lerp(focus, 1 - Math.exp(-6 * dt));
    this.rig.update(dt, p.moveDir.lengthSq() > .01 ? p.moveDir : null);
    // 世界
    this.level.update(fxDt, this.firePool, this.camera);
    // 波次
    if (this.state === 'playing') this.waveTick(dt);
    if (p.dead && this.state === 'playing') {
      this.state = 'dying';
      setTimeout(() => this.finish(false), 1500);
      this.audio.setMusicIntensity(0);
    }
    this.input.endFrame && (dt > 0) && this.input.endFrame();
  }

  waveTick(dt) {
    this.waveT += dt;
    const alive = this.combat.enemies.filter(e => !e.dead && e.kind !== 'boss').length;
    if (this.state === 'playing' && alive === 0 && this.wave < WAVES.length - 1 && this.waveT > 1.6) {
      if (!this.nextWavePending) {
        this.nextWavePending = true;
        this.ui.fade(true);
        setTimeout(() => {
          this.nextWavePending = false;
          this.ui.fade(false);
          this.startWave(this.wave + 1);
        }, 620);
      }
    }
  }

  render() {
    this.renderer.info.reset();
    this.composer.render();
    const info = this.renderer.info.render;
    window.__qa.lastFrame = { calls: info.calls, tris: info.triangles, quality: this.quality };
    if (this.dbg) this.dbg.textContent = 'state=' + this.state + ' wave=' + this.wave + ' enemies=' + (this.combat ? this.combat.enemies.filter(e => !e.dead).length : 0) +
      ' hp=' + (this.player ? Math.round(this.player.hp) : '-') + ' calls=' + info.calls + ' tris=' + info.triangles + ' q=' + this.quality + ' hs=' + (window.__qa.hitstopFrames || 0);
  }

  /* ---------------- QA ---------------- */
  qaBoot() {
    window.__log = [];
    this.qaInput = { move: new THREE.Vector2(), pressed: {} };
    if (QS.get('scene')) {
      const d = document.createElement('div');
      d.id = 'dbg';
      d.style.cssText = 'position:fixed;left:6px;top:6px;z-index:99;font:10px/1.35 monospace;color:#bfe3ff;background:rgba(4,8,12,.55);padding:3px 6px;border-radius:3px;white-space:pre;pointer-events:none';
      document.body.appendChild(d);
      this.dbg = d;
      const sm = QS.get('scene');
      setTimeout(() => { (sm === 'all' ? this.qaAll() : sm === 'bench' ? this.qaBench() : this.qaScene(sm)).catch(e => { d.textContent = 'ERR ' + e.message; postLog('QAERR ' + (e && (e.stack || e.message) || e)); }); }, 80);
      return;
    }
    this.playerInputBackup = this.input;
    // 让 player 用固定输入
    this.input.moveVectorOverride = null;
    const self = this;
    window.__qaAPI = {
      step: (sec, o = {}) => self.qaStep(sec, o),
      capture: (name) => self.capture(name),
      go: () => { self.start(); },
      state: () => ({ state: self.state, wave: self.wave, enemies: self.combat.enemies.length, hp: self.player.hp }),
    };
    (async () => {
      await new Promise(r => setTimeout(r, 60));
      const plan = QS.get('plan') || 'full';
      try { await self.qaPlan(plan); }
      catch (err) { self.qaLog('PLAN_ERROR ' + (err && err.stack || err)); }
    })();
  }
  qaLog(s) {
    if (!window.__log) window.__log = [];
    window.__log.push(s);
    if (!this._qaFlush) {
      this._qaFlush = true;
      setTimeout(() => {
        this._qaFlush = false;
        const body = window.__log.join('\n');
        fetch('/log', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body });
        window.__log = [];
      }, 120);
    }
  }
  // 用固定帧推进模拟，不受 rAF 节流影响
  qaStep(sec, o = {}) {
    const n = Math.max(1, Math.round(sec * 60));
    const fake = o.input || { move: new THREE.Vector2(), pressed: {} };
    const self = this;
    fake.wasPressed = a => { const v = !!fake.pressed[a]; fake.pressed[a] = false; return v; };
    fake.isDown = a => !!fake.down?.[a];
    Object.defineProperty(fake, 'moveVector', { get() { return fake.move.clone(); }, configurable: true });
    for (let i = 0; i < n; i++) {
      if (o.script) o.script(i, n, fake);
      this.tickFixed(1 / 60, fake);
    }
    return this;
  }
  tickFixed(dt, fake) {
    if (this.state === 'loading') return;
    this.t += dt;
    if (this.state === 'title') { this.updateWorld(dt * .35, dt * .35); return; }
    let simDt = dt * this.combat.timeScale, fxDt = dt;
    if (this.combat.hitstop > 0) { this.combat.hitstop -= dt; simDt = 0; fxDt = dt * .28; window.__qa.hitstopFrames = window.__qa.hitstopFrames || this.combat.hitstopFrames; }
    const realInput = this.input;
    this.input = fake;
    this.updateWorld(simDt, fxDt);
    this.input = realInput;
    this.updateHud();
  }
  capture(name) {
    const W = 960, H = 540;
    const old = { w: this.size.w, h: this.size.h, a: this.camera.aspect };
    this.renderer.setSize(W, H, false);
    this.composer.setSize(W, H);
    applyFov(this.camera, W / H);
    this.grade.uniforms.uRes.value.set(W, H);
    this.render();
    let url = '';
    try { url = this.canvas.toDataURL('image/png'); }
    catch (err) { this.qaLog('CAPFAIL dataurl ' + err.message); }
    this.renderer.setSize(old.w, old.h, false);
    this.composer.setSize(old.w, old.h);
    applyFov(this.camera, old.a);
    this.grade.uniforms.uRes.value.set(old.w, old.h);
    this.qaLog('CAPTRY ' + name + ' len=' + url.length);
    const post = (tries) => fetch('/shot?name=' + encodeURIComponent(name), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: url })
      .then(r => this.qaLog('SHOT ' + name + ' ' + r.status + ' try' + tries))
      .catch(e => tries < 4 ? new Promise(res => setTimeout(res, 1500)).then(() => post(tries + 1)) : this.qaLog('CAPFAIL post ' + e.message));
    return post(1);
  }

  /* 单场景快照模式：?qa=1&scene=title|combat|impact|boss|lowhp|result */
  async qaScene(mode, opts) {
    const P = this.player;
    const toward = (fake, target) => {
      const dx = target.pos.x - P.pos.x, dz = target.pos.z - P.pos.z;
      const d = Math.hypot(dx, dz);
      fake.move.set(dx / (d || 1), dz / (d || 1));
      return d;
    };
    const HIDE = (QS.get('hide') || '').split(',');
    if (HIDE.includes('cape') && this.player.cape) { this.player.cape.mesh.visible = false; }
    if (HIDE.includes('shaft')) for (const s of this.level.shafts) s.mesh.visible = false;
    if (HIDE.includes('gobo')) { if (this.level.goboPatch) this.level.goboPatch.visible = false; this.level.goboSpot.intensity = 0; }
    if (HIDE.includes('shadow')) {
      this.renderer.shadowMap.enabled = false;
      this.scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const mm of ms) mm.needsUpdate = true; } });
    }
    if (mode !== 'title') {
      this.start(); this.qaStep(1.1);
      if (mode === 'combat' || mode === 'impact') {
        const e = this.combat.enemies[0];
        let guard = 0;
        while (e && !e.dead && guard++ < 60) {
          this.qaStep(.1, { input: { move: new THREE.Vector2(), pressed: {}, down: {} }, script: (i, n, fake) => {
            const d = toward(fake, e);
            if (d > 1.7) { fake.move.set(fake.move.x, fake.move.y); } else { fake.move.set(0, 0); fake.pressed.attack = true; }
          } });
        }
        if (mode === 'impact') {
          const live = this.combat.enemies.find(x => !x.dead);
          if (live) {
            P.pos.x = live.pos.x - Math.sin(P.facing) * 1.45;
            P.pos.z = live.pos.z - Math.cos(P.facing) * 1.45;
            this.qaStep(.75, { input: { move: new THREE.Vector2(), pressed: { attack: true }, down: {} } });
          }
        }
        this.qaStep(.22);
      }
      if (mode === 'boss') {
        for (const e2 of this.combat.enemies) { e2.dead = true; e2.root.visible = false; if (e2.shadow) e2.shadow.mesh.visible = false; }
        this.combat.enemies.length = 0;
        this.startWave(WAVES.length - 1); this.qaStep(1.7);
      }
      if (mode === 'boss2') {
        for (const e2 of this.combat.enemies) { e2.dead = true; e2.root.visible = false; if (e2.shadow) e2.shadow.mesh.visible = false; }
        this.combat.enemies.length = 0;
        this.startWave(WAVES.length - 1); this.qaStep(1.2);
        const b2 = this.boss;
        if (b2) {
          b2.hp = Math.round(b2.maxHp * .45); b2.phase2 = true; b2.applyPhase2();
          b2.state = 'bellWindup'; b2.t = 0; b2.attackCd = 9;
          this.qaStep(.5);
          if (!QS.get('nocap')) await this.capture('s_boss2_tele');
          this.qaStep(.55);
        }
      }
      if (mode === 'boss3') {
        for (const e2 of this.combat.enemies) { e2.dead = true; e2.root.visible = false; if (e2.shadow) e2.shadow.mesh.visible = false; }
        this.combat.enemies.length = 0;
        this.startWave(WAVES.length - 1); this.qaStep(1.2);
        const b3 = this.boss;
        if (b3) {
          b3.hp = Math.round(b3.maxHp * .18); b3.phase2 = true; b3.phase3 = true; b3.applyPhase2(); b3.applyPhase3();
          b3.state = 'bellWindup'; b3.t = 0; b3.attackCd = 9; b3.bellChain = true;
          this.qaStep(.95);
          if (!QS.get('nocap')) await this.capture('s_boss3_gold');
          this.qaStep(.4);
        }
      }
      if (mode === 'ember') {
        this.startWave(2); this.qaStep(1.0);
        const e5 = this.combat.enemies.find(x => !x.dead);
        if (e5) { e5.hp = 0; e5.die(null); this.onKill(e5); this.qaLog('EMBER night5 heal=' + this.combat.emberHeal + ' wave=' + this.wave); }
        this.qaStep(.9);
      }
      if (mode === 'picker') {
        this.startWave(3); this.qaStep(1.4);
        const pk = this.combat.enemies.filter(x => x.kind === 'bonepicker' && !x.dead);
        this.qaLog('PICKER n=' + pk.length + ' feint=32% combo=halfhp65%');
      }
      if (mode === 'spitter') {
        for (const e2 of this.combat.enemies) { e2.dead = true; e2.root.visible = false; if (e2.shadow) e2.shadow.mesh.visible = false; }
        this.combat.enemies.length = 0;
        this.startWave(1); this.qaStep(1.3);
        const sp = this.combat.enemies.find(x => x.kind === 'spitter' && !x.dead);
        if (sp) {
          sp.state = 'windup'; sp.t = 0; sp.attackCd = 0; sp.feint = false;
          sp.pos.x = this.player.pos.x + 4.2; sp.pos.z = this.player.pos.z - 2.5;
          this.qaStep(1.05);
          if (!QS.get('nocap')) await this.capture('s_spitter_bolt');
          this.qaStep(.4);
          this.qaLog('SPITTER bolts=' + (this.combat.bolts ? this.combat.bolts.length : 0) + ' n=' + this.combat.enemies.filter(x => x.kind === 'spitter' && !x.dead).length);
        }
      }
      if (mode === 'lowhp') { P.hp = 18; this.ui.hp(P.hp, P.maxHp); this.qaStep(.45); }
      if (mode === 'result') {
        P.hp = 0; P.dead = true; P.state = 'dead'; P.t = 0;
        this.qaStep(1.2); this.finish(false); this.qaStep(.9);
      }
    } else { this.qaStep(.6); }
    if (!QS.get('nocap')) await this.capture('s_' + mode);
    if (opts && opts.noFreeze) { this.qaProbe(); return; }
    // 冻结画面并持续重绘：便于外部截图随时取帧
    this.frozen = true;
    if (this._holdT) clearInterval(this._holdT);
    this._holdT = setInterval(() => { try { this.render(); } catch (e) { } }, 300);
    this.qaProbe();
  }

  async qaAll() {
    const modes = ['title', 'combat', 'impact', 'boss', 'boss2', 'boss3', 'ember', 'picker', 'spitter', 'lowhp', 'result'];
    for (const m of modes) {
      try { await this.qaScene(m, { noFreeze: true }); }
      catch (e) { this.qaLog('ALLERR ' + m + ' ' + (e && e.message)); }
    }
    this.qaLog('ALLDONE');
  }
  async qaBench() {
    try {
      this.start();
      this.startWave(WAVES.length - 1);
      const samples = [];
      const mk = () => { const f = { move: new THREE.Vector2(), pressed: {}, down: {}, wasPressed: a => { const v = !!f.pressed[a]; f.pressed[a] = false; return v; }, isDown: a => !!f.down?.[a] }; Object.defineProperty(f, 'moveVector', { get() { return f.move.clone(); }, configurable: true }); return f; };
      for (let iter = 0; iter < 150; iter++) {
        const e = this.combat.enemies.find(x => !x.dead);
        const fake = mk();
        if (e) { const dx = e.pos.x - this.player.pos.x, dz = e.pos.z - this.player.pos.z, d = Math.hypot(dx, dz); if (d > 1.7) fake.move.set(dx / (d || 1), dz / (d || 1)); else fake.pressed.attack = true; }
        this.tickFixed(1 / 60, fake);
        this.render();
        if (iter > 20 && window.__qa.lastFrame) samples.push({ ...window.__qa.lastFrame });
        if (iter % 25 === 0) await new Promise(r => setTimeout(r, 0));
      }
      const calls = samples.map(s => s.calls), tris = samples.map(s => s.tris);
      const stat = (a) => a.length ? ({ min: Math.min(...a), max: Math.max(...a), avg: Math.round(a.reduce((x, y) => x + y, 0) / a.length) }) : { min: 0, max: 0, avg: 0 };
      const al = window.__qa.audioLayers || {};
      this.qaLog('METRICS bench frames=' + samples.length +
        ' calls=' + JSON.stringify(stat(calls)) + ' tris=' + JSON.stringify(stat(tris)) +
        ' quality=' + this.quality +
        ' hitstopFrames=' + (window.__qa.hitstopFrames || 0) +
        ' particleBurstMs=' + (window.__qa.particleBurstMs || 0) +
        ' enemiesAlive=' + this.combat.enemies.filter(x => !x.dead).length +
        ' audioLeadMs=' + (al.leadMs != null ? al.leadMs : (this.audio ? this.audio.leadMs : 0)) +
        ' sampleRate=' + (this.audio && this.audio.ctx ? this.audio.ctx.sampleRate : 0) +
        ' synth=' + (al.synth || 'WebAudio'));
      this.qaLog('BENCHDONE');
    } catch (e) { this.qaLog('BENCHERR ' + (e && (e.stack || e.message) || e)); }
  }
  qaProbe() {
    const rc = new THREE.Raycaster();
    const pts = [[0, -.35], [0, -.6], [0, -.85], [-.45, -.6], [.45, -.6], [-.8, -.4], [.8, -.4]];
    const out = [];
    for (const [nx, ny] of pts) {
      rc.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
      const hits = rc.intersectObjects(this.scene.children, true).filter(h => h.distance < 34 && h.object.visible);
      if (!hits.length) { out.push(nx + ',' + ny + ':none'); continue; }
      const h = hits[0];
      const g = h.object.geometry, mt = h.object.material;
      g.computeBoundingBox();
      const bb = g.boundingBox, sz = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z].map(v => v.toFixed(1));
      out.push(nx + ',' + ny + ':d' + h.distance.toFixed(1) + ' ' + g.type + ' sz' + sz.join('/') + ' ' + (mt.type || '?') + ' c' + (mt.color ? mt.color.getHexString() : '-') + ' at(' + h.point.x.toFixed(1) + ',' + h.point.y.toFixed(1) + ',' + h.point.z.toFixed(1) + ')');
    }
    this.qaLog('PROBE ' + out.join(' | '));
    const es = (this.combat.enemies || []).map(e => {
      const cm = e.cloak && e.cloak.material;
      return e.kind + '@' + e.pos.x.toFixed(1) + ',' + e.pos.z.toFixed(1) +
        ' vis=' + e.root.visible + ' sc=' + e.g.scale.x.toFixed(2) + ' ch=' + e.g.children.length +
        ' cloak=' + (e.cloak ? e.cloak.visible : 'none') +
        ' c=' + (cm ? cm.color.getHexString() : '-') + ' em=' + (cm ? cm.emissive.getHexString() + 'x' + cm.emissiveIntensity : '-');
    });
    this.qaLog('ENEMIES n=' + es.length + ' ' + es.join(' | '));
  }

  async qaPlan(plan) {
    const P = this.player;
    this.qaLog('BOOT ok plan=' + plan);
    // 1) 标题
    this.qaStep(.6);
    await this.capture('01_title');
    // 2) 开场
    this.start();
    this.qaStep(1.2);
    await this.capture('02_wave1');
    // 3) 接近敌人并挥砍
    const toward = (fake, target) => {
      const dx = target.pos.x - P.pos.x, dz = target.pos.z - P.pos.z;
      const d = Math.hypot(dx, dz);
      fake.move.set(dx / (d || 1), dz / (d || 1));
      return d;
    };
    let e = this.combat.enemies[0];
    let guard = 0;
    while (e && guard++ < 60) {
      this.qaStep(.1, {
        input: { move: new THREE.Vector2(), pressed: {}, down: {} },
        script: (i, n, fake) => {
          const d = toward(fake, e);
          if (d > 1.7) { fake.move.set(fake.move.x, fake.move.y); } else { fake.move.set(0, 0); fake.pressed.attack = true; }
        },
      });
      if (e.dead) break;
    }
    this.qaStep(.4);
    await this.capture('03_combat');
    // 4) 命中瞬间（构造一次近距离命中并抓顿帧）
    this.qaStep(.2);
    const live = this.combat.enemies.find(x => !x.dead);
    if (live) {
      P.pos.x = live.pos.x - Math.sin(P.facing) * 1.4;
      P.pos.z = live.pos.z - Math.cos(P.facing) * 1.4;
      this.qaStep(1.2, { input: { move: new THREE.Vector2(), pressed: { attack: true }, down: {} } });
      await this.capture('04_impact');
    }
    // 5) 击破特效
    const anyE = this.combat.enemies.find(x => !x.dead);
    if (anyE) {
      anyE.takeHit(999, new THREE.Vector3(1, 0, 0), this.combat, 4);
      this.qaStep(.18);
      await this.capture('05_death_fx');
    }
    // 6) Boss
    for (const e2 of this.combat.enemies) { e2.dead = true; e2.root.visible = false; }
    this.combat.enemies.length = 0;
    this.startWave(WAVES.length - 1);
    this.qaStep(1.8);
    await this.capture('06_boss');
    // 7) 低血 / HUD
    P.hp = 18; this.ui.hp(P.hp, P.maxHp);
    this.qaStep(.5);
    await this.capture('07_lowhp');
    // 8) 结算
    P.hp = 0; P.dead = true; P.state = 'dead'; P.t = 0;
    this.qaStep(1.2);
    this.finish(false);
    this.qaStep(.9);
    await this.capture('08_result');
    // 9) 指标
    this.qaLog('METRICS ' + JSON.stringify({
      hitstopFrames: window.__qa.hitstopFrames,
      particleBurstMs: window.__qa.particleBurstMs,
      audioLayers: window.__qa.audioLayers,
      details: window.__qa.details,
      stats: this.combat.stats,
      frame: window.__qa.lastFrame,
      programs: this.renderer.info.programs?.length,
      textures: this.renderer.info.memory.textures,
      quality: this.quality,
    }));
    this.qaLog('DONE');
  }
}

const game = new Game();
window.__game = game;
game.boot().catch(err => {
  document.getElementById('load').innerHTML = '<div style="color:#ff6a2a;font-size:12px;padding:24px;max-width:80vw;word-break:break-all">启动失败<br>' + (err && err.message || err) + '</div>';
  fetch('/log', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'BOOT_FAIL ' + (err && err.stack || err) }).catch(() => { });
});
