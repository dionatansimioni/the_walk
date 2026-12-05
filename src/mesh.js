// Construtor de malhas procedurais de baixo polígono (sem arquivos de modelo).
// Vértice = 10 floats: posição(3), normal(3), cor RGB(3), peso de balanço ao vento(1).
// Todas as malhas são "sopa de triângulos" (sem índices): simples e suficiente.

import { rng } from './math.js';

export const VERT_FLOATS = 12;   // pos3, normal3, cor3, sway/classe1, uv2 (u = 2×camada de folhagem + u)

export class MeshBuilder {
  constructor() { this.a = []; }
  get vertexCount() { return this.a.length / VERT_FLOATS; }
  v(x, y, z, nx, ny, nz, c, w = 0, u = 0, t = 0) { this.a.push(x, y, z, nx, ny, nz, c[0], c[1], c[2], w, u, t); }
  /** Triângulo com normal de face (calculada). Cores por vértice opcionais. */
  tri(p0, p1, p2, c0, c1 = c0, c2 = c0, w0 = 0, w1 = w0, w2 = w0) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.v(p0[0], p0[1], p0[2], nx, ny, nz, c0, w0);
    this.v(p1[0], p1[1], p1[2], nx, ny, nz, c1, w1);
    this.v(p2[0], p2[1], p2[2], nx, ny, nz, c2, w2);
  }
  quad(p0, p1, p2, p3, c, w = 0) { this.tri(p0, p1, p2, c, c, c, w); this.tri(p0, p2, p3, c, c, c, w); }
  /** Dupla face: útil para folhas/placas finas. */
  quad2(p0, p1, p2, p3, c, w = 0) { this.quad(p0, p1, p2, p3, c, w); this.quad(p0, p3, p2, p1, c, w); }
  float32() { return new Float32Array(this.a); }
}

const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

/** Cilindro/tronco cônico (sem tampas) com normais radiais suaves. */
export function cylinder(b, x, y, z, r0, r1, h, sides, c0, c1 = c0, sway0 = 0, sway1 = 0) {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    const c = [Math.cos(a0), Math.sin(a0)], d = [Math.cos(a1), Math.sin(a1)];
    const P = (r, a, yy) => [x + r * a[0], yy, z + r * a[1]];
    b.v(...P(r0, c, y), c[0], 0, c[1], c0, sway0); b.v(...P(r0, d, y), d[0], 0, d[1], c0, sway0); b.v(...P(r1, c, y + h), c[0], 0, c[1], c1, sway1);
    b.v(...P(r0, d, y), d[0], 0, d[1], c0, sway0); b.v(...P(r1, d, y + h), d[0], 0, d[1], c1, sway1); b.v(...P(r1, c, y + h), c[0], 0, c[1], c1, sway1);
  }
}

/** Cone "estrela": anel de pontas alternando raio (ramos de pinheiro). Cor escurece para dentro (oclusão). */
export function starCone(b, x, y, z, r, h, points, jag, cBase, cTip, swayBase, swayTip, rand, droop = 0.35) {
  const n = points * 2;
  const ring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.2;
    const rr = r * (i % 2 === 0 ? 1 : 1 - jag) * (0.88 + 0.24 * rand());
    ring.push([x + Math.cos(a) * rr, y - droop * (i % 2 === 0 ? 1 : 0.2) * r * 0.25 + (rand() - 0.5) * 0.15, z + Math.sin(a) * rr]);
  }
  const apex = [x, y + h, z], center = [x, y + h * 0.18, z];
  const dark = mul3(cBase, 0.42);
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    const cp = i % 2 === 0 ? cBase : mix3(cBase, dark, 0.35), cq = (i + 1) % 2 === 0 ? cBase : mix3(cBase, dark, 0.35);
    b.tri(p, apex, q, cp, cTip, cq, swayBase, swayTip, swayBase);
    b.tri(q, center, p, dark, dark, dark, swayBase, swayBase, swayBase);   // face inferior (sombra)
  }
}

