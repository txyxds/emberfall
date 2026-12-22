import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { rnd, rndIn, clamp, lerp, damp, TAU, E } from './core.js';
import { Tex, ParticlePool, Motes } from './fx.js';

const loader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();
const T = (p, srgb = false) => new Promise((res, rej) => loader.load(p, t => {
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; res(t);
}, undefined, rej));

export async function loadAssets(onStep = () => { }) {
  const A = { tex: {}, models: {} };
  const jobs = [
    ['stone', 'stone_pavers', ['diff', 'nor_gl', 'rough', 'ao'], [true, false, false, false]],
    ['rust', 'rusty_metal_02', ['diff', 'nor_gl', 'rough'], [true, false, false]],
    ['wood', 'dark_wood', ['diff', 'nor_gl', 'rough'], [true, false, false]],
    ['cloth', 'fabric_leather_01', ['diff', 'nor_gl', 'rough'], [true, false, false]],
    ['bamboo', 'bamboo_veneer', ['diff'], [true]],
  ];
  for (const [key, id, maps, srgbFlags] of jobs) {
    A.tex[key] = {};
    for (let i = 0; i < maps.length; i++) {
      try { A.tex[key][maps[i]] = await T(`./assets/tex/${id}_${maps[i]}.jpg`, srgbFlags[i]); }
      catch (e) { console.warn('tex fail', id, maps[i]); }
      onStep();
    }
  }
  const models = ['gothic_statue', 'antique_estoc', 'kite_shield', 'lantern_chandelier_01', 'brass_candleholders', 'horse_statue_01', 'marble_bust_01'];
  for (const m of models) {
    try {
      const g = await gltfLoader.loadAsync(`./assets/models/${m}/${m}_1k.gltf`);
      A.models[m] = g.scene;
      g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material) { o.material.envMapIntensity = .8; } } });
    } catch (e) { console.warn('model fail', m, e.message); }
    onStep();
  }
  try {
    const rgbe = new RGBELoader();
    A.hdr = await rgbe.loadAsync('./assets/hdr/moonless_golf_1k.hdr');
    A.hdr.mapping = THREE.EquirectangularReflectionMapping;
  } catch (e) { console.warn('hdr fail', e.message); }
  onStep();
  return A;
}

