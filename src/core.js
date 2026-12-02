// Shared settings, noise, world shape, collisions
import * as THREE from 'three';

export const GFX = {
  low:   { pr: 0.9,  shadows: true,  shadowRes: 1024, shadowSize: 45,   seg: 320, trees: 85000, palms: 12000, ferns: 24000,  bushes: 3000, grass: 15000,  grassSize: 42,   rocks: 700,  mush: 800,  fog: 0.0042, far: 1500, bloom: false, msaa: 0, gtao: false, atlasW: 128, lights: 2,  dinoMul: 1.0, plantDist: 110,  palmDist: 360, aniso: 4,  normals: true, lanternShadow: false, mist: 0 },
  high:  { pr: 1.0,  shadows: true,  shadowRes: 2048, shadowSize: 90,  seg: 640, trees: 130000, palms: 24000, ferns: 36000, bushes: 8000, grass: 60000,  grassSize: 70,  rocks: 1600, mush: 2500, fog: 0.0027, far: 2600, bloom: true,  msaa: 4, gtao: false, atlasW: 256, lights: 6,  dinoMul: 1.5, plantDist: 140, palmDist: 750, aniso: 8,  normals: true,  lanternShadow: false, mist: 0 },
  beast: { pr: Math.min(window.devicePixelRatio || 1, 2), shadows: true, shadowRes: 4096, shadowSize: 130, seg: 896, trees: 200000, palms: 38000, ferns: 70000, bushes: 15000, grass: 150000, grassSize: 100, rocks: 3000, mush: 5000, fog: 0.0019, far: 4000, bloom: true, msaa: 4, gtao: true, atlasW: 512, lights: 10, dinoMul: 1.8, plantDist: 190, palmDist: 1000, aniso: 16, normals: true, lanternShadow: true, mist: 0 },
};

export const ctx = { gfxName: 'high', G: null, time: 0 };

export const SIZE = 4000, HALF = SIZE / 2;

// ------------------------------------------------------------ noise
export function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
export function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z, o = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += vnoise(x * f, z * f) * a; f *= 2.03; a *= 0.5; } return s; }
export const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ------------------------------------------------------------ world layout
export const START = { x: 120, z: 160 };
export const VOLC = { x: 1250, z: -1050 };
export const SWAMP = { x: -1150, z: 950, r: 560 };
export const LAKES = [
  { x: -300, z: -600, r: 230, name: 'Mirror Lake' },
  { x: 380, z: 420, r: 90 }, { x: -700, z: 120, r: 110 }, { x: 900, z: 650, r: 120 },
  { x: -1500, z: -900, r: 130 }, { x: 250, z: -1500, r: 100 }, { x: 1550, z: 250, r: 110 }, { x: -200, z: 1450, r: 120 },
];
export const LAVA = [
  { x: VOLC.x, z: VOLC.z, r: 62, crater: true },
  { x: VOLC.x - 520, z: VOLC.z + 260, r: 38 }, { x: VOLC.x + 380, z: VOLC.z + 470, r: 30 }, { x: VOLC.x - 200, z: VOLC.z + 560, r: 26 },
];
export const LANDMARKS = [
  { id: 'camp', name: 'The Last Fire', x: START.x, z: START.z, r: 25, desc: 'Your camp. The only warm light for miles.' },
  { id: 'volcano', name: 'The Ember Crown', x: VOLC.x, z: VOLC.z, r: 420, desc: 'A living volcano. Ash falls like black snow.' },
  { id: 'lake', name: 'Mirror Lake', x: -300, z: -600, r: 260, desc: 'Still black water that holds the moon.' },
  { id: 'swamp', name: 'The Drowned Fen', x: SWAMP.x, z: SWAMP.z, r: 420, desc: 'Fog, rot and things that move under the water.' },
  { id: 'monoliths', name: 'The Obsidian Ring', x: 620, z: 760, r: 60, desc: 'Black stones older than the giants. The runes still glow.' },
  { id: 'titan', name: "Titan's Rest", x: -950, z: -1250, r: 80, desc: 'The bones of something larger than anything alive.' },
  { id: 'spires', name: 'The Needles', x: 1350, z: 1150, r: 150, desc: 'Stone spires that claw at the sky.' },
  { id: 'glow', name: 'Glowroot Hollow', x: -1450, z: -150, r: 140, desc: 'The jungle floor here breathes light.' },
  { id: 'plains', name: 'The Long Grass', x: 300, z: -500, r: 300, desc: 'Open land where the herds walk at night.' },
];
export const FLAT_SPOTS = [
  { x: START.x, z: START.z, r: 30 }, { x: 620, z: 760, r: 55 }, { x: -950, z: -1250, r: 75 }, { x: -1450, z: -150, r: 60 },
];

