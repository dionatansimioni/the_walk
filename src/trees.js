// Vegetação arbórea procedural: abeto-vermelho (Picea), lariço (Larix) e pinheiro-cembro (Pinus cembra),
// as três espécies reais do limite da floresta em Zermatt, mais arbustos alpinos.
// Copas feitas de galhos individuais (frondes) com normais suavizadas: nada de cones facetados.
import { MeshBuilder, cylinder, blob, starCone } from './mesh.js';
import { rng } from './math.js';

const BARK = [0.20, 0.155, 0.125];   // a casca fotográfica já é escura: a cor só a tinge
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

/** Um galho: polilinha que cai com a gravidade, fita larga (duas, em cruz) com cor da base à ponta. */
function frond(b, rand, ox, oy, oz, az, len, elev, droop, width, cIn, cOut, S, swayBase) {
  const ce = Math.cos(elev), dx = Math.cos(az) * ce, dy = Math.sin(elev), dz = Math.sin(az) * ce;
  const sx = -dz / (Math.hypot(dx, dz) || 1), sz = dx / (Math.hypot(dx, dz) || 1);     // lateral horizontal
  for (const tilt of [0, 0.95]) {                                                       // fita plana + fita inclinada
    const lx = sx * Math.cos(tilt), ly = Math.sin(tilt), lz = sz * Math.cos(tilt);
    let prev = null;
    for (let i = 0; i <= S; i++) {
      const t = i / S, w = width * Math.pow(1 - t, 0.75) * (0.85 + 0.3 * rand()) + 0.015;
      const px = ox + dx * len * t, py = oy + dy * len * t - droop * len * t * t, pz = oz + dz * len * t;
      const c = mix3(cIn, cOut, Math.pow(t, 0.8) * (0.85 + 0.3 * rand())), sw = Math.min(1, swayBase + 0.6 * t);
      const rl = Math.hypot(px, pz) || 1;
      const nx = px / rl * 0.75, nz = pz / rl * 0.75;                                   // normal ≈ radial + para cima (sombreamento macio)
      const nl = Math.hypot(nx, 0.85, nz), N = [nx / nl, 0.85 / nl, nz / nl];
      const L = [px + lx * w, py + ly * w, pz + lz * w], R = [px - lx * w, py - ly * w, pz - lz * w];
      if (prev) {
        const v = (p, cc, ss) => b.v(p[0], p[1], p[2], N[0], N[1], N[2], cc, ss);
        v(prev.L, prev.c, prev.sw); v(prev.R, prev.c, prev.sw); v(R, c, sw);
        v(prev.L, prev.c, prev.sw); v(R, c, sw); v(L, c, sw);
      }
      prev = { L, R, c, sw };
    }
  }
}