/* ---------------------------------------------------------------- */
export function makeMaterials(A) {
  const rep = (t, x, y) => { const c = t.clone(); c.needsUpdate = true; c.repeat.set(x, y); c.wrapS = c.wrapT = THREE.RepeatWrapping; return c; };
  const M = {};
  M.stone = new THREE.MeshStandardMaterial({
    map: rep(A.tex.stone.diff, 17, 17), normalMap: rep(A.tex.stone.nor_gl, 17, 17),
    roughnessMap: rep(A.tex.stone.rough, 17, 17), aoMap: rep(A.tex.stone.ao, 17, 17),
    roughness: 1.0, metalness: 0.0, color: 0x828e97, envMapIntensity: .5,
  });
  M.stone.normalScale = new THREE.Vector2(.55, .55);
  M.stoneWall = new THREE.MeshStandardMaterial({
    map: rep(A.tex.stone.diff, 2, 2), normalMap: rep(A.tex.stone.nor_gl, 2, 2),
    roughnessMap: rep(A.tex.stone.rough, 2, 2), roughness: 1.0, metalness: 0.0,
    color: 0x6d7a85, envMapIntensity: .5,
  });
  M.stoneDark = M.stoneWall.clone(); M.stoneDark.color = new THREE.Color(0x4a555e);
  M.rust = new THREE.MeshStandardMaterial({
    map: rep(A.tex.rust.diff, 1, 1), normalMap: rep(A.tex.rust.nor_gl, 1, 1),
    roughnessMap: rep(A.tex.rust.rough, 1, 1), roughness: 1.0, metalness: .82,
    color: 0x8a7d74, envMapIntensity: 1.0,
  });
  M.rustDark = M.rust.clone(); M.rustDark.color = new THREE.Color(0x5b5450); M.rustDark.metalness = .9;
  M.wood = new THREE.MeshStandardMaterial({
    map: rep(A.tex.wood.diff, 1, 1), normalMap: rep(A.tex.wood.nor_gl, 1, 1),
    roughnessMap: rep(A.tex.wood.rough, 1, 1), roughness: 1.0, metalness: 0.0,
    color: 0x6a5a4c, envMapIntensity: .45,
  });
  M.woodDark = M.wood.clone(); M.woodDark.color = new THREE.Color(0x3c332c);
  M.cloth = new THREE.MeshStandardMaterial({
    map: rep(A.tex.cloth.diff, 1, 2), normalMap: rep(A.tex.cloth.nor_gl, 1, 2),
    roughnessMap: rep(A.tex.cloth.rough, 1, 2), roughness: 1.0, metalness: 0.0,
    color: 0x6c5a4e, side: THREE.DoubleSide, envMapIntensity: .35,
  });
  M.clothDark = M.cloth.clone(); M.clothDark.color = new THREE.Color(0x39322d);
  M.bamboo = new THREE.MeshStandardMaterial({ map: rep(A.tex.bamboo.diff, 1, 1), roughness: .85, metalness: 0, color: 0x7a6a52 });
  // 余烬自发光材质（刃口/瞳孔/符文）
  M.ember = new THREE.MeshStandardMaterial({ color: 0x2a0d05, emissive: 0xff5a1e, emissiveIntensity: 4.2, roughness: .45, metalness: .3 });
  M.emberSoft = new THREE.MeshBasicMaterial({ color: 0xff7a30, transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false });
  M.moonGlow = new THREE.MeshBasicMaterial({ color: 0x9fc6ff, transparent: true, opacity: .28, blending: THREE.AdditiveBlending, depthWrite: false });
  M.steel = new THREE.MeshStandardMaterial({ color: 0xb8c0c8, metalness: .55, roughness: .38, envMapIntensity: 1.5 });
  M.dark = new THREE.MeshStandardMaterial({ color: 0x1b1f24, metalness: .35, roughness: .52 });
  M.water = new THREE.MeshStandardMaterial({ color: 0x0a141c, roughness: .16, metalness: .48, envMapIntensity: .72, transparent: true, opacity: .45 });
  M.smoke = new THREE.MeshBasicMaterial({ color: 0x0a0d10, transparent: true, opacity: .35, depthWrite: false });
  return M;
}

