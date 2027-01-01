import * as THREE from 'three';
import { clamp, lerp, damp, rnd, rndIn, TAU, E } from './core.js';
import { Tex, ParticlePool, Rings, Decals } from './fx.js';

/* 伤害数字（世界空间 sprite 池） */
class DamageNumbers {
  constructor(scene, cam) {
    this.scene = scene; this.cam = cam; this.pool = []; this.i = 0;
    for (let k = 0; k < 14; k++) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 128;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.NormalBlending }));
      sp.scale.set(1.5, .75, 1); sp.visible = false; sp.renderOrder = 20; scene.add(sp);
      this.pool.push({ sp, c, tex, t: 0, life: .8, vy: 0, crit: false, dmg: 0, x: 0, z: 0 });
    }
  }
  spawn(x, y, z, dmg, crit) {
    const p = this.pool[this.i]; this.i = (this.i + 1) % this.pool.length;
    p.t = 0; p.life = .8; p.vy = crit ? 2.4 : 1.9; p.dmg = dmg; p.crit = crit;
    p.x = x; p.z = z; p.y0 = y;
    p.sp.visible = true;
    this.draw(p);
  }
  draw(p) {
    const g = p.c.getContext('2d'); const w = 256, h = 128;
    g.clearRect(0, 0, w, h);
    g.font = `bold ${p.crit ? 92 : 68}px "Noto Serif CJK SC", serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 12; g.strokeStyle = 'rgba(0,0,0,.85)';
    g.strokeText(p.dmg, w / 2, h / 2);
    g.fillStyle = p.crit ? '#ffd9a0' : '#ffb877';
    g.fillText(p.dmg, w / 2, h / 2);
    p.tex.needsUpdate = true;
  }
  update(dt) {
    for (const p of this.pool) {
      if (!p.sp.visible) continue;
      p.t += dt;
      const k = clamp(p.t / p.life, 0, 1);
      p.sp.position.set(p.x + Math.sin(k * 5) * .06, p.y0 + E.outCubic(k) * 1.5, p.z);
      const s = p.crit ? 1.9 : 1.35;
      p.sp.scale.set(s * lerp(.7, 1.15, E.outBack(Math.min(1, p.t / .16))), s * .55, 1);
      p.sp.material.opacity = 1 - E.inQuad(k);
      if (k >= 1) p.sp.visible = false;
    }
  }
}

/* 余烬拾取物 */
class Embers {
  constructor(scene) {
    this.scene = scene; this.list = [];
    const geo = new THREE.IcosahedronGeometry(.062, 0);
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffb066 });
    this.glowMat = new THREE.SpriteMaterial({ map: Tex.glow, color: 0xff8a3a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  }
  spawn(x, z) {
    const m = new THREE.Mesh(this.geo || (this.geo = new THREE.IcosahedronGeometry(.09, 0)), this.mat);
    m.position.set(x, .5, z);
    const gl = new THREE.Sprite(this.glowMat); gl.scale.setScalar(.34); gl.position.copy(m.position);
    this.glowMat.opacity = .55; this.glowMat.depthWrite = false;
    this.scene.add(m); this.scene.add(gl);
    this.list.push({ m, gl, t: 0, vx: rnd(-1, 1), vz: rnd(-1, 1), vy: rnd(2, 3.4), done: false });
  }
  update(dt, player, onPick) {
    for (const e of this.list) {
      if (e.done) continue;
      e.t += dt;
      if (e.t < .7) {
        e.vy -= 10 * dt; e.m.position.x += e.vx * dt; e.m.position.z += e.vz * dt;
        e.m.position.y = Math.max(.25, e.m.position.y + e.vy * dt);
        if (e.m.position.y <= .26) { e.vy *= -.42; e.vx *= .8; e.vz *= .8; }
      } else {
        // 归位吸附（缓出）
        const dx = player.pos.x - e.m.position.x, dz = player.pos.z - e.m.position.z;
        const d = Math.hypot(dx, dz);
        const sp = 4 + (1 - clamp(d / 8, 0, 1)) * 9;
        e.m.position.x += dx / (d || 1) * sp * dt;
        e.m.position.z += dz / (d || 1) * sp * dt;
        e.m.position.y = damp(e.m.position.y, .7, 6, dt);
        if (d < .6) { e.done = true; this.scene.remove(e.m); this.scene.remove(e.gl); onPick && onPick(); }
      }
      e.m.rotation.y += dt * 3; e.m.rotation.x += dt * 1.7;
      e.gl.position.copy(e.m.position);
      e.gl.material.opacity = .8 + Math.sin(e.t * 9) * .2;
      e.gl.scale.setScalar(1.0 + Math.sin(e.t * 7) * .12);
    }
    this.list = this.list.filter(e => !e.done);
  }
  clear() { for (const e of this.list) { this.scene.remove(e.m); this.scene.remove(e.gl); } this.list.length = 0; }
}

/* ================================================================== */
export class Combat {
  constructor(scene, camera, audio, opts = {}) {
    this.scene = scene; this.camera = camera; this.audio = audio;
    this.enemies = [];
    this.pools = {
      spark: new ParticlePool(scene, 1200, true),
      dust: new ParticlePool(scene, 500, false),
    };
    this.rings = new Rings(scene);
    this.decals = new Decals(scene, 64);
    this.embers = new Embers(scene);
    this.dmg = new DamageNumbers(scene, camera);
    this.hitstop = 0; this.hitstopFrames = 0;
    this.timeScale = 1;
    this.events = [];       // {t, fn}
    this.onHpChange = opts.onHpChange || (() => { });
    this.onKill = opts.onKill || (() => { });
    this.onPlayerHit = opts.onPlayerHit || (() => { });
    this.onParry = opts.onParry || (() => { });
    this.stats = { hits: 0, kills: 0, parries: 0, damageDealt: 0 };
    this.combo = { n: 0, t: 0 };
    this.eventFx = 0;
    this.flash = 0;
    this.qaBurstMs = 0;
    window.__qa = window.__qa || {};
    window.__qa.details = ['脚印留痕(12s淡出)', '脚步/落地扬尘', '干湿水洼与镜面', '锈蚀金属磨损', '窗格光斑缓慢位移', '飘尘'];
  }

  /* ---------------- 顿帧 ---------------- */
  addHitstop(frames) {
    const f = clamp(Math.round(frames), 2, 6);
    this.hitstop = Math.max(this.hitstop, f / 60);
    this.hitstopFrames = f;
    window.__qa.hitstopFrames = f;
  }

  nearestEnemy(pos, range) {
    let best = null, bd = range;
    for (const e of this.enemies) {
      if (e.dead || !e.root.visible) continue;
      const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) - e.radius;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /* ---------------- 玩家命中判定 ---------------- */
  resolvePlayerHit(player, atk) {
    if (player.hitboxDone) return;
    player.hitboxDone = true;
    const fx = this;
    let any = false;
    for (const e of this.enemies) {
      if (e.dead || !e.root.visible) continue;
      const dx = e.pos.x - player.pos.x, dz = e.pos.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > atk.reach + e.radius) continue;
      const ang = Math.atan2(dx, dz);
      let diff = ((ang - player.facing + Math.PI) % TAU + TAU) % TAU - Math.PI;
      if (Math.abs(diff) > atk.arc * .5) continue;
      // 命中
      any = true;
      const crit = Math.random() < .16;
      const dmg = Math.round(atk.dmg * (crit ? 1.75 : 1));
      const dir = new THREE.Vector3(dx / (dist || 1), 0, dz / (dist || 1));
      const at = new THREE.Vector3(e.pos.x - dir.x * e.radius * .6, 1.15 * (e.cfg.height / 1.85), e.pos.z - dir.z * e.radius * .6);
      e.takeHit(dmg, dir, this, atk.stop);
      this.combo.n++; this.combo.t = 2.4;
      this.dmg.spawn(at.x, at.y + .35, at.z, dmg, crit);
      this.sparks(at, dir, crit ? 1.7 : 1, atk.dmg > 20);
      this.rings.spawn(at.x, at.z, 1.1, .3, 0xff8a4a);
      this.stats.hits++; this.stats.damageDealt += dmg;
      this.eventFx = Math.max(this.eventFx, crit ? .8 : .45);
      this.flash = Math.max(this.flash, crit ? .085 : .04);
      // 顿帧：轻击 3 帧，重击 6 帧（冲击类＝冻结，不混用缩放）
      this.addHitstop(crit ? Math.min(6, atk.stop + 1) : atk.stop);
      this.camera.userData.shake = (this.camera.userData.shake || 0) + (crit ? .5 : .28);
      this.audio.hit(crit ? 1.3 : 1, atk.dmg > 20 ? 'heavy' : 'light');
      if (e.dead) this.onKill(e);
    }
    if (any) {
      this.addTrauma(atk.dmg > 20 ? .62 : .3);
      player.squash.kick(1.2);
    }
  }

  addTrauma(v) { this.camera.userData.trauma = (this.camera.userData.trauma || 0) + v; }

  /* ---------------- 敌人打玩家 ---------------- */
  spawnBolt(from, target, dmg) {
    if (!this.bolts) this.bolts = [];
    if (!this.boltMeshes) {
      this.boltMeshes = [];
      const geo = new THREE.IcosahedronGeometry(.15, 0);
      for (let i = 0; i < 10; i++) {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffa050, transparent: true, opacity: .95, blending: THREE.AdditiveBlending, depthWrite: false }));
        m.visible = false; this.scene.add(m); this.boltMeshes.push(m);
      }
    }
    const dx = target.x - from.x, dz = target.z - from.z; const d = Math.hypot(dx, dz) || 1;
    const b = { x: from.x, y: 1.2, z: from.z, vx: dx / d * 9, vz: dz / d * 9, dmg, life: 1.8, mesh: null };
    const mi = this.boltMeshes.find(m => !m.visible);
    if (mi) { mi.visible = true; mi.position.set(b.x, b.y, b.z); b.mesh = mi; }
    this.bolts.push(b);
    if (this.audio) this.audio.telegraph('spitter');
  }
  updateBolts(dt, fxDt) {
    if (!this.bolts) return;
    const p = this.player;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.x += b.vx * dt; b.z += b.vz * dt; b.life -= dt;
      if (b.mesh) { b.mesh.position.set(b.x, b.y + Math.sin(b.life * 16) * .06, b.z); b.mesh.rotation.y += fxDt * 9; b.mesh.material.opacity = Math.min(.95, Math.max(.15, b.life * 1.6)); }
      let dead = b.life <= 0;
      if (!dead && p && p.hp > 0 && !p.dead) {
        const pd = Math.hypot(p.pos.x - b.x, p.pos.z - b.z);
        if (pd < .62) { this.hitPlayer({ pos: { x: b.x, z: b.z } }, b.dmg); dead = true; }
      }
      if (dead) { if (b.mesh) { b.mesh.visible = false; b.mesh = null; } this.bolts.splice(i, 1); }
    }
  }
  hitPlayer(enemy, dmg) {
    const p = this.player;
    const dx = p.pos.x - enemy.pos.x, dz = p.pos.z - enemy.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const dir = new THREE.Vector3(dx / d, 0, dz / d);
    const res = p.takeHit(dmg, dir, this);
    if (res === 'parry') {
      this.stats.parries++;
      this.addHitstop(6);
      this.eventFx = .9; this.flash = .12;
      const at = new THREE.Vector3(enemy.pos.x, 1.2, enemy.pos.z);
      this.sparks(at, dir.negate(), 2.2, true);
      this.rings.spawn(enemy.pos.x, enemy.pos.z, 3.2, .38, 0xffd08a);
      this.addTrauma(.8);
      this.audio.parry();
      this.onParry(enemy);
      enemy.staggerT = Math.max(enemy.staggerT, .9);
      enemy.state = 'stagger'; enemy.t = 0; enemy.attackCd = Math.max(enemy.attackCd, 1.2);
      this.slowmo(.16, .45);
    } else if (res === 'hit') {
      this.addHitstop(4);
      this.eventFx = .8; this.flash = .14;
      this.sparks(new THREE.Vector3(p.pos.x, 1.1, p.pos.z), dir, 1.3, false);
      this.addTrauma(.72);
      this.audio.playerHurt();
      this.onPlayerHit(dmg, p.hp, p.maxHp);
      this.onHpChange(p.hp, p.maxHp);
    }
    return res;
  }

  slowmo(scale, dur) {
    this.timeScale = scale;
    this.events.push({ t: dur, fn: () => { this.timeScale = 1; } });
  }

  telegraph(e) { this.audio.telegraph(e.kind); }
  enemySwing(e) { this.audio.swing(e.kind); }

  sparks(at, dir, strength = 1, big = false) {
    const n = Math.round((big ? 26 : 16) * strength);
    const c1 = new THREE.Color(1.0, .62, .22), c2 = new THREE.Color(1.0, .92, .72);
    this.pools.spark.emit({
      x: at.x, y: at.y, z: at.z, count: n, color: c1, colorJitter: .25,
      speed: 5.2 * strength, speed0: 1.4, up: 3.2, life: .3, gravity: -9, drag: 3.4,
      size: .085, sizeEnd: .012, r: .12, ry: .18,
    });
    this.pools.spark.emit({
      x: at.x, y: at.y, z: at.z, count: Math.round(n * .4), color: c2, colorJitter: .1,
      speed: 2.2, up: 1.4, life: .26, gravity: -3, drag: 4.2, size: .045, sizeEnd: .01,
    });
    // 尘土圈（成簇，200-400ms）
    this.pools.dust.emit({
      x: at.x, y: .1, z: at.z, count: big ? 10 : 6, color: new THREE.Color(.5, .55, .6), colorJitter: .15,
      speed: 1.6, up: .35, life: .38, gravity: .25, drag: 3.2, size: .26, sizeEnd: .62, r: .2, alpha: .14, flat: 1,
    });
    this.qaBurstMs = 380;
    window.__qa.particleBurstMs = 380;
  }

  deathBurst(e) {
    const s = e.cfg.height / 1.85;
    const c = new THREE.Color(.95, .45, .15);
    this.pools.spark.emit({ x: e.pos.x, y: 1.0 * s, z: e.pos.z, count: 34, color: c, colorJitter: .35, speed: 5.6 * s, speed0: 1.1, up: 3.4, life: .42, gravity: -.7, drag: 1.2, size: .045 * s, sizeEnd: .008, r: .34 * s, ry: .55 * s });
    this.pools.spark.emit({ x: e.pos.x, y: .15, z: e.pos.z, count: 22, color: new THREE.Color(1, .72, .4), colorJitter: .2, speed: 2.0, up: .4, life: .3, gravity: .2, drag: 2.4, size: .05, sizeEnd: .01, flat: 1, r: .5 });
    this.pools.dust.emit({ x: e.pos.x, y: .1, z: e.pos.z, count: 12, color: new THREE.Color(.42, .45, .5), colorJitter: .18, speed: 1.9, up: .3, life: .4, gravity: .1, drag: 2.8, size: .3, sizeEnd: .78, r: .35, alpha: .15, flat: 1 });
    this.rings.spawn(e.pos.x, e.pos.z, 1.7 * s, .34, 0xff7a3a);
    this.audio.death(e.kind);
  }

  footstep(x, z, rot, dust = true) {
    this.decals.spawn(x, z, rot, rnd(.9, 1.1));
    if (dust) this.pools.dust.emit({
      x, y: .06, z, count: 3, color: new THREE.Color(.55, .58, .62), colorJitter: .12,
      speed: .9, up: .22, life: .34, gravity: .18, drag: 3.6, size: .22, sizeEnd: .7, r: .12, alpha: .16, flat: 1,
    });
  }

  update(dt, fxDt) {
    if (this.combo.n > 0) { this.combo.t -= fxDt; if (this.combo.t <= 0) this.combo.n = 0; }
    this.eventFx = Math.max(0, this.eventFx - fxDt * 3.6);
    this.flash = Math.max(0, this.flash - fxDt * 7.5);
    this.qaBurstMs = Math.max(0, this.qaBurstMs - fxDt * 1000);
    for (let i = this.events.length - 1; i >= 0; i--) {
      const ev = this.events[i]; ev.t -= fxDt; if (ev.t <= 0) { ev.fn(); this.events.splice(i, 1); }
    }
    this.pools.spark.update(fxDt);
    this.pools.dust.update(fxDt);
    this.rings.update(fxDt);
    this.decals.update(fxDt);
    this.dmg.update(fxDt);
    this.updateBolts(dt, fxDt);
    this.embers.update(dt, this.player, () => {
      if (this.emberHeal && this.player.hp > 0 && !this.player.dead) this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.emberHeal);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 9);
      this.onHpChange(this.player.hp, this.player.maxHp);
      this.audio.pickup();
      this.flash = Math.max(this.flash, .03);
    });
  }
}