/** Conífera de copa cônica (abeto/lariço) feita de verticilos de galhos. */
function conifer(lod, seed, P) {
  const rand = rng(seed * 7919 + lod * 131 + P.salt), b = new MeshBuilder(), H = P.H;
  cylinder(b, 0, 0, 0, P.trunk, 0.05, H * 0.97, lod === 0 ? 7 : 5, BARK, mul3(BARK, 0.7), 30, 30.8);
  if (lod === 2) {
    starCone(b, 0, H * 0.18, 0, P.rMax * 0.9, H * 0.55, 6, 0, mul3(P.cIn, 1.2), P.cOut, 0.2, 0.8, rand, 0.2);
    starCone(b, 0, H * 0.55, 0, P.rMax * 0.55, H * 0.45, 5, 0, mul3(P.cIn, 1.2), P.cOut, 0.5, 1.0, rand, 0.2);
    return b.float32();
  }
  const tiers = lod === 0 ? P.tiers : Math.ceil(P.tiers * 0.6), S = lod === 0 ? 4 : 2;
  for (let k = 0; k < tiers; k++) {
    const f = k / (tiers - 1), y = H * (P.y0 + f * P.span) + (rand() - 0.5) * 0.4;
    const len = P.rMax * Math.pow(1 - f * 0.97, P.exp) * (0.85 + 0.3 * rand()) + 0.3;
    const n = Math.max(3, Math.round((P.perWhorl + (rand() - 0.5) * 2) * (1 - 0.45 * f) * (lod === 0 ? 1 : 0.75)));
    const az0 = rand() * 6.283;
    for (let j = 0; j < n; j++) {
      const az = az0 + (j / n) * 6.283 + (rand() - 0.5) * 0.5;
      const elev = P.e0 + f * P.e1 + (rand() - 0.5) * 0.25;
      frond(b, rand, 0, y, 0, az, len, elev, P.droop * (0.7 + 0.6 * rand()), P.width * (1 - 0.3 * f), mul3(P.cIn, 0.7 + 0.5 * f), P.cOut, S, 0.2 + 0.6 * f);
    }
  }
  for (let j = 0; j < 5; j++) frond(b, rand, 0, H * 0.9, 0, (j / 5) * 6.283, H * 0.1, 1.15, 0.05, 0.22, P.cIn, P.cOut, 2, 0.9);   // ponta
  return b.float32();
}

export function spruceMesh(lod, seed = 1) {
  return conifer(lod, seed, { salt: 1, H: 24, trunk: 0.34, tiers: 22, perWhorl: 9, y0: 0.14, span: 0.8, rMax: 3.4, exp: 0.95,
    e0: -0.32, e1: 0.5, droop: 0.34, width: 0.3, cIn: [0.010, 0.026, 0.014], cOut: [0.03, 0.062, 0.03] });
}
export function larchMesh(lod, seed = 1) {
  return conifer(lod, seed, { salt: 2, H: 21, trunk: 0.28, tiers: 20, perWhorl: 9, y0: 0.18, span: 0.76, rMax: 3.0, exp: 0.8,
    e0: -0.08, e1: 0.4, droop: 0.2, width: 0.24, cIn: [0.022, 0.042, 0.014], cOut: [0.07, 0.10, 0.026] });
}
/** Pinheiro-cembro: copa larga e irregular, em tufos densos, com tronco grosso e torto. */
export function arollaMesh(lod, seed = 1) {
  const rand = rng(seed * 4099 + lod * 17 + 3), b = new MeshBuilder(), H = 15;
  cylinder(b, 0, 0, 0, 0.42, 0.12, H * 0.8, lod === 0 ? 7 : 5, BARK, mul3(BARK, 0.7), 30, 30.5);
  const clumps = lod === 0 ? 13 : lod === 1 ? 8 : 4, sub = lod === 0 ? 1 : 0;
  for (let i = 0; i < clumps; i++) {
    const f = (i + rand()) / clumps, y = H * (0.3 + 0.62 * f), a = rand() * 6.283, d = (1 - f * 0.65) * (1.2 + 2.6 * rand());
    const rx = 1.5 + 1.4 * rand() - f * 0.6;
    blob(b, Math.cos(a) * d, y, Math.sin(a) * d, rx, rx * 0.62, rx * (0.8 + 0.3 * rand()), seed * 100 + i, mix3([0.012, 0.03, 0.02], [0.03, 0.062, 0.038], rand()), lod === 0 ? 2 : sub, 0.22, a, 0.3, 0, true);
  }
  blob(b, 0, H * 0.93, 0, 1.1, 1.3, 1.1, seed * 100 + 77, [0.03, 0.07, 0.04], sub, 0.3, 0, 0.15, 0, true);
  return b.float32();
}
/** Arbusto alpino (rododendro/zimbro-anão): moitas baixas e arredondadas. */
export function shrubMesh(lod, seed = 1) {
  const rand = rng(seed * 3571 + 5), b = new MeshBuilder(), n = lod === 0 ? 5 : 3;
  for (let i = 0; i < n; i++) {
    const a = rand() * 6.283, d = i ? 0.5 + 0.5 * rand() : 0, r = 0.5 + 0.35 * rand();
    blob(b, Math.cos(a) * d, r * 0.45, Math.sin(a) * d, r, r * 0.62, r, seed * 31 + i, mix3([0.03, 0.06, 0.022], [0.07, 0.11, 0.035], rand()), lod === 0 ? 1 : 0, 0.32, a, 0.2, 0, true);
  }
  return b.float32();
}

