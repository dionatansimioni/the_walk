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

/**
 * Cartão de ramo texturizado (folhagem com alfa). Espinha curva (cai com a gravidade); seção em V
 * (centro mais baixo que as bordas) para dar volume. Texturas: ver foliagetex.js (v: 0 ponta, 1 base).
 * `vertical`: cartão no plano vertical da espinha (visto de lado, quando o V está de perfil).
 */
function card(b, rand, ox, oy, oz, az, len, elev, droop, half, layer, tint, S, swayBase, vertical = false) {
  const ce = Math.cos(elev), dx = Math.cos(az) * ce, dy = Math.sin(elev), dz = Math.sin(az) * ce;
  const hl = Math.hypot(dx, dz) || 1, lx = -dz / hl, lz = dx / hl;           // lateral horizontal
  const spine = (t) => [ox + dx * len * t, oy + dy * len * t - droop * len * t * t, oz + dz * len * t];
  const cols = vertical ? [-1, 1] : [-1, 0, 1], U0 = 2 * layer;
  const rows = [];
  for (let i = 0; i <= S; i++) {
    const t = i / S, p = spine(t), w = half * (1 - 0.18 * t) * (0.9 + 0.2 * rand()), dark = 0.4 + 0.6 * Math.pow(t, 0.6);
    const c = [tint * 0.95 * dark, tint * dark, tint * 0.9 * dark], sw = 40 + Math.min(1, swayBase + 0.6 * t);
    const rl = Math.hypot(p[0] - ox, p[2] - oz) || 1, rx = (p[0] - ox) / rl, rz = (p[2] - oz) / rl;
    rows.push(cols.map((cc) => {
      let q, n;
      if (vertical) { q = [p[0], p[1] + cc * w * 0.7, p[2]]; n = [lx, 0.2, lz]; }
      else { const lift = Math.abs(cc) * w * 0.28; q = [p[0] + lx * w * cc, p[1] + lift, p[2] + lz * w * cc]; n = [rx * 0.35 - lx * cc * 0.45, 0.85, rz * 0.35 - lz * cc * 0.45]; }
      const nl = Math.hypot(...n); return { q, n: [n[0] / nl, n[1] / nl, n[2] / nl], u: U0 + (cc + 1) * 0.5, v: 1 - t, c, sw };
    }));
  }
  const V = (o) => b.v(o.q[0], o.q[1], o.q[2], o.n[0], o.n[1], o.n[2], o.c, o.sw, o.u, o.v);
  for (let i = 0; i < S; i++) for (let k = 0; k < cols.length - 1; k++) {
    const a = rows[i][k], bb = rows[i][k + 1], c = rows[i + 1][k], d = rows[i + 1][k + 1];
    V(a); V(bb); V(d); V(a); V(d); V(c);
  }
}