/** Esfera achatada de baixo polígono, deformada por ruído (rochas, corpos de animais). */
export function blob(b, cx, cy, cz, rx, ry, rz, seed, col, sub = 1, rough = 0.25, yawRot = 0, colVar = 0.12, w = 0, smooth = false) {
  const rand = rng(seed);
  // Icosaedro + subdivisão.
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((v) => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; });
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < sub; s++) {
    const cache = new Map(), nf = [];
    const mid = (i, j) => {
      const k = i < j ? i + '_' + j : j + '_' + i;
      if (cache.has(k)) return cache.get(k);
      const m = [(V[i][0] + V[j][0]) / 2, (V[i][1] + V[j][1]) / 2, (V[i][2] + V[j][2]) / 2], l = Math.hypot(...m);
      V.push([m[0] / l, m[1] / l, m[2] / l]); cache.set(k, V.length - 1); return V.length - 1;
    };
    for (const [a, c, d] of F) { const ab = mid(a, c), bc = mid(c, d), ca = mid(d, a); nf.push([a, ab, ca], [c, bc, ab], [d, ca, bc], [ab, bc, ca]); }
    F = nf;
  }
  const disp = V.map(() => 1 + (rand() - 0.5) * 2 * rough);
  const cosY = Math.cos(yawRot), sinY = Math.sin(yawRot);
  const pt = (idx) => {
    const v = V[idx], k = disp[idx];
    const x = v[0] * rx * k, z = v[2] * rz * k;
    return [cx + x * cosY - z * sinY, cy + v[1] * ry * k, cz + x * sinY + z * cosY];
  };
  for (const [i, j, k] of F) {
    const f = 1 + (rand() - 0.5) * 2 * colVar;
    if (!smooth) { b.tri(pt(i), pt(j), pt(k), mul3(col, f), mul3(col, f), mul3(col, f), w); continue; }
    for (const idx of [i, j, k]) {          // normal de elipsoide por vértice: copa macia, sem facetas
      const v = V[idx], p = pt(idx), nx = v[0] / rx, ny = v[1] / ry, nz = v[2] / rz, l = Math.hypot(nx, ny, nz) || 1;
      b.v(p[0], p[1], p[2], (nx * cosY - nz * sinY) / l, ny / l, (nx * sinY + nz * cosY) / l, mul3(col, f), w);
    }
  }
}

export function box(b, cx, cy, cz, sx, sy, sz, c, yaw = 0, cTop = c, w = 0) {
  const hx = sx / 2, hz = sz / 2, cs = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (x, y, zz) => [cx + x * cs - zz * sn, cy + y, cz + x * sn + zz * cs];
  const y0 = -sy / 2, y1 = sy / 2;
  const s = [P(-hx, y0, -hz), P(hx, y0, -hz), P(hx, y0, hz), P(-hx, y0, hz), P(-hx, y1, -hz), P(hx, y1, -hz), P(hx, y1, hz), P(-hx, y1, hz)];
  b.quad(s[3], s[2], s[6], s[7], c, w); b.quad(s[1], s[0], s[4], s[5], c, w);
  b.quad(s[2], s[1], s[5], s[6], c, w); b.quad(s[0], s[3], s[7], s[4], c, w);
  b.quad(s[7], s[6], s[5], s[4], cTop, w); b.quad(s[0], s[1], s[2], s[3], mul3(c, 0.5), w);
}

/** Telhado de duas águas (prisma): cumeeira ao longo de X local, beiral saliente. */
export function gable(b, cx, cy, cz, len, wid, hgt, c, yaw = 0, cEdge = c, w = 0) {
  const hx = len / 2, hz = wid / 2, cs = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (x, y, zz) => [cx + x * cs - zz * sn, cy + y, cz + x * sn + zz * cs];
  const a = P(-hx, 0, -hz), bb = P(hx, 0, -hz), cc = P(hx, 0, hz), d = P(-hx, 0, hz), r0 = P(-hx, hgt, 0), r1 = P(hx, hgt, 0);
  b.quad2(a, bb, r1, r0, c, w); b.quad2(d, r0, r1, cc, mul3(c, 0.92), w);
  b.tri(a, r0, d, cEdge, cEdge, cEdge, w); b.tri(bb, cc, r1, cEdge, cEdge, cEdge, w);
}

// ---------------------------------------------------------------- Modelos

