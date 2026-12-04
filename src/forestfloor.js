// Detalhes do chão da floresta (procedural): rochas musgosas, troncos caídos, tocos e almofadas de musgo.
// Todas as malhas usam o formato de vértice comum (ver mesh.js); a classe de material fica no campo 'sway'
// (20 pedra, 30 casca, 10 madeira) e as texturas fotográficas vêm do atlas de detalhe.

import { MeshBuilder, VERT_FLOATS, cylinder, blob } from './mesh.js';
import { rng } from './math.js';

const MOSS = [0.022, 0.04, 0.011], MOSS_DRY = [0.042, 0.047, 0.018], ROCK = [0.30, 0.285, 0.265], BARK = [0.20, 0.155, 0.125], CUT = [0.40, 0.31, 0.20], LOGBARK = [0.12, 0.092, 0.074];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hash3 = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };

/**
 * Pinta musgo nos triângulos virados para cima de uma malha (sopa de triângulos), com bordas irregulares.
 * @param {Float32Array|number[]} a malha (modificada no lugar)
 * @param {number} amount 0..1: quanto da superfície superior é coberta
 */
export function mossify(a, amount, cls = 0) {
  // Máscara por vértice (contínua dentro do triângulo): topo voltado para cima + ruído suave do espaço.
  const noise = (x, y, z) => 0.5 * (Math.sin(x * 4.1 + Math.sin(y * 3.3)) + Math.sin(z * 3.7 + Math.sin(x * 2.9 + y)) ) * 0.5 + 0.5 * hash3(Math.floor(x * 5), Math.floor(y * 5), Math.floor(z * 5)) * 0.35;
  for (let o = 0; o < a.length; o += VERT_FLOATS) {
    const m = Math.max(0, Math.min(1, (a[o + 4] * 1.5 - 0.3 + noise(a[o], a[o + 1], a[o + 2]) * 0.7) * amount * 2.2));
    if (m <= 0) continue;
    const moss = mix(MOSS, MOSS_DRY, 0.5 + 0.5 * Math.sin(a[o] * 7 + a[o + 2] * 5));
    for (let c = 0; c < 3; c++) a[o + 6 + c] += (moss[c] - a[o + 6 + c]) * m;
  }
  return a;
}

/** Bloco de rocha com 1–3 pedras vizinhas, coberto de musgo em cima. */
export function mossRockMesh(lod, seed = 1) {
  const b = new MeshBuilder(), r = rng(seed * 977 + 5), n = lod === 0 ? 2 + Math.floor(r() * 2) : 1;
  for (let i = 0; i < n; i++) {
    const s = i === 0 ? 1 : 0.35 + r() * 0.35, a = r() * 6.28, d = i === 0 ? 0 : 0.8 + r() * 0.5;
    blob(b, Math.cos(a) * d, 0.3 * s, Math.sin(a) * d, 1.0 * s, (0.6 + r() * 0.3) * s, (0.8 + r() * 0.3) * s, seed * 13 + i, ROCK, lod === 0 ? 2 : 1, lod === 0 ? 0.2 : 0.16, r() * 6.28, 0.16, 20, true);
  }
  return mossify(b.float32(), 0.85, 0);
}

/** Transforma uma malha vertical (eixo y) em horizontal ao longo de +x, com a base em y = 0. */
function layDown(a, lift) {
  for (let o = 0; o < a.length; o += VERT_FLOATS) {
    const x = a[o], y = a[o + 1], nx = a[o + 3], ny = a[o + 4];
    a[o] = y; a[o + 1] = -x + lift; a[o + 3] = ny; a[o + 4] = -nx;
  }
  return a;
}

/** Tronco caído (≈ 5 m, escala pela instância): casca, ponta quebrada, tocos de galhos, raízes expostas e musgo. */
export function logMesh(lod, seed = 1) {
  const r = rng(seed * 31 + 7), L = 4.5 + r() * 2, R0 = 0.26 + r() * 0.12, sides = lod === 0 ? 10 : 6, segs = lod === 0 ? 6 : 3;
  const b = new MeshBuilder();
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs, ra = R0 * (1 - 0.3 * t0), rb = R0 * (1 - 0.3 * t1);
    cylinder(b, 0, t0 * L, 0, ra, rb, L / segs, sides, mix(LOGBARK, [0.07, 0.055, 0.045], t0 * 0.4), mix(LOGBARK, [0.07, 0.055, 0.045], t1 * 0.4), 0, 0);
  }
  const a = b.a.slice();                        // classe de casca em todos os vértices do tronco
  for (let o = 0; o < a.length; o += VERT_FLOATS) a[o + 9] = 30;
  const arr = Array.from(layDown(a, R0 * 0.85));
  const lb = new MeshBuilder();
  // Raízes expostas na base e ponta quebrada de madeira clara.
  const roots = lod === 0 ? 5 : 2;
  for (let i = 0; i < roots; i++) {
    const an = (i / roots) * 6.28 + r(), rr = R0 * (0.5 + r() * 0.5);
    blob(lb, 0.05 + r() * 0.3, R0 * 0.85 + Math.sin(an) * R0 * 0.8, Math.cos(an) * R0 * 0.95, rr * 1.6, rr * 0.5, rr * 0.5, seed * 7 + i, LOGBARK, 1, 0.14, an, 0.1, 30, true);
  }
  blob(lb, L + 0.02, R0 * 0.85 - R0 * 0.05, 0, R0 * 0.1, R0 * 0.7, R0 * 0.7, seed, CUT, lod === 0 ? 1 : 0, 0.05, 0, 0.1, 10);
  for (let i = 0, n = lod === 0 ? 3 : 0; i < n; i++) {          // tocos de galhos quebrados
    const an = r() * 6.28, x = L * (0.2 + 0.6 * r());
    blob(lb, x, R0 * 0.85 + Math.cos(an) * R0 * 1.1 + 0.12, Math.sin(an) * R0 * 1.1, 0.045, 0.2 + r() * 0.15, 0.045, seed * 11 + i, BARK, 0, 0.2, 0, 0.1, 30);
  }
  const out = arr.concat(lb.a);
  // Musgo por cima do tronco (almofadas macias).
  const mb = new MeshBuilder(), cushions = lod === 0 ? 5 : 2;
  for (let i = 0; i < cushions; i++) {
    const x = L * (0.1 + 0.8 * r()), s = 0.18 + r() * 0.3;
    blob(mb, x, R0 * 1.55 * (1 - 0.3 * x / L), (r() - 0.5) * R0 * 0.6, s * 1.6, s * 0.4, s, seed * 5 + i, mix(MOSS, MOSS_DRY, r()), lod === 0 ? 1 : 0, 0.3, r() * 6.28, 0.25, 0, true);
  }
  return Float32Array.from(out.concat(mb.a));
}

