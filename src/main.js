import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GFX, ctx, START, LANDMARKS, HALF, SIZE, groundY, waterAt, lavaAt, collide, biomeAt } from './core.js';
import { world, loadWorldAssets, buildWorld, updateWorld, updateTiles, MOON_DIR, mapImage } from './world.js';
import { fauna, SPECIES, loadFauna, buildFauna, updateFauna, nearestDino, setDiscovered } from './fauna.js';

const $ = id => document.getElementById(id);
const SAVE = 'pn_save';
let gfxName = localStorage.getItem('pn_gfx') || 'high';
const save0 = JSON.parse(localStorage.getItem(SAVE) || 'null');
function markGfx() { document.querySelectorAll('.gfx').forEach(b => b.classList.toggle('on', b.dataset.g === gfxName)); }
markGfx(); if (save0) $('bContinue').style.display = '';
let started = false;
document.querySelectorAll('.gfx').forEach(b => b.onclick = () => {
  gfxName = b.dataset.g; localStorage.setItem('pn_gfx', gfxName); markGfx();
  if (started) { saveGame(); localStorage.setItem('pn_resume', '1'); location.reload(); }
});
$('bNew').onclick = () => start(null);
$('bContinue').onclick = () => start(save0);
const autoQ = new URLSearchParams(location.search);
if (autoQ.get('auto')) { gfxName = autoQ.get('auto'); setTimeout(() => start(null), 50); }
else if (localStorage.getItem('pn_resume') && save0) { localStorage.removeItem('pn_resume'); setTimeout(() => start(save0), 50); }

let renderer, scene, camera, composer, bokeh, grade, clock, moonLight, lantern, lanternLight, pool = [];
let player, state;
const keys = {};
let yaw = Math.PI * 0.8, pitch = -0.12, camDist = 5.5;
let cinemaSnap = true;
let camMode = 'follow', letterbox = false, hudHidden = false, slowmo = 0, shake = 0, frame = 0;

// ------------------------------------------------------------ start / loading
async function start(data) {
  if (started) return; started = true;
  $('menu').style.display = 'none'; $('loading').style.display = 'flex';
  ctx.gfxName = gfxName; ctx.G = GFX[gfxName];
  const G = ctx.G;
  const manager = new THREE.LoadingManager();
  manager.onProgress = (u, l, t) => { $('lbar').style.width = Math.round(l / t * 100) + '%'; $('ltext').textContent = `Loading the world… ${l}/${t}`; };
  renderer = new THREE.WebGLRenderer({ antialias: !G.bloom, powerPreference: 'high-performance' }); // Low: native MSAA (no post chain)
  renderer.setPixelRatio(G.pr); renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.4;
  renderer.shadowMap.enabled = G.shadows; renderer.shadowMap.type = gfxName === 'beast' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.2, G.far);
  clock = new THREE.Clock();
  try {
    const [A, , hero] = await Promise.all([loadWorldAssets(manager), loadFauna(manager), new GLTFLoader(manager).loadAsync('assets/chars/Rogue_Hooded.glb')]);
    $('ltext').textContent = 'Growing the jungle…'; await new Promise(r => setTimeout(r, 30));
    buildWorld(scene, A);
    buildLights(A);
    buildPlayer(hero, A, data);
    buildFauna(scene, { onDiscover, onRoar, onScreech, onStep, onAlarm });
    if (data?.species) setDiscovered(data.species);
    buildPost();
    renderer.compile(scene, camera);
  } catch (e) { console.error(e); $('ltext').textContent = 'Error: ' + e.message; return; }
  $('loading').style.display = 'none'; $('hud').style.display = 'block';
  setupInput();
  addEventListener('resize', onResize);
  intro(!data);
  if (autoQ.get('pos')) { // test hook: ?auto=high&pos=x,z&yaw=a
    const [x, z] = autoQ.get('pos').split(',').map(Number); player.pos.set(x, groundY(x, z), z); player.sitting = false; pplay('Idle', 0);
    camMode = 'follow'; letterbox = false; yaw = Number(autoQ.get('yaw') || 0); pitch = Number(autoQ.get('pitch') || -0.1); camDist = Number(autoQ.get('dist') || 6);
    $('card').style.display = 'none'; $('help').style.display = 'none';
    if (autoQ.get('cam') === 'cinema') { camMode = 'cinema'; }
    if (autoQ.get('bright')) { renderer.toneMappingExposure = 6; }
    if (autoQ.get('dino')) setTimeout(() => { // stand ~N meters from the nearest dinosaur, camera facing it
      const d = nearestDino(player.pos, 900); if (!d) return; const k = Number(autoQ.get('dino')) || d.sp.len * 1.8 + 6;
      const a = Math.random() * 6.28; player.pos.set(d.pos.x + Math.cos(a) * k, 0, d.pos.z + Math.sin(a) * k); player.pos.y = groundY(player.pos.x, player.pos.z);
      yaw = Math.atan2(player.pos.x - d.pos.x, player.pos.z - d.pos.z); pitch = 0.05; camDist = 5;
    }, 2000);
    if (autoQ.get('see')) setTimeout(() => { // free camera next to the nearest dinosaur of a species
      let d = null, bd = 1e9; for (const g of fauna.groups) if (g.members && g.sp.key === autoQ.get('see')) for (const m of g.members) { const dd = m.pos.distanceTo(player.pos); if (dd < bd) { bd = dd; d = m; } }
      if (!d) { console.log('SEE none active'); return; }
      const k = d.sp.len * 1.1 + 4, a = d.heading + 0.9, tgt = d.pos.clone().setY(d.pos.y + d.sp.len * 0.22);
      camMode = 'photo'; photo.pos.set(d.pos.x + Math.sin(a) * k, 0, d.pos.z + Math.cos(a) * k); photo.pos.y = Math.max(groundY(photo.pos.x, photo.pos.z) + 1.6, tgt.y);
      const dx = tgt.x - photo.pos.x, dy = tgt.y - photo.pos.y, dz = tgt.z - photo.pos.z; photo.yaw = Math.atan2(-dx, -dz); photo.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      console.log('SEE', d.sp.key, d.pos.toArray().map(v => v.toFixed(0)), d.cur);
    }, 2500);
    setTimeout(() => { const d = nearestDino(player.pos, 600); console.log('NEAREST', d ? d.sp.key + ' at ' + d.pos.toArray().map(v => v.toFixed(0)) + ' scale ' + d.model.scale.x.toFixed(3) : 'none', 'groups', fauna.groups.filter(g => g.members).length); }, 3000);
  }
  setInterval(saveGame, 6000);
  renderer.setAnimationLoop(loop);
}