const NEEDLE = [0.018, 0.040, 0.022], NEEDLE_TIP = [0.045, 0.082, 0.038];
const BARK = [0.10, 0.065, 0.04];

/** Pinheiro/abeto em 3 níveis de detalhe. Altura ≈ 17 m na escala 1. */
export function pineMesh(lod, seed = 1) {
  const rand = rng(seed * 977 + lod);
  const b = new MeshBuilder();
  const H = 17;
  cylinder(b, 0, 0, 0, 0.32, 0.07, H, lod === 0 ? 7 : 5, BARK, mul3(BARK, 0.8), 30, 30.9);
  const tiers = lod === 0 ? 11 : lod === 1 ? 7 : 4;
  const pts = lod === 0 ? 9 : lod === 1 ? 6 : 4;
  for (let k = 0; k < tiers; k++) {
    const f = k / (tiers - 1);
    const y = 1.4 + f * (H - 5.2) + (rand() - 0.5) * 0.5;
    const r = (3.3 - 2.5 * f) * (0.8 + 0.4 * rand());
    const h = 3.6 - 1.2 * f;
    starCone(b, (rand() - 0.5) * 0.3, y, (rand() - 0.5) * 0.3, r, h, pts, lod === 2 ? 0 : 0.42, mix3(NEEDLE, [0.05, 0.075, 0.03], rand() * 0.8), NEEDLE_TIP, 0.25 + 0.7 * f, 0.4 + 0.6 * f, rand);
  }
  starCone(b, 0, H - 3.4, 0, 0.9, 3.4, lod === 0 ? 5 : 3, 0, NEEDLE, NEEDLE_TIP, 0.9, 1.0, rand);
  return b.float32();
}

export function rockMesh(lod, seed = 3) {
  const b = new MeshBuilder();
  blob(b, 0, 0.35, 0, 1.0, 0.7, 0.9, seed, [0.30, 0.285, 0.265], lod === 0 ? 1 : 0, lod === 0 ? 0.3 : 0.18, 0, 0.16, 20);
  return b.float32();
}

const WOOD_DARK = [0.075, 0.045, 0.028], WOOD_MID = [0.16, 0.095, 0.05], ROOF = [0.12, 0.115, 0.11], WHITE = [0.55, 0.52, 0.47];

/** Chalé suíço: base de pedra, paredes de madeira escura, telhado largo, sacada e janelas com venezianas. */
export function chaletMesh() {
  const b = new MeshBuilder();
  box(b, 0, 0.5, 0, 9.2, 1.0, 7.2, [0.25, 0.23, 0.2], 0, [0.25, 0.23, 0.2], 20);                     // embasamento de pedra
  box(b, 0, 3.0, 0, 8.6, 4.0, 6.6, WOOD_DARK, 0, WOOD_DARK, 10);                // térreo/andar
  box(b, 0, 5.6, 0, 8.8, 1.3, 6.8, WOOD_MID, 0, WOOD_MID, 10);                              // faixa superior
  gable(b, 0, 6.2, 0, 11.4, 9.4, 3.2, ROOF, 0, WOOD_MID, 10);                   // telhado de duas águas
  box(b, 2.4, 8.2, -1.0, 0.8, 2.4, 0.8, [0.25, 0.23, 0.2], 0, [0.25, 0.23, 0.2], 20);                 // chaminé
  // Sacada frontal (+Z) e janelas.
  box(b, 0, 4.1, 3.7, 7.6, 0.18, 1.6, WOOD_MID, 0, WOOD_MID, 10);
  for (let i = -3; i <= 3; i++) box(b, i * 1.2, 4.7, 4.45, 0.12, 1.0, 0.12, WOOD_MID, 0, WOOD_MID, 10);
  for (const x of [-2.6, 0, 2.6]) {
    box(b, x, 3.2, 3.32, 1.0, 1.3, 0.08, [0.04, 0.05, 0.07]);
    box(b, x - 0.75, 3.2, 3.36, 0.45, 1.3, 0.1, [0.32, 0.07, 0.05], 0, [0.32, 0.07, 0.05], 10);
    box(b, x + 0.75, 3.2, 3.36, 0.45, 1.3, 0.1, [0.32, 0.07, 0.05], 0, [0.32, 0.07, 0.05], 10);
    box(b, x, 5.45, 3.4, 0.9, 1.0, 0.08, [0.04, 0.05, 0.07]);
  }
  box(b, 0, 1.9, 3.32, 1.1, 2.1, 0.1, [0.06, 0.035, 0.02], 0, [0.06, 0.035, 0.02], 10);                 // porta
  return b.float32();
}