/* ---------------------------------------------------------------- */
/* 火盆火焰：多层发光片 + 粒子（成簇）                                */
class Fire {
  constructor(scene, pos, scale = 1) {
    this.pos = pos.clone(); this.scale = scale; this.t = rnd(10);
    const g = new THREE.Group(); g.position.copy(pos); scene.add(g); this.g = g;
    this.sprites = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: Tex.glow, color: i === 0 ? 0xffc06a : 0xff5a12, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .8 }));
      m.scale.setScalar(.7 * scale * (1 - i * .12)); m.position.y = .18 + i * .05; g.add(m); this.sprites.push(m);
    }
    this.light = new THREE.PointLight(0xff5a18, 34 * scale, 15 * scale, 2.0);
    this.light.position.copy(pos); this.light.position.y += .55; scene.add(this.light);
    this.base = this.light.intensity;
    // 内焰小核
    const core = new THREE.Mesh(new THREE.ConeGeometry(.13 * scale, .52 * scale, 7, 1, true), new THREE.MeshBasicMaterial({ color: 0xff9a3a, transparent: true, opacity: .82, blending: THREE.AdditiveBlending, depthWrite: false }));
    core.position.y = .26; g.add(core); this.core = core;
    this.pool = null;
    const pad = new THREE.Mesh(new THREE.CircleGeometry(.95 * scale, 20), new THREE.MeshBasicMaterial({ map: Tex.glow, color: 0xff5a14, transparent: true, opacity: .16, blending: THREE.AdditiveBlending, depthWrite: false }));
    pad.rotation.x = -Math.PI / 2; pad.position.copy(pos); pad.position.y = (pos.y - 1.42) + .02; scene.add(pad); this.pad = pad;
  }
  update(dt, pool, cam) {
    this.t += dt;
    const f = Math.sin(this.t * 9.1) * .16 + Math.sin(this.t * 21.7) * .09 + Math.sin(this.t * 3.3) * .12;
    this.light.intensity = this.base * (1 + f * .55);
    for (let i = 0; i < 3; i++) {
      const s = this.sprites[i], k = Math.sin(this.t * (7 + i * 3.1) + i) * .5 + .5;
      s.scale.setScalar((.62 + k * .18) * this.scale * (1 + i * .18));
      s.position.y = .2 + i * .06 + k * .06;
      s.material.opacity = .6 + k * .3;
    }
    this.core.scale.y = .85 + Math.abs(Math.sin(this.t * 13)) * .35;
    if (this.pad) this.pad.material.opacity = .13 + (f + .3) * .12;
    // 余烬粒子成簇上飘
    if (pool && Math.random() < 0.55) {
      pool.emit({
        x: this.pos.x + rnd(-.12, .12) * this.scale, y: this.pos.y + .35, z: this.pos.z + rnd(-.12, .12) * this.scale,
        count: (Math.random() * 2) | 0 + 1, color: new THREE.Color(1.0, .55, .18), colorJitter: .3,
        speed: .55 * this.scale, up: 1.5 * this.scale, life: .34, gravity: .8, drag: 1.1, size: .05, sizeEnd: .006,
      });
    }
  }
}

/* ---------------------------------------------------------------- */
/* 体积光柱：从破顶投下的月光（加色锥体）                              */
class LightShaft {
  constructor(scene, x, z, radiusTop, radiusBottom, height, tilt, color = 0x9dc3ff, opacity = .055) {
    const g = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 24, 1, true);
    const m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uTime: { value: 0 }, uDen: { value: 2.0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY; varying vec3 vW;
        void main(){ vY=uv.y; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal);
        vec4 mv=viewMatrix*w; vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity,uTime; varying vec3 vN; varying vec3 vV; varying float vY; varying vec3 vW;
        void main(){
          float facing=abs(dot(normalize(vN),normalize(vV)));
          float a=pow(facing,2.6)*uOpacity;
          a*=smoothstep(0.0,0.25,vY)*(1.0-smoothstep(0.55,1.0,vY));
          a*=0.75+0.25*sin(vW.y*2.0+uTime*0.6+vW.x*0.4);
          gl_FragColor=vec4(uColor,a);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, height / 2, z); mesh.rotation.z = tilt;
    scene.add(mesh); this.mesh = mesh; this.mat = m;
  }
  update(dt) { this.mat.uniforms.uTime.value += dt; }
}

