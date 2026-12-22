import * as THREE from 'three';
import { rnd, rndIn, clamp, TAU, E } from './core.js';

/* ------------------------------------------------------------------ */
/* 运行时生成的贴图（避免"默认材质"感，全部程序化绘制）                    */
/* ------------------------------------------------------------------ */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
export const Tex = {
  soft: null, spark: null, dust: null, glow: null, rune: null, runeBand: null, gobo: null,
  init() {
    this.soft = canvasTex(64, 64, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.55)');
      gr.addColorStop(.7, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    this.spark = canvasTex(64, 64, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.9)');
      gr.addColorStop(.55, 'rgba(255,255,255,.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    this.dust = canvasTex(96, 96, (g, w, h) => {
      for (let i = 0; i < 26; i++) {
        const x = w / 2 + rnd(-24, 24), y = h / 2 + rnd(-24, 24), r = rnd(9, 26);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(255,255,255,.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
    });
    this.glow = canvasTex(128, 128, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      gr.addColorStop(0, 'rgba(255,235,205,.95)'); gr.addColorStop(.18, 'rgba(255,150,70,.55)');
      gr.addColorStop(.45, 'rgba(255,90,30,.18)'); gr.addColorStop(1, 'rgba(255,60,10,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    // 法阵：环带 + 刻符（避免整张符号被拉伸成菱形色块）
    this.runeBand = canvasTex(512, 512, (g, w, h) => {
      const cx = w / 2, cy = h / 2;
      const band = (r0, r1, a) => {
        g.beginPath(); g.arc(cx, cy, r1, 0, TAU); g.arc(cx, cy, r0, 0, TAU, true);
        g.fillStyle = `rgba(255,255,255,${a})`; g.fill();
      };
      band(w * .40, w * .47, .10);
      band(w * .405, w * .415, .34);
      band(w * .462, w * .472, .26);
      // 24 道刻线
      for (let i = 0; i < 24; i++) {
        const a = i / 24 * TAU;
        const r0 = w * .415, r1 = w * .462;
        g.save(); g.translate(cx, cy); g.rotate(a);
        g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(r0, 0); g.lineTo(r1, 0); g.stroke();
        // 每个齿上一个小折符
        g.strokeStyle = 'rgba(255,255,255,.34)'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(r0 + 4, 0); g.lineTo(r0 + 12, -4); g.lineTo(r0 + 20, 0); g.stroke();
        g.restore();
      }
      // 8 个符位
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * TAU + Math.PI / 8, r = w * .437;
        g.save(); g.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.rotate(a + Math.PI / 2);
        g.strokeStyle = 'rgba(255,255,255,.62)'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(-9, -10); g.lineTo(0, -2); g.lineTo(-9, 8); g.moveTo(9, -10); g.lineTo(0, -2); g.lineTo(9, 8); g.stroke();
        g.restore();
      }
    });

    this.rune = canvasTex(128, 128, (g, w, h) => {
      g.strokeStyle = 'rgba(255,150,80,.9)'; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(32, 96); g.lineTo(64, 24); g.lineTo(96, 96); g.moveTo(44, 70); g.lineTo(84, 70); g.stroke();
      g.strokeStyle = 'rgba(255,90,40,.45)'; g.lineWidth = 12; g.stroke();
    });
    // 哥特窗光斑（透光 gobo）
    this.gobo = canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff';
      const cx = w / 2;
      // 尖拱主窗
      g.beginPath(); g.moveTo(cx - 130, 470); g.lineTo(cx - 130, 210);
      g.quadraticCurveTo(cx - 128, 90, cx, 40); g.quadraticCurveTo(cx + 128, 90, cx + 130, 210);
      g.lineTo(cx + 130, 470); g.closePath(); g.fill();
      // 竖棂
      g.fillStyle = '#000';
      for (let i = -2; i <= 2; i++) { g.fillRect(cx + i * 52 - 7, 60, 14, 420); }
      g.fillRect(cx - 132, 300, 264, 16); g.fillRect(cx - 132, 392, 264, 14);
      // 玫瑰窗
      g.save(); g.translate(cx, 160); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 62, 0, TAU); g.fill();
      g.fillStyle = '#000'; g.beginPath(); g.arc(0, 0, 52, 0, TAU); g.fill();
      g.fillStyle = '#fff';
      for (let i = 0; i < 8; i++) { g.save(); g.rotate(i / 8 * TAU); g.beginPath(); g.arc(0, -30, 8, 0, TAU); g.fill(); g.restore(); }
      g.beginPath(); g.arc(0, 0, 15, 0, TAU); g.fill();
      g.restore();
    });
    this.footprint = canvasTex(64, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const cy = h / 2;
      const gr = g.createRadialGradient(w / 2, cy, 2, w / 2, cy, w / 2);
      gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(.6, 'rgba(0,0,0,.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(w / 2, cy, w * .22, h * .34, 0, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(w / 2, cy - h * .2, w * .16, h * .12, 0, 0, TAU); g.fill();
    });
  }
};