function rawBase(x, z) {
  let h = (fbm(x * 0.0011 + 3, z * 0.0011 - 5) - 0.5) * 75;
  h += (fbm(x * 0.005, z * 0.005) - 0.5) * 12;
  h += (fbm(x * 0.03, z * 0.03, 3) - 0.5) * 2.5;
  const hl = smooth(0.52, 0.72, fbm(x * 0.0006 + 20, z * 0.0006 + 9, 4));
  h += hl * Math.pow(1 - Math.abs(fbm(x * 0.0028 + 7, z * 0.0028, 4) * 2 - 1), 2) * 45;
  const dv = Math.hypot(x - VOLC.x, z - VOLC.z);
  h += 260 * Math.exp(-(dv * dv) / (2 * 280 * 280));
  if (dv < 90) h -= Math.pow(1 - dv / 90, 1.6) * 80;
  const ds = Math.hypot(x - SWAMP.x, z - SWAMP.z);
  const sw = 1 - smooth(SWAMP.r * 0.6, SWAMP.r, ds);
  if (sw > 0) h = lerp(h, SWAMP_LEVEL() + (fbm(x * 0.02, z * 0.02, 3) - 0.5) * 5, sw);
  const sp = Math.hypot(x - 1350, z - 1150);
  if (sp < 160) h += (1 - sp / 160) * 30;
  const d = Math.max(Math.abs(x), Math.abs(z));
  if (d > 1780) h += Math.pow(d - 1780, 1.2) * 0.8;
  return h;
}
let _swampLevel = null;
export function SWAMP_LEVEL() {
  if (_swampLevel === null) { _swampLevel = 0; let s = 0; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; s += (fbm((SWAMP.x + Math.cos(a) * 200) * 0.0011 + 3, (SWAMP.z + Math.sin(a) * 200) * 0.0011 - 5) - 0.5) * 75; } _swampLevel = s / 8 - 4; }
  return _swampLevel;
}
LAKES.forEach(l => l.level = null);
export function lakeLevel(l) { if (l.level === null) l.level = rawBase(l.x, l.z) - 2; return l.level; }
LAVA.forEach(l => l.level = null);
export function lavaLevel(l) {
  if (l.level === null) l.level = l.crater ? rawBase(l.x, l.z) + 6 : rawBase(l.x, l.z) - 1.5;
  return l.level;
}
export function heightAt(x, z) {
  let h = rawBase(x, z);
  for (const f of FLAT_SPOTS) { const t = 1 - smooth(f.r * 0.6, f.r, Math.hypot(x - f.x, z - f.z)); if (t > 0) h = lerp(h, rawBase(f.x, f.z), t); }
  for (const l of LAKES) {
    const d = Math.hypot(x - l.x, z - l.z); if (d > l.r * 1.6) continue;
    const lv = lakeLevel(l), wob = (fbm(x * 0.01, z * 0.01, 3) - 0.5) * 0.35 * l.r;
    const t = 1 - smooth(l.r * 0.55, l.r * 1.25, d + wob);
    h = lerp(h, Math.min(h, lv - 7), t);
  }
  for (const l of LAVA) {
    if (l.crater) continue;
    const d = Math.hypot(x - l.x, z - l.z); if (d > l.r * 1.8) continue;
    const t = 1 - smooth(l.r * 0.6, l.r * 1.3, d);
    h = lerp(h, Math.min(h, lavaLevel(l) - 4), t);
  }
  return h;
}