/** Conífera (abeto, lariço, cembro): tronco com casca + verticilos de ramos em cartões texturizados. */
function conifer(lod, seed, P) {
  const rand = rng(seed * 7919 + lod * 131 + P.salt), b = new MeshBuilder(), H = P.H;
  // Caráter da árvore (igual em todos os LODs, para não "estalar" na troca): inclinação/curvatura do tronco, lado mais cheio da copa, falhas.
  const ch = rng(seed * 977 + P.salt * 31 + 5), leanAz = ch() * 6.283, lean = H * (0.012 + 0.05 * ch() * ch()), wobAz = ch() * 6.283, wob = 0.15 + 0.5 * ch();
  const biasAz = ch() * 6.283, bias = 0.12 + 0.4 * ch(), gap = 0.04 + 0.14 * ch(), deadLow = 0.15 + 0.5 * ch(), irreg = 0.12 + 0.28 * ch();
  const bend = (arr) => {
    for (let i = 0; i < arr.length; i += 12) {
      const t = Math.min(1, Math.max(0, arr[i + 1] / H)), l = lean * t * t, w = wob * Math.sin(t * 5.2 + wobAz) * t;
      arr[i] += Math.cos(leanAz) * l + Math.cos(wobAz) * w; arr[i + 2] += Math.sin(leanAz) * l + Math.sin(wobAz) * w;
    }
    return arr;
  };
  cylinder(b, 0, 0, 0, P.trunk, 0.05, H * 0.97, lod === 0 ? 8 : 5, BARK, mul3(BARK, 0.7), 30, 30.8);
  if (lod === 2) {          // silhueta distante: dois cones escuros (a cor média da copa)
    starCone(b, 0, H * 0.14, 0, P.rMax * 0.95, H * 0.6, 7, 0.15, mul3(P.cIn, 1.0), P.cOut, 0.2, 0.8, rand, 0.2);
    starCone(b, 0, H * 0.5, 0, P.rMax * 0.6, H * 0.48, 6, 0.1, mul3(P.cIn, 1.1), P.cOut, 0.5, 1.0, rand, 0.2);
    return bend(b.float32());
  }
  const tiers = lod === 0 ? P.tiers : Math.ceil(P.tiers * 0.85), S = lod === 0 ? 3 : 2;
  for (let k = 0; k < tiers; k++) {
    const f = k / (tiers - 1), y = H * (P.y0 + f * P.span) + (rand() - 0.5) * 0.5;
    const len0 = P.rMax * Math.pow(1 - f * 0.97, P.exp) * (1 - irreg * 0.5 + irreg * rand()) + 0.35;
    const n = Math.max(3, Math.round((P.perWhorl + (rand() - 0.5) * 2) * (1 - 0.4 * f) * (lod === 0 ? 1 : 0.85)));
    const az0 = rand() * 6.283;
    for (let j = 0; j < n; j++) {
      const az = az0 + (j / n) * 6.283 + (rand() - 0.5) * 0.8;
      if (rand() < gap + deadLow * Math.pow(1 - f, 3) * 0.7) continue;          // galho ausente (falhas e base mais rala)
      const len = len0 * (1 + bias * Math.cos(az - biasAz)) * (0.8 + 0.4 * rand()), elev = P.e0 + f * P.e1 + (rand() - 0.5) * 0.25;
      const tint = P.tint * (0.8 + 0.4 * rand()), dr = P.droop * (0.7 + 0.6 * rand());
      card(b, rand, 0, y, 0, az, len, elev, dr, len * P.half, P.layer, tint, S, 0.2 + 0.6 * f);
      card(b, rand, 0, y + 0.05, 0, az + (rand() - 0.5) * 0.2, len * 0.92, elev + 0.08, dr, len * P.half * 0.8, P.layer, tint * 0.95, S, 0.2 + 0.6 * f, true);
      if (lod === 0) {          // ramilhetes laterais saindo do galho: quebram a placa única em tufos com silhueta emplumada
        const ce = Math.cos(elev), dx = Math.cos(az) * ce, dz = Math.sin(az) * ce, dy = Math.sin(elev);
        for (const t of [0.42, 0.68]) for (const side of [-1, 1]) {
          if (rand() < 0.18) continue;
          const sl = len * (0.5 - 0.18 * t) * (0.8 + 0.4 * rand());
          card(b, rand, dx * len * t, y + dy * len * t - dr * len * t * t, dz * len * t, az + side * (0.75 + 0.4 * rand()), sl, elev - 0.1 + (rand() - 0.5) * 0.3,
            dr * 1.2, sl * P.half * 0.75, P.layer, tint * (0.85 + 0.2 * rand()), 2, 0.3 + 0.6 * f);
        }
      }
    }
  }
  for (let j = 0; j < 4; j++) card(b, rand, 0, H * 0.86, 0, (j / 4) * 6.283, H * 0.11, 1.3, 0.05, 0.32, P.layer, P.tint * 0.8, 2, 0.9);   // ponta
  return bend(b.float32());
}