/* ------------------------------------------------------------------ */
/* 粒子池：成簇发射，寿命 200-400ms 收敛                                 */
/* ------------------------------------------------------------------ */
const P_VERT = `
  attribute float aSize; attribute vec3 aColor; attribute float aAlpha;
  varying vec3 vColor; varying float vAlpha;
  void main(){
    vColor=aColor; vAlpha=aAlpha;
    vec4 mv=modelViewMatrix*vec4(position,1.0);
    gl_PointSize=min(aSize*(220.0/max(0.1,-mv.z)), 46.0);
    gl_Position=projectionMatrix*mv;
  }`;
const P_FRAG = `
  uniform sampler2D uTex; uniform float uOpacity;
  varying vec3 vColor; varying float vAlpha;
  void main(){
    vec4 t=texture2D(uTex,gl_PointCoord);
    if(t.a<0.01) discard;
    gl_FragColor=vec4(vColor,1.0)*t.a*vAlpha*uOpacity;
  }`;

export class ParticlePool {
  constructor(scene, max = 1600, additive = true) {
    this.max = max; this.i = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alp = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alp, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: additive ? Tex.spark : Tex.dust }, uOpacity: { value: 1 } },
      vertexShader: P_VERT, fragmentShader: P_FRAG,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.geo = g;
    scene.add(this.points);
    this.active = 0;
  }
  emit(o) {
    const n = o.count | 0;
    for (let k = 0; k < n; k++) {
      const i = this.i; this.i = (this.i + 1) % this.max;
      const a = o.angle !== undefined ? o.angle + rnd(-(o.spread || 0), o.spread || 0) : rnd(TAU);
      const sp = rnd(o.speed0 !== undefined ? o.speed0 : o.speed * .45, o.speed);
      this.pos[i * 3] = o.x + rnd(-(o.r || 0), o.r || 0);
      this.pos[i * 3 + 1] = o.y + rnd(-(o.ry || o.r || 0), o.ry || o.r || 0);
      this.pos[i * 3 + 2] = o.z + rnd(-(o.r || 0), o.r || 0);
      const up = o.up || 0, flat = o.flat || 0;
      let vx = Math.cos(a) * sp, vz = Math.sin(a) * sp, vy = up ? rnd(0, up) : 0;
      if (flat) { vy *= .25; vx *= .35; vz *= .35; }
      this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
      const c = o.color; const j = o.colorJitter || 0;
      this.col[i * 3] = c.r * rnd(1 - j, 1 + j); this.col[i * 3 + 1] = c.g * rnd(1 - j, 1 + j); this.col[i * 3 + 2] = c.b * rnd(1 - j, 1 + j);
      const lf = rnd((o.life || .3) * .72, o.life || .3);
      this.life[i] = lf; this.maxLife[i] = lf;
      this.grav[i] = o.gravity || 0; this.drag[i] = o.drag === undefined ? 2.2 : o.drag;
      this.s0[i] = (o.size || .06) * rnd(.75, 1.3); this.s1[i] = (o.sizeEnd !== undefined ? o.sizeEnd : this.s0[i] * .2);
      this.alp[i] = o.alpha === undefined ? 1 : o.alpha;
    }
  }
  update(dt) {
    const p = this.pos, v = this.vel, sz = this.size, al = this.alp;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (al[i] !== 0) { al[i] = 0; sz[i] = 0; } continue; }
      this.life[i] -= dt;
      const t = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      const dr = Math.exp(-this.drag[i] * dt);
      v[i * 3] *= dr; v[i * 3 + 2] *= dr; v[i * 3 + 1] = v[i * 3 + 1] * dr + this.grav[i] * dt;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      sz[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * E.outCubic(t);
      al[i] = (1 - t) * (1 - t);
      if (this.life[i] <= 0) { al[i] = 0; sz[i] = 0; }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
  clear() { this.life.fill(0); this.alp.fill(0); this.size.fill(0); }
}

