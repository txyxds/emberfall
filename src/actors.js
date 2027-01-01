import * as THREE from 'three';
import { clamp, lerp, damp, rnd, rndIn, TAU, E, Spring } from './core.js';
import { Tex, BladeTrail, GroundShadow } from './fx.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const M4 = new THREE.Matrix4();

/* ================================================================== */
/* 披风：Verlet 布料（真实垂坠 + 奔跑拖曳）                              */
/* ================================================================== */
class Cape {
  constructor(mat, w = .52, h = 1.15, nx = 6, ny = 9) {
    this.nx = nx; this.ny = ny; this.w = w; this.h = h;
    this.pts = []; this.prev = []; this.anchors = [];
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const px = (x / (nx - 1) - .5) * w, py = -(y / (ny - 1)) * h;
      this.pts.push(V(px, py, 0)); this.prev.push(V(px, py, 0));
    }
    const g = new THREE.BufferGeometry();
    this.posAttr = new Float32Array(nx * ny * 3);
    const idx = [];
    for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
      const a = y * nx + x, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(this.posAttr, 3).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(nx * ny * 2);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { uv[(y * nx + x) * 2] = x / (nx - 1); uv[(y * nx + x) * 2 + 1] = 1 - y / (ny - 1); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.computeVertexNormals();
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.geo = g;
    this.time = 0;
    this.rest = this.pts.map(p => p.clone());
  }
  update(dt, rootMatrix, shoulderL, shoulderR, wind = 1) {
    this.time += dt;
    const sub = 2, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < this.pts.length; i++) {
        const p = this.pts[i], pr = this.prev[i];
        const vx = (p.x - pr.x), vy = (p.y - pr.y), vz = (p.z - pr.z);
        pr.copy(p);
        p.x += vx * .96 + Math.sin(this.time * 2.4 + p.y * 3) * .0016 * wind;
        p.y += vy * .96 - 9.8 * h * h * .55;
        p.z += vz * .96 + (Math.sin(this.time * 1.7 + p.x * 4) * .0022) * wind;
      }
      // 约束
      for (let it = 0; it < 3; it++) {
        for (let y = 0; y < this.ny; y++) for (let x = 0; x < this.nx; x++) {
          const i = y * this.nx + x;
          if (y > 0) this.constrain(i, (y - 1) * this.nx + x, this.h / (this.ny - 1));
          if (x > 0) this.constrain(i, i - 1, this.w / (this.nx - 1));
          if (x > 0 && y > 0) this.constrain(i, (y - 1) * this.nx + x - 1, Math.hypot(this.w / (this.nx - 1), this.h / (this.ny - 1)));
        }
        // 顶部两行锚到肩（局部空间）
        for (let x = 0; x < this.nx; x++) {
          const t = x / (this.nx - 1);
          const ax = lerp(shoulderL.x, shoulderR.x, t), ay = lerp(shoulderL.y, shoulderR.y, t), az = lerp(shoulderL.z, shoulderR.z, t);
          const i = x;
          this.pts[i].set(ax + (this.rest[i].x) * .35, ay + .02, az - .03);
          this.prev[i].copy(this.pts[i]);
        }
        const i2 = this.nx;
        for (let x = 0; x < this.nx; x++) {
          const i = this.nx + x; if (this.pts[i].y > this.pts[x].y - .12) this.pts[i].y = this.pts[x].y - .12;
        }
      }
      // 地面
      for (let i = 0; i < this.pts.length; i++) if (this.pts[i].y < .06) this.pts[i].y = .06;
    }
    for (let i = 0; i < this.pts.length; i++) {
      this.posAttr[i * 3] = this.pts[i].x; this.posAttr[i * 3 + 1] = this.pts[i].y; this.posAttr[i * 3 + 2] = this.pts[i].z;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
  constrain(i, j, d) {
    const a = this.pts[i], b = this.pts[j];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz) || 1e-4;
    const diff = (len - d) / len * .5;
    if (j >= this.nx * 0) { }
    a.x += dx * diff; a.y += dy * diff; a.z += dz * diff;
    b.x -= dx * diff; b.y -= dy * diff; b.z -= dz * diff;
  }
}

/* ================================================================== */
/* 玩家：守夜人                                                       */
/* ================================================================== */
export const PL = {
  hp: 100, speed: 4.7, accel: 26, friction: 14,
  atk: [
    { windup: .105, active: .075, recover: .175, dmg: 13, stop: 3, reach: 2.0, arc: 1.5, lunge: .8, kb: 2.6 },
    { windup: .09, active: .075, recover: .19, dmg: 15, stop: 4, reach: 2.1, arc: 1.7, lunge: .9, kb: 3.0 },
    { windup: .145, active: .09, recover: .27, dmg: 26, stop: 6, reach: 2.5, arc: 2.3, lunge: 1.4, kb: 5.4 },
  ],
  dodgeDur: .40, dodgeIframe: [.04, .30], dodgeSpeed: 8.6, parryDur: .24, parryWin: [.04, .15], parryCd: .55,
};

