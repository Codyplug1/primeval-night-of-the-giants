// Dinosaurs: species, variants, herds, packs, stalkers, giants, pterosaur flocks
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { ctx, SIZE, START, groundY, biomeAt, waterAt, lavaAt, mulberry, collide } from './core.js';

// real_* = realistic textured models (CC BY 4.0), hd_* = Quaternius (CC0) welded + subdivided in Blender
const FILES = { trex: 'real_trex', tyrant: 'real_tyrant', raptor: 'skin_raptor', trike: 'skin_trike', stego: 'skin_stego', para: 'skin_para', apato: 'skin_apato' };
const REAL = { trex: true, tyrant: true, raptor: true, trike: true, stego: true, para: true, apato: true }; // all textured now
// len = body length in meters; walk/run in m/s; stride = meters per footstep (for ground thuds)
export const SPECIES = [
  { key: 'trex',   name: 'Tyrannosaurus',   model: 'trex',   len: 13,  walk: 2.4, run: 8,   beh: 'stalker', biomes: { jungle: 1, plains: 1 }, group: [1, 1], groups: 9,  tint: [0.85, 0.8, 0.75], stripe: 0.35, step: 3.2, shake: 0.5, info: 'The tyrant king. It will come close to look at you. Stand still.' },
  { key: 'tyrant', name: 'Ash Tyrant',      model: 'tyrant', len: 16,  walk: 2.6, run: 8,   beh: 'stalker', biomes: { volc: 1, high: 0.5 }, group: [1, 1], groups: 4, tint: [0.42, 0.36, 0.34], stripe: 0.8, step: 3.8, shake: 0.8, info: 'Bigger, darker, scarred by the volcano. It lives where nothing else will.' },
  { key: 'raptor', name: 'Velociraptor',    model: 'raptor', len: 2.3, walk: 2.2, run: 10,  beh: 'pack',    biomes: { jungle: 1 }, group: [4, 7], groups: 16, tint: [0.9, 0.85, 0.8], stripe: 0.6, info: 'Small, fast, curious. They circle. They whisper to each other.' },
  { key: 'utah',   name: 'Utahraptor',      model: 'raptor', len: 6.5, walk: 2.4, run: 9,   beh: 'pack',    biomes: { jungle: 0.6, high: 1 }, group: [2, 3], groups: 8, tint: [0.5, 0.45, 0.5], stripe: 0.9, info: 'The raptor grown huge. Feathered shadows in the highlands.' },
  { key: 'trike',  name: 'Triceratops',     model: 'trike',  len: 9,   walk: 1.6, run: 6,   beh: 'herd',    biomes: { plains: 1, jungle: 0.4 }, group: [3, 6], groups: 12, tint: [1, 0.95, 0.9], stripe: 0.2, step: 2.4, shake: 0.12, info: 'Three horns and a frill. They form a wall when afraid.' },
  { key: 'stego',  name: 'Stegosaurus',     model: 'stego',  len: 9,   walk: 1.3, run: 4.5, beh: 'herd',    biomes: { jungle: 0.8, high: 0.8 }, group: [2, 4], groups: 10, tint: [0.9, 1, 0.85], stripe: 0.3, step: 2.2, shake: 0.12, info: 'Plates along its back catch the moonlight. Slow, calm, armed.' },
  { key: 'para',   name: 'Parasaurolophus', model: 'para',   len: 10,  walk: 1.8, run: 7,   beh: 'herd',    biomes: { swamp: 1, plains: 0.6 }, group: [5, 9], groups: 12, tint: [0.95, 1, 1], stripe: 0.5, step: 2.4, shake: 0.08, info: 'Their crests sing low notes across the water at night.' },
  { key: 'apato',  name: 'Apatosaurus',     model: 'apato',  len: 23,  walk: 1.8, run: 3.4, beh: 'giant',   biomes: { plains: 1, swamp: 0.8 }, group: [3, 5], groups: 8, tint: [0.9, 0.9, 0.9], stripe: 0.15, step: 3.5, shake: 0.35, info: 'A walking hill. The ground answers every step.' },
  { key: 'titan',  name: 'Titanosaur',      model: 'apato',  len: 40,  walk: 2.3, run: 3.0, beh: 'giant',   biomes: { plains: 0.8, high: 1 }, group: [1, 2], groups: 5, tint: [0.45, 0.5, 0.58], stripe: 0.4, step: 6, shake: 0.9, info: 'The largest thing that ever walked. You will feel it before you see it.' },
  { key: 'ptero',  name: 'Pteranodon',      model: null,     len: 7,   beh: 'flock', groups: 14, info: 'Silent wings against the moon.' },
];
export const fauna = { groups: [], species: SPECIES, cb: {} };

