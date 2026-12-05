// Colocação procedural de objetos no mundo (CPU, determinística, executada uma vez no carregamento).
// Instância = 8 floats: x, y, z, escala | yaw, tinta(0..1), balanço ao vento (0/1), escala Y (0 = 1).

import { rng, smoothstep } from './math.js';
import { WORLD, HALF, LAKE, waterDepthAt, heightAt, normalYAt, trailAt, trailDistAt, forestAt } from './terrain.js';

export const INST_FLOATS = 8;
const MAX_TREES = 140000, MAX_ROCKS = 40000;

class InstList {
  constructor(cap) { this.a = new Float32Array(cap * INST_FLOATS); this.n = 0; this.cap = cap; }
  add(x, y, z, s, yaw, tint = 0.5, e0 = 0, e1 = 0) {
    if (this.n >= this.cap) return false;
    const o = this.n++ * INST_FLOATS; const a = this.a;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = s; a[o + 4] = yaw; a[o + 5] = tint; a[o + 6] = e0; a[o + 7] = e1;
    return true;
  }
  data() { return this.a.subarray(0, this.n * INST_FLOATS); }
}

/** Divide uma lista de instâncias em `n` variantes de forma, escolhidas pela tinta (0..1) de cada uma. Retorna n Float32Array. */
export function splitVariants(list, n) {
  const parts = Array.from({ length: n }, () => []);
  for (let i = 0; i < list.n; i++) {
    const o = i * INST_FLOATS, v = Math.min(n - 1, Math.floor(list.a[o + 5] * n));
    for (let k = 0; k < INST_FLOATS; k++) parts[v].push(list.a[o + k]);
  }
  return parts.map((a) => Float32Array.from(a));
}

/** Direção unitária da trilha no índice k (para posicionar objetos ao lado dela). */
function trailTangent(trail, k) {
  const a = Math.max(0, k - 3), b = Math.min(trail.len - 1, k + 3);
  const dx = trail.x[b] - trail.x[a], dz = trail.z[b] - trail.z[a], l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/** Procura um terreno plano perto de (x,z) (espiral). Retorna {x,z} ou null. */
function findFlat(data, x0, z0, maxR, minNy = 0.985, avoidTrail = 12) {
  for (let r = 0; r <= maxR; r += 4) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2 + r, x = x0 + Math.cos(ang) * r, z = z0 + Math.sin(ang) * r;
      if (normalYAt(data, x, z) < minNy) continue;
      if (nearLake(x, z, 12)) continue;
      if (trailAt(data, x, z) > 0 || Math.abs(x) > HALF * 0.9) continue;
      let ok = true;
      for (const o of [[8, 0], [-8, 0], [0, 8], [0, -8]]) if (normalYAt(data, x + o[0], z + o[1]) < minNy - 0.02) ok = false;
      if (ok) return { x, z };
    }
  }
  return null;
}

/**
 * Marcos da trilha: chalés, placas, bancos, placa do mirante, marmotas e currais.
 * Retorna listas de instâncias e `exclusions` (x,z,raio) onde árvores/rochas não crescem.
 */