// biome weights: jungle, plains, swamp, high, volc
export function biomeAt(x, z, h) {
  const dv = Math.hypot(x - VOLC.x, z - VOLC.z);
  const volc = 1 - smooth(420, 760, dv);
  const swamp = (1 - smooth(SWAMP.r * 0.55, SWAMP.r * 1.05, Math.hypot(x - SWAMP.x, z - SWAMP.z))) * (1 - volc);
  const high = Math.max(smooth(55, 95, h ?? heightAt(x, z)), smooth(0.55, 0.7, fbm(x * 0.0006 + 20, z * 0.0006 + 9, 4))) * (1 - volc) * (1 - swamp);
  const plainsN = smooth(0.5, 0.62, fbm(x * 0.0009 - 11, z * 0.0009 + 4, 4)) + (1 - smooth(200, 420, Math.hypot(x - 300, z + 500)));
  const plains = Math.min(1, plainsN) * (1 - volc) * (1 - swamp) * (1 - high);
  const jungle = Math.max(0, 1 - volc - swamp - high - plains);
  return { jungle, plains, swamp, high, volc };
}
// precomputed biome grid with bilinear lookup (much faster than biomeAt)
const bgrid = { n: 0, d: null };
const _b = { jungle: 0, plains: 0, swamp: 0, high: 0, volc: 0 };
export function buildBiomeGrid(n = 400) {
  bgrid.n = n; bgrid.d = new Float32Array(n * n * 5); const c = SIZE / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const b = biomeAt(-HALF + (i + 0.5) * c, -HALF + (j + 0.5) * c), k = (j * n + i) * 5;
    bgrid.d[k] = b.jungle; bgrid.d[k + 1] = b.plains; bgrid.d[k + 2] = b.swamp; bgrid.d[k + 3] = b.high; bgrid.d[k + 4] = b.volc;
  }
}
export function biomeFast(x, z) {
  const n = bgrid.n; if (!n) return biomeAt(x, z);
  const fx = Math.max(0, Math.min(n - 1.001, (x + HALF) / SIZE * n - 0.5)), fz = Math.max(0, Math.min(n - 1.001, (z + HALF) / SIZE * n - 0.5));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, d = bgrid.d;
  const i1 = Math.min(n - 1, i + 1), j1 = Math.min(n - 1, j + 1);
  const a = (j * n + i) * 5, b = (j * n + i1) * 5, c = (j1 * n + i) * 5, e = (j1 * n + i1) * 5;
  const L = (o) => (d[a + o] * (1 - u) + d[b + o] * u) * (1 - v) + (d[c + o] * (1 - u) + d[e + o] * u) * v;
  _b.jungle = L(0); _b.plains = L(1); _b.swamp = L(2); _b.high = L(3); _b.volc = L(4);
  return _b;
}
export function waterAt(x, z) { // water surface height if (x,z) is inside a water body, else null
  for (const l of LAKES) if (Math.hypot(x - l.x, z - l.z) < l.r * 1.45) return lakeLevel(l);
  if (Math.hypot(x - SWAMP.x, z - SWAMP.z) < SWAMP.r) return SWAMP_LEVEL();
  return null;
}
export function lavaAt(x, z) {
  for (const l of LAVA) if (Math.hypot(x - l.x, z - l.z) < l.r * 1.4) return lavaLevel(l);
  return null;
}

// ------------------------------------------------------------ terrain grid (filled by world.js)
export const grid = { N: 0, cell: 0, h: null };
export function groundY(x, z) {
  const { N, cell, h } = grid;
  const fx = (x + HALF) / cell, fz = (z + HALF) / cell;
  const i = Math.max(0, Math.min(N - 2, Math.floor(fx))), j = Math.max(0, Math.min(N - 2, Math.floor(fz)));
  const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j));
  // same triangles as the rendered PlaneGeometry: diagonal from (i, j+1) to (i+1, j)
  const h00 = h[j * N + i], h10 = h[j * N + i + 1], h01 = h[(j + 1) * N + i], h11 = h[(j + 1) * N + i + 1];
  if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}

// ------------------------------------------------------------ static circle colliders
const circles = new Map();
export function addCircle(x, z, r) {
  const k = Math.floor(x / 25) + ',' + Math.floor(z / 25);
  let l = circles.get(k); if (!l) circles.set(k, l = []); l.push({ x, z, r });
}
export function collide(p, r) {
  const gx = Math.floor(p.x / 25), gz = Math.floor(p.z / 25);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const l = circles.get((gx + i) + ',' + (gz + j)); if (!l) continue;
    for (const c of l) {
      const dx = p.x - c.x, dz = p.z - c.z, rr = r + c.r, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-8) { const d = Math.sqrt(d2); p.x = c.x + dx / d * rr; p.z = c.z + dz / d * rr; }
    }
  }
  p.x = Math.max(-HALF + 120, Math.min(HALF - 120, p.x)); p.z = Math.max(-HALF + 120, Math.min(HALF - 120, p.z));
}

export const tmpV = new THREE.Vector3();