/* ---------------------------------------------------------------- */
/* 场景搭建：熄灭的中庭                                               */
export async function buildLevel(scene, A, renderer) {
  const M = makeMaterials(A);
  const out = { M, obstacles: [], fires: [], shafts: [], bounds: 21.5, update: null, group: new THREE.Group() };
  const G = out.group; scene.add(G);

  /* --- 环境光照 --- */
  if (A.hdr) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const env = pmrem.fromEquirectangular(A.hdr).texture;
    scene.environment = env; scene.background = null;
    out.env = env; pmrem.dispose();
  }
  scene.fog = new THREE.FogExp2(0x0b1620, 0.0185);

  const key = new THREE.DirectionalLight(0xa9c9f2, 2.5);
  key.position.set(-16, 26, -12);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -24; key.shadow.camera.right = 24;
  key.shadow.camera.top = 24; key.shadow.camera.bottom = -24;
  key.shadow.camera.near = 1; key.shadow.camera.far = 70;
  key.shadow.bias = -0.0012; key.shadow.normalBias = .03;
  scene.add(key); out.key = key;

  const hemi = new THREE.HemisphereLight(0x2d4157, 0x1a1510, .42);
  scene.add(hemi); out.hemi = hemi;

  // 冷色补光（从对面打，勾轮廓，不开阴影）
  const rim = new THREE.DirectionalLight(0x7fb0e6, .95);
  rim.position.set(14, 8, 16); scene.add(rim); out.rim = rim;
  // 镜头方向的冷色补光：把角色从阴影里拉出形体，不影响地面明暗
  const fill = new THREE.PointLight(0xa8c6e8, 210, 36, 2); fill.position.set(0, 13, 9); scene.add(fill); out.fill = fill;

  /* --- 天空穹顶 --- */
  const skyGeo = new THREE.SphereGeometry(90, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { uTop: { value: new THREE.Color(0x070d14) }, uBot: { value: new THREE.Color(0x1a2b36) } },
    vertexShader: `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: `uniform vec3 uTop,uBot; varying vec3 vP; void main(){ float h=clamp(normalize(vP).y*.5+.5,0.0,1.0); vec3 c=mix(uBot,uTop,pow(h,.7)); gl_FragColor=vec4(c,1.0);} `,
    side: THREE.BackSide, depthWrite: false, fog: false
  });
  const sky = new THREE.Mesh(skyGeo, skyMat); sky.renderOrder = -10; scene.add(sky);
  out.sky = sky;

  /* --- 地面 --- */
  const groundGeo = new THREE.CircleGeometry(23.5, 96);
  const ground = new THREE.Mesh(groundGeo, M.stone);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  G.add(ground);
  out.ground = ground;
  // 外围地面（更暗的石板，形成近中远层次）
  const outer = new THREE.Mesh(new THREE.RingGeometry(23.4, 60, 64, 1), M.stoneDark);
  outer.rotation.x = -Math.PI / 2; outer.position.y = -.02; outer.receiveShadow = true; G.add(outer);

  // 中央符文环（微弱余烬脉动）
  const runeMat = new THREE.MeshBasicMaterial({ map: Tex.runeBand, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xff7a35 });
  const runeRing = new THREE.Mesh(new THREE.CircleGeometry(8.4, 72), runeMat);
  runeRing.rotation.x = -Math.PI / 2; runeRing.position.y = .015; G.add(runeRing);
  out.runeRing = runeRing;
  // 内圈深色水渍（干湿）
  for (let i = 0; i < 7; i++) {
    const r = rnd(1.5, 3.8), a = rnd(TAU), d = rnd(4, 15);
    const rot = rnd(TAU), sy = rnd(.5, .9);
    const w = new THREE.Mesh(new THREE.CircleGeometry(r, 26), M.water);
    w.rotation.x = -Math.PI / 2; w.position.set(Math.cos(a) * d, .012, Math.sin(a) * d);
    w.scale.set(1, sy, 1); w.rotation.z = rot; G.add(w);
    // 水边缘一点湿痕（比地面略暗，但不是死黑）
    const e = new THREE.Mesh(new THREE.RingGeometry(r * .98, r * 1.14, 26, 1), new THREE.MeshBasicMaterial({ color: 0x0a1116, transparent: true, opacity: .2, depthWrite: false }));
    e.rotation.x = -Math.PI / 2; e.position.set(w.position.x, .009, w.position.z);
    e.scale.set(1, sy, 1); e.rotation.z = rot; G.add(e);
  }

  /* --- 外圈八边形矮墙 + 断柱 --- */
  const R = 22.2;
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU + Math.PI / 8;
    const x = Math.cos(a) * R, z = Math.sin(a) * R;
    const broken = Math.random() < .3;
    const h = broken ? rnd(.5, .9) : 1.15;
    const w = 5.6;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, .9), M.stoneWall);
    wall.position.set(x, h / 2, z); wall.rotation.y = -a + Math.PI / 2;
    wall.castShadow = true; wall.receiveShadow = true; G.add(wall);
    // 压顶
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + .12, .14, 1.06), M.stoneDark);
    cap.position.set(x, h + .07, z); cap.rotation.y = wall.rotation.y; cap.castShadow = true; G.add(cap);
  }

  /* --- 柱廊（8 根，含断柱/倾斜） --- */
  const colGeo = new THREE.CylinderGeometry(.52, .62, 6.2, 14, 1);
  const baseGeo = new THREE.BoxGeometry(1.5, .34, 1.5);
  const capGeo = new THREE.BoxGeometry(1.35, .38, 1.35);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU;
    const rr = 18.4 + rnd(-.3, .3);
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const broken = i % 3 === 1;
    const h = broken ? rnd(2.2, 3.6) : rnd(5.6, 6.6);
    const grp = new THREE.Group(); grp.position.set(x, 0, z);
    grp.rotation.y = -a; if (broken) grp.rotation.z = rnd(-.09, .09);
    const b = new THREE.Mesh(baseGeo, M.stoneWall); b.position.y = .17; b.castShadow = b.receiveShadow = true; grp.add(b);
    const c = new THREE.Mesh(colGeo, M.stoneWall); c.scale.y = h / 6.2; c.position.y = .34 + h / 2;
    c.castShadow = c.receiveShadow = true; grp.add(c);
    if (!broken) { const cp = new THREE.Mesh(capGeo, M.stoneWall); cp.position.y = .34 + h + .19; cp.castShadow = true; grp.add(cp); }
    else {
      // 断口：锯齿小块
      for (let k = 0; k < 3; k++) {
        const ch = new THREE.Mesh(new THREE.BoxGeometry(rnd(.3, .6), rnd(.2, .5), rnd(.3, .6)), M.stoneWall);
        ch.position.set(rnd(-.3, .3), .34 + h + .1, rnd(-.3, .3)); ch.rotation.set(rnd(0, .4), rnd(0, 3), rnd(0, .4));
        ch.castShadow = true; grp.add(ch);
      }
    }
    G.add(grp);
    out.obstacles.push({ x, z, r: 1.0 });
  }

  /* --- 火盆 ×4（锈铁 + 火焰 + 暖光） --- */
  const brazierPos = [[-9, -8], [10, -7], [-10, 9], [9, 8]];
  for (const [x, z] of brazierPos) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(.1, .16, 1.15, 8), M.rustDark);
    stand.position.y = .58; stand.castShadow = true; g.add(stand);
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(.09, .9, .09), M.rustDark);
      const a = i / 3 * TAU; leg.position.set(Math.cos(a) * .42, .42, Math.sin(a) * .42);
      leg.rotation.z = Math.cos(a) * .32; leg.rotation.x = -Math.sin(a) * .32; leg.castShadow = true; g.add(leg);
    }
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(.62, .3, .42, 16, 1, true), M.rust);
    bowl.position.y = 1.28; bowl.castShadow = true; bowl.material.side = THREE.DoubleSide; g.add(bowl);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(.55, .28, .36, 16), M.dark);
    inner.position.y = 1.26; g.add(inner);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.6, .05, 6, 20), M.rust); rim.rotation.x = Math.PI / 2; rim.position.y = 1.47; rim.castShadow = true; g.add(rim);
    G.add(g);
    const f = new Fire(scene, new THREE.Vector3(x, 1.42, z), 1.05);
    out.fires.push(f);
    out.obstacles.push({ x, z, r: .85 });
  }

  /* --- 石像/道具（Poly Haven 扫描件） --- */
  const place = (name, x, z, s, rotY, yBase = 0) => {
    const src = A.models[name]; if (!src) return null;
    const o = src.clone(true);
    o.position.set(x, yBase, z); o.rotation.y = rotY; o.scale.setScalar(s);
    G.add(o); return o;
  };
  // 石像在台座上
  const statueSpots = [[-11.5, -11, .95], [12.5, 11, .8]];
  for (const [x, z, s] of statueSpots) {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.0, .8, 2.0), M.stoneWall);
    plinth.position.set(x, .4, z); plinth.castShadow = plinth.receiveShadow = true; G.add(plinth);
    const p2 = new THREE.Mesh(new THREE.CylinderGeometry(.95, 1.05, .22, 8), M.stoneDark);
    p2.position.set(x, .9, z); p2.castShadow = true; G.add(p2);
    place('gothic_statue', x, z, s, rnd(TAU), .98);
    out.obstacles.push({ x, z, r: 1.1 });
  }
  // 断头马像（入口左侧）
  {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.7, .55, 1.7), M.stoneWall);
    plinth.position.set(-16.2, .27, 4.2); plinth.castShadow = plinth.receiveShadow = true; G.add(plinth);
    place('horse_statue_01', -16.2, 4.2, 1.0, 2.2, .54);
    out.obstacles.push({ x: -16.2, z: 4.2, r: 1.0 });
  }
  // 半身像
  {
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(.34, .42, 1.05, 10), M.stoneWall);
    ped.position.set(15.6, .52, -3.6); ped.castShadow = true; G.add(ped);
    place('marble_bust_01', 15.6, -3.6, 1.15, -1.1, 1.06);
    out.obstacles.push({ x: 15.6, z: -3.6, r: .6 });
  }
  // 兵器架：长剑 + 盾
  {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(2.6, .18, .5), M.woodDark);
    rack.position.set(-7.2, .9, -9.4); rack.rotation.y = .5; rack.castShadow = true; G.add(rack);
    for (const dx of [-1.1, 1.1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(.16, .9, .16), M.woodDark);
      leg.position.set(-7.2 + dx * Math.cos(.5), .45, -9.4 + dx * Math.sin(-.5)); leg.castShadow = true; G.add(leg);
    }
    const sword = place('antique_estoc', -7.9, -9.2, 1.0, .8, 1.0); if (sword) sword.rotation.z = .12;
    const shield = place('kite_shield', -6.4, -9.7, 1.0, 2.3, 1.0); if (shield) shield.rotation.x = -.12;
  }
  // 烛台（近景细节）
  {
    const p = new THREE.Mesh(new THREE.BoxGeometry(.8, .95, .8), M.stoneWall);
    p.position.set(6.4, .47, -12.6); p.castShadow = true; G.add(p);
    place('brass_candleholders', 6.4, -12.6, .55, .7, .95);
    out.obstacles.push({ x: 6.4, z: -12.6, r: .55 });
  }

  /* --- 环境记忆：灰烬 / 焦痕 / 断兵 / 铁链 / 落旗 --- */
  const ashMat = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: .95, metalness: .05 });
  const coalMat = new THREE.MeshStandardMaterial({ color: 0x220a04, emissive: 0xff4a10, emissiveIntensity: 2.2, roughness: .7 });
  for (const [x, z, s] of [[-6.2, -6.6, 1], [7.4, 9.6, .8], [-11.4, 5.0, .9]]) {
    const ash = new THREE.Mesh(new THREE.ConeGeometry(.62 * s, .16 * s, 9, 1), ashMat);
    ash.position.set(x, .07, z); ash.receiveShadow = true; G.add(ash);
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Mesh(new THREE.IcosahedronGeometry(rnd(.03, .06), 0), coalMat);
      c.position.set(x + rnd(-.5, .5) * s, .06, z + rnd(-.5, .5) * s); G.add(c);
    }
    out.obstacles.push({ x, z, r: .55 * s });
  }
  // 焦痕（地砖被烧黑）
  const scorchMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .42, depthWrite: false });
  for (const [x, z, r] of [[-4.5, -3.2, 1.7], [3.2, -8.6, 1.2]]) {
    const sc = new THREE.Mesh(new THREE.CircleGeometry(r, 18), scorchMat);
    sc.rotation.x = -Math.PI / 2; sc.position.set(x, .006, z); G.add(sc);
    for (let i = 0; i < 5; i++) {
      const t = new THREE.Mesh(new THREE.CircleGeometry(r * rnd(.2, .45), 10), scorchMat.clone());
      t.material.opacity = rnd(.16, .34);
      t.rotation.x = -Math.PI / 2; t.position.set(x + rnd(-r, r), .007, z + rnd(-r, r)); G.add(t);
    }
  }
  // 插在地上的断剑（战死的守夜人留下的）
  {
    const blade = new THREE.Mesh(new THREE.CylinderGeometry(.016, .034, 1.05, 5), M.steel);
    blade.position.set(4.6, .5, -5.4); blade.rotation.z = .22; blade.rotation.x = -.12; blade.castShadow = true; G.add(blade);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(.24, .03, .05), M.rustDark);
    guard.position.set(4.72, 1.02, -5.34); guard.rotation.z = .22; G.add(guard);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(.02, .022, .18, 6), M.clothDark);
    grip.position.set(4.76, 1.12, -5.32); grip.rotation.z = .22; G.add(grip);
    out.obstacles.push({ x: 4.6, z: -5.4, r: .3 });
  }
  // 一堆锁链（钟守的旧锁）
  {
    const chainMat = M.rustDark;
    for (let i = 0; i < 7; i++) {
      const l = new THREE.Mesh(new THREE.TorusGeometry(.11, .028, 5, 10), chainMat);
      l.position.set(12.8 + rnd(-.4, .4), .06 + i * .012, 2.6 + rnd(-.4, .4));
      l.rotation.set(Math.PI / 2 + rnd(-.3, .3), rnd(TAU), rnd(-.3, .3));
      l.castShadow = true; G.add(l);
    }
  }
  // 落地的半面旗（布，边角残留）
  {
    const fg = new THREE.PlaneGeometry(1.5, 2.0, 6, 6);
    const pos = fg.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setZ(i, Math.sin(pos.getX(i) * 2.2) * .05 + Math.cos(pos.getY(i) * 1.7) * .04);
    }
    fg.computeVertexNormals();
    const fm = new THREE.Mesh(fg, M.clothDark);
    fm.rotation.x = -Math.PI / 2; fm.rotation.z = .6; fm.position.set(-13.2, .022, -2.4);
    fm.receiveShadow = true; G.add(fm);
  }
  // 倒下的头盔（有人再也没能站起来）
  {
    const helm = new THREE.Mesh(new THREE.SphereGeometry(.17, 12, 10, 0, TAU, 0, Math.PI * .62), M.rustDark);
    helm.position.set(-2.4, .09, 11.2); helm.rotation.set(.5, .8, -.3); helm.castShadow = true; G.add(helm);
    const vis = new THREE.Mesh(new THREE.BoxGeometry(.2, .03, .03), M.ember);
    vis.position.set(-2.3, .12, 11.05); vis.rotation.set(.5, .8, -.3); G.add(vis);
  }

  // 吊灯（高处剪影）
  {
    const l = place('lantern_chandelier_01', -5.6, -9.5, 1.3, .4, 8.6);
    if (l) l.traverse(o => { o.castShadow = false; o.receiveShadow = false; });
    if (l) { l.traverse(o => { if (o.isMesh) o.castShadow = false; }); }
    const ch = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, 2.2, 4), M.dark);
    ch.position.set(-4.2, 8.4, -7.5); G.add(ch);
  }

  /* --- 旗帜（顶点波动的布，挂在柱间） --- */
  const bannerGeos = [];
  const clothMat = M.cloth.clone();
  clothMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = out.bannerTime = { value: 0 };
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float wave = sin(position.x*2.1 + uTime*1.6)*0.055 + sin(position.y*1.3 + uTime*1.1)*0.03;
      transformed.z += wave * (0.35 + uv.y*0.65);
      transformed.x += wave*0.25;
    `);
  };
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    const rr = 17.2;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const g = new THREE.PlaneGeometry(2.6, 4.4, 12, 8);
    const m = new THREE.Mesh(g, clothMat);
    m.position.set(x, 4.0, z); m.rotation.y = -a + Math.PI / 2;
    m.castShadow = true; G.add(m);
    bannerGeos.push(m);
  }
  out.banners = bannerGeos;

  /* --- 远处建筑剪影（雾中纵深） --- */
  const archGeo = new THREE.BoxGeometry(1.6, 12, 1.6);
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU + rnd(-.1, .1);
    const rr = rnd(30, 44);
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const h = rnd(6, 16);
    const p = new THREE.Mesh(archGeo, M.stoneDark);
    p.scale.set(rnd(.7, 1.6), h / 12, rnd(.7, 1.6));
    p.position.set(x, h / 2 - 1, z); p.rotation.y = -a; p.castShadow = false;
    G.add(p);
    if (i % 3 === 0) { // 拱门
      const arc = new THREE.Mesh(new THREE.TorusGeometry(2.4, .45, 8, 16, Math.PI), M.stoneDark);
      arc.position.set(x, h - .6, z); arc.rotation.y = -a; G.add(arc);
    }
  }

  /* --- 体积光柱：破顶月光 --- */
  const shaft = new LightShaft(scene, -2.5, -3.0, 4.6, 6.2, 26, .06, 0x9dc3ff, .085);
  out.shafts.push(shaft);
  const shaft2 = new LightShaft(scene, 9.0, 6.0, 2.2, 3.2, 22, -.05, 0x8fb4e8, .06);
  out.shafts.push(shaft2);

  /* --- 光斑：聚光灯 + 哥特窗 gobo，缓慢移动 --- */
  const goboTex = Tex.gobo.clone(); goboTex.needsUpdate = true;
  const spot = new THREE.SpotLight(0xa9c9ff, 10.5, 46, 0.40, 0.95, 1.4);
  spot.position.set(3.5, 24, -10.5);
  spot.target.position.set(6.5, 0, -6.5);
  spot.map = goboTex;
  spot.castShadow = false;
  scene.add(spot); scene.add(spot.target);
  out.goboSpot = spot;
  // 地面上柔和的光斑叠加（增强"光斑移动"记忆点）
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.MeshBasicMaterial({ map: goboTex, transparent: true, opacity: .055, blending: THREE.AdditiveBlending, depthWrite: false, color: 0x9dc3ff }));
  patch.rotation.x = -Math.PI / 2; patch.position.set(6.5, .02, -6.5); scene.add(patch);
  out.goboPatch = patch;

  /* --- 飘尘 --- */
  out.motes = new Motes(scene, 300);

  /* --- 玩家提灯的暖光（由 player 提供位置） --- */
  out.lanternLight = new THREE.PointLight(0xff9a52, 6.5, 8.5, 2.0);
  out.lanternLight.castShadow = false;
  scene.add(out.lanternLight);

  /* --- 更新 --- */
  let tt = 0;
  out.update = (dt, pool, cam) => {
    tt += dt;
    if (out.bannerTime) out.bannerTime.value = tt;
    for (const f of out.fires) f.update(dt, pool, cam);
    for (const s of out.shafts) s.update(dt);
    out.motes.update(dt);
    // 光斑缓慢移动（窗格影随月移）
    const ox = Math.sin(tt * .055) * 3.4, oz = Math.cos(tt * .043) * 2.6;
    spot.position.set(-3 + ox, 24, -4 + oz);
    patch.position.set(6.5 + ox * .9, .02, -6.5 + oz * .9);
    patch.rotation.z = Math.sin(tt * .03) * .06;
    // 符文脉动
    runeRing.material.opacity = .16 + Math.sin(tt * 1.3) * .045 + Math.sin(tt * 3.7) * .012;
    runeRing.rotation.z += dt * .018;
    // 水洼倒影微动
    out.lanternLight.intensity = 6.2 + Math.sin(tt * 7.1) * .5 + Math.sin(tt * 13.3) * .25;
  };
  return out;
}
