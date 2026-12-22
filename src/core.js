import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
export const rndIn = (arr) => arr[(Math.random() * arr.length) | 0];
export const sign = Math.sign;

// ---------------- easing: every tween must use one of these ----------------
export const E = {
  linear: t => t,
  inQuad: t => t * t,
  outQuad: t => 1 - (1 - t) * (1 - t),
  inOutQuad: t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
  inCubic: t => t * t * t,
  outCubic: t => 1 - Math.pow(1 - t, 3),
  inOutCubic: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  outQuint: t => 1 - Math.pow(1 - t, 5),
  inExpo: t => t === 0 ? 0 : Math.pow(2, 10 * t - 10),
  outExpo: t => t === 1 ? 1 : 1 - Math.pow(2, -10 * t),
  inOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2,
  outSine: t => Math.sin(t * Math.PI / 2),
  // 反馈类专用：缩放回弹 + 缓出（not for 冲击类顿帧）
  outBack: (t, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
  outElastic: t => t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - .75) * (TAU / 3)) + 1,
  outBounce: t => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375; return n * (t -= 2.625 / d) * t + .984375; },
};
window.__qa = window.__qa || {};

// ---------------- spring ----------------
export class Spring {
  constructor(value = 0, stiffness = 120, damping = 14) {
    this.v = value; this.target = value; this.k = stiffness; this.d = damping; this.vel = 0;
  }
  update(dt) {
    const a = (this.target - this.v) * this.k - this.vel * this.d;
    this.vel += a * dt; this.v += this.vel * dt; return this.v;
  }
  kick(force) { this.vel += force; }
  snap(v) { this.v = v; this.target = v; this.vel = 0; }
}

// ---------------- tiny tween manager (all motion flows through here) ----------------
export class Tweens {
  constructor() { this.list = []; }
  add(o) { o.t = 0; o.done = false; o.ease = o.ease || E.outCubic; o.dur = Math.max(1e-4, o.dur || .3); this.list.push(o); return o; }
  update(dt) {
    const keep = [];
    for (const o of this.list) {
      o.t = Math.min(o.dur, o.t + dt * (o.timeScale || 1));
      const k = o.ease(o.t / o.dur);
      o.onUpdate && o.onUpdate(k, o.t / o.dur);
      if (o.t >= o.dur) { o.done = true; o.onDone && o.onDone(); } else keep.push(o);
    }
    this.list = keep;
  }
  clear() { this.list.length = 0; }
}