export function spruceMesh(lod, seed = 1) {
  return conifer(lod, seed, { salt: 1, H: 24, trunk: 0.34, tiers: 17, perWhorl: 7, y0: 0.13, span: 0.82, rMax: 3.5, exp: 0.9, half: 0.5, layer: 0,
    e0: -0.38, e1: 0.5, droop: 0.38, tint: 0.95, cIn: [0.012, 0.03, 0.016], cOut: [0.04, 0.085, 0.04] });
}
export function larchMesh(lod, seed = 1) {
  return conifer(lod, seed, { salt: 2, H: 21, trunk: 0.28, tiers: 14, perWhorl: 6, y0: 0.18, span: 0.78, rMax: 3.0, exp: 0.8, half: 0.5, layer: 1,
    e0: -0.1, e1: 0.4, droop: 0.22, tint: 1.0, cIn: [0.03, 0.055, 0.016], cOut: [0.1, 0.14, 0.04] });
}
/** Pinheiro-cembro: copa larga e irregular, ramos longos e curvos para cima nas pontas. */
export function arollaMesh(lod, seed = 1) {
  return conifer(lod, seed + 50, { salt: 3, H: 15, trunk: 0.4, tiers: 12, perWhorl: 6, y0: 0.22, span: 0.75, rMax: 3.1, exp: 0.55, half: 0.55, layer: 0,
    e0: 0.0, e1: 0.5, droop: 0.12, tint: 0.85, cIn: [0.014, 0.034, 0.024], cOut: [0.04, 0.085, 0.055] });
}
/** Arbusto alpino (rododendro/zimbro-anão): cúpula de ramos folhosos. */
export function shrubMesh(lod, seed = 1) {
  const rand = rng(seed * 3571 + 5), b = new MeshBuilder(), n = lod === 0 ? 13 : 7;
  for (let i = 0; i < n; i++) {
    const az = (i / n) * 6.283 + rand() * 0.6, len = 0.55 + 0.45 * rand();
    card(b, rand, 0, 0.04, 0, az, len, 0.35 + 0.8 * rand(), 0.35, len * 0.45, 2, 0.85 + 0.3 * rand(), lod === 0 ? 3 : 2, 0.3);
  }
  return b.float32();
}
/** Samambaia: roseta de frondes arqueadas. */
export function fernMesh(lod, seed = 1) {
  const rand = rng(seed * 2711 + 9), b = new MeshBuilder(), n = lod === 0 ? 9 : 6;
  for (let i = 0; i < n; i++) {
    const az = (i / n) * 6.283 + rand() * 0.5, len = 0.8 + 0.5 * rand();
    card(b, rand, 0, 0.05, 0, az, len, 0.7 + 0.35 * rand(), 0.95 + 0.4 * rand(), len * 0.3, 3, 0.9 + 0.2 * rand(), lod === 0 ? 4 : 2, 0.2);
  }
  return b.float32();
}

const FLOWERS = [[0.95, 0.72, 0.03], [0.30, 0.28, 0.80], [0.92, 0.91, 0.86], [0.85, 0.22, 0.45]];   // arnica, genciana, anêmona, silene
/** Tufo de flores silvestres (variante 0..3): hastes finas com corolas de cinco pétalas. */
/**
 * Pétala curva: faixa de 3 segmentos que sai do centro (cx,cy,cz) na direção `az`, sobe `rise` (copa) e
 * se alarga no meio (perfil `prof`). Cor vai da base (cb) à ponta (ct), o que dá profundidade à flor.
 */
function petal(b, cx, cy, cz, az, len, wid, rise, droop, cb, ct, prof = 0.85) {
  const ca = Math.cos(az), sa = Math.sin(az), N = 3, ring = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, w = wid * Math.sin(Math.PI * Math.min(0.96, 0.12 + prof * t)) * (1 - 0.25 * t * t);
    const r = len * t, y = cy + rise * Math.sin(t * 1.7) - droop * t * t * len;
    const col = [cb[0] + (ct[0] - cb[0]) * t, cb[1] + (ct[1] - cb[1]) * t, cb[2] + (ct[2] - cb[2]) * t];
    ring.push({ l: [cx + ca * r - sa * w, y, cz + sa * r + ca * w], r: [cx + ca * r + sa * w, y + 0.2 * w, cz + sa * r - ca * w], col });
  }
  for (let i = 0; i < N; i++) {
    const p = ring[i], q = ring[i + 1];
    b.tri(p.l, p.r, q.r, p.col, p.col, q.col, 0.95, 0.95, 0.95);
    b.tri(p.l, q.r, q.l, p.col, q.col, q.col, 0.95, 0.95, 0.95);
  }
}

/**
 * Touceira de flores silvestres: caule curvo, folhas lanceoladas e corola com pétalas de forma própria por espécie
 * (0 botão-de-ouro de 5 pétalas arredondadas, 1 genciana em funil, 2 margarida com muitas pétalas finas, 3 silene rosada).
 */