/** Toco com topo de madeira clara cortada, raízes e musgo. */
export function stumpMesh(lod, seed = 1) {
  const r = rng(seed * 53 + 11), R = 0.28 + r() * 0.2, H = 0.35 + r() * 0.7, b = new MeshBuilder(), sides = lod === 0 ? 10 : 6;
  cylinder(b, 0, 0, 0, R * 1.25, R * 0.95, H, sides, mix(BARK, [0.1, 0.08, 0.06], 0.3), BARK, 30, 30);
  for (let o = 0; o < b.a.length; o += VERT_FLOATS) b.a[o + 9] = 30;
  // Topo: leque de triângulos irregular, madeira clara.
  const top = [0, H, 0], ring = [];
  for (let i = 0; i < sides; i++) { const a = (i / sides) * 6.2832; ring.push([Math.cos(a) * R * 0.95, H + (r() - 0.3) * 0.08, Math.sin(a) * R * 0.95]); }
  for (let i = 0; i < sides; i++) b.tri(top, ring[(i + 1) % sides], ring[i], CUT, CUT, CUT, 10);
  const roots = lod === 0 ? 5 : 3;
  for (let i = 0; i < roots; i++) {
    const an = (i / roots) * 6.28 + r(), d = R * 1.1;
    blob(b, Math.cos(an) * d, 0.04, Math.sin(an) * d, R * 0.7, R * 0.3, R * 0.25, seed * 3 + i, LOGBARK, 1, 0.12, -an, 0.1, 30, true);
  }
  blob(b, (r() - 0.5) * R * 0.4, H + 0.02, (r() - 0.5) * R * 0.4, R * 0.45, 0.07, R * 0.4, seed, mix(MOSS, MOSS_DRY, r()), lod === 0 ? 1 : 0, 0.25, 0, 0.2, 0, true);
  return b.float32();
}

/** Almofadas de musgo e folhas caídas rente ao chão (escalas pequenas, sem textura). */
export function mossPatchMesh(lod, seed = 1) {
  const r = rng(seed * 17 + 3), b = new MeshBuilder(), n = lod === 0 ? 6 : 3;
  for (let i = 0; i < n; i++) {
    const a = r() * 6.28, d = r() * 0.55, s = 0.25 + r() * 0.3;
    blob(b, Math.cos(a) * d, 0.02, Math.sin(a) * d, s, 0.1 + r() * 0.07, s * (0.7 + r() * 0.5), seed * 9 + i, mix(MOSS, MOSS_DRY, r() * r()), lod === 0 ? 1 : 0, 0.3, r() * 6.28, 0.25, 0, true);
  }
  return b.float32();
}

/**
 * Tufo de grama fotográfico: três cartões cruzados (60°) com recortes reais de touceiras (camada 4 do atlas de folhagem).
 * @param {number[][]} clumps retângulos (x, y, w, h) em pixels do atlas 1024²; a faixa de tufos começa em v = 0
 */
export function tuftMesh(lod, seed, clumps, layer = 4) {
  const r = rng(seed * 131 + 17), b = new MeshBuilder(), n = lod === 0 ? 3 : 2, S = 1024;
  for (let i = 0; i < n; i++) {
    const [x, y, w, h] = clumps[Math.floor(r() * clumps.length)], hh = 0.30 + 0.12 * r(), ww = hh * (w / h), a = (i / n) * Math.PI + r() * 0.4, ca = Math.cos(a), sa = Math.sin(a);
    const u0 = x / S, u1 = (x + w) / S, v0 = y / S, v1 = (y + h) / S, flip = r() < 0.5;
    const P = (s, yy) => [ca * ww * s, yy, sa * ww * s];
    const V = (s, yy, u, v, sway) => { const p = P(s, yy); b.v(p[0], p[1], p[2], 0, 1, 0, [1, 1, 1], 40 + sway, 2 * layer + u, v); };
    const ua = flip ? u1 : u0, ub = flip ? u0 : u1;
    V(-0.5, 0, ua, v1, 0); V(0.5, 0, ub, v1, 0); V(0.5, hh, ub, v0, 0.7);
    V(-0.5, 0, ua, v1, 0); V(0.5, hh, ub, v0, 0.7); V(-0.5, hh, ua, v0, 0.7);
    V(0.5, 0, ub, v1, 0); V(-0.5, 0, ua, v1, 0); V(-0.5, hh, ua, v0, 0.7);
    V(0.5, 0, ub, v1, 0); V(-0.5, hh, ua, v0, 0.7); V(0.5, hh, ub, v0, 0.7);
  }
  return b.float32();
}