// ------------------------------------------------------------ lights
function buildLights() {
  const G = ctx.G;
  scene.add(new THREE.HemisphereLight(0x3a4e78, 0x0c0a08, 0.45));
  moonLight = new THREE.DirectionalLight(0xa9bcff, 2.3);
  if (G.shadows) {
    moonLight.castShadow = true; moonLight.shadow.mapSize.set(G.shadowRes, G.shadowRes);
    const s = G.shadowSize; Object.assign(moonLight.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 900 });
    moonLight.shadow.bias = -0.0005; moonLight.shadow.normalBias = 0.06;
  }
  scene.add(moonLight, moonLight.target);
  for (let i = 0; i < G.lights; i++) { const l = new THREE.PointLight(0xff8040, 0, 30, 2); scene.add(l); pool.push(l); }
}
const lightBasis = (() => { const d = MOON_DIR.clone(), r = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), d).normalize(), u = new THREE.Vector3().crossVectors(d, r); return { d, r, u }; })();
function updateMoonShadow(c) {
  const G = ctx.G, B = lightBasis;
  let cx = c.dot(B.r), cy = c.dot(B.u), cz = c.dot(B.d);
  if (G.shadows) { const texel = 2 * G.shadowSize / G.shadowRes; cx = Math.round(cx / texel) * texel; cy = Math.round(cy / texel) * texel; }
  const s = new THREE.Vector3().addScaledVector(B.r, cx).addScaledVector(B.u, cy).addScaledVector(B.d, cz);
  moonLight.target.position.copy(s); moonLight.position.copy(s).addScaledVector(B.d, 400);
}
let poolT = 0;
function updatePool(dt, t) {
  poolT -= dt;
  if (poolT <= 0) {
    poolT = 0.5;
    const sorted = world.lightSpots.map(s => [s, s.pos.distanceToSquared(player.pos) / (s.dist * s.dist)]).sort((a, b) => a[1] - b[1]);
    pool.forEach((l, i) => { const s = sorted[i]; if (s && s[1] < 9) { l.position.copy(s[0].pos); l.color.set(s[0].color); l.distance = s[0].dist; l.userData.s = s[0]; } else { l.userData.s = null; l.intensity = 0; } });
  }
  for (const l of pool) { const s = l.userData.s; if (s) l.intensity = s.intensity * (1 + Math.sin(t * 11 + s.pos.x) * s.flicker + Math.sin(t * 23) * s.flicker * 0.5); }
}