/* ------------------------------------------------------------------ */
/* 刀光：跟随剑尖的带状拖尾（3 段历史，缓出淡出）                        */
/* ------------------------------------------------------------------ */
export class BladeTrail {
  constructor(scene, count = 14, width = .09) {
    this.n = count; this.hist = [];
    const g = new THREE.BufferGeometry();
    this.verts = new Float32Array(count * 2 * 3);
    this.alphas = new Float32Array(count * 2);
    const idx = [];
    for (let i = 0; i < count - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(this.verts, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(1.0, .55, .25) }, uOpacity: { value: 1 } },
      vertexShader: `attribute float aAlpha; varying float vA; void main(){ vA=aAlpha; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying float vA; void main(){ gl_FragColor=vec4(uColor*(1.0+vA*1.6),vA*uOpacity);} `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; scene.add(this.mesh);
    this.geo = g; this.mat = m; this.width = width;
  }
  push(base, tip, dt) {
    this.hist.unshift({ b: base.clone(), t: tip.clone(), age: 0 });
    if (this.hist.length > this.n) this.hist.pop();
  }
  fade(dt) { for (const h of this.hist) h.age += dt; }
  update(strength) {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const h = this.hist[i];
      const a = i * 2;
      if (!h) { this.alphas[a] = this.alphas[a + 1] = 0; continue; }
      this.verts[a * 3] = h.b.x; this.verts[a * 3 + 1] = h.b.y; this.verts[a * 3 + 2] = h.b.z;
      this.verts[(a + 1) * 3] = h.t.x; this.verts[(a + 1) * 3 + 1] = h.t.y; this.verts[(a + 1) * 3 + 2] = h.t.z;
      const k = 1 - i / n;
      this.alphas[a] = this.alphas[a + 1] = k * k * strength;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
  clear() { this.hist.length = 0; }
}

/* ------------------------------------------------------------------ */
/* 冲击波环 / 地面裂纹 / 命中闪                              */
/* ------------------------------------------------------------------ */
export class Rings {
  constructor(scene) {
    this.pool = [];
    this.scene = scene;
    const g = new THREE.RingGeometry(.9, 1.0, 64);
    g.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff7a3a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false; m.scale.setScalar(.1); scene.add(m); this.pool.push({ m, t: 0, dur: .4, max: 1 });
    }
  }
  spawn(x, z, max = 3.2, dur = .42, color = 0xff7a3a) {
    const r = this.pool.find(p => !p.m.visible) || this.pool[0];
    r.m.visible = true; r.m.position.set(x, .06, z); r.m.material.color.set(color);
    r.t = 0; r.dur = dur; r.max = max;
  }
  update(dt) {
    for (const r of this.pool) {
      if (!r.m.visible) continue;
      r.t += dt; const k = Math.min(1, r.t / r.dur);
      r.m.scale.setScalar(.1 + E.outQuint(k) * r.max);
      r.m.material.opacity = (1 - k) * (1 - k) * .85;
      if (k >= 1) r.m.visible = false;
    }
  }
}

