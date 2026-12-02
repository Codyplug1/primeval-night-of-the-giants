// Terrain, vegetation, water, lava, landmarks, particles
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ctx, SIZE, HALF, START, VOLC, SWAMP, LAKES, LAVA, LANDMARKS, fbm, smooth, mulberry, heightAt, biomeFast as biomeAt, buildBiomeGrid, waterAt, lavaAt,
  lakeLevel, lavaLevel, SWAMP_LEVEL, grid, groundY, addCircle } from './core.js';

export const world = { uniforms: { uTime: { value: 0 } }, tiles: [], lightSpots: [], waterMats: [], lavaMats: [], particles: [], moon: null };
const TILE = 200, TN = SIZE / TILE;

// ------------------------------------------------------------ asset loading
export async function loadWorldAssets(manager) {
  const G = ctx.G, TL = new THREE.TextureLoader(manager), GL = new GLTFLoader(manager);
  const tex = (name, srgb) => { const t = TL.load(`assets/tex/${name}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = G.aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const A = {};
  A.t = {};
  for (const n of ['leafy_grass', 'forest_ground_04', 'brown_mud_leaves_01', 'rock_face', 'forrest_sand_01', 'aerial_rocks_02', 'mossy_rock']) {
    A.t[n] = { d: tex(n + '_diff', true), n: G.normals ? tex(n + '_nor', false) : null };
  }
  A.t.water = tex('waternormals', false);
  A.sky = await new RGBELoader(manager).loadAsync('assets/sky/night_2k.hdr');
  A.sky.mapping = THREE.EquirectangularReflectionMapping;
  const glb = n => GL.loadAsync(`assets/models/${n}.glb`);
  [A.fern, A.bush, A.rocks, A.boulder, A.dead, A.stump, A.firepit, A.lantern] = await Promise.all(
    ['fern_02', 'wild_rooibos_bush', 'rock_moss_set_01', 'namaqualand_boulder_02', 'dead_tree_trunk', 'tree_stump_01', 'stone_fire_pit', 'wooden_lantern_01'].map(glb));
  // impostor atlas
  const variants = ['island_tree_01_0', 'island_tree_02_0', 'island_tree_03_0', 'jacaranda_tree_0', 'tree_small_02_0',
    'fir_tree_01_0', 'fir_tree_01_1', 'fir_tree_01_2', 'pine_sapling_medium_0', 'pine_sapling_medium_1', 'pine_sapling_medium_2'];
  const metas = await Promise.all(variants.map(v => fetch(`assets/models/${v}_impostor.json`).then(r => r.json())));
  const imgs = await Promise.all(variants.map(v => new THREE.ImageLoader(manager).loadAsync(`assets/models/${v}_impostor.png`)));
  const vw = G.atlasW, vh = vw * 2, cv = document.createElement('canvas');
  cv.width = vw * 8; cv.height = vh * variants.length;
  const c2 = cv.getContext('2d');
  imgs.forEach((im, k) => c2.drawImage(im, 0, k * vh, vw * 8, vh));
  A.atlas = new THREE.CanvasTexture(cv); A.atlas.colorSpace = THREE.SRGBColorSpace; A.atlas.anisotropy = 4;
  A.atlasRows = variants.length; A.metas = metas;
  return A;
}

// ------------------------------------------------------------ build
export function buildWorld(scene, A) {
  world.scene = scene; world.A = A;
  buildBiomeGrid(400);
  buildSky(scene, A);
  buildTerrain(scene, A);
  buildWater(scene, A);
  buildLava(scene);
  buildVegetation(scene, A);
  buildGrass(scene);
  buildLandmarks(scene, A);
  buildParticles(scene);
}

// ------------------------------------------------------------ sky & moon
export const MOON_DIR = new THREE.Vector3(-0.5, 0.33, -0.8).normalize();
function buildSky(scene, A) {
  scene.environment = A.sky; scene.environmentIntensity = 0.8; scene.environmentRotation = new THREE.Euler(0, 1.2, 0);
  scene.background = new THREE.Color(0x0b111b);
  scene.fog = new THREE.FogExp2(0x0b111b, ctx.G.fog);
  // procedural night sky: stars, milky way, moon halo, volcano glow, faint aurora; meets the fog at the horizon
  const volcDir = new THREE.Vector3(VOLC.x - START.x, 0, VOLC.z - START.z).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: world.uniforms.uTime, uMoon: { value: MOON_DIR }, uVolc: { value: volcDir }, uHorizon: { value: new THREE.Color(0x0b111b) } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uMoon, uVolc, uHorizon; varying vec3 vDir;
      float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fb(vec3 p){ return n3(p) * 0.5 + n3(p * 2.1) * 0.25 + n3(p * 4.3) * 0.125 + n3(p * 8.7) * 0.0625; }
      void main(){
        vec3 d = normalize(vDir); float h = d.y;
        vec3 col = mix(uHorizon, vec3(0.002, 0.004, 0.010), smoothstep(-0.05, 0.55, h));
        vec3 bn = normalize(vec3(0.35, 0.55, 0.75)); float band = exp(-pow(dot(d, bn) * 5.0, 2.0));
        float mw = band * smoothstep(0.35, 0.8, fb(d * 7.0)) * smoothstep(-0.02, 0.25, h);
        col += vec3(0.055, 0.05, 0.065) * mw * 1.4 - vec3(0.01) * band * smoothstep(0.55, 0.7, fb(d * 13.0 + 3.0));
        for (int k = 0; k < 2; k++) {
          float sc = k == 0 ? 220.0 : 520.0;
          vec3 p = d * sc; vec3 c = floor(p); float s = h3(c + float(k) * 17.0);
          vec3 sp = c + 0.5 + (vec3(h3(c + 1.3), h3(c + 2.7), h3(c + 4.1)) - 0.5) * 0.7;
          float dist = length(p - sp);
          float thr = k == 0 ? 0.985 - mw * 0.02 : 0.93 - mw * 0.05;
          float star = step(thr, s) * smoothstep(0.32, 0.0, dist) * (k == 0 ? 1.6 : 0.6);
          star *= 0.65 + 0.35 * sin(uTime * (2.0 + s * 5.0) + s * 40.0);
          col += star * mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.85, 0.7), h3(c + 9.0)) * smoothstep(0.0, 0.12, h);
        }
        float md = max(dot(d, uMoon), 0.0);
        col += vec3(0.55, 0.62, 0.8) * (pow(md, 400.0) * 0.6 + pow(md, 30.0) * 0.06 + pow(md, 6.0) * 0.02);
        float vd = max(dot(normalize(vec3(d.x, 0.0, d.z)), uVolc), 0.0);
        col += vec3(0.18, 0.045, 0.01) * pow(vd, 12.0) * smoothstep(0.35, 0.0, h);
        float au = smoothstep(0.08, 0.35, h) * smoothstep(0.75, 0.4, h) * smoothstep(0.0, -0.6, d.z);
        float cur = fb(vec3(d.x * 3.0 + uTime * 0.01, h * 0.5, uTime * 0.005)) ;
        col += vec3(0.02, 0.07, 0.05) * au * smoothstep(0.45, 0.75, cur) * (0.6 + 0.4 * sin(d.x * 40.0 + uTime * 0.3));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  sky.renderOrder = -2; sky.frustumCulled = false; sky.scale.setScalar(10); scene.add(sky); world.sky = sky;
  // moon disc (drawn canvas)
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  const grd = g.createRadialGradient(256, 256, 150, 256, 256, 256); grd.addColorStop(0, 'rgba(200,215,255,0.35)'); grd.addColorStop(1, 'rgba(200,215,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  g.beginPath(); g.arc(256, 256, 150, 0, Math.PI * 2); g.fillStyle = '#e9eef8'; g.fill();
  const r = mulberry(7);
  for (let i = 0; i < 70; i++) { const a = r() * 6.28, d = r() * 130, s = 4 + r() * 26; g.beginPath(); g.arc(256 + Math.cos(a) * d, 256 + Math.sin(a) * d, s, 0, 6.28); g.fillStyle = `rgba(120,130,150,${0.08 + r() * 0.2})`; g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, fog: false, depthWrite: false, color: new THREE.Color(2.2, 2.2, 2.4) }));
  m.scale.setScalar(520); m.renderOrder = -1; scene.add(m); world.moon = m;
}

// ------------------------------------------------------------ terrain
function buildTerrain(scene, A) {
  const G = ctx.G, seg = G.seg, N = seg + 1, cell = SIZE / seg;
  grid.N = N; grid.cell = cell; grid.h = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) grid.h[j * N + i] = heightAt(-HALF + i * cell, -HALF + j * cell);
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, seg, seg); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, cnt = pos.count;
  const sA = new Float32Array(cnt * 4), sB = new Float32Array(cnt * 2);
  world.grassW = new Float32Array(N * N);
  for (let k = 0; k < cnt; k++) {
    const x = pos.getX(k), z = pos.getZ(k);
    const i = Math.round((x + HALF) / cell), j = Math.round((z + HALF) / cell);
    const h = grid.h[j * N + i]; pos.setY(k, h);
    const hx = grid.h[j * N + Math.min(N - 1, i + 1)] - grid.h[j * N + Math.max(0, i - 1)];
    const hz = grid.h[Math.min(N - 1, j + 1) * N + i] - grid.h[Math.max(0, j - 1) * N + i];
    const slope = Math.hypot(hx, hz) / (2 * cell);
    const b = biomeAt(x, z, h);
    const n = fbm(x * 0.02, z * 0.02, 3);
    let rock = Math.max(smooth(0.5, 0.9, slope), b.high * smooth(0.35, 0.7, n + slope));
    let volc = b.volc * (1 - rock * 0.4);
    let mud = b.swamp * 0.9;
    let sand = 0;
    for (const l of LAKES) { const d = Math.hypot(x - l.x, z - l.z) / l.r; if (d < 1.6) sand = Math.max(sand, 1 - smooth(1.0, 1.55, d)); }
    if (h < SWAMP_LEVEL() + 1 && b.swamp > 0.3) mud = 1;
    const jungle = b.jungle * (0.75 + n * 0.5);
    const grass = b.plains + b.jungle * 0.25 + b.high * 0.3;
    const free = 1 - Math.min(1, rock);
    sA[k * 4] = grass * free * (1 - sand) ; sA[k * 4 + 1] = jungle * free * (1 - sand); sA[k * 4 + 2] = mud * free; sA[k * 4 + 3] = rock;
    sB[k * 2] = sand * free * 1.3; sB[k * 2 + 1] = volc * 1.4;
    const w = waterAt(x, z), lv = lavaAt(x, z);
    world.grassW[j * N + i] = (w !== null && h < w + 0.3) || lv !== null ? 0 : Math.max(0, (b.plains * 1.0 + b.jungle * 0.45 + b.high * 0.25) * free * (1 - sand) * (1 - b.volc));
  }
  geo.setAttribute('splatA', new THREE.BufferAttribute(sA, 4));
  geo.setAttribute('splatB', new THREE.BufferAttribute(sB, 2));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 });
  const t = A.t;
  mat.onBeforeCompile = sh => {
    const L = [t.leafy_grass, t.forest_ground_04, t.brown_mud_leaves_01, t.rock_face, t.forrest_sand_01, t.aerial_rocks_02];
    L.forEach((l, i) => { sh.uniforms['tD' + i] = { value: l.d }; });
    if (G.normals) [t.leafy_grass, t.forest_ground_04, t.brown_mud_leaves_01, t.rock_face].forEach((l, i) => sh.uniforms['tN' + i] = { value: l.n });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 splatA; attribute vec2 splatB; varying vec4 vSA; varying vec2 vSB; varying vec3 vWP; varying vec3 vWN;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      vSA = splatA; vSB = splatB; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = (G.normals ? '#define TERRAIN_NORMALS\n' : '') + sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D tD0, tD1, tD2, tD3, tD4, tD5;
      #ifdef TERRAIN_NORMALS
      uniform sampler2D tN0, tN1, tN2, tN3;
      #endif
      varying vec4 vSA; varying vec2 vSB; varying vec3 vWP; varying vec3 vWN;
      vec3 tp(sampler2D t, float s, vec3 bw) { return texture2D(t, vWP.zy * s).rgb * bw.x + texture2D(t, vWP.xz * s).rgb * bw.y + texture2D(t, vWP.xy * s).rgb * bw.z; }`)
      .replace('#include <map_fragment>', `
      float tsum = vSA.x + vSA.y + vSA.z + vSA.w + vSB.x + vSB.y + 1e-4;
      vec4 tw = vSA / tsum; vec2 tw2 = vSB / tsum;
      vec3 tbw = pow(abs(normalize(vWN)), vec3(4.0)); tbw /= (tbw.x + tbw.y + tbw.z);
      vec3 c0 = mix(texture2D(tD0, vWP.xz * 0.22).rgb, texture2D(tD0, vWP.xz * 0.053).rgb, 0.45);
      vec3 c1 = mix(texture2D(tD1, vWP.xz * 0.2).rgb, texture2D(tD1, vWP.xz * 0.047).rgb, 0.4);
      vec3 c2 = texture2D(tD2, vWP.xz * 0.18).rgb;
      vec3 c3 = tp(tD3, 0.08, tbw) * vec3(0.62, 0.6, 0.6);
      vec3 c4 = texture2D(tD4, vWP.xz * 0.2).rgb;
      vec3 c5 = tp(tD5, 0.06, tbw) * vec3(0.32, 0.29, 0.28);
      float macro = 0.7 + 0.6 * texture2D(tD1, vWP.xz * 0.0031).g;
      // height blending: each layer's brightness acts as height, so pebbles/roots poke through instead of mushy crossfades
      vec4 hA = vec4(dot(c0, vec3(0.33)), dot(c1, vec3(0.33)), dot(c2, vec3(0.33)), dot(c3, vec3(0.33)));
      vec2 hB = vec2(dot(c4, vec3(0.33)), dot(c5, vec3(0.33)) * 2.5);
      vec4 bA = tw * (hA + 0.25); vec2 bB = tw2 * (hB + 0.25);
      float bm = max(max(max(bA.x, bA.y), max(bA.z, bA.w)), max(bB.x, bB.y)) - 0.12;
      bA = max(bA - bm, 0.0); bB = max(bB - bm, 0.0);
      float bs = bA.x + bA.y + bA.z + bA.w + bB.x + bB.y + 1e-4; tw = bA / bs; tw2 = bB / bs;
      vec3 ground = c0 * tw.x + c1 * tw.y + c2 * tw.z + c3 * tw.w + c4 * tw2.x + c5 * tw2.y;
      // close-up micro detail (fades out with distance)
      float near = 1.0 - smoothstep(6.0, 35.0, length(vWP - cameraPosition));
      vec3 micro = texture2D(tD1, vWP.xz * 1.3).rgb / max(vec3(0.05), texture2D(tD1, vWP.xz * 0.2).rgb * 0.0 + vec3(0.33));
      ground *= mix(vec3(1.0), clamp(micro, 0.6, 1.5), near * 0.35);
      diffuseColor.rgb *= ground * macro;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness - 0.25 * tw.z - 0.1 * tw.w;`)
      .replace('#include <normal_fragment_maps>', `
      #ifdef TERRAIN_NORMALS
      vec3 n0 = texture2D(tN0, vWP.xz * 0.22).xyz * 2.0 - 1.0;
      vec3 n1 = texture2D(tN1, vWP.xz * 0.2).xyz * 2.0 - 1.0;
      vec3 n2 = texture2D(tN2, vWP.xz * 0.18).xyz * 2.0 - 1.0;
      vec3 n3 = texture2D(tN3, vWP.xz * 0.08).xyz * 2.0 - 1.0;
      vec3 tn = n0 * tw.x + n1 * tw.y + n2 * (tw.z + tw2.x) + n3 * (tw.w + tw2.y); tn.xy *= 1.7;
      vec3 wn = normalize(vWN);
      vec3 T = normalize(vec3(1.0, 0.0, 0.0) - wn * wn.x); vec3 B = normalize(cross(T, wn));
      vec3 pn = normalize(T * tn.x + B * tn.y + wn * max(tn.z, 0.25));
      normal = normalize((viewMatrix * vec4(pn, 0.0)).xyz);
      #endif`);
  };
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; scene.add(m);
  world.terrain = m;
}