// ------------------------------------------------------------ player
function buildPlayer(gltf, A, data) {
  const o = gltf.scene;
  o.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; if (/Crossbow|Knife|Icosphere|Throwable|Dagger/i.test(c.name)) c.visible = false;
    c.material = c.material.clone(); c.material.color.setRGB(0.42, 0.38, 0.34); c.material.roughness = 0.9; } }); // weathered dark cloak
  const box = new THREE.Box3().setFromObject(o); const s = 1.78 / (box.max.y - box.min.y); o.scale.setScalar(s);
  const root = new THREE.Group(); root.add(o); scene.add(root);
  // leg speed from the measured clips (no foot sliding)
  const st = fauna.strides?.hero || {}, cl = (v, a, b) => Math.max(a, Math.min(b, v));
  const natW = (st.Walking_A?.speed || 1.15) * 0.83 * s, natR = (st.Running_A?.speed || 2.69) * 1.43 * s;
  const walkSpeed = natW * cl(2.3 / natW, 0.7, 1.7), runSpeed = natR * cl(5.2 / natR, 0.7, 1.8);
  console.log('HERO', 'walk', walkSpeed.toFixed(2), 'nat', natW.toFixed(2), 'run', runSpeed.toFixed(2), 'nat', natR.toFixed(2));
  const mixer = new THREE.AnimationMixer(o), acts = {};
  for (const c of gltf.animations) acts[c.name] = mixer.clipAction(c);
  for (const n of ['Jump_Start', 'Jump_Land', 'Sit_Floor_Down', 'Sit_Floor_StandUp', 'Interact', 'Cheer']) if (acts[n]) { acts[n].setLoop(THREE.LoopOnce); acts[n].clampWhenFinished = true; }
  // lantern in the left hand
  let hand = null; o.traverse(b => { if (!hand && b.isBone && /handslot\.l|hand\.l|handl|lefthand/i.test(b.name)) hand = b; });
  const lan = A.lantern.scene.clone(); const lb = new THREE.Box3().setFromObject(lan); const ls = 0.32 / (lb.max.y - lb.min.y);
  lan.scale.setScalar(ls / s); lan.traverse(c => { if (c.isMesh) { c.castShadow = false; if (/glass/i.test(c.material.name)) { c.material = c.material.clone(); c.material.emissive = new THREE.Color(1, 0.6, 0.25); c.material.emissiveIntensity = 1.1; } } });
  lanternLight = new THREE.PointLight(0xffb070, 9, 24, 1.6);
  if (ctx.G.lanternShadow) { lanternLight.castShadow = true; lanternLight.shadow.mapSize.set(512, 512); lanternLight.shadow.bias = -0.002; }
  if (hand) { hand.add(lan); lan.position.set(0, -0.15 / s, 0); } else { root.add(lan); lan.scale.setScalar(ls); lan.position.set(-0.35, 0.9, 0.1); }
  scene.add(lanternLight); lantern = lan;
  player = { root, model: o, mixer, acts, natW, natR, walkSpeed, runSpeed, cur: null, pos: root.position, vel: new THREE.Vector3(), face: 0, speed: 0, onGround: true, sitting: !data, lock: 0 };
  state = { species: data?.species || [], landmarks: data?.landmarks || [], lantern: data?.lantern ?? true };
  if (data && data.x !== undefined) player.pos.set(data.x, 0, data.z); else player.pos.set(START.x - 2.2, 0, START.z + 0.6);
  player.pos.y = groundY(player.pos.x, player.pos.z);
  player.face = data ? 0 : Math.atan2(START.x - player.pos.x, START.z - player.pos.z);
  pplay(player.sitting ? 'Sit_Floor_Idle' : 'Idle', 0);
  lanternLight.visible = state.lantern; lantern.visible = state.lantern;
}
function pplay(name, fade = 0.25) {
  const p = player; if (p.cur === name || !p.acts[name]) return;
  const n = p.acts[name]; n.reset().setEffectiveWeight(1).play();
  if (p.cur && p.acts[p.cur]) p.acts[p.cur].crossFadeTo(n, fade, false);
  p.cur = name;
}