/* 菲涅尔边缘光：让暗色角色在暗场里有清晰轮廓（东方式勾边） */
function addRim(mat, color, strength = .55, power = 2.2) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRimColor = { value: new THREE.Color(color) };
    sh.uniforms.uRimK = { value: strength };
    sh.uniforms.uRimP = { value: power };
    sh.fragmentShader = 'uniform vec3 uRimColor; uniform float uRimK; uniform float uRimP;\n' + sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
       float rimF = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
       gl_FragColor.rgb += uRimColor * pow(rimF, uRimP) * uRimK;`
    );
  };
  mat.customProgramCacheKey = () => 'rim' + color + strength;
  return mat;
}

export class Player {
  constructor(scene, A, M) {
    this.scene = scene; this.M = M;
    this.root = new THREE.Group(); scene.add(this.root);
    this.body = new THREE.Group(); this.root.add(this.body);
    this.hp = PL.hp; this.maxHp = PL.hp;
    this.pos = this.root.position; this.pos.set(0, 0, 6);
    this.vel = new THREE.Vector2(); this.facing = Math.PI; this.moveDir = new THREE.Vector2();
    this.state = 'idle'; this.t = 0; this.combo = 0; this.comboT = 0;
    this.hitboxDone = false; this.hitList = [];
    this.invuln = 0; this.parryActive = false; this.parryCd = 0; this.parrySuccess = 0;
    this.iframes = 0;
    this.squash = new Spring(1, 240, 18); this.squash.target = 1;
    this.recoil = 0; this.stagger = 0; this.dead = false;
    this.walkPhase = 0; this.bob = 0; this.speedNow = 0;
    this.footT = 0;
    this.trail = new BladeTrail(scene, 12, .08);
    this.shadow = new GroundShadow(scene, .52);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: Tex.glow, color: 0xffa25a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .8 }));
    this.glow.scale.setScalar(2.4); this.glow.position.y = 1.1; this.root.add(this.glow);
    this.build(A, M);
  }

  build(A, M) {
    const g = this.body;
    const capeMat = addRim(M.clothDark.clone(), 0x9fd0ff, .30, 2.4); capeMat.color = new THREE.Color(0x5e5245);
    const armorMat = addRim(M.rustDark.clone(), 0xcfe4ff, .55, 1.9); armorMat.color = new THREE.Color(0x8f9099); armorMat.map = null; armorMat.metalness = .55; armorMat.roughness = .5;
    const plateMat = addRim(M.rust.clone(), 0xffcf9e, .5, 2.0); plateMat.color = new THREE.Color(0xa8876a); plateMat.map = null; plateMat.metalness = .5; plateMat.roughness = .48;
    const steelMat = addRim(M.steel.clone(), 0xffe2c0, .45, 2.0);
    const clothMat = addRim(M.cloth.clone(), 0xa8ccf0, .28, 2.6);
    this.mats = { armorMat, plateMat, steelMat };
    const hips = new THREE.Group(); hips.position.y = .93; g.add(hips); this.hips = hips;
    // 躯干：胸甲（收腰的锥形），前胸脊线
    const torsoGeo = new THREE.CylinderGeometry(.20, .155, .52, 10, 1);
    const torso = new THREE.Mesh(torsoGeo, armorMat);
    torso.position.y = .26; torso.scale.z = .72; torso.castShadow = true; hips.add(torso); this.torso = torso;
    const chest = new THREE.Mesh(new THREE.SphereGeometry(.2, 12, 10, 0, TAU, 0, Math.PI * .55), plateMat);
    chest.position.set(0, .44, .02); chest.scale.set(1.0, .8, .8); chest.castShadow = true; hips.add(chest);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(.055, .34, .1), steelMat);
    ridge.position.set(0, .34, .155); ridge.castShadow = true; hips.add(ridge);
    // 腰带
    const belt = new THREE.Mesh(new THREE.TorusGeometry(.185, .028, 6, 14), M.woodDark);
    belt.rotation.x = Math.PI / 2; belt.position.y = .035; belt.scale.z = .78; hips.add(belt);
    // 裙甲（前后两块布）
    for (const s of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.PlaneGeometry(.34, .5, 3, 3), s > 0 ? clothMat : capeMat);
      skirt.position.set(0, -.14, s * .12); skirt.rotation.x = s * .1; skirt.castShadow = true;
      skirt.geometry.translate(0, -.2, 0); hips.add(skirt); if (s > 0) this.skirtF = skirt;
    }
    // 头
    const head = new THREE.Group(); head.position.y = .62; hips.add(head); this.head = head;
    const helm = new THREE.Mesh(new THREE.SphereGeometry(.145, 14, 12), armorMat);
    helm.scale.set(.92, 1.05, 1); helm.castShadow = true; head.add(helm);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(.035, .075, .26), plateMat);
    crest.position.set(0, .14, -.01); crest.rotation.x = -.18; crest.castShadow = true; head.add(crest);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(.19, .028, .03), M.ember);
    visor.position.set(0, -.005, .135); head.add(visor); this.visor = visor;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(.07, .08, .12, 8), M.clothDark);
    neck.position.y = -.13; head.add(neck);
    // 肩甲
    for (const s of [-1, 1]) {
      const pauldron = new THREE.Mesh(new THREE.SphereGeometry(.135, 12, 10, 0, TAU, 0, Math.PI * .62), M.rust);
      pauldron.position.set(s * .235, .45, 0); pauldron.scale.set(1.05, .82, 1.0); pauldron.rotation.z = s * -.22;
      pauldron.material = plateMat; pauldron.castShadow = true; hips.add(pauldron);
    }
    // 手臂（右侧持刀，左侧提灯）
    const mkArm = (side) => {
      const sh = new THREE.Group(); sh.position.set(side * .225, .42, 0); hips.add(sh);
      const up = new THREE.Mesh(new THREE.CylinderGeometry(.055, .048, .28, 8), armorMat); up.position.y = -.14; up.castShadow = true; sh.add(up);
      const el = new THREE.Group(); el.position.y = -.28; sh.add(el);
      const fo = new THREE.Mesh(new THREE.CylinderGeometry(.048, .042, .26, 8), armorMat); fo.position.y = -.13; fo.castShadow = true; el.add(fo);
      const hand = new THREE.Group(); hand.position.y = -.27; el.add(hand);
      const gaunt = new THREE.Mesh(new THREE.BoxGeometry(.1, .12, .11), plateMat); gaunt.castShadow = true; hand.add(gaunt);
      return { sh, el, hand };
    };
    this.armR = mkArm(1); this.armL = mkArm(-1);
    // 剑
    const sword = new THREE.Group(); this.armR.hand.add(sword); this.sword = sword;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, .2, 8), M.woodDark); grip.position.y = .02; sword.add(grip);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(.24, .028, .05), steelMat); guard.position.y = .12; sword.add(guard);
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-.036, 0); bladeShape.lineTo(-.03, .82); bladeShape.lineTo(0, .92); bladeShape.lineTo(.03, .82); bladeShape.lineTo(.036, 0); bladeShape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: .012, bevelEnabled: true, bevelSize: .006, bevelThickness: .005, bevelSegments: 1 });
    bladeGeo.rotateX(-Math.PI / 2); bladeGeo.translate(0, 0, -.006);
    const blade = new THREE.Mesh(bladeGeo, steelMat); blade.position.y = .13; blade.castShadow = true; sword.add(blade);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(.012, .86, .016), M.ember);
    edge.position.set(0, .57, .008); sword.add(edge); this.edge = edge;
    this.bladeTipLocal = V(0, 1.05, 0); this.bladeBaseLocal = V(0, .25, 0);
    // 提灯（左手）
    const lantern = new THREE.Group(); this.armL.hand.add(lantern); lantern.position.y = -.1; this.lantern = lantern;
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(.075, .075, .17, 8, 1, true), M.rust);
    cage.material = M.rust; cage.castShadow = true; lantern.add(cage);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(.055, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffc88a }));
    lantern.add(globe); this.globe = globe;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(.085, .07, 8), M.rust); cap.position.y = .12; lantern.add(cap);
    const lglow = new THREE.Sprite(new THREE.SpriteMaterial({ map: Tex.glow, color: 0xffb066, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .9 }));
    lglow.scale.setScalar(.9); lantern.add(lglow);
    // 腿
    const mkLeg = (side) => {
      const hp = new THREE.Group(); hp.position.set(side * .1, -.02, 0); hips.add(hp);
      const th = new THREE.Mesh(new THREE.CylinderGeometry(.075, .06, .42, 8), M.clothDark); th.position.y = -.21; th.castShadow = true; hp.add(th);
      const kn = new THREE.Group(); kn.position.y = -.42; hp.add(kn);
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(.06, .05, .4, 8), M.rustDark); sh.position.y = -.2; sh.castShadow = true; kn.add(sh);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(.12, .1, .22), M.rustDark); boot.position.set(0, -.4, .03); boot.castShadow = true; kn.add(boot);
      return { hp, kn };
    };
    this.legL = mkLeg(-1); this.legR = mkLeg(1);
    // 披风
    this.cape = new Cape(capeMat, .56, 1.2, 6, 9);
    this.root.add(this.cape.mesh);
    this.shoulderL = V(-.22, 1.36, -.04); this.shoulderR = V(.22, 1.36, -.04);
  }

  get speed() { return this.speedNow; }
  setState(s) { this.state = s; this.t = 0; this.hitboxDone = false; }

  canAct() { return !this.dead && this.stagger <= 0 && (this.state === 'idle' || this.state === 'walk' || this.state === 'atk'); }

  takeHit(dmg, dir, fx) {
    if (this.dead) return false;
    if (this.parryActive && this.state === 'parry') {
      this.parrySuccess = 1; this.parryCd = 0;
      this.setState('parryReact'); this.iframes = .25;
      return 'parry';
    }
    if (this.iframes > 0) return false;
    this.hp = Math.max(0, this.hp - dmg);
    this.iframes = .62; this.stagger = .3;
    this.squash.kick(-1.6);
    this.vel.addScaledVector(new THREE.Vector2(-dir.x, -dir.z), 3.2);
    if (this.hp <= 0) { this.dead = true; this.setState('dead'); }
    else this.setState('hurt');
    return 'hit';
  }

  attack() {
    if (!this.canAct()) return false;
    const c = this.comboT > 0 ? this.combo : 0;
    this.combo = Math.min(2, c); this.comboT = .55;
    this.setState('atk'); this.atkIndex = this.combo; this.atkDef = PL.atk[this.combo];
    this.hitList.length = 0;
    return true;
  }
  dodge() {
    if (this.dead || this.state === 'dodge' || this.state === 'hurt' || this.stagger > 0) return false;
    if (this.state === 'atk' && this.t < this.atkDef.windup * .6) return false;
    this.setState('dodge');
    const d = this.moveDir.lengthSq() > .01 ? this.moveDir.clone() : new THREE.Vector2(Math.sin(this.facing), Math.cos(this.facing));
    this.dodgeDir = d.normalize();
    return true;
  }
  parry() {
    if (this.dead || this.parryCd > 0 || this.stagger > 0) return false;
    if (this.state === 'dodge') return false;
    this.setState('parry'); this.parryActive = false;
    return true;
  }

  update(dt, input, level, fx, camera) {
    this.t += dt;
    this.comboT = Math.max(0, this.comboT - dt);
    this.parryCd = Math.max(0, this.parryCd - dt);
    this.iframes = Math.max(0, this.iframes - dt);
    this.stagger = Math.max(0, this.stagger - dt);
    if (this.comboT === 0) this.combo = 0;

    const mv = input ? input.moveVector : new THREE.Vector2();
    this.moveDir.copy(mv);
    const moving = mv.lengthSq() > .01;

    // ---------- 状态机 ----------
    const A = this.atkDef;
    let lockMove = false;
    switch (this.state) {
      case 'idle': case 'walk':
        if (moving) this.state = 'walk'; else this.state = 'idle';
        break;
      case 'atk': {
        const total = A.windup + A.active + A.recover;
        lockMove = this.t < A.windup + A.active;
        // 位移前冲
        if (this.t > A.windup * .55 && this.t < A.windup + A.active) {
          const k = 1 - (this.t - A.windup * .55) / (A.active + A.windup * .45);
          this.pos.x += Math.sin(this.facing) * A.lunge * k * dt * 9;
          this.pos.z += Math.cos(this.facing) * A.lunge * k * dt * 9;
        }
        // 命中判定
        if (!this.hitboxDone && this.t >= A.windup && this.t <= A.windup + A.active) {
          fx.resolvePlayerHit(this, A);
        }
        if (this.t >= total) { this.setState('idle'); this.combo = (this.combo + 1) % 3; this.comboT = .5; }
        break;
      }
      case 'dodge': {
        const k = this.t / PL.dodgeDur;
        this.iframes = (this.t > PL.dodgeIframe[0] && this.t < PL.dodgeIframe[1]) ? .05 : this.iframes;
        const sp = PL.dodgeSpeed * (1 - E.inQuad(clamp(k, 0, 1))) * (k < .55 ? 1 : .35);
        this.pos.x += this.dodgeDir.x * sp * dt; this.pos.z += this.dodgeDir.y * sp * dt;
        if (this.t >= PL.dodgeDur) this.setState('idle');
        break;
      }
      case 'parry': {
        this.parryActive = this.t > PL.parryWin[0] && this.t < PL.parryWin[1];
        lockMove = true;
        if (this.t >= PL.parryDur) { this.setState('idle'); this.parryCd = PL.parryCd; this.parryActive = false; }
        break;
      }
      case 'parryReact': {
        lockMove = true;
        if (this.t > .34) this.setState('idle');
        break;
      }
      case 'hurt': lockMove = true; if (this.t > .34) this.setState('idle'); break;
      case 'dead': lockMove = true; break;
    }

    // ---------- 移动 ----------
    if (!lockMove) {
      const target = moving ? mv.clone().multiplyScalar(PL.speed) : new THREE.Vector2();
      const acc = moving ? PL.accel : PL.friction * 2;
      this.vel.x = damp(this.vel.x, target.x, acc * .55, dt);
      this.vel.y = damp(this.vel.y, target.y, acc * .55, dt);
      if (this.stagger > 0) this.vel.multiplyScalar(Math.exp(-8 * dt));
      this.pos.x += this.vel.x * dt; this.pos.z += this.vel.y * dt;
      if (moving && this.state !== 'atk') this.facing = damp2Angle(this.facing, Math.atan2(mv.x, mv.y), 16, dt);
      this.speedNow = this.vel.length();
    } else {
      this.speedNow = 0;
      this.vel.multiplyScalar(Math.exp(-10 * dt));
    }
    // 边界与障碍
    if (level) {
      const b = level.bounds; const r = Math.hypot(this.pos.x, this.pos.z);
      if (r > b) { this.pos.x *= b / r; this.pos.z *= b / r; }
      for (const o of level.obstacles) {
        const dx = this.pos.x - o.x, dz = this.pos.z - o.z, d = Math.hypot(dx, dz), min = o.r + .35;
        if (d < min && d > .0001) { this.pos.x = o.x + dx / d * min; this.pos.z = o.z + dz / d * min; }
      }
    }
    // 朝向：攻击时锁面向最近敌人
    if (this.state === 'atk') {
      const near = fx && fx.nearestEnemy ? fx.nearestEnemy(this.pos, 4.2) : null;
      if (near) this.facing = damp2Angle(this.facing, Math.atan2(near.pos.x - this.pos.x, near.pos.z - this.pos.z), 20, dt);
    }
    this.root.position.y = 0;
    this.root.rotation.y = this.facing;

    // ---------- 程序动画 ----------
    this.animate(dt, moving, camera);
    this.shadow.place(this.pos.x, 0, this.pos.z, 1, .55);
    // 提灯跟随
    if (level && level.lanternLight) {
      this.lantern.getWorldPosition(level.lanternLight.position);
      level.lanternLight.position.y += .05;
    }
    // 刀光
    this.updateTrail(dt);
  }

  updateTrail(dt) {
    const inAtk = this.state === 'atk';
    const A = this.atkDef;
    if (inAtk && this.t > A.windup * .75 && this.t < A.windup + A.active + .06) {
      this.sword.updateMatrixWorld(true);
      const b = this.bladeBaseLocal.clone().applyMatrix4(this.sword.matrixWorld);
      const tp = this.bladeTipLocal.clone().applyMatrix4(this.sword.matrixWorld);
      this.trail.push(b, tp, dt);
    }
    this.trail.fade(dt);
    const strength = inAtk ? clamp(1.1 - (this.t - A.windup) / (A.active + A.recover), 0, 1) : 0;
    this.trail.update(strength * (inAtk ? 1 : .35));
  }

  animate(dt, moving, camera) {
    const st = this.state, t = this.t;
    const hips = this.hips, head = this.head, armR = this.armR, armL = this.armL;
    let lean = 0, bodyY = 0, twist = 0;
    // 呼吸
    const breath = Math.sin(performance.now() * .0016) * .012;
    // 走路循环
    if (moving && st !== 'atk') {
      this.walkPhase += dt * (6.2 + this.speedNow * .55);
      const s = Math.sin(this.walkPhase), c = Math.cos(this.walkPhase);
      this.legL.hp.rotation.x = s * .62; this.legR.hp.rotation.x = -s * .62;
      this.legL.kn.rotation.x = Math.max(0, -c) * .7; this.legR.kn.rotation.x = Math.max(0, c) * .7;
      armL.sh.rotation.x = -s * .35; armR.sh.rotation.x = s * .38;
      bodyY = Math.abs(s) * .035; lean = .1 + Math.min(.16, this.speedNow * .02);
      twist = s * .05;
      // 扬尘脚印
      if (this.footT <= 0 && Math.random() < .9) { this.footT = .26; this.fxPendingStep = { side: s > 0 ? 1 : -1 }; }
    } else {
      this.legL.hp.rotation.x = damp(this.legL.hp.rotation.x, 0, 12, dt);
      this.legR.hp.rotation.x = damp(this.legR.hp.rotation.x, 0, 12, dt);
      this.legL.kn.rotation.x = damp(this.legL.kn.rotation.x, .06, 12, dt);
      this.legR.kn.rotation.x = damp(this.legR.kn.rotation.x, .06, 12, dt);
      armL.sh.rotation.x = damp(armL.sh.rotation.x, -.08, 8, dt);
      armR.sh.rotation.x = damp(armR.sh.rotation.x, .1, 8, dt);
      armR.el.rotation.x = damp(armR.el.rotation.x, -.35, 8, dt);
    }
    this.footT = Math.max(0, this.footT - dt);

    // 攻击姿态
    if (st === 'atk') {
      const A = this.atkDef, k = t;
      const wEnd = A.windup, aEnd = A.windup + A.active, tot = aEnd + A.recover;
      let swing;
      if (k < wEnd) swing = E.outQuad(k / wEnd) * -1.35;                       // 抬手蓄力
      else if (k < aEnd) swing = lerp(-1.35, 2.35, E.outQuint((k - wEnd) / A.active)); // 劈砍
      else swing = lerp(2.35, -.35, E.outCubic((k - aEnd) / A.recover));       // 收招
      const idx = this.atkIndex;
      // 三段不同挥砍面：斜劈 / 反手 / 大回环
      armR.sh.rotation.z = idx === 1 ? -swing * .35 : swing * .4;
      armR.sh.rotation.x = -1.15 + swing * (idx === 2 ? 1.0 : 1.35);
      armR.el.rotation.x = -.2 - Math.max(0, -swing) * .5;
      armR.sh.rotation.y = idx === 1 ? swing * .9 : -swing * .35;
      twist = swing * .38 * (idx === 1 ? -1 : 1);
      lean = Math.min(.42, Math.abs(swing) * .22);
      bodyY = -Math.abs(swing) * .06;
      hips.rotation.x = -lean * .3;
      // 左臂平衡
      armL.sh.rotation.x = -1.2 + swing * .3; armL.sh.rotation.z = .45;
      // 命中后坐（反馈类：缩放回弹）
      const sq = this.squash.update(dt);
      this.body.scale.set(1 + (sq - 1) * .35, 1 - (sq - 1) * .25, 1 + (sq - 1) * .35);
    } else if (st === 'dodge') {
      const k = clamp(t / PL.dodgeDur, 0, 1);
      const roll = E.inOutCubic(k) * TAU;
      this.body.rotation.x = -roll;
      this.body.position.y = .62 - Math.abs(Math.sin(roll)) * .18;
      hips.rotation.x = Math.sin(roll) * .3;
      this.legL.hp.rotation.x = -1.1; this.legR.hp.rotation.x = -1.1;
      this.legL.kn.rotation.x = 1.6; this.legR.kn.rotation.x = 1.6;
      armL.sh.rotation.x = -1.4; armR.sh.rotation.x = -1.3;
      this.body.scale.setScalar(1 - Math.sin(k * Math.PI) * .12);
      if (t >= PL.dodgeDur) { this.body.rotation.x = 0; }
    } else if (st === 'parry') {
      const k = t / PL.parryDur;
      const up = E.outCubic(Math.min(1, t / .07));
      armR.sh.rotation.x = lerp(0, -1.9, up); armR.sh.rotation.z = lerp(0, -1.1, up); armR.el.rotation.x = -1.5 * up;
      armL.sh.rotation.x = -.9 * up;
      hips.rotation.y = -.25 * up;
      this.body.position.y = -E.outCubic(k) * 0;
      this.edge.material.emissiveIntensity = 4 + Math.sin(t * 60) * 2;
    } else if (st === 'parryReact') {
      const k = clamp(t / .34, 0, 1);
      armR.sh.rotation.x = -1.9 + E.outBack(k) * .4; armR.sh.rotation.z = -1.1;
      this.body.rotation.y = -.3 * (1 - k); // 反弹
    } else if (st === 'hurt') {
      const k = clamp(t / .34, 0, 1);
      this.body.rotation.x = .35 * Math.sin(k * Math.PI);
      this.body.position.y = .05 * Math.sin(k * Math.PI);
      armR.sh.rotation.x = 1.1 * Math.sin(k * Math.PI);
      const sq = this.squash.update(dt);
      this.body.scale.set(1 + (sq - 1) * .2, 1 - (sq - 1) * .3, 1 + (sq - 1) * .2);
    } else if (st === 'dead') {
      const k = clamp(t / .9, 0, 1);
      this.body.rotation.x = E.outCubic(k) * 1.45;
      this.body.position.y = -E.outCubic(k) * .55;
    } else {
      // idle / walk 基础姿态
      const sq = this.squash.update(dt);
      this.body.scale.set(1 + (sq - 1) * .3, 1 - (sq - 1) * .3, 1 + (sq - 1) * .3);
      this.body.rotation.x = damp(this.body.rotation.x, 0, 10, dt);
      hips.rotation.y = damp(hips.rotation.y, twist, 12, dt);
      hips.rotation.x = damp(hips.rotation.x, lean * .22, 10, dt);
      this.edge.material.emissiveIntensity = damp(this.edge.material.emissiveIntensity, 3.2 + Math.sin(performance.now() * .003) * .5, 6, dt);
    }
    if (st !== 'dodge') { this.body.position.y = damp(this.body.position.y, bodyY + breath + (st === 'idle' ? .01 : 0), 14, dt); }
    if (st !== 'atk' && st !== 'dodge') hips.rotation.y = damp(hips.rotation.y, twist, 10, dt);
    this.body.position.y = Math.max(0, this.body.position.y);

    // 披风（本地空间，root 已有旋转；肩点用局部坐标）
    this.cape.update(dt, this.root.matrixWorld, this.shoulderL, this.shoulderR, .6 + this.speedNow * .35);
    this.glow.material.opacity = .55 + Math.sin(performance.now() * .004) * .08;
    this.visor.material.emissiveIntensity = 3.6 + Math.sin(performance.now() * .0021) * .6;
  }
}

function damp2Angle(a, b, lambda, dt) {
  let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * (1 - Math.exp(-lambda * dt));
}
export { damp2Angle };

/* ================================================================== */
/* 敌人：墨魇 / 重魇 / 灰行者 / 拾骨者 / 钟守                                            */
/* ================================================================== */
export const ENEMY_KINDS = {
  wraith: { hp: 34, speed: 2.9, dmg: 12, reach: 1.75, windup: .52, active: .13, recover: .48, stagger: .34, radius: .55, height: 1.85, score: 1, color: 0xff5a22 },
  brute: { hp: 78, speed: 2.0, dmg: 21, reach: 2.15, windup: .78, active: .16, recover: .66, stagger: .5, radius: .78, height: 2.3, score: 2, color: 0xff7a2a },
  boss: { hp: 300, speed: 2.25, dmg: 26, reach: 2.9, windup: .72, active: .2, recover: .72, stagger: .42, radius: 1.25, height: 3.4, score: 10, color: 0xffa040 },
  ashen: { hp: 26, speed: 4.15, dmg: 9, reach: 1.62, windup: .34, active: .11, recover: .3, stagger: .22, radius: .48, height: 1.72, score: 2, color: 0xcfe2ff },
  bonepicker: { hp: 55, speed: 2.6, dmg: 16, reach: 1.95, windup: .58, active: .14, recover: .5, stagger: .3, radius: .5, height: 1.66, score: 3, color: 0xe8dcc0 },
  spitter: { hp: 30, speed: 1.9, dmg: 11, reach: 6.8, windup: .85, active: .16, recover: .75, stagger: .3, radius: .46, height: 1.7, score: 3, color: 0x9a5a30 },
};

export class Enemy {
  constructor(scene, kind, pos, A, M) {
    this.scene = scene; this.kind = kind; this.cfg = ENEMY_KINDS[kind];
    this.root = new THREE.Group(); scene.add(this.root);
    this.pos = this.root.position; this.pos.copy(pos);
    this.hp = this.cfg.hp; this.maxHp = this.cfg.hp;
    this.state = 'float'; this.t = 0; this.radius = this.cfg.radius;
    this.facing = Math.PI; this.hitFlash = 0; this.staggerT = 0;
    this.squash = new Spring(1, 190, 16); this.squash.target = 1;
    this.attackCd = rnd(.4, 1.4); this.bobT = rnd(10); this.spin = rnd(TAU);
    this.dead = false; this.deathT = 0; this.attackAngle = 0;
    this.shadow = new GroundShadow(scene, this.cfg.radius * .8);
    this.build(A, M);
  }

  build(A, M) {
    const cfg = this.cfg, s = cfg.height / 1.85;
    const g = this.root;
    this.g = new THREE.Group(); g.add(this.g);
    // 斗篷：车削造型（hood 到裙摆）
    const prof = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const y = lerp(1.9, .05, t) * s;
      const r = (Math.sin(t * Math.PI * .95) * .52 + .12) * (t > .8 ? 1.25 : 1) * s;
      prof.push(new THREE.Vector2(Math.max(.05, r), y));
    }
    const lathe = new THREE.LatheGeometry(prof, 18);
    // 顶点扰动的"墨"材质
    const cloakMat = M.clothDark.clone();
    cloakMat.side = THREE.DoubleSide;
    cloakMat.map = null;
    cloakMat.color = new THREE.Color(0x2f3c4a);
    cloakMat.roughness = .9; cloakMat.metalness = .05;
    cloakMat.emissive = new THREE.Color(0x22374c); cloakMat.emissiveIntensity = 2.4;
    cloakMat.envMapIntensity = .2; cloakMat.normalScale = new THREE.Vector2(.35, .35);
    if (this.kind === 'ashen') {
      cloakMat.color.set(0x6e675c); cloakMat.emissive.set(0x33291a); cloakMat.emissiveIntensity = 1.7;
      cloakMat.roughness = .95;
    }
    if (this.kind === 'bonepicker') {
      cloakMat.color.set(0xbfb49c); cloakMat.emissive.set(0x2a2620); cloakMat.emissiveIntensity = 1.15;
      cloakMat.roughness = .9;
    }
    if (this.kind === 'spitter') {
      cloakMat.color.set(0x33241c); cloakMat.emissive.set(0x5a1e06); cloakMat.emissiveIntensity = 1.6;
      cloakMat.roughness = .85;
    }
    this.baseEm = cloakMat.emissive.clone();
    this.baseCol = cloakMat.color.clone();
    const clawMat = addRim(M.dark.clone(), 0xffb070, .7, 2.0);
    cloakMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uni = { value: 0 };
      sh.uniforms.uHit = this.uniHit = { value: 0 };
      sh.vertexShader = 'uniform float uTime; uniform float uHit;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float w = sin(position.y*3.0 + uTime*2.1 + position.x*2.0)*0.035 + sin(position.y*6.0 - uTime*3.3)*0.02;
        transformed.x += w*(1.0-smoothstep(0.0,0.4,uv.y));
        transformed.z += w*1.4*(1.0-smoothstep(0.0,0.4,uv.y));
        transformed += normal * uHit * 0.05;
      `);
      sh.fragmentShader = 'uniform float uHit;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
        float rimF = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
        gl_FragColor.rgb += vec3(0.62, 0.84, 1.0) * pow(rimF, 1.45) * 2.30;
        gl_FragColor.rgb += vec3(1.0, 0.45, 0.15) * uHit * 0.9;
        #include <opaque_fragment>
      `);
    };
    const cloak = new THREE.Mesh(lathe, cloakMat);
    cloak.castShadow = true; this.g.add(cloak); this.cloak = cloak;
    // 下摆破碎布条（轮廓剪影）
    for (let i = 0; i < 7; i++) {
      const ang = i / 7 * TAU + .3;
      const len = (.55 + Math.sin(i * 2.7) * .3) * s;
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(.13 * s, len, 1, 2), cloakMat);
      strip.position.set(Math.cos(ang) * .39 * s, .16 * s - len * .32, Math.sin(ang) * .39 * s);
      strip.rotation.y = -ang + Math.PI / 2; strip.rotation.z = Math.sin(i) * .12;
      this.g.add(strip);
    }
    // 兜帽
    const hood = new THREE.Mesh(new THREE.SphereGeometry(.36 * s, 14, 12, 0, TAU, 0, Math.PI * .62), cloakMat);
    hood.position.y = 1.86 * s; hood.scale.set(1, 1.12, 1.06); hood.castShadow = true; this.g.add(hood);
    // 面（黑腔 + 双眼）
    const face = new THREE.Mesh(new THREE.CircleGeometry(.19 * s, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    face.position.set(0, 1.8 * s, .27 * s); this.g.add(face);
    this.eyes = [];
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(.072 * s, 8, 6), M.ember.clone());
      eye.material.emissiveIntensity = 12; eye.material.toneMapped = false;
      eye.position.set(sx * .075 * s, 1.82 * s, .30 * s); this.g.add(eye); this.eyes.push(eye);
      const ew = new THREE.Sprite(new THREE.SpriteMaterial({ map: Tex.glow, color: 0xff7a2c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .85 }));
      ew.scale.setScalar(.55 * s); ew.position.copy(eye.position); this.g.add(ew); (this.eyeGlows = this.eyeGlows || []).push(ew);
    }
    // 爪臂
    this.arms = [];
    for (const sx of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(sx * .42 * s, 1.35 * s, 0); this.g.add(sh);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(.055 * s, .02 * s, .95 * s, 6), cloakMat);
      arm.position.y = -.5 * s; arm.rotation.z = sx * .18; arm.castShadow = true; sh.add(arm);
      const claw = new THREE.Mesh(new THREE.ConeGeometry(.07 * s, .34 * s, 5), clawMat);
      claw.position.y = -1.0 * s; claw.rotation.x = Math.PI; sh.add(claw);
      this.arms.push(sh);
    }
    // 肩上破披（轮廓锚点）
    for (const sx of [-1, 1]) {
      const cape = new THREE.Mesh(new THREE.ConeGeometry(.30 * s, .62 * s, 6, 1, true), cloakMat);
      cape.position.set(sx * .20 * s, 1.44 * s, -.06 * s);
      cape.rotation.z = sx * .30; cape.rotation.x = -.12; this.g.add(cape);
    }
    // 重魇：多一层锤/护甲；Boss：钟 + 锁链
    if (this.kind === 'brute') {
      const shoulder = new THREE.Mesh(new THREE.TorusGeometry(.5 * s, .1 * s, 6, 14, Math.PI), M.rust);
      shoulder.position.y = 1.55 * s; shoulder.rotation.x = Math.PI / 2; this.g.add(shoulder);
    }
    if (this.kind === 'bonepicker') {
      const ribMat = M.rust.clone(); ribMat.color.set(0xd8cbb2); ribMat.roughness = .55; ribMat.metalness = .08;
      ribMat.emissive = new THREE.Color(0x241f16); ribMat.emissiveIntensity = .8;
      for (let i = 0; i < 3; i++) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(.36 - i * .055, .034, 5, 14, Math.PI * 1.25), ribMat);
        rib.position.y = (1.08 + i * .24) * s; rib.rotation.set(Math.PI / 2, 0, Math.PI * .12); rib.scale.set(1, 1, .72); rib.castShadow = true; this.g.add(rib);
      }
    }
    if (this.kind === 'spitter') {
      const throatMat = new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false });
      this.throat = new THREE.Mesh(new THREE.SphereGeometry(.15, 10, 8), throatMat);
      this.throat.position.set(0, 1.4 * s, .22 * s); this.g.add(this.throat);
      const snoutMat = M.dark.clone(); snoutMat.color.set(0x241a14); snoutMat.roughness = .7;
      const snout = new THREE.Mesh(new THREE.ConeGeometry(.13, .4, 8), snoutMat);
      snout.position.set(0, 1.36 * s, .34 * s); snout.rotation.x = Math.PI / 2; this.g.add(snout);
    }
    if (this.kind === 'boss') {
      const bell = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(.1, .1), new THREE.Vector2(.62, .22), new THREE.Vector2(.56, .68), new THREE.Vector2(.3, .92), new THREE.Vector2(.34, 1.0)
      ].map(v => new THREE.Vector2(v.x * s, v.y * s)), 16), M.rust);
      bell.material = M.rust.clone();
      bell.material.emissive = new THREE.Color(0x3a1a04); bell.material.emissiveIntensity = 1.2;
      bell.position.y = 1.05 * s; bell.castShadow = true; this.g.add(bell); this.bell = bell;
      // 钟体裂缝里透出的余烬（钟守的核心）
      const crackMat = new THREE.MeshBasicMaterial({ color: 0xff6a22, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false });
      const crack = new THREE.Mesh(new THREE.SphereGeometry(.34 * s, 12, 10), crackMat);
      crack.scale.set(1, 1.25, 1); crack.position.y = 1.05 * s; this.g.add(crack); this.crack = crack;
      const bglow = new THREE.Sprite(new THREE.SpriteMaterial({ map: Tex.glow, color: 0xff5a18, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .55 }));
      bglow.scale.setScalar(3.1 * s); bglow.position.y = 1.05 * s; this.g.add(bglow); this.bglow = bglow;
      const clapper = new THREE.Mesh(new THREE.SphereGeometry(.16 * s, 8, 6), M.ember);
      clapper.material = M.ember.clone(); clapper.material.emissiveIntensity = 7; clapper.material.toneMapped = false;
      clapper.position.y = .82 * s; clapper.position.x = 0; this.g.add(clapper); this.clapper = clapper;
      for (let i = 0; i < 6; i++) {
        const chain = new THREE.Mesh(new THREE.TorusGeometry(.05 * s, .015 * s, 4, 8), M.rustDark);
        chain.position.set(Math.cos(i) * .3 * s, 1.6 * s + i * .12 * s, Math.sin(i) * .3 * s);
        chain.rotation.x = rnd(TAU); this.g.add(chain);
      }
    }
    const tGeo = new THREE.RingGeometry(cfg.reach * .94, cfg.reach * .99, 44, 1);
    this.tele = new THREE.Mesh(tGeo, new THREE.MeshBasicMaterial({ color: cfg.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.tele.rotation.x = -Math.PI / 2; this.tele.position.y = .02; this.tele.visible = false; g.add(this.tele);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: Tex.glow, color: cfg.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .25 }));
    this.glow.scale.setScalar(1.25 * s); this.glow.position.y = 1.05 * s; this.glow.material.opacity = .18; this.g.add(this.glow);
    if (this.kind === 'boss') {
      this.waveRing = new THREE.Mesh(new THREE.RingGeometry(.86, 1, 72, 1), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      this.waveRing.rotation.x = -Math.PI / 2; this.waveRing.position.y = .04; this.waveRing.visible = false; g.add(this.waveRing);
    }
  }

  takeHit(dmg, dir, fx, stopFrames) {
    if (this.dead) return;
    if (this.state === 'bellWindup' || this.state === 'bellBlast') {
      if (this.waveRing) { this.waveRing.visible = false; this.waveRing.material.opacity = 0; }
      if (this.clapper) this.clapper.position.x = 0;
    }
    this.hp -= dmg;
    this.hitFlash = 1;
    this.squash.kick(-2.2);
    if (this.uniHit) this.uniHit.value = 1;
    // 击退
    const kb = this.kind === 'boss' ? .35 : 1;
    this.pos.x += dir.x * .38 * kb; this.pos.z += dir.z * .38 * kb;
    if (this.hp <= 0) { this.die(fx); return; }
    if (this.kind === 'boss' && !this.phase2 && this.hp <= this.maxHp * .5) { this.phase2 = true; this.applyPhase2(); }
    if (this.kind === 'boss' && !this.phase3 && this.hp > 0 && this.hp <= this.maxHp * .2) { this.phase3 = true; this.applyPhase3(); }
    this.staggerT = Math.max(this.staggerT, this.cfg.stagger * (this.kind === 'boss' ? .45 : 1));
    this.state = 'stagger'; this.t = 0;
  }
  applyPhase2() {
    if (this.bell) this.bell.material.emissiveIntensity = 2.6;
    if (this.crack) { this.crack.material.opacity = 1; this.crack.scale.set(1.3, 1.6, 1.3); }
    if (this.bglow) { this.bglow.material.opacity = .85; this.bglow.scale.setScalar(4.3); }
    if (this.clapper) this.clapper.material.emissiveIntensity = 10;
  }
  applyPhase3() {
    if (this.bglow) { this.bglow.material.color.set(0xffc44a); this.bglow.material.opacity = 1; this.bglow.scale.setScalar(5.2); }
    if (this.crack) this.crack.material.color.set(0xffd76a);
    if (this.waveRing) this.waveRing.material.color.set(0xffc44a);
    if (this.bell) this.bell.material.emissive.set(0x5a2c06);
  }
  die(fx) {
    this.dead = true; this.state = 'dying'; this.t = 0;
    if (this.waveRing) { this.waveRing.visible = false; this.waveRing.material.opacity = 0; }
    this.deathT = 0;
    this.attackCd = 999;
  }

  update(dt, player, level, fx, others) {
    this.t += dt; this.bobT += dt; this.spin += dt;
    this.staggerT = Math.max(0, this.staggerT - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
    if (this.uni) this.uni.value = this.bobT;
    if (this.uniHit) this.uniHit.value = Math.max(0, this.uniHit.value - dt * 4.5);

    if (this.state === 'dying') {
      this.deathT += dt;
      const k = clamp(this.deathT / 1.0, 0, 1);
      this.cloak.material.transparent = true;
      this.cloak.material.opacity = 1 - k;
      this.g.scale.setScalar(1 - k * .15);
      this.g.position.y = -k * .5;
      this.glow.material.opacity = (1 - k) * .3;
      for (const e of this.eyes) e.material.emissiveIntensity = 6 * (1 - k);
      this.shadow.place(this.pos.x, 0, this.pos.z, 1, .5 * (1 - k));
      this.shadow.mat.opacity = .5 * (1 - k);
      if (k >= 1) { this.root.visible = false; this.shadow.mesh.visible = false; }
      return;
    }

    const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const dirx = dx / (dist || 1), dirz = dz / (dist || 1);
    if (this.state !== 'windup' && this.state !== 'attack' && this.state !== 'stagger' && this.state !== 'bellWindup' && this.state !== 'bellBlast')
      this.facing = damp2Angle(this.facing, Math.atan2(dirx, dirz), 5.5, dt);

    // 悬浮基础
    const hover = Math.sin(this.bobT * 1.9) * .06 + .06;
    this.g.position.y = hover;

    switch (this.state) {
      case 'float': case 'chase': {
        this.attackCd -= dt;
        const speed = this.cfg.speed * (this.kind === 'boss' ? (this.phase3 ? 1.3 : this.phase2 ? 1.18 : 1) : 1);
        if (this.kind === 'spitter' && dist < 3.1) {
          // 风筝：玩家贴脸时后撤保持射程
          this.pos.x -= dirx * speed * .9 * dt; this.pos.z -= dirz * speed * .9 * dt;
        } else if (dist > this.cfg.reach * .82) {
          // 侧向绕行 + 逼近
          const strafe = Math.sin(this.bobT * .8 + this.spin) * .55;
          const vx = (dirx + -dirz * strafe) * speed, vz = (dirz + dirx * strafe) * speed;
          this.pos.x += vx * dt; this.pos.z += vz * dt;
          this.state = 'chase';
        } else if (this.attackCd <= 0) {
          if (this.kind === 'boss' && this.phase2 && ((this.bellN = (this.bellN || 0) + 1) % 2 === 0)) {
            this.state = 'bellWindup'; this.t = 0; this.bellChain = !!this.phase3;
          } else {
            this.state = 'windup'; this.t = 0; this.attackCd = rnd(1.0, 1.9);
            if (this.kind === 'bonepicker') this.feint = Math.random() < .32;
          }
          if (fx) fx.telegraph(this);
        }
        break;
      }
      case 'windup': {
        this.attackAngle = Math.atan2(dirx, dirz);
        if (this.kind === 'spitter' && this.throat) this.throat.material.opacity = .55 + .45 * Math.sin(this.t * 24);
        if (this.kind === 'bonepicker' && this.feint && this.t >= this.cfg.windup * .55) {
          this.feint = false; this.state = 'chase'; this.t = 0;
          this.pos.x -= dirx * .55; this.pos.z -= dirz * .55;
          this.attackCd = rnd(.45, .8);
          break;
        }
        if (this.t >= this.cfg.windup) { this.state = 'attack'; this.t = 0; if (fx) fx.enemySwing(this); }
        break;
      }
      case 'attack': {
        const k = clamp(this.t / this.cfg.active, 0, 1);
        const reach = this.cfg.reach;
        const px = this.pos.x + Math.sin(this.attackAngle) * reach * .5 * E.outQuint(k);
        const pz = this.pos.z + Math.cos(this.attackAngle) * reach * .5 * E.outQuint(k);
        if (!this.didHit && this.t >= this.cfg.active * .35) {
          this.didHit = true;
          if (this.kind === 'spitter') {
            if (fx && fx.spawnBolt) fx.spawnBolt(this.pos, player.pos, this.cfg.dmg);
            if (this.throat) this.throat.material.opacity = 1;
          } else {
          const d = Math.hypot(player.pos.x - px, player.pos.z - pz);
          if (d < reach * .72) {
            const r = fx && fx.hitPlayer ? fx.hitPlayer(this, this.cfg.dmg) : null;
          }
          }
        }
        if (this.t >= this.cfg.active + this.cfg.recover) {
          if (this.kind === 'bonepicker' && !this.comboDone && this.hp < this.maxHp * .5 && Math.random() < .65) {
            this.comboDone = true; this.state = 'windup'; this.t = 0; this.feint = false;
          } else { this.state = 'chase'; this.t = 0; this.didHit = false; }
        }
        break;
      }
      case 'bellWindup': {
        const k = clamp(this.t / .9, 0, 1);
        if (this.waveRing) { this.waveRing.visible = true; const r = .5 + k * 1.6; this.waveRing.scale.set(r, r, 1); this.waveRing.material.opacity = .2 + .55 * k; }
        if (this.clapper) this.clapper.position.x = Math.sin(this.t * 24) * .12 * k;
        if (this.t >= .9) { this.state = 'bellBlast'; this.t = 0; this.waveHitDone = false; if (fx) fx.enemySwing(this); }
        break;
      }
      case 'bellBlast': {
        const maxR = 7.6, k = clamp(this.t / .55, 0, 1);
        const r = Math.max(.01, maxR * E.outCubic(k));
        if (this.waveRing) { this.waveRing.scale.set(r, r, 1); this.waveRing.material.opacity = .95 * (1 - k); }
        if (!this.waveHitDone) {
          const pd = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
          if (r >= pd && pd < maxR) { this.waveHitDone = true; if (fx && fx.hitPlayer) fx.hitPlayer(this, Math.round(this.cfg.dmg * .8)); }
        }
        if (k >= 1) {
          if (this.waveRing) { this.waveRing.visible = false; this.waveRing.material.opacity = 0; }
          if (this.clapper) this.clapper.position.x = 0;
          if (this.kind === 'boss' && this.phase3 && this.bellChain) { this.bellChain = false; this.state = 'bellWindup'; this.t = 0; }
          else { this.state = 'chase'; this.t = 0; this.didHit = false; this.attackCd = rnd(1.1, 1.9); }
        }
        break;
      }
      case 'stagger': {
        if (this.t >= this.cfg.stagger) { this.state = 'chase'; this.t = 0; }
        break;
      }
    }
    // 分离（不重叠）
    if (others) for (const o of others) {
      if (o === this || o.dead) continue;
      const ox = this.pos.x - o.pos.x, oz = this.pos.z - o.pos.z;
      const d = Math.hypot(ox, oz), min = this.radius + o.radius;
      if (d < min && d > .001) { this.pos.x += ox / d * (min - d) * .5; this.pos.z += oz / d * (min - d) * .5; }
    }
    // 边界
    if (level) {
      const b = level.bounds + 1.5, r = Math.hypot(this.pos.x, this.pos.z);
      if (r > b) { this.pos.x *= b / r; this.pos.z *= b / r; }
      for (const o of level.obstacles) {
        const ox = this.pos.x - o.x, oz = this.pos.z - o.z, d = Math.hypot(ox, oz), min = o.r + this.radius * .8;
        if (d < min && d > .001) { this.pos.x = o.x + ox / d * min; this.pos.z = o.z + oz / d * min; }
      }
    }
    this.root.rotation.y = this.facing;
    this.shadow.place(this.pos.x, 0, this.pos.z, 1, .5);
    this.animateEnemy(dt);
  }

  animateEnemy(dt) {
    const st = this.state, t = this.t, cfg = this.cfg;
    const sq = this.squash.update(dt);
    let s = sq;
    if (st === 'windup') {
      const k = clamp(t / cfg.windup, 0, 1);
      // 缩身蓄力（反馈类回弹）
      const c = E.inOutSine(k);
      this.g.scale.set(1 + .16 * c, 1 - .2 * c, 1 + .16 * c);
      this.g.position.y += .06 * c;
      for (const a of this.arms) { a.rotation.x = -1.5 * c; a.rotation.z = (a === this.arms[0] ? 1 : -1) * .3 * c; }
      if (this.uniHit) this.uniHit.value = Math.max(this.uniHit.value, k * .45);
      this.tele.visible = true;
      this.tele.material.opacity = .08 + k * .34;
      this.tele.scale.setScalar(1.35 - k * .35);
      if (this.glow) { this.glow.material.opacity = .2 + k * .75; this.glow.scale.setScalar((2.2 + k * 1.3) * cfg.height / 1.85); }
      for (const e of this.eyes) e.material.emissiveIntensity = 6 + k * 14;
    } else if (st === 'attack') {
      const k = clamp(t / (cfg.active + cfg.recover), 0, 1);
      const sw = E.outQuint(Math.min(1, t / cfg.active));
      this.g.scale.set(1 - .12 * Math.sin(k * Math.PI), 1 + .1 * Math.sin(k * Math.PI), 1 - .12 * Math.sin(k * Math.PI));
      this.g.rotation.z = -sw * .5;
      this.g.position.x = Math.sin(this.attackAngle) * .35 * sw;
      this.g.position.z = Math.cos(this.attackAngle) * .35 * sw;
      for (const a of this.arms) a.rotation.x = lerp(-1.5, 1.15, sw);
      if (this.glow) this.glow.material.opacity = .9 * (1 - k);
      this.tele.material.opacity = .42 * (1 - k);
      if (k >= 1) this.tele.visible = false;
    } else if (st === 'stagger') {
      this.tele.visible = false;
      this.g.rotation.z = Math.sin(t * 26) * .12 * (1 - t / cfg.stagger);
      this.g.scale.set(1 + .1, 1 - .14, 1 + .1);
    } else {
      this.g.rotation.z = damp(this.g.rotation.z, Math.sin(this.bobT * 1.3) * .04, 4, dt);
      this.g.position.x = damp(this.g.position.x, 0, 6, dt);
      this.g.position.z = damp(this.g.position.z, 0, 6, dt);
      this.g.scale.set(damp(this.g.scale.x, 1, 8, dt), damp(this.g.scale.y, 1, 8, dt), damp(this.g.scale.z, 1, 8, dt));
      for (const a of this.arms) { a.rotation.x = damp(a.rotation.x, Math.sin(this.bobT * 1.6 + a.position.x) * .12, 5, dt); }
      if (this.glow) this.glow.material.opacity = damp(this.glow.material.opacity, .2, 5, dt);
      if (this.tele.visible) { this.tele.material.opacity = damp(this.tele.material.opacity, 0, 8, dt); if (this.tele.material.opacity < .02) this.tele.visible = false; }
      for (const e of this.eyes) e.material.emissiveIntensity = damp(e.material.emissiveIntensity, 6, 6, dt);
    }
    // 受击闪白：叠加在基色之上（此前直接覆盖基色，导致敌人常态呈纯黑剪影）
    const cm2 = this.cloak.material;
    cm2.emissive.setRGB(this.baseEm.r + this.hitFlash * .9, this.baseEm.g + this.hitFlash * .35, this.baseEm.b + this.hitFlash * .1);
    cm2.color.setRGB(this.baseCol.r + this.hitFlash * .5, this.baseCol.g + this.hitFlash * .35, this.baseCol.b + this.hitFlash * .25);
  }
}