// ------------------------------------------------------------ water & lava
function buildWater(scene, A) {
  const n = A.t.water;
  const mk = () => {
    const m = new THREE.MeshStandardMaterial({ color: 0x02050a, roughness: 0.14, metalness: 0.0, normalMap: n, normalScale: new THREE.Vector2(0.12, 0.12), transparent: true, opacity: 0.94 });
    m.envMapIntensity = 0.6; world.waterMats.push(m); return m;
  };
  for (const l of LAKES) {
    const w = new THREE.Mesh(new THREE.CircleGeometry(l.r * 1.5, 64), mk()); w.rotation.x = -Math.PI / 2;
    w.position.set(l.x, lakeLevel(l), l.z); scene.add(w);
  }
  const sw = new THREE.Mesh(new THREE.CircleGeometry(SWAMP.r, 96), mk()); sw.rotation.x = -Math.PI / 2;
  sw.position.set(SWAMP.x, SWAMP_LEVEL(), SWAMP.z); scene.add(sw);
  n.repeat.set(30, 30);
}
function lavaTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const f = fbm(x / 32, y / 32, 4), cr = Math.abs(fbm(x / 20 + 5, y / 20, 3) - 0.5);
    const hot = Math.pow(Math.max(0, 1 - cr * 6), 2) * 0.8 + f * 0.5;
    const i = (y * 256 + x) * 4;
    img.data[i] = Math.min(255, 60 + hot * 255); img.data[i + 1] = Math.min(255, hot * hot * 170); img.data[i + 2] = hot * hot * hot * 60; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function buildLava(scene) {
  const t = lavaTexture();
  for (const l of LAVA) {
    const m = new THREE.MeshBasicMaterial({ map: t.clone(), color: new THREE.Color(3.2, 1.6, 0.8) });
    m.map.repeat.set(l.r / 12, l.r / 12); m.map.needsUpdate = true; world.lavaMats.push(m);
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(l.r * 1.45, 48), m); mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(l.x, lavaLevel(l), l.z); scene.add(mesh);
    world.lightSpots.push({ pos: new THREE.Vector3(l.x, lavaLevel(l) + (l.crater ? 25 : 6), l.z), color: 0xff5a1a, intensity: l.crater ? 4000 : 600, dist: l.crater ? 420 : 120, flicker: 0.15 });
  }
}