// ---------------- input ----------------
export class Input {
  constructor(canvas) {
    this.axis = new THREE.Vector2();     // -1..1
    this.down = {};
    this.pressed = {};                    // edge, consumed per frame
    this.stickActive = false; this.stickId = null;
    this.keys = new Set();
    window.addEventListener('keydown', e => {
      if (!this.keys.has(e.code)) this.pressed[this.mapKey(e.code)] = true;
      this.keys.add(e.code); this.down[this.mapKey(e.code)] = true;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', e => { this.keys.delete(e.code); this.down[this.mapKey(e.code)] = false; });
    this.bindTouch();
  }
  mapKey(code) {
    return ({ KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyJ: 'attack', KeyK: 'dodge', KeyL: 'parry', Space: 'dodge', ShiftLeft: 'parry' })[code] || code;
  }
  bindTouch() {
    const stick = document.getElementById('stick'), knob = document.getElementById('knob');
    const R = 46;
    const setFrom = (t) => {
      const r = stick.getBoundingClientRect();
      let dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy), m = Math.min(1, d / R);
      if (d > 0.001) { dx /= d; dy /= d; }
      this.axis.set(dx * m, dy * m);
      knob.style.transform = `translate(${dx * m * R * .62}px,${dy * m * R * .62}px)`;
    };
    stick.addEventListener('pointerdown', e => { this.stickActive = true; this.stickId = e.pointerId; stick.setPointerCapture(e.pointerId); setFrom(e); });
    stick.addEventListener('pointermove', e => { if (this.stickActive && e.pointerId === this.stickId) setFrom(e); });
    const endStick = e => { if (e.pointerId === this.stickId) { this.stickActive = false; this.stickId = null; this.axis.set(0, 0); knob.style.transform = 'translate(0,0)'; } };
    stick.addEventListener('pointerup', endStick); stick.addEventListener('pointercancel', endStick);
    document.querySelectorAll('.btn').forEach(b => {
      const act = b.dataset.act;
      const on = e => { e.preventDefault(); this.pressed[act] = true; this.down[act] = true; b.classList.add('press'); };
      const off = e => { this.down[act] = false; b.classList.remove('press'); };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
    });
    // canvas tap = attack (mouse), right click = parry
    const c = document.getElementById('c');
    c.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') { if (e.button === 2) { this.pressed.parry = true; } else { this.pressed.attack = true; this.down.attack = true; } } });
    c.addEventListener('pointerup', e => { if (e.pointerType === 'mouse' && e.button === 0) this.down.attack = false; });
    c.addEventListener('contextmenu', e => e.preventDefault());
  }
  wasPressed(a) { const v = !!this.pressed[a]; this.pressed[a] = false; return v; }
  isDown(a) { return !!this.down[a]; }
  keyboardAxis() {
    const x = (this.isDown('right') ? 1 : 0) - (this.isDown('left') ? 1 : 0);
    const y = (this.isDown('down') ? 1 : 0) - (this.isDown('up') ? 1 : 0);
    if (x || y) { const l = Math.hypot(x, y); return new THREE.Vector2(x / l, y / l); }
    return null;
  }
  endFrame() { this.pressed = {}; }
  get moveVector() {
    const k = this.keyboardAxis();
    if (k) return k;
    const a = this.axis;
    return a.lengthSq() > 0.02 ? a.clone().normalize().multiplyScalar(Math.min(1, a.length())) : new THREE.Vector2();
  }
}

// ---------------- camera ----------------
export class CameraRig {
  constructor(camera, target) {
    this.camera = camera; this.target = target.clone();
    this.pos = new THREE.Vector3();
    this.offset = new THREE.Vector3(0, 9.9, 11.7);
    this.lead = new THREE.Vector3();
    this.trauma = 0; this.kick = new THREE.Vector3(); this.kickVel = new THREE.Vector3();
    this.punch = 0; this.fovBase = 36; this.fovKick = 0;
    this.look = new THREE.Vector3();
    this.time = 0;
    this.place(true);
  }
  place(instant) {
    const d = this.offset;
    this.pos.copy(this.target).add(d);
    this.camera.position.copy(this.pos);
    this.look.copy(this.target).add(new THREE.Vector3(0, .95, 0));
    this.camera.lookAt(this.look);
  }
  shake(amount) { this.trauma = Math.min(1.15, this.trauma + amount); }
  hitKick(dir = new THREE.Vector3(0, 0, 1), force = .55) {
    this.kickVel.addScaledVector(dir, force); this.trauma = Math.min(1, this.trauma + force * .32);
  }
  setTarget(p) { this.target.copy(p); }
  update(dt, moveDir) {
    this.time += dt;
    // lead toward movement (small, eased)
    const leadT = moveDir ? new THREE.Vector3(moveDir.x * 1.1, 0, moveDir.y * 1.1) : new THREE.Vector3();
    this.lead.x = damp(this.lead.x, leadT.x, 2.2, dt);
    this.lead.z = damp(this.lead.z, leadT.z, 2.2, dt);
    // spring follow
    const k = 26, dmp = 11;
    const aim = this.target.clone().add(this.lead).add(this.offset);
    // 相机不出竞技场：避免穿进柱廊/台座，画面被黑墙糊住
    aim.x = clamp(aim.x, -16.2, 16.2); aim.z = clamp(aim.z, -16.2, 16.2);
    aim.y = Math.max(aim.y, 7.4);
    this.pos.x = damp(this.pos.x, aim.x, 6.2, dt);
    this.pos.y = damp(this.pos.y, aim.y, 5.4, dt);
    this.pos.z = damp(this.pos.z, aim.z, 6.2, dt);
    // kick springs back
    this.kickVel.multiplyScalar(Math.exp(-9 * dt));
    this.kick.addScaledVector(this.kickVel, dt);
    this.kick.multiplyScalar(Math.exp(-7 * dt));
    // trauma shake
    this.trauma = Math.max(0, this.trauma - dt * 2.1);
    const s = this.trauma * this.trauma;
    const t = this.time;
    const sx = Math.sin(t * 61.1) * .5 + Math.sin(t * 37.7) * .5;
    const sy = Math.cos(t * 53.3) * .55 + Math.sin(t * 29.1) * .45;
    const sx2 = Math.sin(t * 43.9 + 1.7);
    this.camera.position.copy(this.pos)
      .add(this.kick)
      .add(new THREE.Vector3(sx * s * .5, sy * s * .42, sx2 * s * .3));
    const lookAt = this.target.clone().add(new THREE.Vector3(0, 1.15, 0)).addScaledVector(this.kick, .32);
    this.look.lerp(lookAt, 1 - Math.exp(-12 * dt));
    this.camera.lookAt(this.look);
    // fov punch (eased)
    this.fovKick = damp(this.fovKick, 0, 7, dt);
    const fov = this.fovBase + this.fovKick + s * 1.6;
    if (Math.abs(this.camera.fov - fov) > .01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }
}

// ---------------- renderer ----------------
export function makeRenderer(canvas, quality = 1) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
  r.setPixelRatio(1);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.03;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.info.autoReset = false;
  return r;
}

// 保持水平视角恒定（竖屏手机不会把战斗视野压窄成一条缝）
export const FOV_H = 2 * Math.atan(Math.tan(41 * Math.PI / 360) * 1.7778);
export function applyFov(camera, aspect) {
  const a = Math.max(.62, Math.min(2.6, aspect));
  camera.aspect = aspect;
  camera.fov = 2 * Math.atan(Math.tan(FOV_H / 2) / a) * 180 / Math.PI;
  camera.updateProjectionMatrix();
}
export function resizeRenderer(renderer, camera, scale) {
  const w = window.innerWidth, h = window.innerHeight;
  const px = Math.min(1.0, scale);
  renderer.setSize(Math.floor(w * px), Math.floor(h * px), false);
  applyFov(camera, w / h);
  return { w: Math.floor(w * px), h: Math.floor(h * px) };
}

// ---------------- post ----------------
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uEvent: { value: 0 },       // 瞬时事件强度（命中/格挡/受击）
    uLowHp: { value: 0 },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color(1.0, .42, .16) },
    uRes: { value: new THREE.Vector2(1, 1) },
    uWarm: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    precision highp float;
    uniform sampler2D tDiffuse; uniform float uTime, uEvent, uLowHp, uFlash, uWarm; uniform vec3 uFlashColor; uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123); }
    void main(){
      vec2 uv=vUv; vec2 d=uv-.5; float r=length(d);
      // --- 可读景深：画面上缘（远景）轻微离焦，中心保持锐利 ---
      float far = smoothstep(.52,1.0,1.0-uv.y);
      float dof = far*.85;
      vec2 ca = d*uEvent*.0035;
      vec3 col;
      if(dof>0.001){
        vec3 acc=vec3(0.0); float tw=0.0;
        for(int i=0;i<5;i++){
          float a=float(i)*2.39996; float rr=dof*.012*(0.45+float(i)*0.5);
          vec2 o=vec2(cos(a),sin(a))*rr;
          vec3 s=texture2D(tDiffuse,uv+o).rgb;
          float w=1.0-float(i)*0.13;
          acc+=s*w; tw+=w;
        }
        col=acc/tw;
      } else col=texture2D(tDiffuse,uv).rgb;
      // --- 色差：仅事件帧 ---
      if(uEvent>0.001){
        col.r = mix(col.r, texture2D(tDiffuse,uv-ca).r, .85);
        col.b = mix(col.b, texture2D(tDiffuse,uv+ca).b, .85);
      }
      // --- 径向模糊（冲击）---
      if(uEvent>0.02){
        vec3 acc=col; float tw=1.0;
        for(int i=1;i<=4;i++){
          vec2 o=d*(-0.010*uEvent*float(i));
          acc+=texture2D(tDiffuse,uv+o).rgb*(1.0-float(i)*.18); tw+=1.0-float(i)*.18;
        }
        col=mix(col,acc/tw,uEvent*.55);
      }
      // --- 调色：冷部压青、暖部保橙、S 曲线 ---
      float l=dot(col,vec3(.299,.587,.114));
      col += vec3(-0.006,0.012,0.022)*(1.0-smoothstep(0.0,0.35,l));   // 暗部不死黑，略抬青
      col = mix(col, col*vec3(1.06,1.0,0.94), smoothstep(.45,.95,l)*uWarm);
      col = mix(col, col*col*(3.0-2.0*col), 0.16);
      // --- 暗角（轻）---
      float vig = smoothstep(.95,.32,r);
      col *= mix(.80,1.0,vig);
      // --- 低血警示（脉动边缘）---
      if(uLowHp>0.001){
        float pulse=.5+.5*sin(uTime*4.2);
        col += vec3(.42,.03,.02)*uLowHp*pulse*smoothstep(.28,.85,r)*.55;
      }
      // --- 事件闪白/闪橙 ---
      col += uFlashColor*uFlash*mix(.30,1.0,smoothstep(.10,.72,r));
      // --- 颗粒：仅事件 ---
      if(uEvent>0.02){ col += (hash(uv*uRes+fract(uTime)*37.0)-.5)*.045*uEvent; }
      gl_FragColor=vec4(col,1.0);
    }`
};

export function makeComposer(renderer, scene, camera) {
  const size = renderer.getSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 0 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.62, 0.72, 1.02);
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  const out = new OutputPass();
  composer.addPass(out);
  return { composer, bloom, grade, out };
}