/** Samambaia: roseta de frondes arqueadas (sub-bosque úmido da mata). */
export function fernMesh(lod, seed = 1) {
  const rand = rng(seed * 2711 + 9), b = new MeshBuilder(), n = lod === 0 ? 11 : 7;
  for (let i = 0; i < n; i++) {
    const az = (i / n) * 6.283 + rand() * 0.5, len = 0.7 + 0.5 * rand();
    frond(b, rand, 0, 0.08, 0, az, len, 0.75 + 0.3 * rand(), 0.9 + 0.5 * rand(), 0.16 + 0.05 * rand(), [0.02, 0.05, 0.015], [0.07, 0.15, 0.04], lod === 0 ? 5 : 3, 0.2);
  }
  return b.float32();
}

const FLOWERS = [[0.95, 0.72, 0.03], [0.30, 0.28, 0.80], [0.92, 0.91, 0.86], [0.85, 0.22, 0.45]];   // arnica, genciana, anêmona, silene
/** Tufo de flores silvestres (variante 0..3): hastes finas com corolas de cinco pétalas. */
export function flowerMesh(lod, kind = 0, seed = 1) {
  const rand = rng(seed * 6007 + kind * 31 + 1), b = new MeshBuilder(), n = lod === 0 ? 8 : 4, C = FLOWERS[kind];
  const STEM = [0.03, 0.08, 0.02];
  for (let i = 0; i < n; i++) {
    const a = rand() * 6.283, d = 0.05 + 0.22 * rand(), x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.28 + 0.3 * rand();
    cylinder(b, x, 0, z, 0.006, 0.004, h, 3, STEM, STEM, 0, 0.9);
    for (let k = 0; k < 3; k++) { const la = rand() * 6.283; frond(b, rand, x, h * 0.2, z, la, 0.14, 0.7, 0.4, 0.035, STEM, [0.06, 0.13, 0.03], 2, 0.3); }
    const r = 0.035 + 0.02 * rand(), tilt = (rand() - 0.5) * 0.5, cx = x + tilt * 0.1, cz = z;
    const col = [C[0] * (0.85 + 0.3 * rand()), C[1] * (0.85 + 0.3 * rand()), C[2] * (0.85 + 0.3 * rand())];
    const P = 5, apex = [cx, h + 0.012, cz];
    for (let p = 0; p < P; p++) {
      const a0 = (p / P) * 6.283, a1 = ((p + 1) / P) * 6.283, am = (a0 + a1) / 2;
      b.tri(apex, [cx + Math.cos(a0) * r * 0.55, h, cz + Math.sin(a0) * r * 0.55], [cx + Math.cos(am) * r, h + 0.004, cz + Math.sin(am) * r], col, col, col, 0.95, 0.95, 0.95);
      b.tri(apex, [cx + Math.cos(am) * r, h + 0.004, cz + Math.sin(am) * r], [cx + Math.cos(a1) * r * 0.55, h, cz + Math.sin(a1) * r * 0.55], col, col, col, 0.95, 0.95, 0.95);
    }
    const eye = [0.9, 0.7, 0.05];
    b.tri([cx - r * 0.2, h + 0.014, cz], [cx + r * 0.2, h + 0.014, cz - r * 0.15], [cx + r * 0.2, h + 0.014, cz + r * 0.15], eye, eye, eye, 0.95, 0.95, 0.95);
  }
  return b.float32();
}