// ------------------------------------------------------------ impostor trees
function patchImpostor(mat, rows, isDepth) {
  const BB = `
    vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    float iSc = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
    vec3 toC = cameraPosition - iPos; toC.y = 0.0; toC = normalize(toC + vec3(1e-4, 0.0, 0.0));
    vec3 bbRight = vec3(toC.z, 0.0, -toC.x);
    float ang = atan(toC.x, toC.z) - aRot;
    float fr = mod(ang / 6.2831853 * 8.0 + 16.0, 8.0);
    float f0 = floor(fr); vMix = fr - f0; float f1 = mod(f0 + 1.0, 8.0);
    float rowV = (${rows}.0 - 1.0 - aBB.w + uv.y) / ${rows}.0;
    vUvA = vec2((f0 + uv.x) / 8.0, rowV); vUvB = vec2((f1 + uv.x) / 8.0, rowV);
    vec3 bbW = iPos + bbRight * position.x * aBB.x * iSc + vec3(0.0, 1.0, 0.0) * (position.y * aBB.y - aBB.z) * iSc;
  `;
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float aRot; attribute vec4 aBB; varying vec2 vUvA; varying vec2 vUvB; varying float vMix;`);
    if (isDepth) {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', BB + 'vec3 transformed = vec3(position);');
    } else {
      sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', BB + 'vec3 objectNormal = normalize(toC * 0.55 + vec3(0.0, 0.85, 0.0));')
        .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * objectNormal;')
        .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(bbW, 1.0);');
    }
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(bbW, 1.0); gl_Position = projectionMatrix * mvPosition;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vUvA; varying vec2 vUvB; varying float vMix;`)
      .replace('#include <map_fragment>', `vec4 sampledDiffuseColor = mix(texture2D(map, vUvA), texture2D(map, vUvB), vMix); diffuseColor *= sampledDiffuseColor;`);
  };
}