/** Poste de sinalização suíço: placas amarelas com ponta vermelha e branca. */
export function signpostMesh() {
  const b = new MeshBuilder();
  const YEL = [0.55, 0.40, 0.035], RED = [0.40, 0.045, 0.035], POST = [0.17, 0.12, 0.085];
  box(b, 0, 1.3, 0, 0.13, 2.6, 0.13, POST, 0, POST, 10);                    // poste de madeira quadrado
  for (const [y, yaw, len] of [[2.35, 0.2, 1.05], [2.0, -0.35, 0.9], [1.65, 0.05, 0.8]]) {
    const cx = Math.cos(yaw) * len * 0.5, cz = -Math.sin(yaw) * len * 0.5;
    box(b, cx, y, cz, len, 0.2, 0.035, YEL, yaw, YEL, 10);                   // tábua pintada (veio aparece sob a tinta)
    box(b, Math.cos(yaw) * (len - 0.09), y, -Math.sin(yaw) * (len - 0.09), 0.18, 0.2, 0.04, RED, yaw, RED, 10);   // ponta vermelha
    box(b, cx, y, cz + 0.02, len * 0.62, 0.035, 0.04, [0.16, 0.14, 0.12], yaw, [0.16, 0.14, 0.12], 10);           // "texto" da placa
  }
  return b.float32();
}

/** Banco de madeira (mirante). */
export function benchMesh() {
  const b = new MeshBuilder(); const w = [0.17, 0.12, 0.085];
  const bx = (...a) => box(b, ...a, w, 0, w, 10);
  bx(0, 0.5, 0, 1.8, 0.07, 0.5); bx(0, 0.9, -0.22, 1.8, 0.4, 0.06);
  bx(-0.75, 0.25, 0, 0.08, 0.5, 0.45); bx(0.75, 0.25, 0, 0.08, 0.5, 0.45);
  return b.float32();
}

/** Estaca de cerca (pasto). */
export function fencePostMesh() {
  const b = new MeshBuilder(); const w = [0.16, 0.115, 0.08], bx = (...a) => box(b, ...a, w, 0, w, 10);
  bx(0, 0.6, 0, 0.12, 1.2, 0.12);
  bx(1.2, 0.95, 0, 2.4, 0.06, 0.05); bx(1.2, 0.6, 0, 2.4, 0.06, 0.05);
  return b.float32();
}

/** Vaca (raça pardo-suíça/Simmental), sem animação de pernas. Nariz em +Z. */
export function cowMesh(seed = 1) {
  const b = new MeshBuilder();
  const hide = seed % 2 ? [0.30, 0.20, 0.13] : [0.42, 0.26, 0.14], white = [0.62, 0.58, 0.52];
  blob(b, 0, 1.15, 0, 0.45, 0.5, 0.95, 21 + seed, hide, 1, 0.07, 0, 0.05);               // tronco
  blob(b, 0, 1.55, 0.1, 0.35, 0.18, 0.5, 22 + seed, white, 0, 0.06, 0, 0.05);             // mancha clara no dorso
  blob(b, 0, 1.35, 0.95, 0.24, 0.26, 0.32, 23 + seed, hide, 1, 0.06, 0, 0.05);            // cabeça
  blob(b, 0, 1.22, 1.22, 0.13, 0.13, 0.13, 24 + seed, [0.5, 0.4, 0.38], 0, 0.05);         // focinho
  for (const sx of [-1, 1]) {
    box(b, sx * 0.19, 0.4, 0.62, 0.14, 0.82, 0.14, hide); box(b, sx * 0.19, 0.4, -0.62, 0.14, 0.82, 0.14, hide);
    box(b, sx * 0.24, 1.5, 1.0, 0.18, 0.05, 0.1, hide, 0.0);                                // orelhas
    box(b, sx * 0.13, 1.56, 0.96, 0.03, 0.12, 0.03, white);                                 // chifres
  }
  box(b, 0, 0.85, -0.95, 0.08, 0.7, 0.08, hide); box(b, 0, 0.5, -0.95, 0.1, 0.1, 0.1, white);  // rabo
  box(b, 0, 1.05, 0.62, 0.14, 0.2, 0.14, [0.7, 0.55, 0.1]);                                 // sino de cobre
  return b.float32();
}