export async function loadFauna(manager) {
  const GL = new GLTFLoader(manager);
  const models = {};
  await Promise.all(Object.entries(FILES).map(async ([k, f]) => { models[k] = await GL.loadAsync(`assets/dinos/${f}.glb`); }));
  for (const k in models) {
    const g = models[k]; g.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g.scene);
    g.extentZ = box.max.z - box.min.z; g.minY = box.min.y;
    { // lowest vertex in rest pose (feet) and the head's vertices, measured in world space
      let minY = Infinity; const headPts = []; const v = new THREE.Vector3();
      g.scene.traverse(o => {
        if (!o.isSkinnedMesh) return;
        const pos = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
        const hi = o.skeleton.bones.findIndex(b => /head/i.test(b.name) && !/end|top|tip/i.test(b.name));
        for (let i = 0; i < pos.count; i++) {
          o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); if (v.y < minY) minY = v.y; // skeleton-aware rest pose
          if (hi >= 0 && si) for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hi && sw.getComponent(i, k) > 0.5) { headPts.push(v.clone()); break; }
        }
        if (hi >= 0 && !g.headBone) g.headBone = o.skeleton.bones[hi].name;
      });
      { // foot bones + distance from bone to sole (rest pose)
        // feet = bones that actually deform the lowest vertices (ignores IK/helper bones that don't move the mesh)
        const cnt = new Map();
        g.scene.traverse(o => { if (!o.isSkinnedMesh) return; const pos = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
          for (let i = 0; i < pos.count; i++) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld);
            if (v.y > minY + (g.extentZ * 0.025)) continue;
            let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
            const b = o.skeleton.bones[bi]; cnt.set(b, (cnt.get(b) || 0) + 1); } });
        let feet = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(e => e[0]);
        g.footBones = feet.map(b => b.name);
        g.footPad = Math.min(...feet.map(b => b.getWorldPosition(new THREE.Vector3()).y)) - minY;
      }
      // the rest pose can differ from real poses: measure the feet while idle/walk actually play
      const sole = new Map();
      { const mx = new THREE.AnimationMixer(g.scene); let lowest = Infinity;
        for (const clip of g.animations.filter(a => /idle|walk/i.test(a.name) && !/look|back/i.test(a.name)).slice(0, 2)) {
          const a = mx.clipAction(clip); a.play();
          for (let s = 0; s < 8; s++) { a.time = clip.duration * s / 8; mx.update(0); g.scene.updateMatrixWorld(true);
            let fm = Infinity; const low = []; g.scene.traverse(o => { if (!o.isSkinnedMesh) return; const pos = o.geometry.attributes.position;
              const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
              for (let i = 0; i < pos.count; i += 2) {
                let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
                if (/head|neck|horn|jaw|tail|spine|chest|hip|pelvis|body|root|skull|crest|plate/i.test(o.skeleton.bones[bi].name)) continue; // soles = legs/feet only
                o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); if (v.y < fm) fm = v.y; low.push([v.y, o.name, i]); } });
            low.sort((a, b) => a[0] - b[0]); for (const e of low.slice(0, 3)) sole.set(e[1] + ':' + e[2], { mesh: e[1], i: e[2] });
            lowest = Math.min(lowest, fm); }
          a.stop(); }
        mx.stopAllAction(); mx.uncacheRoot(g.scene);
        g.scene.traverse(o => { if (o.isSkinnedMesh) o.skeleton.pose(); }); g.scene.updateMatrixWorld(true); // back to rest pose for eye placement
        if (isFinite(lowest)) minY = lowest; }
      g.sole = [...sole.values()].slice(0, 24);
      if (isFinite(minY)) g.minY = minY;
      if (headPts.length > 20 && g.headBone) {
        const hb = new THREE.Box3().setFromPoints(headPts), sz = hb.getSize(new THREE.Vector3());
        const bone = g.scene.getObjectByName(g.headBone);
        g.eyes = [-1, 1].map(sd => bone.worldToLocal(new THREE.Vector3(hb.min.x + sz.x * (0.5 + sd * 0.36), hb.min.y + sz.y * 0.68, hb.max.z - sz.z * 0.3)));
        g.eyeR = Math.max(sz.x, sz.z) * 0.055;
        g.eyeScale = bone.getWorldScale(new THREE.Vector3()).x;
      }
    }
    const pick = (...ns) => { for (const n of ns) { const c = g.animations.find(a => a.name.toLowerCase() === n.toLowerCase() || a.name.toLowerCase().endsWith('_' + n.toLowerCase())); if (c) return c; } return null; };
    g.clips = { idle: pick('Idle', 'Look around'), walk: pick('Walk', 'run'), run: pick('Run', 'Walk'), attack: pick('Attack', 'roar', 'Intro', 'Look around') };
    g.walkFromRun = !g.animations.some(a => /walk/i.test(a.name)); // tyrant only has a run cycle
    g.real = !!REAL[k];
    g.scene.traverse(o => { if (o.isMesh && g.real) o.geometry.computeBoundingSphere(); });
  }
  fauna.models = models;
  try { fauna.strides = await (await fetch('assets/dinos/strides.json')).json(); } catch (e) { fauna.strides = {}; }
}