// procedural prehistoric plants: tree fern, palm, cycad (one shared atlas texture)
function plantTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
  const r = mulberry(99);
  g.fillStyle = '#3a2a1c'; g.fillRect(0, 0, 256, 512);
  for (let y = 0; y < 512; y += 6 + r() * 10) { g.fillStyle = `rgba(20,12,6,${0.3 + r() * 0.4})`; g.fillRect(0, y, 256, 2 + r() * 3); }
  for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${90 + r() * 60},${70 + r() * 40},${40 + r() * 30},${r() * 0.25})`; g.fillRect(r() * 256, r() * 512, 2 + r() * 6, 1 + r() * 3); }
  // frond: rib along x from 256..1024 at y=256
  for (let pass = 0; pass < 2; pass++) for (let x = 262; x < 1018; x += 7) {
    const t = (x - 256) / 768, len = 235 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08)), 0.55) * (1 - t * 0.25);
    for (const side of [-1, 1]) {
      g.save(); g.translate(x, 256); g.rotate(side * (1.05 - t * 0.35));
      const gr = 28 + r() * 25 + pass * 12;
      g.fillStyle = `rgb(${gr * 0.55 | 0},${gr * 1.25 + 20 | 0},${gr * 0.45 | 0})`;
      g.beginPath(); g.ellipse(len / 2, 0, len / 2, 9 - t * 4, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }
  g.strokeStyle = '#4e5a2a'; g.lineWidth = 7; g.beginPath(); g.moveTo(256, 256); g.lineTo(1020, 256); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function plantGeo(type, rnd) {
  const P = {
    fern:  { H: 4.2, rad: 0.17, bend: 0.4, n: 15, L: 3.4, W: 1.0, lift: 0.75, droop: 0.65 },
    palm:  { H: 11, rad: 0.24, bend: 2.0, n: 11, L: 5.2, W: 1.25, lift: 0.35, droop: 1.0 },
    cycad: { H: 1.3, rad: 0.38, bend: 0.0, n: 20, L: 2.3, W: 0.65, lift: 1.15, droop: 0.25 },
  }[type];
  const pos = [], nor = [], uv = [];
  const tri = (a, b, c) => { for (const v of [a, b, c]) { pos.push(v.p[0], v.p[1], v.p[2]); nor.push(v.n[0], v.n[1], v.n[2]); uv.push(v.u[0], v.u[1]); } };
  // trunk
  const rings = 8, sides = 7, trunkPt = h => [P.bend * Math.pow(h / P.H, 2), h, 0];
  for (let i = 0; i < rings; i++) for (let s = 0; s < sides; s++) {
    const h0 = i / rings * P.H, h1 = (i + 1) / rings * P.H;
    const r0 = P.rad * (1.3 - 0.4 * i / rings), r1 = P.rad * (1.3 - 0.4 * (i + 1) / rings);
    const a0 = s / sides * Math.PI * 2, a1 = (s + 1) / sides * Math.PI * 2;
    const c0 = trunkPt(h0), c1 = trunkPt(h1);
    const v = (c, r, a, h, s2) => ({ p: [c[0] + Math.cos(a) * r, c[1], c[2] + Math.sin(a) * r], n: [Math.cos(a), 0, Math.sin(a)], u: [s2 / sides * 0.25, h / 2] });
    const A0 = v(c0, r0, a0, h0, s), A1 = v(c0, r0, a1, h0, s + 1), B0 = v(c1, r1, a0, h1, s), B1 = v(c1, r1, a1, h1, s + 1);
    tri(A0, B0, A1); tri(A1, B0, B1);
  }
  // crown of fronds
  const top = trunkPt(P.H), segs = 9;
  for (let f = 0; f < P.n; f++) {
    const a = f / P.n * Math.PI * 2 + rnd() * 0.3, L = P.L * (0.8 + rnd() * 0.4), lift = P.lift * (0.7 + rnd() * 0.6);
    const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
    const pt = t => { const along = t * L; const y = Math.sin(t * Math.PI * 0.5) * L * 0.35 * lift - t * t * L * P.droop * 0.6; return [top[0] + dx * along, top[1] + y, top[2] + dz * along]; };
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs, p0 = pt(t0), p1 = pt(t1), W = P.W / 2, fold = P.W * 0.18;
      const V = (p, side, t) => ({ p: [p[0] + px * W * side, p[1] - fold, p[2] + pz * W * side], n: [0, 1, 0], u: [0.25 + 0.75 * t, side < 0 ? 0 : 1] });
      const M = (p, t) => ({ p: [p[0], p[1], p[2]], n: [0, 1, 0], u: [0.25 + 0.75 * t, 0.5] });
      const l0 = V(p0, -1, t0), l1 = V(p1, -1, t1), m0 = M(p0, t0), m1 = M(p1, t1), r0 = V(p0, 1, t0), r1 = V(p1, 1, t1);
      tri(l0, m0, l1); tri(l1, m0, m1); tri(m0, r0, m1); tri(m1, r0, r1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
function windPatch(mat, amount) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = world.uniforms.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float ph = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.17;
        #else
        float ph = 0.0;
        #endif
        float hh = max(position.y - 0.5, 0.0);
        transformed.x += sin(uTime * 1.1 + ph) * ${amount.toFixed(3)} * hh * hh * 0.1;
        transformed.z += cos(uTime * 0.9 + ph * 1.3) * ${amount.toFixed(3)} * hh * hh * 0.07;`);
  };
}

function glbParts(gltf) { // flatten a gltf into [{geo, mat}] with baked transforms
  const parts = []; gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => { if (o.isMesh) { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); parts.push({ geo: g, mat: o.material, name: o.name }); } });
  return parts;
}