// ------------------------------------------------------------ post processing
function buildPost() {
  const G = ctx.G;
  if (!G.bloom) return;
  const rt = new THREE.WebGLRenderTarget(innerWidth * G.pr, innerHeight * G.pr, { type: THREE.HalfFloatType, samples: G.msaa });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  if (G.gtao) { try { const ao = new GTAOPass(scene, camera, innerWidth, innerHeight); ao.blendIntensity = 0.8; composer.addPass(ao); } catch (e) { console.warn('GTAO off', e); } }
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.55, 0.8));
  bokeh = new BokehPass(scene, camera, { focus: 20, aperture: 0.00012, maxblur: 0.009 }); bokeh.enabled = false; composer.addPass(bokeh);
  composer.addPass(new OutputPass());
  grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.045 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uGrain; varying vec2 vUv;
      void main(){ vec4 c = texture2D(tDiffuse, vUv);
        float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
        c.rgb = mix(c.rgb * vec3(0.9, 1.0, 1.1), c.rgb * vec3(1.08, 1.0, 0.92), smoothstep(0.15, 0.7, l));
        vec2 d = vUv - 0.5; c.rgb *= 1.0 - dot(d, d) * 1.1;
        float n = fract(sin(dot(vUv * vec2(1931.0, 1077.0) + fract(uTime) * 91.0, vec2(12.9898, 78.233))) * 43758.5453);
        c.rgb += (n - 0.5) * uGrain;
        gl_FragColor = c; }`,
  });
  composer.addPass(grade);
}
function onResize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); if (composer) composer.setSize(innerWidth, innerHeight);
}

// ------------------------------------------------------------ audio (generated, no files)
const AU = { ac: null };
function initAudio() {
  if (AU.ac) return;
  const ac = AU.ac = new AudioContext(); const master = AU.master = ac.createGain(); master.gain.value = 0.8; master.connect(ac.destination);
  const nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  AU.noise = nb;
  const loopNoise = () => { const s = ac.createBufferSource(); s.buffer = nb; s.loop = true; s.start(); return s; };
  // insects
  const ins = loopNoise(), bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 5200; bp.Q.value = 9;
  const ig = ac.createGain(); ig.gain.value = 0.0; const lfo = ac.createOscillator(); lfo.frequency.value = 13; const lg = ac.createGain(); lg.gain.value = 0.025;
  lfo.connect(lg); lg.connect(ig.gain); lfo.start(); ins.connect(bp); bp.connect(ig); ig.connect(master); AU.insects = ig;
  // wind
  const wn = loopNoise(), lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; const wg = ac.createGain(); wg.gain.value = 0.06;
  wn.connect(lp); lp.connect(wg); wg.connect(master); AU.wind = wg;
  // campfire crackle bed
  const fc = loopNoise(), hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800; const fg = ac.createGain(); fg.gain.value = 0;
  fc.connect(hp); hp.connect(fg); fg.connect(master); AU.fire = fg;
}
function voice(pos, gainV) { // stereo pan + distance falloff
  const ac = AU.ac, g = ac.createGain(), p = ac.createStereoPanner();
  const dx = pos.x - camera.position.x, dz = pos.z - camera.position.z, dist = Math.hypot(dx, dz);
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
  p.pan.value = Math.max(-1, Math.min(1, (dx * right.x + dz * right.z) / (dist || 1)));
  g.gain.value = gainV / (1 + dist / 35);
  g.connect(p); p.connect(AU.master); return { g, dist };
}
function sRoar(pos, size) {
  if (!AU.ac) return; const ac = AU.ac, t = ac.currentTime, { g } = voice(pos, 1.2);
  const base = 75 * Math.pow(13 / size, 0.35);
  const env = ac.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(1, t + 0.35); env.gain.setValueAtTime(1, t + 1.6); env.gain.exponentialRampToValueAtTime(0.001, t + 3.2);
  const sh = ac.createWaveShaper(); const curve = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 4); } sh.curve = curve;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1100, t + 0.6); f.frequency.linearRampToValueAtTime(350, t + 3);
  for (const det of [0, 7, -5]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(base * 1.3 + det, t); o.frequency.linearRampToValueAtTime(base + det, t + 1.2); o.frequency.linearRampToValueAtTime(base * 0.7, t + 3.2); o.connect(sh); o.start(t); o.stop(t + 3.3); }
  const n = ac.createBufferSource(); n.buffer = AU.noise; const nb = ac.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = 600; nb.Q.value = 0.8; n.connect(nb); nb.connect(sh); n.start(t); n.stop(t + 3.3);
  sh.connect(f); f.connect(env); env.connect(g);
}
function sScreech(pos) {
  if (!AU.ac) return; const ac = AU.ac, t = ac.currentTime, { g } = voice(pos, 0.35);
  const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1300, t); o.frequency.exponentialRampToValueAtTime(650, t + 0.6);
  const v = ac.createOscillator(); v.frequency.value = 38; const vg = ac.createGain(); vg.gain.value = 90; v.connect(vg); vg.connect(o.frequency);
  const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 2;
  const e = ac.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(1, t + 0.05); e.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
  o.connect(f); f.connect(e); e.connect(g); o.start(t); v.start(t); o.stop(t + 0.75); v.stop(t + 0.75);
}
function sStep(pos, size) {
  if (!AU.ac) return; const ac = AU.ac, t = ac.currentTime, { g } = voice(pos, Math.min(1.5, size / 15));
  const o = ac.createOscillator(); o.frequency.setValueAtTime(55, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.4);
  const e = ac.createGain(); e.gain.setValueAtTime(1, t); e.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  o.connect(e); e.connect(g); o.start(t); o.stop(t + 0.55);
}
function sHorn(pos) {
  if (!AU.ac) return; const ac = AU.ac, t = ac.currentTime, { g } = voice(pos, 0.5);
  for (const f0 of [98, 147]) { const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * 0.94, t + 2);
    const e = ac.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(0.6, t + 0.4); e.gain.linearRampToValueAtTime(0, t + 2.2); o.connect(e); e.connect(g); o.start(t); o.stop(t + 2.3); }
}

// ------------------------------------------------------------ fauna events
function onDiscover(sp) {
  if (!state.species.includes(sp.key)) state.species.push(sp.key);
  card('NEW SPECIES', sp.name, sp.info);
  saveGame();
}
function onRoar(pos, sp) {
  sRoar(pos, sp.len);
  const d = Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z);
  shake = Math.max(shake, 1.4 * Math.max(0, 1 - d / 90));
  if (d < 60) { slowmo = 1.6; }
}
function onScreech(pos) { sScreech(pos); }
function onStep(pos, sp, dist) {
  if (dist < 260) { sStep(pos, sp.len); shake = Math.max(shake, (sp.shake || 0) * Math.max(0, 1 - dist / 140)); }
}
function onAlarm(g) { if (g.sp.key === 'para') sHorn({ x: g.x, z: g.z }); }

// ------------------------------------------------------------ UI
let cardT;
function card(head, title, text) {
  $('cardh').textContent = head; $('cardt').textContent = title; $('cardx').textContent = text || '';
  $('card').classList.add('show'); clearTimeout(cardT); cardT = setTimeout(() => $('card').classList.remove('show'), 6500);
}
function intro(fresh) {
  $('fade').style.opacity = 0;
  if (fresh) {
    camMode = 'intro'; letterbox = true; introT = 0;
    setTimeout(() => card('', 'PRIMEVAL', 'Night of Giants'), 1200);
    setTimeout(() => { $('help').classList.add('show'); setTimeout(() => $('help').classList.remove('show'), 9000); }, 9000);
  } else $('help').classList.add('show'), setTimeout(() => $('help').classList.remove('show'), 6000);
}
let introT = 0;
function setupInput() {
  addEventListener('keydown', e => {
    keys[e.code] = true; initAudio();
    if (e.code === 'KeyF') { state.lantern = !state.lantern; lanternLight.visible = lantern.visible = state.lantern; }
    if (e.code === 'KeyC') { camMode = camMode === 'cinema' ? 'follow' : 'cinema'; cinemaSnap = true; letterbox = camMode === 'cinema'; }
    if (e.code === 'KeyB') letterbox = !letterbox;
    if (e.code === 'KeyH') { hudHidden = !hudHidden; }
    if (e.code === 'KeyP') { if (camMode === 'photo') { camMode = 'follow'; } else { camMode = 'photo'; photo.pos.copy(camera.position); photo.yaw = yaw; photo.pitch = pitch; } }
    if (e.code === 'KeyJ') toggleJournal();
    if (e.code === 'KeyM') toggleMap();
    if (e.code === 'KeyX' && player.onGround) { player.sitting = !player.sitting; pplay(player.sitting ? 'Sit_Floor_Down' : 'Sit_Floor_StandUp'); player.lock = player.sitting ? 0 : 1.2; }
  });
  addEventListener('keyup', e => keys[e.code] = false);
  renderer.domElement.addEventListener('mousedown', () => { initAudio(); if (document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock(); });
  addEventListener('mousemove', e => {
    if (document.pointerLockElement !== renderer.domElement) return;
    if (camMode === 'photo') { photo.yaw -= e.movementX * 0.002; photo.pitch = Math.max(-1.5, Math.min(1.5, photo.pitch - e.movementY * 0.002)); return; }
    yaw -= e.movementX * 0.0022; pitch = Math.max(-1.0, Math.min(0.75, pitch - e.movementY * 0.0022));
    if (camMode === 'intro') { camMode = 'follow'; letterbox = false; }
  });
  addEventListener('wheel', e => { camDist = Math.max(2.2, Math.min(14, camDist + Math.sign(e.deltaY) * 0.6)); });
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === renderer.domElement;
    $('pause').style.display = !locked && !panelOpen() ? 'flex' : 'none';
  });
  $('bResume').onclick = () => renderer.domElement.requestPointerLock();
  $('bQuit').onclick = () => { saveGame(); location.reload(); };
}
function panelOpen() { return $('journal').style.display === 'flex' || $('map').style.display === 'flex'; }
function toggleJournal() {
  const j = $('journal'); const open = j.style.display !== 'flex';
  $('map').style.display = 'none'; j.style.display = open ? 'flex' : 'none';
  if (open) {
    document.exitPointerLock();
    const sp = SPECIES.map(s => state.species.includes(s.key) ? `<div class="entry"><b>${s.name}</b><span>${s.info}</span></div>` : `<div class="entry unk"><b>??? Undiscovered</b><span>Something walks out there.</span></div>`).join('');
    const lm = LANDMARKS.map(l => state.landmarks.includes(l.id) ? `<div class="entry"><b>${l.name}</b><span>${l.desc}</span></div>` : `<div class="entry unk"><b>??? Unknown place</b><span>&nbsp;</span></div>`).join('');
    $('jspecies').innerHTML = `<h3>CREATURES ${state.species.length}/${SPECIES.length}</h3>` + sp;
    $('jplaces').innerHTML = `<h3>PLACES ${state.landmarks.length}/${LANDMARKS.length}</h3>` + lm;
  } else renderer.domElement.requestPointerLock();
}
let mapBase = null;
function toggleMap() {
  const m = $('map'); const open = m.style.display !== 'flex';
  $('journal').style.display = 'none'; m.style.display = open ? 'flex' : 'none';
  if (open) {
    document.exitPointerLock();
    if (!mapBase) mapBase = mapImage(512);
    const c = $('mapc'), g = c.getContext('2d'); g.drawImage(mapBase, 0, 0, c.width, c.height);
    const toC = (x, z) => [(x + HALF) / SIZE * c.width, (z + HALF) / SIZE * c.height];
    g.font = '13px Georgia'; g.textAlign = 'center';
    for (const l of LANDMARKS) {
      const [x, y] = toC(l.x, l.z), known = state.landmarks.includes(l.id);
      g.fillStyle = known ? '#e8d8a8' : 'rgba(200,200,200,0.35)'; g.beginPath(); g.arc(x, y, known ? 5 : 3, 0, 6.28); g.fill();
      if (known) { g.fillStyle = '#f0e6c8'; g.fillText(l.name, x, y - 9); }
    }
    const [px, py] = toC(player.pos.x, player.pos.z);
    g.save(); g.translate(px, py); g.rotate(-player.face + Math.PI); g.fillStyle = '#ff6a3a'; g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(-6, 7); g.closePath(); g.fill(); g.restore();
  } else renderer.domElement.requestPointerLock();
}
const photo = { pos: new THREE.Vector3(), yaw: 0, pitch: 0 };
function updateCompass() {
  const strip = $('cstrip'); let html = '';
  const heading = yaw + Math.PI; // camera forward direction angle
  const put = (ang, label, cls) => { let d = Math.atan2(Math.sin(ang - heading), Math.cos(ang - heading)); if (Math.abs(d) > 1.2) return; html += `<span class="${cls}" style="left:${50 - d / 1.2 * 50}%">${label}</span>`; };
  put(Math.PI, 'N', 'cd'); put(0, 'S', 'cd'); put(Math.PI / 2, 'E', 'cd'); put(-Math.PI / 2, 'W', 'cd');
  for (const l of LANDMARKS) { const dx = l.x - player.pos.x, dz = l.z - player.pos.z, d = Math.hypot(dx, dz); if (d > 1600 || d < l.r * 0.5) continue; put(Math.atan2(dx, dz), state.landmarks.includes(l.id) ? '◆' : '?', 'cm'); }
  strip.innerHTML = html;
}
function saveGame() {
  if (!player) return;
  localStorage.setItem(SAVE, JSON.stringify({ x: player.pos.x, z: player.pos.z, species: state.species, landmarks: state.landmarks, lantern: state.lantern }));
}

// ------------------------------------------------------------ main loop
const camTarget = new THREE.Vector3(), camWant = new THREE.Vector3();
let fpsAcc = 0, fpsN = 0;
function loop() {
  const rawDt = Math.min(clock.getDelta(), 0.05); frame++;
  if (slowmo > 0) slowmo -= rawDt;
  const dt = rawDt * (slowmo > 0 ? 0.45 : 1);
  ctx.time += dt; const t = ctx.time;
  const locked = document.pointerLockElement === renderer.domElement;

  // ---- player movement
  let mx = 0, mz = 0;
  if (camMode !== 'photo' && (locked || camMode === 'intro')) { if (keys.KeyW) mz -= 1; if (keys.KeyS) mz += 1; if (keys.KeyA) mx -= 1; if (keys.KeyD) mx += 1; }
  if ((mx || mz) && camMode === 'intro') { camMode = 'follow'; letterbox = false; }
  if ((mx || mz) && player.sitting) { player.sitting = false; pplay('Sit_Floor_StandUp'); player.lock = 1.1; }
  player.lock -= dt;
  const run = keys.ShiftLeft || keys.ShiftRight;
  const wl = waterAt(player.pos.x, player.pos.z); const depth = wl !== null ? wl - player.pos.y : 0;
  let spd = (run ? player.runSpeed : player.walkSpeed) * (depth > 0.5 ? 0.6 : 1);
  if (player.lock > 0 || player.sitting) { mx = mz = 0; }
  const prev = player.pos.clone();
  if (mx || mz) {
    const l = Math.hypot(mx, mz); mx /= l; mz /= l;
    const sn = Math.sin(yaw), cs = Math.cos(yaw);
    const wx = mx * cs + mz * sn, wz = -mx * sn + mz * cs;
    player.pos.x += wx * spd * dt; player.pos.z += wz * spd * dt;
    let df = Math.atan2(wx, wz) - player.face; df = Math.atan2(Math.sin(df), Math.cos(df)); player.face += df * Math.min(1, dt * 10);
    player.speed += (spd - player.speed) * Math.min(1, dt * 8);
  } else player.speed += (0 - player.speed) * Math.min(1, dt * 10);
  collide(player.pos, 0.35);
  { // too steep to walk up: stop instead of climbing a wall
    const step = Math.hypot(player.pos.x - prev.x, player.pos.z - prev.z);
    if (step > 1e-4 && player.onGround && (groundY(player.pos.x, player.pos.z) - groundY(prev.x, prev.z)) / step > 1.1) { player.pos.x = prev.x; player.pos.z = prev.z; }
  }
  // no walking into deep water or lava
  const wl2 = waterAt(player.pos.x, player.pos.z), gy = groundY(player.pos.x, player.pos.z);
  if ((wl2 !== null && wl2 - gy > 1.5) || lavaAt(player.pos.x, player.pos.z) !== null) { player.pos.x = prev.x; player.pos.z = prev.z; }
  if (keys.Space && player.onGround && !player.sitting && player.lock <= 0 && locked) { player.vel.y = 5.2; player.onGround = false; pplay('Jump_Start', 0.1); }
  player.vel.y -= 16 * dt; player.pos.y += player.vel.y * dt;
  const fy = groundY(player.pos.x, player.pos.z);
  if (player.pos.y <= fy) { if (!player.onGround) pplay('Jump_Land', 0.1), player.lock = 0.25; player.pos.y = fy; player.vel.y = 0; player.onGround = true; }
  player.root.rotation.y = player.face;
  if (!player.sitting && player.lock <= 0) {
    if (!player.onGround) pplay('Jump_Idle', 0.2);
    else if (player.speed > (player.walkSpeed + player.runSpeed) * 0.5) pplay('Running_A', 0.3); else if (player.speed > 0.3) pplay('Walking_A', 0.3); else pplay('Idle', 0.4);
    if (player.acts.Walking_A) player.acts.Walking_A.timeScale = Math.max(0.5, player.speed / player.natW);
    if (player.acts.Running_A) player.acts.Running_A.timeScale = Math.max(0.6, player.speed / player.natR);
  } else if (player.sitting && player.cur === 'Sit_Floor_Down' && player.acts.Sit_Floor_Down.time >= player.acts.Sit_Floor_Down.getClip().duration - 0.05) pplay('Sit_Floor_Idle', 0.3);
  player.mixer.update(dt);
  // lantern light follows the lantern
  if (lantern) { lantern.getWorldPosition(lanternLight.position); lanternLight.position.x += Math.sin(player.face) * 0.7; lanternLight.position.z += Math.cos(player.face) * 0.7; lanternLight.position.y += 0.5; lanternLight.intensity = 9 * (1 + Math.sin(t * 13) * 0.04 + Math.sin(t * 31) * 0.03); }
  if (world.grass) world.grass.uniforms.uLantern.value.set(lanternLight.position.x, lanternLight.position.y, lanternLight.position.z, state.lantern ? 1 : 0);

  // ---- landmarks discovery
  for (const l of LANDMARKS) if (!state.landmarks.includes(l.id) && Math.hypot(l.x - player.pos.x, l.z - player.pos.z) < l.r) { state.landmarks.push(l.id); card('DISCOVERED', l.name, l.desc); saveGame(); }

  // ---- world + fauna
  updateFauna(dt, t, player.pos, frame);
  updateWorld(dt, t, player.pos, camera);
  if (frame % 10 === 0) updateTiles(camMode === 'photo' ? photo.pos.x : player.pos.x, camMode === 'photo' ? photo.pos.z : player.pos.z);
  updatePool(dt, t);

  // ---- camera
  const s = Math.max(0, shake); shake = Math.max(0, shake - rawDt * 1.2);
  if (camMode === 'follow' || camMode === 'intro') {
    if (camMode === 'intro') { introT += rawDt; yaw += rawDt * 0.05; pitch = -0.08; }
    camTarget.set(player.pos.x, player.pos.y + 1.55, player.pos.z);
    const cd = camMode === 'intro' ? Math.max(5.5, 16 - introT * 0.9) : camDist;
    const cp = Math.cos(pitch);
    camWant.set(camTarget.x + Math.sin(yaw) * cp * cd, camTarget.y - Math.sin(pitch) * cd, camTarget.z + Math.cos(yaw) * cp * cd);
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(0.55); camWant.add(side);
    camWant.y = Math.max(camWant.y, groundY(camWant.x, camWant.z) + 0.5);
    camera.position.lerp(camWant, 1 - Math.exp(-rawDt * 9));
    camera.lookAt(camTarget.clone().add(side.multiplyScalar(0.6)));
    if (bokeh) bokeh.enabled = false;
  } else if (camMode === 'cinema') {
    const subj = nearestDino(player.pos, 260);
    const tgt = subj ? subj.pos.clone().setY(subj.pos.y + subj.sp.len * 0.25) : player.pos.clone().setY(player.pos.y + 1.4);
    const size = subj ? subj.sp.len : 3;
    const a = t * 0.06, r = size * 1.3 + 10;
    camWant.set(tgt.x + Math.sin(a) * r, 0, tgt.z + Math.cos(a) * r);
    camWant.y = Math.max(groundY(camWant.x, camWant.z) + 1.5, tgt.y + 1.5);
    if (cinemaSnap || camera.position.distanceTo(camWant) > r * 2) { camera.position.copy(camWant); cinemaSnap = false; }
    camera.position.lerp(camWant, 1 - Math.exp(-rawDt * 1.5));
    camera.position.y = Math.max(camera.position.y, groundY(camera.position.x, camera.position.z) + 1.2);
    camera.lookAt(tgt);
    if (bokeh) { bokeh.enabled = true; bokeh.uniforms.focus.value = camera.position.distanceTo(tgt); }
  } else if (camMode === 'photo') {
    const f = new THREE.Vector3(-Math.sin(photo.yaw) * Math.cos(photo.pitch), Math.sin(photo.pitch), -Math.cos(photo.yaw) * Math.cos(photo.pitch));
    const r = new THREE.Vector3(Math.cos(photo.yaw), 0, -Math.sin(photo.yaw)); const v = (keys.ShiftLeft ? 30 : 8) * rawDt;
    if (keys.KeyW) photo.pos.addScaledVector(f, v); if (keys.KeyS) photo.pos.addScaledVector(f, -v);
    if (keys.KeyD) photo.pos.addScaledVector(r, v); if (keys.KeyA) photo.pos.addScaledVector(r, -v);
    if (keys.KeyE) photo.pos.y += v; if (keys.KeyQ) photo.pos.y -= v;
    photo.pos.y = Math.max(photo.pos.y, groundY(photo.pos.x, photo.pos.z) + 0.3);
    camera.position.copy(photo.pos); camera.lookAt(photo.pos.clone().add(f));
    if (bokeh) bokeh.enabled = false;
  }
  if (s > 0) { camera.position.x += (Math.random() - 0.5) * s * 0.25; camera.position.y += (Math.random() - 0.5) * s * 0.25; camera.rotation.z += (Math.random() - 0.5) * s * 0.01; }
  updateMoonShadow(player.pos);
  if (gfxName === 'low') { renderer.shadowMap.autoUpdate = false; if (frame % 2 === 0) renderer.shadowMap.needsUpdate = true; } // Low: shadows refresh at half rate

  // ---- audio levels
  if (AU.ac) {
    const b = biomeAt(player.pos.x, player.pos.z);
    AU.insects.gain.value = 0.01 + (b.jungle + b.swamp) * 0.03;
    AU.wind.gain.value = 0.03 + (b.high + b.plains) * 0.06 + Math.sin(t * 0.2) * 0.015;
    AU.fire.gain.value = Math.max(0, 1 - Math.hypot(player.pos.x - START.x, player.pos.z - START.z) / 25) * 0.05 * (0.6 + Math.random() * 0.8);
  }

  // ---- HUD
  $('lbtop').style.height = $('lbbot').style.height = letterbox ? '11vh' : '0';
  $('hud').style.opacity = hudHidden || camMode === 'photo' || camMode === 'cinema' ? 0 : 1;
  if (frame % 4 === 0) updateCompass();
  if (grade) grade.uniforms.uTime.value = t;
  if (composer) composer.render(); else renderer.render(scene, camera);
  fpsAcc += rawDt; fpsN++; if (fpsAcc > 0.5) { $('fps').textContent = `${Math.round(fpsN / fpsAcc)} fps · ${gfxName.toUpperCase()}`; fpsAcc = fpsN = 0; }
}