// scaly-skin + tint material per species
function skinMaterial(src, sp, unitsPerM, real) {
  const m = src.clone();
  m.color.multiply(new THREE.Color(...sp.tint));
  m.metalness = 0;
  if (real) { m.roughness = Math.min(m.roughness ?? 0.7, 0.7); return m; } // realistic texture: keep it, only tint
  m.roughness = 0.55;
  m.onBeforeCompile = sh => {
    sh.uniforms.uF = { value: unitsPerM ? 1 / (0.22 * unitsPerM) : 1 };
    sh.uniforms.uStripe = { value: sp.stripe || 0 };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObjP; varying float vUpN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position;')
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvUpN = normalize(mat3(modelMatrix) * objectNormal).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vObjP; varying float vUpN; uniform float uF; uniform float uStripe;
      float hs3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float vn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hs3(i), hs3(i + vec3(1,0,0)), f.x), mix(hs3(i + vec3(0,1,0)), hs3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hs3(i + vec3(0,0,1)), hs3(i + vec3(1,0,1)), f.x), mix(hs3(i + vec3(0,1,1)), hs3(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 sp = vObjP * uF;
        float aa = 1.0 - smoothstep(0.25, 0.9, length(fwidth(sp)));   // fade fine scales with distance (no shimmer)
        float aa2 = 1.0 - smoothstep(0.25, 0.9, length(fwidth(sp * 0.3)));
        float bh = mix(0.5, vn3(sp) * 0.65 + vn3(sp * 2.7) * 0.35, aa);
        float stripes = smoothstep(0.55, 0.75, sin(vObjP.z * uF * 0.18 + vn3(sp * 0.15) * 4.0) * 0.5 + 0.5) * uStripe;
        float shade = mix(0.7, 1.45, smoothstep(0.35, -0.7, vUpN));          // dark back, pale belly
        float mottle = 0.72 + 0.5 * vn3(sp * 0.07) + 0.15 * vn3(sp * 0.3);  // big skin patches
        float wrinkle = mix(1.0, 0.8 + 0.4 * vn3(sp * vec3(0.6, 3.5, 0.6)), aa2);
        float soft = 0.82 + 0.36 * vn3(sp * 0.045) + 0.1 * vn3(sp * 0.16);
        diffuseColor.rgb *= shade * soft * (1.0 - stripes * 0.15) * vec3(1.1, 1.0, 0.84);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float dhx = dFdx(bh), dhy = dFdy(bh);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
          vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
          normal = normalize(abs(det) * normal - grad * 0.22 * aa); }`);
  };
  return m;
}

const eyeGeo = new THREE.SphereGeometry(1, 12, 8);
const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0a0604, roughness: 0.08, metalness: 0.2, emissive: new THREE.Color(0.9, 0.55, 0.12), emissiveIntensity: 0.35 }); // night eyeshine
const REAL_EYES = { trex: true, tyrant: true }; // these already have modeled eyes
const _fv = new THREE.Vector3();
const pools = {};   // species key -> idle dino objects
const matCache = {};
function makeDino(sp) {
  const pool = pools[sp.key] || (pools[sp.key] = []);
  if (pool.length) { const d = pool.pop(); d.root.visible = true; return d; }
  const base = fauna.models[sp.model];
  const o = SkeletonUtils.clone(base.scene);
  const unitsPerM = base.extentZ / sp.len, s = 1 / unitsPerM;
  const mc = matCache[sp.key] || (matCache[sp.key] = new Map());
  o.traverse(c => {
    if (c.isMesh) {
      c.castShadow = ctx.G.shadows; c.receiveShadow = true; c.frustumCulled = false;
      const conv = mm => { if (!mc.has(mm)) mc.set(mm, skinMaterial(mm, sp, unitsPerM, base.real)); return mc.get(mm); };
      c.material = Array.isArray(c.material) ? c.material.map(conv) : conv(c.material);
    }
  });
  o.scale.setScalar(s);
  o.position.y = -base.minY * s + 0.02;   // feet on the ground, not inside it
  if (base.eyes && !base.real_noEyes && !REAL_EYES[sp.model]) {
    const bone = o.getObjectByName(base.headBone);
    if (bone) for (const p of base.eyes) { const e = new THREE.Mesh(eyeGeo, eyeMat); e.position.copy(p); e.scale.setScalar(base.eyeR / base.eyeScale); bone.add(e); }
  }
  const root = new THREE.Group(); root.add(o); world_scene.add(root);
  const mixer = new THREE.AnimationMixer(o);
  const acts = {}; for (const k in base.clips) if (base.clips[k]) acts[k] = mixer.clipAction(base.clips[k]);
  if (acts.attack) { acts.attack.setLoop(THREE.LoopOnce); acts.attack.clampWhenFinished = true; }
  const feet = (base.footBones || []).map(n => o.getObjectByName(n)).filter(Boolean);
  const sole = (base.sole || []).map(e => ({ mesh: o.getObjectByName(e.mesh), i: e.i })).filter(e => e.mesh && e.mesh.isSkinnedMesh);
  const d = { sp, root, model: o, mixer, acts, feet, sole, footPad: (base.footPad || 0) * s, walkMul: base.walkFromRun ? 0.42 : 1, cur: null, heading: 0, speed: 0, radius: sp.len * 0.18, oneShot: 0, stepT: 0, pos: root.position };
  play(d, 'idle'); return d;
}
function play(d, name, fade = 0.35) {
  if (d.cur === name || !d.acts[name]) return;
  const next = d.acts[name]; next.reset().setEffectiveWeight(1).play();
  if (d.cur && d.acts[d.cur]) d.acts[d.cur].crossFadeTo(next, fade, false);
  d.cur = name;
}
function release(d) { d.root.visible = false; d.cur = null; d.mixer.stopAllAction(); play(d, 'idle', 0); pools[d.sp.key].push(d); }

let world_scene;
export function buildFauna(scene, callbacks) {
  world_scene = scene; fauna.cb = callbacks;
  // match ground speed to leg speed: speed = natural clip speed x timeScale (timeScale kept between 0.6 and 1.8)
  const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
  for (const sp of SPECIES) {
    if (!sp.model) continue; const g = fauna.models[sp.model], st = fauna.strides[sp.model] || {}, upm = g.extentZ / sp.len;
    const nat = (clip, fac) => { const e = clip && st[clip.name]; return e && e.speed > 0.01 ? e.speed * fac / upm : 0; };
    const nw = nat(g.clips.walk, /walk/i.test(g.clips.walk?.name || '') ? 0.83 : 1.43), nr = nat(g.clips.run, 1.43);
    if (nw > 0.05) { sp.natWalk = nw; sp.walk = nw * clampN(sp.walk / nw, 0.6, 1.8); }
    if (nr > 0.05) { sp.natRun = nr; sp.run = Math.max(sp.walk * 1.5, nr * clampN(sp.run / nr, 0.6, 1.8)); }
    console.log('SPEED', sp.key, 'walk', sp.walk.toFixed(2), 'nat', (sp.natWalk || 0).toFixed(2), 'run', sp.run.toFixed(2), 'nat', (sp.natRun || 0).toFixed(2));
  }
  const rnd = mulberry(31337), mul = ctx.G.dinoMul;
  for (const sp of SPECIES) {
    const n = Math.max(1, Math.round(sp.groups * mul));
    for (let i = 0; i < n; i++) {
      let x, z, ok = false;
      for (let t = 0; t < 400 && !ok; t++) {
        x = (rnd() - 0.5) * (SIZE - 500); z = (rnd() - 0.5) * (SIZE - 500);
        if (sp.beh === 'flock') { ok = true; break; }
        const h = groundY(x, z), b = biomeAt(x, z, h), w = waterAt(x, z);
        if ((w !== null && h < w - 0.5) || lavaAt(x, z) !== null || Math.hypot(x - START.x, z - START.z) < 160) continue;
        let score = 0; for (const k in sp.biomes) score += b[k] * sp.biomes[k];
        ok = score > 0.45 + rnd() * 0.3;
      }
      fauna.groups.push(newGroup(sp, x, z, rnd));
    }
  }
  // scripted first sights near the camp: a parasaur herd at the lake, giants crossing the plains
  const P = SPECIES.find(s => s.key === 'para'), Ap = SPECIES.find(s => s.key === 'apato'), R = SPECIES.find(s => s.key === 'raptor');
  fauna.groups.push(newGroup(P, 330, 340, rnd), newGroup(Ap, 380, -120, rnd), newGroup(R, -60, 300, rnd));
  if (sp_ptero()) { /* flocks created in newGroup */ }
}
function sp_ptero() { return true; }
function newGroup(sp, x, z, rnd) {
  const size = sp.group ? sp.group[0] + Math.floor(rnd() * (sp.group[1] - sp.group[0] + 1)) : 3 + Math.floor(rnd() * 5);
  const g = { sp, x, z, tx: x, tz: z, state: 'graze', timer: 5 + rnd() * 20, size, members: null, offsets: [], cool: 0, alt: 70 + rnd() * 80, ang: rnd() * 6.28, rad: 90 + rnd() * 160, home: { x, z } };
  for (let i = 0; i < size; i++) { const a = rnd() * 6.28, r = sp.len * (0.8 + rnd() * 1.6) * (i ? 1 : 0); g.offsets.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, ph: rnd() * 6.28 }); }
  return g;
}
function pickTarget(g, range) {
  for (let t = 0; t < 12; t++) {
    const x = g.home.x + (Math.random() - 0.5) * range * 2, z = g.home.z + (Math.random() - 0.5) * range * 2;
    if (Math.abs(x) > SIZE / 2 - 250 || Math.abs(z) > SIZE / 2 - 250) continue;
    const h = groundY(x, z), w = waterAt(x, z);
    if (w !== null && h < w - 1.2) continue; if (lavaAt(x, z) !== null) continue;
    g.tx = x; g.tz = z; return;
  }
}

// ------------------------------------------------------------ pterosaurs (procedural)
const pteroMat = new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.8, side: THREE.DoubleSide });
function makePtero() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.8, 6), pteroMat); body.rotation.x = Math.PI / 2; g.add(body);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.2, 5), pteroMat); head.rotation.x = Math.PI / 2; head.position.z = 1.3; g.add(head);
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.9, 4), pteroMat); crest.rotation.x = -Math.PI / 2 - 0.3; crest.position.set(0, 0.1, 0.45); g.add(crest);
  const wing = side => {
    const w = new THREE.Group(); w.position.x = side * 0.15; g.add(w);
    const sh = new THREE.Shape(); sh.moveTo(0, 0.5); sh.lineTo(1.8 * side, 0.3); sh.lineTo(1.8 * side, -0.5); sh.lineTo(0, -0.7);
    const inner = new THREE.Mesh(new THREE.ShapeGeometry(sh), pteroMat); inner.rotation.x = -Math.PI / 2; w.add(inner);
    const o = new THREE.Group(); o.position.x = 1.8 * side; w.add(o);
    const sh2 = new THREE.Shape(); sh2.moveTo(0, 0.3); sh2.lineTo(1.7 * side, 0.1); sh2.lineTo(0, -0.5);
    const outer = new THREE.Mesh(new THREE.ShapeGeometry(sh2), pteroMat); outer.rotation.x = -Math.PI / 2; o.add(outer);
    return { w, o };
  };
  const L = wing(1), R = wing(-1);
  g.userData = { L, R, ph: Math.random() * 6.28 };
  world_scene.add(g); return g;
}

// ------------------------------------------------------------ update
const ACT = () => ({ low: 300, high: 420, beast: 520 }[ctx.gfxName]);
const discovered = new Set();
export function setDiscovered(list) { list.forEach(k => discovered.add(k)); }
export function updateFauna(dt, t, player, frame) {
  const act = ACT();
  for (const g of fauna.groups) {
    const sp = g.sp;
    const dP = Math.hypot(g.x - player.x, g.z - player.z);
    const range = sp.beh === 'giant' ? act * 2.3 : sp.beh === 'flock' ? act * 2.5 : act;
    // activation
    if (!g.members && dP < range) {
      g.members = [];
      for (let i = 0; i < g.size; i++) {
        const m = sp.beh === 'flock' ? { ptero: makePtero(), pos: new THREE.Vector3() } : makeDino(sp);
        const o = g.offsets[i];
        if (!m.ptero) { m.pos.set(g.x + o.x, groundY(g.x + o.x, g.z + o.z), g.z + o.z); m.heading = Math.random() * 6.28; }
        g.members.push(m);
      }
    } else if (g.members && dP > range * 1.15) {
      for (const m of g.members) m.ptero ? (world_scene.remove(m.ptero)) : release(m);
      g.members = null;
    }
    // group brain (runs for every group, cheap)
    g.timer -= dt; g.cool -= dt;
    if (sp.beh === 'flock') { g.ang += dt * (14 / g.rad); g.x = g.home.x + Math.cos(g.ang) * g.rad; g.z = g.home.z + Math.sin(g.ang) * g.rad; }
    else {
      if (sp.beh === 'herd' && dP < 35 && g.state !== 'flee') { g.state = 'flee'; g.timer = 12; const dx = g.x - player.x, dz = g.z - player.z, d = Math.hypot(dx, dz) || 1; g.tx = g.x + dx / d * 140; g.tz = g.z + dz / d * 140; fauna.cb.onAlarm?.(g); }
      if (sp.beh === 'pack' && g.state !== 'circle' && g.state !== 'leave' && dP < 55 && g.cool <= 0) { g.state = 'circle'; g.timer = 16 + Math.random() * 10; }
      if (sp.beh === 'stalker' && g.state !== 'stalk' && g.state !== 'roar' && g.state !== 'leave' && dP < 80 && g.cool <= 0) { g.state = 'stalk'; g.timer = 30; }
      if (g.timer <= 0) {
        if (g.state === 'graze') { g.state = 'travel'; g.timer = 25 + Math.random() * 30; pickTarget(g, sp.beh === 'giant' ? 600 : 350); }
        else if (g.state === 'circle' || g.state === 'roar' || g.state === 'stalk') { g.state = 'leave'; g.timer = 40; g.cool = 90; const dx = g.x - player.x, dz = g.z - player.z, d = Math.hypot(dx, dz) || 1; g.tx = g.x + dx / d * 250; g.tz = g.z + dz / d * 250; }
        else { g.state = 'graze'; g.timer = 10 + Math.random() * 25; }
      }
      let spd = 0;
      if (g.state === 'travel') spd = sp.walk; else if (g.state === 'flee') spd = sp.run * 0.85; else if (g.state === 'leave') spd = sp.walk * 1.4;
      else if (g.state === 'stalk') { g.tx = player.x; g.tz = player.z; spd = dP > 22 ? sp.walk * 1.3 : 0; if (dP <= 22) { g.state = 'roar'; g.timer = 4.5; g.roared = false; } }
      else if (g.state === 'circle') { g.tx = player.x; g.tz = player.z; spd = 0; }
      if (spd > 0) {
        const dx = g.tx - g.x, dz = g.tz - g.z, d = Math.hypot(dx, dz);
        if (d > 3) { g.x += dx / d * spd * dt; g.z += dz / d * spd * dt; } else if (g.state !== 'stalk') g.timer = Math.min(g.timer, 0.1);
      }
    }
    if (!g.members) continue;
    // members
    if (sp.beh === 'flock') {
      g.members.forEach((m, i) => {
        const o = g.offsets[i], p = m.ptero, u = p.userData;
        const ang = g.ang + o.x * 0.002, h = Math.max(groundY(g.x, g.z), 0) + g.alt + o.z * 0.3 + Math.sin(t * 0.3 + o.ph) * 6;
        const x = g.home.x + Math.cos(ang) * (g.rad + o.x), z = g.home.z + Math.sin(ang) * (g.rad + o.x);
        p.position.set(x, h, z);
        p.rotation.set(0, -ang, 0); p.rotateY(Math.PI); p.rotateZ(-0.35);
        const flap = Math.sin(t * 4 + u.ph) > 0.4 ? Math.sin(t * 9 + u.ph) * 0.7 : 0.05;
        u.L.w.rotation.z = flap; u.R.w.rotation.z = -flap; u.L.o.rotation.z = flap * 0.6; u.R.o.rotation.z = -flap * 0.6;
        p.scale.setScalar(1.1);
      });
      if (dP < 250 && !discovered.has('ptero')) { discovered.add('ptero'); fauna.cb.onDiscover?.(sp); }
      continue;
    }
    g.members.forEach((m, i) => {
      const o = g.offsets[i];
      let tx, tz, want;
      if (g.state === 'circle') {
        const a = t * 0.35 + i / g.size * Math.PI * 2, R = 11 + (i % 3) * 3;
        tx = player.x + Math.cos(a) * R; tz = player.z + Math.sin(a) * R; want = sp.walk * 2;
      } else {
        const wob = Math.sin(t * 0.1 + o.ph) * sp.len * 0.3;
        tx = g.x + o.x + wob; tz = g.z + o.z - wob;
        want = g.state === 'flee' ? sp.run : g.state === 'leave' ? sp.walk * 1.4 : g.state === 'travel' || g.state === 'stalk' ? sp.walk : 0;
      }
      const dx = tx - m.pos.x, dz = tz - m.pos.z, d = Math.hypot(dx, dz);
      if (d > 1.5) {
        const th = Math.atan2(dx, dz); let dh = th - m.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        const turn = Math.max(-1, Math.min(1, dh)) * dt * (sp.len > 15 ? 0.6 : 2.2); m.heading += turn; m.turnRate = Math.abs(turn) / Math.max(dt, 1e-4);
        want = Math.max(want, Math.min(sp.walk * (d > sp.len ? 1.2 : 0.6), d));
      } else want = 0;
      if ((g.state === 'roar' || (g.state === 'circle' && m.oneShot > 0))) {
        const th = Math.atan2(player.x - m.pos.x, player.z - m.pos.z); let dh = th - m.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); m.heading += dh * Math.min(1, dt * 3);
        if (g.state === 'roar') want = 0;
      }
      m.speed += (want - m.speed) * Math.min(1, dt * 2);
      // pick a gait, then derive the real ground speed from the animation (no sliding between steps)
      { const nw = sp.natWalk || sp.walk, nr = sp.natRun || sp.run;
        if (m.speed < 0.08) { if ((m.turnRate || 0) > 0.25) { m.gait = 'walk'; m.move = nw * 0.15; m.ts = 0.45; } else { m.gait = 'idle'; m.move = 0; } m.turnRate = 0; }
        else if (m.speed <= nw * 1.6 || !m.acts.run) { m.gait = 'walk'; m.move = Math.min(m.speed, nw * 1.6); m.ts = Math.max(0.35, m.move / nw); }
        else { m.gait = 'run'; m.move = Math.max(nr * 0.6, Math.min(m.speed, nr * 1.6)); m.ts = m.move / nr; } }
      { const ox = m.pos.x, oz = m.pos.z, oy = groundY(ox, oz);
        m.pos.x += Math.sin(m.heading) * m.move * dt; m.pos.z += Math.cos(m.heading) * m.move * dt;
        const step = Math.hypot(m.pos.x - ox, m.pos.z - oz);
        if (step > 1e-4 && (groundY(m.pos.x, m.pos.z) - oy) / step > 0.75) { m.pos.x = ox; m.pos.z = oz; m.speed *= 0.5; if (g.state === 'travel') g.timer = Math.min(g.timer, 0.2); } }
      // keep group members apart
      for (const n of g.members) if (n !== m) { const ex = m.pos.x - n.pos.x, ez = m.pos.z - n.pos.z, ed = Math.hypot(ex, ez), mind = (m.radius + n.radius) * 1.3; if (ed < mind && ed > 1e-3) { const pu = Math.min(1, dt * 0.8) * (mind - ed); m.pos.x += ex / ed * pu; m.pos.z += ez / ed * pu; } } // gentle, no sideways sliding
      const gy = groundY(m.pos.x, m.pos.z); const w = waterAt(m.pos.x, m.pos.z);
      m.pos.y = gy;
      m.root.rotation.y = m.heading;
      const ahead = groundY(m.pos.x + Math.sin(m.heading) * sp.len * 0.4, m.pos.z + Math.cos(m.heading) * sp.len * 0.4);
      const behind = groundY(m.pos.x - Math.sin(m.heading) * sp.len * 0.4, m.pos.z - Math.cos(m.heading) * sp.len * 0.4);
      // align the body with the slope front/back AND sideways so the feet meet the ground from any angle
      const sx = Math.cos(m.heading), sz = -Math.sin(m.heading), wd = Math.max(1, sp.len * 0.18);
      const left = groundY(m.pos.x - sx * wd, m.pos.z - sz * wd), right = groundY(m.pos.x + sx * wd, m.pos.z + sz * wd);
      const tp = Math.max(-0.4, Math.min(0.4, -Math.atan2(ahead - behind, sp.len * 0.8)));
      const tr = Math.max(-0.3, Math.min(0.3, Math.atan2(right - left, wd * 2)));
      m.pitch = (m.pitch || 0) + (tp - (m.pitch || 0)) * Math.min(1, dt * 3);
      m.roll = (m.roll || 0) + (tr - (m.roll || 0)) * Math.min(1, dt * 3);
      m.root.rotation.order = 'YXZ'; m.root.rotation.x = m.pitch; m.root.rotation.z = m.roll;
      // animation
      m.oneShot -= dt;
      if (g.state === 'roar' && !g.roared && i === 0) { g.roared = true; m.oneShot = 3; play(m, 'attack', 0.25); m.acts.attack.timeScale = 0.8; fauna.cb.onRoar?.(m.pos, sp); }
      else if (g.state === 'circle' && m.oneShot <= 0 && Math.random() < dt * 0.25) { m.oneShot = 1.4; play(m, 'attack', 0.2); fauna.cb.onScreech?.(m.pos, sp); }
      if (m.oneShot <= 0) {
        if (m.gait === 'run') { play(m, 'run', 0.45); m.acts.run.timeScale = m.ts; }
        else if (m.gait === 'walk') { play(m, 'walk', 0.45); m.acts.walk.timeScale = m.ts; }
        else play(m, 'idle', 0.6);
      }
      const dist = Math.hypot(m.pos.x - player.x, m.pos.z - player.z);
      const full = ctx.gfxName === 'low' ? 160 : 320;
      if (dist < full || frame % 2 === 0) m.mixer.update(dist < full ? dt : dt * 2);
      if (m.sole.length && dist < 260) { // foot planting: the lowest sole vertex touches the ground, whatever the animation does
        m.root.updateMatrixWorld(true); let fy = Infinity;
        for (const e of m.sole) { e.mesh.getVertexPosition(e.i, _fv); _fv.applyMatrix4(e.mesh.matrixWorld); if (_fv.y < fy) fy = _fv.y; }
        const err = (gy + 0.03) - fy;
        m.model.position.y += err * Math.min(1, dt * 5); // smooth, no jitter
      }
      // footsteps of the big ones
      if (sp.step && m.move > 0.3) { m.stepT -= m.move * dt; if (m.stepT <= 0) { m.stepT = sp.step; fauna.cb.onStep?.(m.pos, sp, dist); } }
      // push the player out of the body
      const pr = m.radius + 0.6;
      if (dist < pr) { const ux = (player.x - m.pos.x) / (dist || 1), uz = (player.z - m.pos.z) / (dist || 1); player.x = m.pos.x + ux * pr; player.z = m.pos.z + uz * pr; }
      if (!discovered.has(sp.key) && dist < (sp.len > 15 ? 160 : 60)) { discovered.add(sp.key); fauna.cb.onDiscover?.(sp); }
    });
  }
}
export function nearestDino(p, maxD) {
  let best = null, bd = maxD;
  for (const g of fauna.groups) if (g.members && g.sp.beh !== 'flock') for (const m of g.members) { const d = Math.hypot(m.pos.x - p.x, m.pos.z - p.z); if (d < bd) { bd = d; best = m; } }
  return best;
}