export function placeLandmarks(data, trail) {
  const chalets = new InstList(8), signs = new InstList(16), benches = new InstList(8);
  const marmots = new InstList(16), fences = new InstList(200);
  const exclusions = [];
  const at = (x, z) => heightAt(data, x, z);

  // Chalés: ao lado da trilha, voltados para ela.
  const chaletSpots = [];
  for (const [frac, side] of [[0.07, -1], [0.30, 1]]) {
    const k = Math.floor(trail.len * frac), [tx, tz] = trailTangent(trail, k);
    const px = -tz * side, pz = tx * side;                 // perpendicular
    const spot = findFlat(data, trail.x[k] + px * 55, trail.z[k] + pz * 55, 70, 0.975);
    if (!spot) continue;
    const yaw = Math.atan2(-(trail.x[k] - spot.x), -(trail.z[k] - spot.z)) + Math.PI; // frente (+Z local) para a trilha
    chalets.add(spot.x, at(spot.x, spot.z) - 0.15, spot.z, 1, Math.atan2(trail.x[k] - spot.x, trail.z[k] - spot.z), 0.5);
    void yaw;
    exclusions.push([spot.x, spot.z, 17]);
    chaletSpots.push({ x: spot.x, z: spot.z, k });
    // Cerca de estacas em arco atrás do chalé (curral).
    const r = rng(7 + k);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 1.5 + 0.4 + r() * 0.02, rr = 22;
      const fx = spot.x + Math.cos(a) * rr, fz = spot.z + Math.sin(a) * rr;
      if (normalYAt(data, fx, fz) > 0.93 && trailAt(data, fx, fz) === 0) fences.add(fx, at(fx, fz), fz, 1, -a - Math.PI / 2 + 0.1, 0.5);
    }
  }

  // Placas: início, ~35%, ~70% da trilha.
  for (const frac of [0.0, 0.35, 0.7]) {
    const k = Math.min(trail.len - 1, Math.floor(trail.len * frac) + 6), [tx, tz] = trailTangent(trail, k);
    const sx = trail.x[k] - tz * 3.2, sz = trail.z[k] + tx * 3.2;
    signs.add(sx, at(sx, sz), sz, 1, Math.atan2(-tz, tx) + 0.3, 0.5);
    exclusions.push([sx, sz, 9]);
  }

  // Placa do mirante (aponta para o lago) e bancos no mirante final.
  const kEnd = trail.len - 1, [ex, ez] = trailTangent(trail, kEnd);
  const cx = trail.x[kEnd] + ex * 8, cz = trail.z[kEnd] + ez * 8;
  signs.add(cx, at(cx, cz), cz, 1, Math.atan2(-(LAKE.z - cz), LAKE.x - cx), 0.5);
  exclusions.push([cx, cz, 6]);
  // Bancos ao longo da trilha (em 22%, 45%, 68% e 88% do caminho), à beira do caminho e de frente para o vale.
  for (const [frac, side] of [[0.22, 1], [0.45, -1], [0.68, 1], [0.88, -1]]) {
    const k = Math.min(kEnd - 80, Math.floor(trail.len * frac)), [tx, tz] = trailTangent(trail, k);
    const bx = trail.x[k] - tz * 3 * side, bz = trail.z[k] + tx * 3 * side;
    if (normalYAt(data, bx, bz) < 0.85) continue;
    benches.add(bx, at(bx, bz), bz, 1, Math.atan2(tz * side, -tx * side) + Math.PI, 0.5);
    exclusions.push([bx, bz, 3]);
  }
  // Mirante do lago: dois bancos de frente para a água (e para o Matterhorn refletido), um de cada lado do fim da trilha.
  for (const side of [-1, 1]) {
    const bx = trail.x[kEnd] + side * 3.2 * -ez - ex * 1.5, bz = trail.z[kEnd] + side * 3.2 * ex - ez * 1.5;
    benches.add(bx, at(bx, bz), bz, 1, Math.atan2(LAKE.x - bx, LAKE.z - bz), 0.5);
    exclusions.push([bx, bz, 3]);
  }

  // Marmotas: tocas em prados pedregosos perto do meio da trilha.
  const r = rng(99);
  for (let i = 0; i < 10; i++) {
    const k = Math.floor(trail.len * (0.38 + r() * 0.3)), a = r() * 6.283, d = 14 + r() * 40;
    const x = trail.x[k] + Math.cos(a) * d, z = trail.z[k] + Math.sin(a) * d;
    if (normalYAt(data, x, z) > 0.9 && trailAt(data, x, z) === 0 && forestAt(data, x, z) < 0.2) marmots.add(x, at(x, z), z, 1, r() * 6.283, r(), r());
  }
  return { chalets, signs, benches, marmots, fences, chaletSpots, exclusions };
}

const nearLake = (x, z, m) => Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + m;
const inExcl = (ex, x, z) => { for (const e of ex) { const dx = x - e[0], dz = z - e[1]; if (dx * dx + dz * dz < e[2] * e[2]) return true; } return false; };

/**
 * Floresta: grade jitterada guiada pela densidade de floresta do mapa (que vem da fotografia aérea).
 * Espécies por altitude e por "povoamentos" (manchas de ~70 m): abeto-vermelho embaixo, lariço e
 * pinheiro-cembro perto do limite da floresta. Arbustos alpinos nos prados e na borda das matas.
 * @returns {{spruce, larch, arolla, shrubs}} listas de instâncias
 */