export function flowerMesh(lod, kind = 0, seed = 1) {
  const rand = rng(seed * 6007 + kind * 31 + 1), b = new MeshBuilder(), n = lod === 0 ? 7 : 3, C = FLOWERS[kind];
  const STEM = [0.035, 0.085, 0.022], LEAF = [0.05, 0.12, 0.03];
  for (let i = 0; i < n; i++) {
    const a = rand() * 6.283, d = 0.04 + 0.26 * rand(), x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.2 + 0.34 * rand();
    const lean = (rand() - 0.5) * 0.12, la = rand() * 6.283;
    // caule em dois segmentos com curvatura
    const mx = x + Math.cos(la) * lean * 0.4, mz = z + Math.sin(la) * lean * 0.4, tx = x + Math.cos(la) * lean, tz = z + Math.sin(la) * lean;
    cylinder(b, x, 0, z, 0.0055, 0.0045, h * 0.5, 3, STEM, STEM, 0, 0.5);
    cylinder(b, mx, h * 0.5, mz, 0.0045, 0.0035, h * 0.5, 3, STEM, STEM, 0.5, 0.95);
    if (lod === 0) {
      for (let k = 0; k < 2; k++) { const fa = rand() * 6.283; frond(b, rand, x, h * 0.12, z, fa, 0.13, 0.5, 0.35, 0.03, STEM, LEAF, 2, 0.3); }
    }
    const tone = 0.82 + 0.36 * rand(), col = [C[0] * tone, C[1] * tone, C[2] * (0.9 + 0.2 * rand())];
    const cx = tx, cz = tz, cy = h, ro = rand() * 6.283, size = 0.7 + 0.6 * rand();
    const pale = [Math.min(1, col[0] * 0.55 + 0.45), Math.min(1, col[1] * 0.55 + 0.45), Math.min(1, col[2] * 0.55 + 0.45)];
    const deep = [col[0] * 0.7, col[1] * 0.7, col[2] * 0.8];
    if (kind === 0) {                       // botão-de-ouro: 5 pétalas largas, amarelo brilhante
      const r = 0.03 * size;
      for (let p = 0; p < 5; p++) petal(b, cx, cy, cz, ro + p * 1.2566 + (rand() - 0.5) * 0.15, r, r * 0.62, 0.012, 0.0, [col[0] * 0.8, col[1] * 0.75, col[2]], col, 0.95);
      const m = [0.55, 0.42, 0.04]; b.tri([cx - r * 0.2, cy + 0.01, cz], [cx + r * 0.2, cy + 0.01, cz - r * 0.15], [cx + r * 0.2, cy + 0.01, cz + r * 0.15], m, m, m, 0.95, 0.95, 0.95);
    } else if (kind === 1) {                // genciana: corola em funil, pétalas azuis intensas com garganta clara
      const r = 0.034 * size;
      for (let p = 0; p < 5; p++) petal(b, cx, cy - 0.006, cz, ro + p * 1.2566, r, r * 0.45, 0.02, 0.1, deep, col, 0.7);
      for (let p = 0; p < 5; p++) petal(b, cx, cy - 0.012, cz, ro + 0.6 + p * 1.2566, r * 0.45, r * 0.2, 0.01, 0, pale, pale, 0.7);
    } else if (kind === 2) {                // margarida: 12–16 pétalas finas brancas, disco amarelo
      const r = 0.036 * size, np = lod === 0 ? 14 : 8;
      for (let p = 0; p < np; p++) petal(b, cx, cy, cz, ro + (p / np) * 6.283 + (rand() - 0.5) * 0.12, r * (0.85 + 0.3 * rand()), r * 0.2, 0.004, 0.08 + 0.1 * rand(), [0.9, 0.9, 0.86], [1, 1, 0.98], 0.9);
      const dsk = [0.92, 0.7, 0.05];
      for (let p = 0; p < 6; p++) { const a0 = (p / 6) * 6.283, a1 = ((p + 1) / 6) * 6.283; b.tri([cx, cy + 0.008, cz], [cx + Math.cos(a0) * r * 0.22, cy + 0.004, cz + Math.sin(a0) * r * 0.22], [cx + Math.cos(a1) * r * 0.22, cy + 0.004, cz + Math.sin(a1) * r * 0.22], dsk, dsk, dsk, 0.95, 0.95, 0.95); }
    } else {                                // silene: 5 pétalas fendidas rosadas
      const r = 0.028 * size;
      for (let p = 0; p < 5; p++) { const pa = ro + p * 1.2566; petal(b, cx, cy, cz, pa - 0.17, r, r * 0.4, 0.014, 0.05, deep, col, 0.9); petal(b, cx, cy, cz, pa + 0.17, r, r * 0.4, 0.014, 0.05, deep, pale, 0.9); }
    }
  }
  return b.float32();
}

/** Número de variantes de forma por espécie (cada uma é uma malha própria; as instâncias escolhem pela tinta). */
export const TREE_VARIANTS = 6;