/** Marmota em pé (olhando em +Z). */
export function marmotMesh() {
  const b = new MeshBuilder(); const fur = [0.2, 0.15, 0.1];
  blob(b, 0, 0.28, 0, 0.17, 0.3, 0.17, 31, fur, 1, 0.07, 0, 0.05);
  blob(b, 0, 0.55, 0.06, 0.1, 0.1, 0.12, 32, [0.28, 0.2, 0.13], 0, 0.06);
  box(b, 0.0, 0.18, -0.16, 0.06, 0.06, 0.25, fur);
  return b.float32();
}

/** Ave planando (águia/milhafre): asas com peso de batida no vértice (w cresce para a ponta). Ponta do bico +Z. */
export function birdMesh() {
  const b = new MeshBuilder(); const dark = [0.06, 0.045, 0.035], light = [0.3, 0.24, 0.18];
  b.tri([0, 0, 0.55], [0.12, 0, -0.1], [-0.12, 0, -0.1], dark);
  b.tri([0, 0.02, -0.1], [0.1, 0, -0.55], [-0.1, 0, -0.55], dark);          // cauda
  // asas: (raiz, ponta) com peso de balanço dobrando para a ponta
  for (const s of [-1, 1]) {
    b.tri([0.1 * s, 0, 0.25], [1.7 * s, 0.0, 0.05], [0.1 * s, 0, -0.35], light, dark, light, 0, 1, 0);
    b.tri([0.1 * s, 0, 0.25], [0.1 * s, 0, -0.35], [1.7 * s, 0.0, 0.05], light, light, dark, 0, 0, 1);
  }
  return b.float32();
}

/** Borboleta (duas asas planas que batem). */
export function butterflyMesh() {
  const b = new MeshBuilder(); const c = [0.85, 0.8, 0.7];
  for (const s of [-1, 1]) {
    b.tri([0, 0, 0.04], [0.09 * s, 0, 0.08], [0.09 * s, 0, -0.06], c, c, c, 0, 1, 1);
    b.tri([0, 0, 0.04], [0.09 * s, 0, -0.06], [0.09 * s, 0, 0.08], c, c, c, 0, 1, 1);
  }
  return b.float32();
}

/** Partícula de poeira/pólen: pequeno octaedro claro (o tamanho vem da escala da instância). */
export function moteMesh() {
  const b = new MeshBuilder(), c = [1.0, 0.97, 0.88];
  const T = [0, 1, 0], B = [0, -1, 0], P = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]];
  for (let i = 0; i < 4; i++) { const p = P[i], q = P[(i + 1) % 4]; b.tri(T, p, q, c); b.tri(B, q, p, c); }
  return b.float32();
}
/** Folha solta (~1 m de comprimento, escalada pela instância): contorno de 6 triângulos; as bordas esvoaçam (sway = 1). */
export function leafMesh() {
  const b = new MeshBuilder(), c = [0.5, 0.42, 0.2];
  const S = [[0, 0, -0.5, 0], [-0.26, 0, -0.18, 1], [-0.3, 0, 0.1, 1], [0, 0, 0.5, 0.3], [0.3, 0, 0.1, 1], [0.26, 0, -0.18, 1]];
  const mid = [0, 0, 0];
  for (let i = 0; i < 6; i++) { const p = S[i], q = S[(i + 1) % 6]; b.tri(mid, [p[0], p[1], p[2]], [q[0], q[1], q[2]], c, c, c, 0, p[3], q[3]); b.tri(mid, [q[0], q[1], q[2]], [p[0], p[1], p[2]], c, c, c, 0, q[3], p[3]); }
  return b.float32();
}