function buildVegetation(scene, A) {
  const G = ctx.G, rnd = mulberry(4242);
  const tiles = []; for (let i = 0; i < TN * TN; i++) tiles.push({ trees: [], plants: { fern: [], palm: [], cycad: [] }, ferns: [], bushes: [], rocks: [], dead: [], mush: [], pebbles: [] });
  const tileOf = (x, z) => tiles[Math.min(TN - 1, Math.max(0, Math.floor((z + HALF) / TILE))) * TN + Math.min(TN - 1, Math.max(0, Math.floor((x + HALF) / TILE)))];
  const blocked = (x, z, h) => {
    const w = waterAt(x, z); if (w !== null && h < w + 0.4) return true;
    if (lavaAt(x, z) !== null) return true;
    for (const L of LANDMARKS) if (L.id === 'camp' || L.id === 'monoliths' || L.id === 'titan') { if (Math.hypot(x - L.x, z - L.z) < L.r + 8) return true; }
    return false;
  };
  const slopeAt = (x, z) => Math.hypot(groundY(x + 2, z) - groundY(x - 2, z), groundY(x, z + 2) - groundY(x, z - 2)) / 4;
  const rx = () => (rnd() - 0.5) * (SIZE - 300);
  // ---- impostor trees
  const JUNGLE_T = [0, 1, 2, 3, 4], HIGH_T = [5, 6, 7, 8, 9, 10], SWAMP_T = [4, 2], PLAINS_T = [3, 4, 0];
  for (let n = 0, tries = 0; n < G.trees && tries < G.trees * 12; tries++) {
    const x = rx(), z = rx(), h = groundY(x, z); if (blocked(x, z, h) || slopeAt(x, z) > 0.8) continue;
    const b = biomeAt(x, z, h);
    const forest = fbm(x * 0.004 + 50, z * 0.004, 4);
    const dens = b.jungle * (0.4 + forest) + b.high * 0.35 * (h < 300 ? 1 : 0) + b.swamp * 0.3 + b.plains * 0.03;
    if (rnd() > dens) continue;
    const pick = rnd() * (b.jungle + b.high + b.swamp + b.plains);
    let list = pick < b.jungle ? JUNGLE_T : pick < b.jungle + b.high ? HIGH_T : pick < b.jungle + b.high + b.swamp ? SWAMP_T : PLAINS_T;
    const v = list[Math.floor(rnd() * list.length)];
    const sc = v <= 2 ? 1.9 + rnd() * 1.4 : v === 3 ? 0.8 + rnd() * 0.5 : v === 4 ? 1.4 + rnd() * 1.0 : 0.8 + rnd() * 0.5;
    tileOf(x, z).trees.push([x, h - 0.3, z, sc, rnd() * 6.283, v]);
    addCircle(x, z, 0.35 * sc + 0.1);
    n++;
  }
  // ---- undergrowth: the same impostors, small and dense (no collision, walk through)
  for (let n = 0, tries = 0, max = Math.round(G.trees * 1.0); n < max && tries < max * 8; tries++) {
    const x = rx(), z = rx(), h = groundY(x, z); if (blocked(x, z, h) || slopeAt(x, z) > 0.9) continue;
    const b = biomeAt(x, z, h);
    if (rnd() > b.jungle * 1.1 + b.swamp * 0.7 + b.high * 0.4 + b.plains * 0.3) continue;
    const v = rnd() < 0.5 ? 2 : 4;
    tileOf(x, z).trees.push([x, h - 0.15, z, 0.3 + rnd() * 0.45, rnd() * 6.283, v]);
    n++;
  }
  // ---- procedural plants
  const plantTex = plantTexture();
  const plantMat = new THREE.MeshStandardMaterial({ map: plantTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 });
  windPatch(plantMat, 0.35);
  const geos = { fern: plantGeo('fern', mulberry(1)), palm: plantGeo('palm', mulberry(2)), cycad: plantGeo('cycad', mulberry(3)) };
  for (let n = 0, tries = 0; n < G.palms && tries < G.palms * 12; tries++) {
    const x = rx(), z = rx(), h = groundY(x, z); if (blocked(x, z, h) || slopeAt(x, z) > 0.7) continue;
    const b = biomeAt(x, z, h);
    const dens = b.jungle * 0.9 + b.swamp * 0.5 + b.plains * 0.08 + b.high * 0.05;
    if (rnd() > dens) continue;
    const r = rnd(), type = b.swamp > 0.5 ? (r < 0.7 ? 'fern' : 'cycad') : r < 0.45 ? 'fern' : r < 0.75 ? 'palm' : 'cycad';
    tileOf(x, z).plants[type].push([x, h - 0.2, z, 0.75 + rnd() * 0.6, rnd() * 6.283]);
    if (type !== 'cycad') addCircle(x, z, 0.3);
    n++;
  }
  // ---- small ground cover: ferns (glb), bushes, rocks, dead trees, glowing mushrooms
  const scatter = (count, densFn, push) => {
    for (let n = 0, tries = 0; n < count && tries < count * 10; tries++) {
      const x = rx(), z = rx(), h = groundY(x, z); if (blocked(x, z, h)) continue;
      const b = biomeAt(x, z, h); if (rnd() > densFn(b, x, z, h)) continue;
      push(x, h, z, b); n++;
    }
  };
  scatter(G.ferns, b => b.jungle * 0.95 + b.swamp * 0.7 + b.plains * 0.2 + b.high * 0.25, (x, h, z) => tileOf(x, z).ferns.push([x, h, z, 1.2 + rnd() * 2.2, rnd() * 6.28, rnd() < 0.5 ? 0 : 1]));
  scatter(G.bushes, b => b.plains * 0.8 + b.high * 0.7 + b.jungle * 0.4 + b.swamp * 0.3, (x, h, z) => tileOf(x, z).bushes.push([x, h, z, 0.8 + rnd() * 1.2, rnd() * 6.28]));
  scatter(G.rocks, b => 0.15 + b.high * 0.8 + b.volc * 0.8, (x, h, z, b) => { const s = 0.5 + Math.pow(rnd(), 3) * 6; tileOf(x, z).rocks.push([x, h - s * 0.15, z, s, rnd() * 6.28, Math.floor(rnd() * 7), b.volc]); if (s > 1.5) addCircle(x, z, s * 0.7); });
  scatter(Math.round(G.ferns * (ctx.gfxName === 'low' ? 0.35 : 0.6)), b => 0.35 + b.high * 0.5 + b.volc * 0.6 + b.plains * 0.2, (x, h, z, b) => { const s = 0.06 + Math.pow(rnd(), 2) * 0.3; tileOf(x, z).pebbles.push([x, h - s * 0.2, z, s, rnd() * 6.28, Math.floor(rnd() * 6), b.volc]); });
  scatter(Math.round(G.rocks * 0.25), b => b.swamp * 0.9 + b.volc * 0.6 + b.plains * 0.05, (x, h, z) => { const s = 0.8 + rnd() * 1.2; tileOf(x, z).dead.push([x, h - 0.2, z, s, rnd() * 6.28, rnd() < 0.6 ? 0 : 1]); addCircle(x, z, 0.5 * s); });
  scatter(G.mush, (b, x, z) => b.jungle * 0.25 + b.swamp * 0.3 + (Math.hypot(x + 1450, z + 150) < 160 ? 6 : 0), (x, h, z) => {
    for (let k = 0, m = 2 + Math.floor(rnd() * 6); k < m; k++) tileOf(x, z).mush.push([x + (rnd() - 0.5) * 3, h, z + (rnd() - 0.5) * 3, 0.4 + rnd() * 1.1, rnd() * 6.28, rnd()]);
  });
  // ---- build instanced meshes per tile
  const rows = A.atlasRows;
  const treeMat = new THREE.MeshStandardMaterial({ map: A.atlas, alphaTest: 0.42, roughness: 0.9, side: THREE.DoubleSide });
  if (G.msaa) treeMat.alphaToCoverage = true;
  patchImpostor(treeMat, rows, false);
  const treeDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: A.atlas, alphaTest: 0.42, side: THREE.DoubleSide });
  patchImpostor(treeDepth, rows, true);
  const quad = new THREE.PlaneGeometry(1, 1); quad.translate(0, 0.5, 0);
  const fernParts = glbParts(A.fern).filter(p => /_a|_d/.test(p.name)).slice(0, 2);
  if (fernParts.length < 2) fernParts.push(...glbParts(A.fern).slice(0, 2 - fernParts.length));
  fernParts.forEach(p => { p.mat = p.mat.clone(); windPatch(p.mat, 0.6); p.mat.side = THREE.DoubleSide; });
  const bushParts = glbParts(A.bush);
  const rockParts = glbParts(A.rocks).concat(glbParts(A.boulder));
  const volcRockMat = new THREE.MeshStandardMaterial({ color: 0x1c1816, roughness: 0.8 });
  const deadParts = [glbParts(A.dead), glbParts(A.stump)];
  const mushGeo = (() => { const s = new THREE.CylinderGeometry(0.035, 0.05, 0.3, 6); s.translate(0, 0.15, 0); const c = new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); c.scale(1, 0.6, 1); c.translate(0, 0.29, 0); return mergeGeometries([s.toNonIndexed(), c.toNonIndexed()]); })();
  const mushMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const inst = (geo, mat, list, shadow, f) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((e, i) => { f ? f(e, i, im) : (q.setFromAxisAngle(up, e[4]), s3.setScalar(e[3]), p3.set(e[0], e[1], e[2]), m4.compose(p3, q, s3), im.setMatrixAt(i, m4)); });
    im.castShadow = shadow && G.shadows; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); return im;
  };
  tiles.forEach((t, idx) => {
    const cx = -HALF + (idx % TN + 0.5) * TILE, cz = -HALF + (Math.floor(idx / TN) + 0.5) * TILE;
    const layers = [];
    if (t.trees.length) {
      const g = quad.clone(), n = t.trees.length, aRot = new Float32Array(n), aBB = new Float32Array(n * 4);
      t.trees.forEach((e, i) => { const md = A.metas[e[5]]; aRot[i] = e[4]; aBB.set([md.frameW, md.frameH, md.baseOffset, e[5]], i * 4); });
      g.setAttribute('aRot', new THREE.InstancedBufferAttribute(aRot, 1)); g.setAttribute('aBB', new THREE.InstancedBufferAttribute(aBB, 4));
      const im = inst(g, treeMat, t.trees, true, (e, i, im) => { m4.makeScale(e[3], e[3], e[3]); m4.setPosition(e[0], e[1], e[2]); im.setMatrixAt(i, m4); });
      im.customDepthMaterial = treeDepth;
      im.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, groundY(cx, cz), cz), TILE);
      im.frustumCulled = true; layers.push({ obj: im, dist: G.far });
    }
    for (const type of ['fern', 'palm', 'cycad']) { const im = inst(geos[type], plantMat, t.plants[type], true); if (im) layers.push({ obj: im, dist: G.palmDist }); }
    [0, 1].forEach(k => { const l = t.ferns.filter(e => e[5] === k); const p = fernParts[k]; if (p) { const im = inst(p.geo, p.mat, l, false); if (im) layers.push({ obj: im, dist: G.plantDist }); } });
    bushParts.forEach(p => { const im = inst(p.geo, p.mat, t.bushes, false); if (im) layers.push({ obj: im, dist: G.plantDist * 1.6 }); });
    for (let k = 0; k < 7; k++) {
      const l = t.rocks.filter(e => e[5] % rockParts.length === k); const p = rockParts[k % rockParts.length]; if (!p) continue;
      const lv = l.filter(e => e[6] > 0.5), ln = l.filter(e => e[6] <= 0.5);
      for (const [list, mat] of [[ln, p.mat], [lv, volcRockMat]]) { const im = inst(p.geo, mat, list, true, (e, i, im) => { q.setFromEuler(new THREE.Euler(0, e[4], 0)); s3.set(e[3], e[3] * (0.7 + (i % 3) * 0.2), e[3]); p3.set(e[0], e[1], e[2]); m4.compose(p3, q, s3); im.setMatrixAt(i, m4); }); if (im) layers.push({ obj: im, dist: G.palmDist }); }
    }
    for (let k = 0; k < 6; k++) { const l = t.pebbles.filter(e => e[5] === k); const p = rockParts[k]; if (!p || !l.length) continue;
      const im = inst(p.geo, p.mat, l, false, (e, i, im) => { q.setFromEuler(new THREE.Euler(e[4], e[4] * 2, 0)); s3.set(e[3], e[3] * 0.6, e[3]); p3.set(e[0], e[1], e[2]); m4.compose(p3, q, s3); im.setMatrixAt(i, m4); });
      if (im) layers.push({ obj: im, dist: G.plantDist * 0.8 }); }
    [0, 1].forEach(k => { const l = t.dead.filter(e => e[5] === k); deadParts[k].forEach(p => { const im = inst(p.geo, p.mat, l, true); if (im) layers.push({ obj: im, dist: G.palmDist }); }); });
    if (t.mush.length) {
      const im = inst(mushGeo, mushMat, t.mush, false, (e, i, im) => { q.setFromAxisAngle(up, e[4]); s3.setScalar(e[3]); p3.set(e[0], groundY(e[0], e[2]), e[2]); m4.compose(p3, q, s3); im.setMatrixAt(i, m4); col.setHSL(0.47 + e[5] * 0.2, 0.9, 0.55).multiplyScalar(2.2); im.setColorAt(i, col); });
      layers.push({ obj: im, dist: G.plantDist * 1.5 });
    }
    world.tiles.push({ cx, cz, layers });
  });
}
export function updateTiles(px, pz) {
  for (const t of world.tiles) {
    const d = Math.hypot(t.cx - px, t.cz - pz) - TILE * 0.7;
    for (const l of t.layers) l.obj.visible = d < l.dist;
  }
}