/* 地面脚印 / 留痕（12s 淡出，上限 60） */
export class Decals {
  constructor(scene, max = 64) {
    this.scene = scene; this.i = 0; this.max = max;
    const g = new THREE.PlaneGeometry(.26, .5); g.rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({ map: Tex.footprint, transparent: true, opacity: .5, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -4 });
    this.pool = [];
    for (let i = 0; i < max; i++) {
      const m = new THREE.Mesh(g, this.mat.clone());
      m.rotation.x = 0; m.position.y = .012; m.visible = false; m.renderOrder = 1;
      scene.add(m); this.pool.push({ m, t: 0, life: 12 });
    }
  }
  spawn(x, z, rot, scale = 1) {
    const p = this.pool[this.i]; this.i = (this.i + 1) % this.max;
    p.m.visible = true; p.m.position.set(x, .012, z); p.m.rotation.y = rot;
    p.m.scale.setScalar(scale); p.t = 0;
  }
  update(dt) {
    for (const p of this.pool) {
      if (!p.m.visible) continue;
      p.t += dt;
      p.m.material.opacity = Math.max(0, .46 * (1 - p.t / p.life));
      if (p.t >= p.life) p.m.visible = false;
    }
  }
  clear() { for (const p of this.pool) { p.m.visible = false; p.t = 0; } }
}

/* 环境：飘尘（只存在于光柱与火盆附近的尘团，不铺满画面） */
export class Motes {
  constructor(scene, n = 130) {
    const clusters = [
      { x: -2.5, z: -3.0, r: 2.9, y0: .5, y1: 6.0 },
      { x: 9.0, z: 6.0, r: 1.9, y0: .4, y1: 4.6 },
      { x: -9, z: -8, r: 1.5, y0: .4, y1: 2.6 },
      { x: 10, z: -7, r: 1.5, y0: .4, y1: 2.6 },
      { x: -10, z: 9, r: 1.5, y0: .4, y1: 2.6 },
      { x: 9, z: 8, r: 1.5, y0: .4, y1: 2.6 },
    ];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.base = new Float32Array(n * 3); this.ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const c = clusters[i % clusters.length];
      const a = rnd(TAU), r = Math.sqrt(Math.random()) * c.r;
      const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, y = rnd(c.y0, c.y1);
      this.pos[i * 3] = this.base[i * 3] = x; this.pos[i * 3 + 1] = this.base[i * 3 + 1] = y; this.pos[i * 3 + 2] = this.base[i * 3 + 2] = z;
      this.ph[i] = rnd(TAU);
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: Tex.soft }, uTime: { value: 0 } },
      vertexShader: `uniform float uTime; varying float vA;
        void main(){
          vec4 mv=modelViewMatrix*vec4(position,1.0);
          float d=max(.1,-mv.z);
          float nearFade=smoothstep(2.0,7.0,d);
          float sz=min((.55+sin(uTime*0.7+position.x)*.18)*(150.0/d), 7.0);
          gl_PointSize=max(sz,1.0);
          vA=(0.35+0.45*sin(uTime*0.55+position.z*2.0))*nearFade;
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: `uniform sampler2D uTex; varying float vA; void main(){ vec4 t=texture2D(uTex,gl_PointCoord); gl_FragColor=vec4(vec3(.95,.84,.68),t.a*vA*.34);} `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false; scene.add(this.points);
    this.geo = g; this.mat = m; this.n = n; this.t = 0;
  }
  update(dt) {
    this.t += dt; this.mat.uniforms.uTime.value = this.t;
    for (let i = 0; i < this.n; i++) {
      const p = this.ph[i];
      this.pos[i * 3] = this.base[i * 3] + Math.sin(this.t * .17 + p) * .5;
      this.pos[i * 3 + 1] = this.base[i * 3 + 1] + Math.sin(this.t * .13 + p * 1.7) * .3;
      this.pos[i * 3 + 2] = this.base[i * 3 + 2] + Math.cos(this.t * .15 + p * 1.3) * .5;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}

/* 角色接地阴影：让俯视角下的人/怪"踩在地上" */
export class GroundShadow {
  constructor(scene, radius = .5) {
    const m = new THREE.MeshBasicMaterial({ map: Tex.soft, color: 0x000000, transparent: true, opacity: .5, depthWrite: false });
    const g = new THREE.PlaneGeometry(radius * 3.2, radius * 3.2);
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.rotation.x = -Math.PI / 2; this.mesh.position.y = .014;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.mat = m;
  }
  place(x, y, z, scale = 1, opacity = .5) {
    this.mesh.position.set(x, y + .014, z);
    this.mesh.scale.setScalar(scale);
    this.mat.opacity = opacity;
  }
}