export function placeForest(data, exclusions, rgb = null) {
  const spruce = new InstList(260000), larch = new InstList(160000), arolla = new InstList(90000), shrubs = new InstList(120000), ferns = [0, 1, 2, 3].map(() => new InstList(24000));
  const flowers = [0, 1, 2, 3].map(() => new InstList(160000));
  const logs = new InstList(16000), stumps = new InstList(16000), boulders = [0, 1].map(() => new InstList(14000)), moss = new InstList(60000);
  const r = rng(2024), CELLM = 5.2, nC = Math.floor(WORLD / CELLM);
  const stand = (x, z) => { let h = Math.imul(Math.floor(x / 70), 73856093) ^ Math.imul(Math.floor(z / 70), 19349663); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (let j = 0; j < nC; j++) for (let i = 0; i < nC; i++) {
    const x = (i + r()) * CELLM - HALF, z = (j + r()) * CELLM - HALF;
    const f = forestAt(data, x, z), u = r(), v = r();
    const y = heightAt(data, x, z);
    // Chão da mata (independente das árvores): troncos caídos, tocos, rochas musgosas e almofadas de musgo.
    if (f > 0.25 && y > 1650 && y < 2450 && Math.abs(x) < HALF * 0.95 && Math.abs(z) < HALF * 0.95 && trailDistAt(data, x, z) > 4.5 && !inExcl(exclusions, x, z) && !nearLake(x, z, 4) && waterDepthAt(data, x, z) === 0) {
      const ny = normalYAt(data, x, z), q = r(), ang = r() * 6.283, sc = 0.8 + 0.5 * r(), fx = x + (r() - 0.5) * CELLM, fz = z + (r() - 0.5) * CELLM, fy = heightAt(data, fx, fz);
      if (ny > 0.88 && q < 0.012) logs.add(fx, fy - 0.12, fz, sc, ang, r(), 0, 1);
      else if (ny > 0.75 && q < 0.03) stumps.add(fx, fy - 0.12, fz, sc, ang, r(), 0, 0.9 + 0.3 * r());
      else if (ny > 0.6 && q < 0.05) boulders[q < 0.04 ? 0 : 1].add(fx, fy - 0.25 * sc, fz, 0.5 + 1.1 * r() * r() + 0.3 * sc, ang, r(), 0, 0.7 + 0.5 * r());
      else if (q < 0.11) moss.add(fx, fy - 0.01, fz, 0.8 + 1.2 * r(), ang, r(), 0, 0.8 + 0.5 * r());
    }
    if (f >= 0.02 && u <= Math.pow(f, 0.5) * 1.25) {
      if (Math.abs(x) > HALF * 0.96 || Math.abs(z) > HALF * 0.96 || inExcl(exclusions, x, z) || trailDistAt(data, x, z) < 7) { r(); r(); continue; }
      const alt = smoothstep(1750, 2300, y), st = stand(x, z);
      const pAr = smoothstep(1950, 2250, y) * (0.25 + 0.6 * st), pLa = (0.08 + 0.45 * smoothstep(1800, 2150, y)) * (0.4 + 1.2 * stand(z, x));
      const sp = v < pAr ? arolla : v < pAr + pLa ? larch : spruce;
      const s = (0.55 + 0.8 * r()) * (1 - 0.4 * alt) * (sp === arolla ? 1.0 : 0.9);
      sp.add(x, y - 0.25, z, s, r() * 6.283, r(), 1, 0.9 + 0.3 * r());
      continue;
    }
    // Sub-bosque e prado: só em terreno suave, seco, fora da trilha e onde a foto aérea mostra vegetação.
    if (u < 0.5 || y < 1700 || y > 2780 || trailDistAt(data, x, z) < 2.2 || normalYAt(data, x, z) < 0.72 || inExcl(exclusions, x, z) || nearLake(x, z, 3) || waterDepthAt(data, x, z) !== 0) continue;
    let veg = 1;
    if (rgb) { const S = rgb.width, k = (Math.min(S - 1, Math.floor((z / WORLD + 0.5) * S)) * S + Math.min(S - 1, Math.floor((x / WORLD + 0.5) * S))) * 4; veg = smoothstep(3, 20, rgb.data[k + 1] - Math.max(rgb.data[k], rgb.data[k + 2])); }
    if (veg < 0.1) continue;
    const pv = r();
    if (f > 0.04 && f < 0.85) {                                   // borda e interior da mata: samambaias e arbustos
      if (pv < 0.5 * veg) ferns[Math.floor(r() * 4) & 3].add(x, y - 0.03, z, 0.7 + 0.9 * r(), r() * 6.283, r(), 0.5, 0.8 + 0.4 * r());
      else if (pv < 0.62) shrubs.add(x, y - 0.05, z, 0.6 + r() * 0.9, r() * 6.283, r(), 0.6, 0.8 + 0.4 * r());
    } else if (f <= 0.04) {                                       // prado: flores em manchas + moitas
      const patch = stand(x * 1.7 + 11, z * 1.7 - 5);                // manchas de ~40 m: flores agrupadas por espécie
      const kind = Math.min(3, Math.floor(stand(x + 300, z - 300) * 4));
      if (pv < 0.1 + 0.55 * patch * patch) flowers[(r() < 0.75 ? kind : (kind + 1 + Math.floor(r() * 3)) % 4)].add(x + r() * 3 - 1.5, y, z + r() * 3 - 1.5, 0.8 + 0.9 * r(), r() * 6.283, r(), 0.4, 0.8 + 0.5 * r());
      else if (pv > 0.93 && y < 2650) shrubs.add(x, y - 0.05, z, 0.7 + r() * 1.1, r() * 6.283, r(), 0.6, 0.8 + 0.4 * r());
    }
  }
  return { spruce, larch, arolla, shrubs, ferns, flowers, logs, stumps, boulders, moss };
}

/** Ruído de valor suave (0..1), para manchas orgânicas (sem a grade quadrada visível de `stand`). */
export function smoothNoise(x, z, seed = 0) {
  const h = (i, j) => { let n = Math.imul(i + seed * 131, 73856093) ^ Math.imul(j - seed * 71, 19349663); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

/**
 * Campos de flores em massa perto da trilha: manchas orgânicas (ruído suave em duas escalas) de uma espécie dominante, com
 * densidade alta no miolo e rala nas bordas, como no prado real. Acrescenta às 4 listas de flores existentes.
 */
export function placeFlowerFields(flowers, data, trail, exclusions, rgb = null, { cell = 0.7, reach = 50 } = {}) {
  const r = rng(555), seen = new Set(), step = 3;
  for (let k = 0; k < trail.len; k += step) {
    const cx = Math.round(trail.x[k] / cell), cz = Math.round(trail.z[k] / cell), R = Math.ceil(reach / cell);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const gi = cx + i, gj = cz + j, key = gi * 100003 + gj;
      if (seen.has(key)) continue;
      const gx = (gi + 0.5) * cell, gz = (gj + 0.5) * cell;
      if (Math.hypot(gx - trail.x[k], gz - trail.z[k]) > reach) continue;
      seen.add(key);
      const x = (gi + r()) * cell, z = (gj + r()) * cell, u = r(), ang = r() * 6.283, sc = 0.6 + 0.7 * r(), tn = r(), pk = r();
      const patch = smoothNoise(x / 22, z / 22, 1) * 0.7 + smoothNoise(x / 7, z / 7, 2) * 0.3;
      const dens = Math.pow(smoothstep(0.52, 0.8, patch), 1.4) * 0.9;
      if (u > dens || Math.abs(x) > HALF * 0.96 || Math.abs(z) > HALF * 0.96) continue;
      const y = heightAt(data, x, z);
      if (y < 1700 || y > 2700 || normalYAt(data, x, z) < 0.74 || trailAt(data, x, z) > 0.05 || forestAt(data, x, z) > 0.06 || nearLake(x, z, 3) || waterDepthAt(data, x, z) !== 0 || inExcl(exclusions, x, z)) continue;
      if (rgb) { const S = rgb.width, q = (Math.min(S - 1, Math.floor((z / WORLD + 0.5) * S)) * S + Math.min(S - 1, Math.floor((x / WORLD + 0.5) * S))) * 4; if (rgb.data[q + 1] - Math.max(rgb.data[q], rgb.data[q + 2]) < 3) continue; }
      const kind = Math.min(3, Math.floor(smoothNoise(x / 60 + 40, z / 60 - 17, 3) * 4)), which = pk < 0.8 ? kind : (kind + 1 + Math.floor(r() * 3)) % 4;
      flowers[which].add(x, y, z, sc, ang, tn, 0.4, 0.8 + 0.5 * r());
    }
  }
}

/**
 * Tufos de grama fotográficos (cartões) ao longo da trilha, até `reach` m de distância dela: só onde há grama (mesma
 * densidade do gerador de lâminas), fora da água, da trilha e dos marcos. Grade jitterada de `cell` m.
 */
export function placeTufts(data, trail, exclusions, rgb = null, { cell = 0.85, reach = 70, cap = 600000 } = {}) {
  const list = new InstList(cap), r = rng(8128), seen = new Set(), step = Math.max(1, Math.floor(9 / 3));
  for (let k = 0; k < trail.len && list.n < cap; k += step) {
    const cx = Math.round(trail.x[k] / cell), cz = Math.round(trail.z[k] / cell), R = Math.ceil(reach / cell);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const gi = cx + i, gj = cz + j, key = gi * 100003 + gj;
      if (seen.has(key)) continue;
      const gx = (gi + 0.5) * cell, gz = (gj + 0.5) * cell;
      if (Math.hypot(gx - trail.x[k], gz - trail.z[k]) > reach) continue;   // fora do alcance deste ponto: outro ponto da trilha pode cobri-la
      seen.add(key);
      const x = (gi + r()) * cell, z = (gj + r()) * cell, u = r(), ang = r() * 6.283, sc = 1.0 + 1.1 * r() * r() + 0.4 * r(), tn = r();
      if (Math.abs(x) > HALF * 0.96 || Math.abs(z) > HALF * 0.96) continue;
      const y = heightAt(data, x, z), ny = normalYAt(data, x, z);
      if (ny < 0.7 || y > 2700 || nearLake(x, z, 2) || waterDepthAt(data, x, z) !== 0) continue;
      const trl = trailAt(data, x, z), forest = forestAt(data, x, z);
      let veg = 1;
      if (rgb) { const S = rgb.width, q = (Math.min(S - 1, Math.floor((z / WORLD + 0.5) * S)) * S + Math.min(S - 1, Math.floor((x / WORLD + 0.5) * S))) * 4; veg = smoothstep(3, 20, rgb.data[q + 1] - Math.max(rgb.data[q], rgb.data[q + 2])); }
      const dens = (0.42 + 0.58 * veg) * (1 - smoothstep(0.1, 0.8, trl)) * (1 - smoothstep(2350, 2700, y)) * (1 - forest * 0.55);
      if (u > dens || inExcl(exclusions, x, z)) continue;
      list.add(x, y - 0.02, z, sc, ang, tn, 0.5, 1);
    }
  }
  return list;
}

/** Rochas e blocos: mais nas encostas altas; pequenas pedras dispersas nos prados. */
export function placeRocks(data, exclusions) {
  const list = new InstList(MAX_ROCKS), r = rng(555);
  for (let n = 0; n < 220000 && list.n < MAX_ROCKS; n++) {
    const x = (r() - 0.5) * WORLD * 0.96, z = (r() - 0.5) * WORLD * 0.96;
    const y = heightAt(data, x, z);
    if (waterDepthAt(data, x, z) > 0.2) continue;
    const ny = normalYAt(data, x, z), slope = 1 - ny;
    if (ny < 0.55) continue;                                   // paredões: sem pedras soltas "flutuando"
    const high = smoothstep(1900, 2700, y);
    const p = smoothstep(0.1, 0.4, slope) * (0.25 + 0.75 * high) * (1 - smoothstep(0.4, 0.45, slope)) + 0.012 + high * 0.02;
    if (r() > p * 0.22) continue;
    if (trailAt(data, x, z) > 0.02 || forestAt(data, x, z) > 0.5 && r() < 0.7) continue;
    if (inExcl(exclusions, x, z)) continue;
    const size = 0.45 + Math.pow(r(), 2.6) * 4.2 * (0.6 + high);
    list.add(x, y - size * 0.18, z, size, r() * 6.283, r(), 0, 0.7 + r() * 0.6);
  }
  return list;
}