// ------------------------------------------------------------ grass blades (follow the player)
function buildGrass(scene) {
  const G = ctx.G; if (!G.grass) return;
  const N = grid.N, data = new Float32Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { data[i * 4] = grid.h[i]; data[i * 4 + 1] = world.grassW[i]; }
  const ht = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.FloatType);
  ht.magFilter = ht.minFilter = THREE.NearestFilter; ht.generateMipmaps = false; ht.needsUpdate = true;
  const blade = new THREE.InstancedBufferGeometry();
  const bp = [-0.022, 0, 0, 0.022, 0, 0, -0.015, 0.45, 0, 0.015, 0.45, 0, 0, 1, 0];
  blade.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  const n = G.grass, S = G.grassSize, off = new Float32Array(n * 2), rr = new Float32Array(n * 4), rnd = mulberry(5);
  for (let i = 0; i < n; i++) { off[i * 2] = rnd() * S; off[i * 2 + 1] = rnd() * S; rr.set([0.35 + rnd() * 0.55, rnd() * 6.28, rnd(), rnd() * 6.28], i * 4); }
  blade.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2));
  blade.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rr, 4));
  blade.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: world.uniforms.uTime, uPlayer: { value: new THREE.Vector2() }, uS: { value: S }, tH: { value: ht }, uN: { value: N }, uCell: { value: grid.cell }, uHalf: { value: HALF },
      uFogColor: { value: new THREE.Color(0x0b111b) }, uFogDensity: { value: G.fog }, uMoon: { value: new THREE.Vector3() }, uLantern: { value: new THREE.Vector4(0, 0, 0, 0) } },
    vertexShader: `
      uniform float uTime, uS, uN, uCell, uHalf; uniform vec2 uPlayer; uniform sampler2D tH; uniform vec4 uLantern;
      attribute vec2 aOff; attribute vec4 aRnd; varying float vY; varying float vC; varying float vFog; varying float vLant;
      vec2 samp(vec2 p) {
        vec2 f = (p + uHalf) / uCell; ivec2 i = ivec2(floor(f)); vec2 u = fract(f);
        vec2 a = texelFetch(tH, i, 0).rg, b = texelFetch(tH, i + ivec2(1, 0), 0).rg, c = texelFetch(tH, i + ivec2(0, 1), 0).rg, d = texelFetch(tH, i + ivec2(1, 1), 0).rg;
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }
      void main() {
        vec2 p = uPlayer + mod(aOff - uPlayer + uS * 0.5, uS) - uS * 0.5;
        vec2 hw = samp(p);
        float d = length(p - uPlayer);
        float s = aRnd.x * smoothstep(0.08, 0.4, hw.y) * (1.0 - smoothstep(uS * 0.32, uS * 0.5, d));
        if (s < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec3 v = position * vec3(1.0, s * (0.5 + hw.y * 0.6), 1.0);
        float c = cos(aRnd.y), sn = sin(aRnd.y);
        v = vec3(v.x * c, v.y, v.x * sn);
        float w = sin(uTime * 1.6 + p.x * 0.12 + p.y * 0.09 + aRnd.w) * 0.22 + sin(uTime * 3.1 + p.x * 0.5) * 0.05;
        v.x += w * position.y * position.y; v.z += w * 0.6 * position.y * position.y;
        vec3 wp = vec3(p.x, hw.x - 0.05, p.y) + v;
        vec2 away = wp.xz - uPlayer; float pd = length(away);
        if (pd < 1.2) wp.xz += normalize(away + 1e-4) * (1.2 - pd) * position.y * 0.8;
        vY = position.y; vC = aRnd.z;
        vLant = uLantern.w * max(0.0, 1.0 - length(wp - uLantern.xyz) / 9.0);
        vec4 mv = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mv;
        float fd = length(mv.xyz); vFog = 1.0 - exp(-0.0 - pow(fd * ${G.fog.toFixed(5)}, 2.0));
      }`,
    fragmentShader: `
      uniform vec3 uFogColor; varying float vY; varying float vC; varying float vFog; varying float vLant;
      void main() {
        vec3 base = mix(vec3(0.006, 0.012, 0.006), vec3(0.018 + vC * 0.02, 0.04 + vC * 0.025, 0.014), vY);
        vec3 col = base + vec3(0.03, 0.045, 0.07) * vY * 0.3 + vec3(1.0, 0.55, 0.25) * vLant * vLant * 0.05 * (0.4 + vY);
        col = mix(col, uFogColor, vFog);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(blade, mat); mesh.frustumCulled = false; scene.add(mesh);
  world.grass = mat;
}

// ------------------------------------------------------------ landmarks
function buildLandmarks(scene, A) {
  // campfire
  const fp = A.firepit.scene.clone(); const cy = groundY(START.x, START.z);
  fp.position.set(START.x, cy, START.z); fp.scale.setScalar(1.6); fp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); scene.add(fp);
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.0, 0.35), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const flames = new THREE.Group(); flames.position.set(START.x, cy + 0.3, START.z); scene.add(flames);
  for (let i = 0; i < 5; i++) { const f = new THREE.Mesh(new THREE.ConeGeometry(0.25 + Math.random() * 0.15, 1 + Math.random() * 0.6, 7), flameMat); f.position.set((Math.random() - 0.5) * 0.5, 0.5, (Math.random() - 0.5) * 0.5); flames.add(f); }
  world.flames = flames;
  world.lightSpots.push({ pos: new THREE.Vector3(START.x, cy + 1.6, START.z), color: 0xff8a3a, intensity: 90, dist: 40, flicker: 0.25, shadow: true });
  const tentMat = new THREE.MeshStandardMaterial({ color: 0x3d3326, roughness: 1, side: THREE.DoubleSide });
  const tent = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2.6, 4, 1, true), tentMat); tent.position.set(START.x + 5, cy + 1.3, START.z - 3); tent.rotation.y = 0.5; tent.castShadow = true; scene.add(tent);
  const log = A.dead.scene.clone(); log.scale.setScalar(0.6); log.rotation.set(0, 1.2, Math.PI / 2); log.position.set(START.x - 2.6, cy + 0.3, START.z + 1); scene.add(log);
  addCircle(START.x + 5, START.z - 3, 2.2); addCircle(START.x, START.z, 1.1);

  // obsidian ring
  const L = LANDMARKS.find(l => l.id === 'monoliths'); const ly = groundY(L.x, L.z);
  const obs = new THREE.MeshStandardMaterial({ color: 0x050508, roughness: 0.12, metalness: 0.4 });
  const rune = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.4, 3.2) });
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2, x = L.x + Math.cos(a) * 26, z = L.z + Math.sin(a) * 26, h = 9 + (i % 3) * 3;
    const s = new THREE.Mesh(new THREE.BoxGeometry(2.4, h, 1.1), obs); s.position.set(x, ly + h / 2 - 0.5, z); s.rotation.y = -a + Math.PI / 2; s.rotation.z = (Math.random() - 0.5) * 0.08; s.castShadow = true; scene.add(s);
    for (let k = 0; k < 4; k++) { const r = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.7), rune); r.position.set(0, -h / 2 + 2 + k * 1.6, -0.56); r.rotation.y = Math.PI; s.add(r); }
    addCircle(x, z, 1.6);
  }
  const altar = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 3, 1.2, 8), obs); altar.position.set(L.x, ly + 0.5, L.z); scene.add(altar); addCircle(L.x, L.z, 3);
  world.lightSpots.push({ pos: new THREE.Vector3(L.x, ly + 4, L.z), color: 0x9a4aff, intensity: 160, dist: 60, flicker: 0.05 });

  // titan skeleton
  const T = LANDMARKS.find(l => l.id === 'titan'); const ty = groundY(T.x, T.z);
  const bone = new THREE.MeshStandardMaterial({ color: 0xb8ae96, roughness: 0.85 });
  const sk = new THREE.Group(); sk.position.set(T.x, ty, T.z); sk.rotation.y = 0.6; scene.add(sk);
  const spine = []; for (let i = 0; i <= 40; i++) { const t = i / 40, x = (t - 0.5) * 120, y = 6 + Math.sin(t * Math.PI) * 9 - (t > 0.8 ? (t - 0.8) * 30 : 0); spine.push(new THREE.Vector3(x, y, Math.sin(t * 5) * 3)); }
  for (let i = 0; i < spine.length; i++) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.6 + Math.sin(i / 40 * Math.PI) * 1.5, 1.6), bone); v.position.copy(spine[i]); v.castShadow = true; sk.add(v);
    if (i > 8 && i < 26 && i % 2 === 0) for (const side of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(7 + Math.sin(i / 40 * Math.PI) * 3, 0.35, 6, 18, Math.PI * 0.85), bone);
      r.position.copy(spine[i]); r.rotation.set(0, Math.PI / 2, side > 0 ? -Math.PI / 2 - 0.2 : Math.PI / 2 + 0.2 + Math.PI); r.castShadow = true; sk.add(r);
    }
  }
  const skull = new THREE.Mesh(new THREE.BoxGeometry(7, 3, 3.5), bone); skull.position.set(64, 1.6, 0); skull.rotation.z = -0.25; skull.castShadow = true; sk.add(skull);
  for (let i = 0; i < 6; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.2, 5), bone); t.position.set(61.5 + i, 0.4, 1.6); t.rotation.x = Math.PI; sk.add(t); }
  sk.updateMatrixWorld(true);
  for (let i = 0; i < spine.length; i += 3) { const w = spine[i].clone().applyMatrix4(sk.matrixWorld); addCircle(w.x, w.z, 2); }

  // the needles (stone spires)
  const S = LANDMARKS.find(l => l.id === 'spires'); const rp = glbParts(A.boulder)[0]; const rnd = mulberry(77);
  for (let i = 0; i < 26; i++) {
    const a = rnd() * 6.28, d = rnd() * 140, x = S.x + Math.cos(a) * d, z = S.z + Math.sin(a) * d, h = 20 + rnd() * 60;
    const m = new THREE.Mesh(rp.geo, rp.mat); m.position.set(x, groundY(x, z) - 2, z); m.scale.set(3 + rnd() * 3, h / 2, 3 + rnd() * 3); m.rotation.y = rnd() * 6; m.castShadow = true; m.receiveShadow = true; scene.add(m);
    addCircle(x, z, 3.5);
  }
  // glowroot lights
  const GR = LANDMARKS.find(l => l.id === 'glow');
  for (let i = 0; i < 4; i++) { const a = i / 4 * 6.28; world.lightSpots.push({ pos: new THREE.Vector3(GR.x + Math.cos(a) * 50, groundY(GR.x, GR.z) + 3, GR.z + Math.sin(a) * 50), color: 0x30ffd0, intensity: 60, dist: 45, flicker: 0.05 }); }
  // volcano smoke column
  world.volcSmoke = [];
  const smokeTex = softTexture('rgba(255,255,255,1)');
  for (let i = 0; i < 24; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: 0x221a18, transparent: true, opacity: 0.55, depthWrite: false }));
    m.userData.t = i / 24; scene.add(m); world.volcSmoke.push(m);
  }
}
function softTexture(color) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64); grd.addColorStop(0, color); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}

// ------------------------------------------------------------ particles: fireflies, embers, mist
function buildParticles(scene) {
  const G = ctx.G, glow = softTexture('rgba(255,255,255,1)');
  const mk = (n, color, size, area) => {
    const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), ph = new Float32Array(n);
    for (let i = 0; i < n; i++) { p.set([(Math.random() - 0.5) * area, Math.random() * 6, (Math.random() - 0.5) * area], i * 3); ph[i] = Math.random() * 100; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
    const m = new THREE.PointsMaterial({ map: glow, color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts); return pts;
  };
  world.fireflies = mk(G.gfx === 'low' ? 120 : 400, new THREE.Color(1.2, 1.7, 0.45), 0.16, 120);
  world.embers = mk(300, new THREE.Color(3, 1.2, 0.3), 0.3, 120);
  world.mist = [];
  const mt = softTexture('rgba(180,190,210,1)');
  for (let i = 0; i < G.mist; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mt, color: 0x8090a8, transparent: true, opacity: 0.08, depthWrite: false }));
    s.scale.set(30, 10, 1); s.userData = { a: Math.random() * 6.28, d: 15 + Math.random() * 90, sp: (Math.random() - 0.5) * 0.02 }; scene.add(s); world.mist.push(s);
  }
}
export function updateWorld(dt, t, player, camera) {
  world.uniforms.uTime.value = t;
  for (const m of world.waterMats) { m.normalMap.offset.x = t * 0.004; m.normalMap.offset.y = t * 0.003; }
  for (const m of world.lavaMats) { m.map.offset.x = t * 0.006; m.map.offset.y = Math.sin(t * 0.1) * 0.05; }
  if (world.sky) world.sky.position.copy(camera.position);
  if (world.moon) { const d = camera.far * 0.85; world.moon.position.copy(camera.position).addScaledVector(MOON_DIR, d); world.moon.scale.setScalar(d * 0.16); world.moon.lookAt(camera.position); }
  if (world.flames) world.flames.children.forEach((f, i) => { f.scale.y = 0.8 + Math.sin(t * 9 + i * 2) * 0.25 + Math.random() * 0.1; f.rotation.y = t * (i + 1); });
  if (world.grass) { world.grass.uniforms.uPlayer.value.set(player.x, player.z); }
  // smoke column above crater
  const cy = heightAt(VOLC.x, VOLC.z) + 40;
  world.volcSmoke?.forEach(s => { const k = (s.userData.t + t * 0.012) % 1; s.position.set(VOLC.x + Math.sin(k * 5) * 30 * k, cy + k * 420, VOLC.z + k * 120); s.scale.setScalar(40 + k * 260); s.material.opacity = 0.55 * (1 - k); });
  // fireflies / embers around the player
  const b = biomeAt(player.x, player.z);
  const fl = world.fireflies, fp = fl.geometry.attributes.position, ph = fl.geometry.attributes.aPh;
  for (let i = 0; i < fp.count; i++) {
    let x = fp.getX(i), z = fp.getZ(i);
    if (Math.abs(x - player.x) > 60 || Math.abs(z - player.z) > 60) { x = player.x + (Math.random() - 0.5) * 120; z = player.z + (Math.random() - 0.5) * 120; }
    x += Math.sin(t * 0.7 + ph.getX(i)) * dt * 0.8; z += Math.cos(t * 0.6 + ph.getX(i) * 1.3) * dt * 0.8;
    fp.setXYZ(i, x, groundY(x, z) + 0.6 + Math.sin(t + ph.getX(i)) * 1.2 + (i % 4), z);
  }
  fp.needsUpdate = true; fl.material.opacity = (b.jungle + b.swamp) * (0.6 + Math.sin(t * 3) * 0.2);
  const em = world.embers, ep = em.geometry.attributes.position;
  for (let i = 0; i < ep.count; i++) {
    let x = ep.getX(i), y = ep.getY(i), z = ep.getZ(i);
    y += dt * 1.5; x += Math.sin(t + i) * dt;
    if (y > player.y + 40 || Math.abs(x - player.x) > 60 || Math.abs(z - player.z) > 60) { x = player.x + (Math.random() - 0.5) * 120; z = player.z + (Math.random() - 0.5) * 120; y = groundY(x, z); }
    ep.setXYZ(i, x, y, z);
  }
  ep.needsUpdate = true; em.material.opacity = Math.min(1, b.volc * 1.5);
  for (const s of world.mist) {
    s.userData.a += s.userData.sp * dt;
    const x = player.x + Math.cos(s.userData.a) * s.userData.d, z = player.z + Math.sin(s.userData.a) * s.userData.d;
    s.position.set(x, groundY(x, z) + 2.5, z); s.material.opacity = 0.05 + (b.swamp + b.jungle * 0.5) * 0.08;
  }
}

// map image (for the M screen)
export function mapImage(size = 512) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const wx = -HALF + (x + 0.5) / size * SIZE, wz = -HALF + (y + 0.5) / size * SIZE, h = groundY(wx, wz);
    const b = biomeAt(wx, wz, h); let r, gg, bb;
    r = 30 * b.jungle + 70 * b.plains + 45 * b.swamp + 90 * b.high + 45 * b.volc; gg = 60 * b.jungle + 80 * b.plains + 55 * b.swamp + 90 * b.high + 30 * b.volc; bb = 30 * b.jungle + 40 * b.plains + 40 * b.swamp + 95 * b.high + 28 * b.volc;
    const shade = 0.6 + (groundY(wx + 8, wz + 8) - h) * -0.04; r *= shade; gg *= shade; bb *= shade;
    const w = waterAt(wx, wz); if (w !== null && h < w) { r = 15; gg = 30; bb = 50; }
    if (lavaAt(wx, wz) !== null) { r = 220; gg = 80; bb = 20; }
    const i = (y * size + x) * 4; img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = bb; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return c;
}
