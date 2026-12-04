// Geração do relevo alpino (CPU, determinística) e consultas de altura.
// O mesmo mapa é enviado à GPU (renderização) e usado pelo caminhante (física),
// então o que se vê é exatamente onde se pisa.

import { clamp, lerp, smoothstep, erodedFbm, catmullRom } from './math.js';

export const WORLD = 6144;          // lado do mundo, em metros
export const HALF = WORLD / 2;
export const N = 2048;              // texels por lado (≈3 m/texel)
export const STRIDE = 4;            // floats por texel: [altura, trilha(0..1), floresta(0..1), distância à trilha/9 m (0..1)]
export const CELL = WORLD / (N - 1);
export const WATER_LEVEL = 1698;    // nível do lago, m acima do mar
export const LAKE = { x: -1020, z: 1180, r: 250 };
export const HORN = { x: 950, z: -1650 }; // pico principal, estilo Matterhorn

/** Pontos de controle (x,z) da trilha: do lago, pelo prado, em zigue-zagues até a crista. */
export const TRAIL_CTRL = [
  [-1250, 900], [-1120, 760], [-950, 700], [-780, 560], [-640, 520], [-520, 380],
  [-560, 220], [-430, 120], [-250, 130], [-120, 40], [-200, -90], [-60, -190],
  [110, -140], [210, -260], [90, -380], [260, -470], [420, -430], [540, -520],
  [680, -640], [760, -760],
];
export const START = { x: TRAIL_CTRL[0][0], z: TRAIL_CTRL[0][1] };
export const TRAIL_END = { x: TRAIL_CTRL[TRAIL_CTRL.length - 1][0], z: TRAIL_CTRL[TRAIL_CTRL.length - 1][1] };

/** Altura-base (antes de escavar a trilha) em (x,z). Pura e determinística. */
export function baseHeight(x, z) {
  const wx = x + 300 * erodedFbm(x / 1300 + 3, z / 1300 - 5, 3, 11);
  const wz = z + 300 * erodedFbm(x / 1300 - 8, z / 1300 + 2, 3, 12);

  const roll = erodedFbm(wx / 650, wz / 650, 5, 1) * 110;
  // Massas montanhosas: fBm suave (formas grandes) + um toque de cristas em escala menor.
  const mass = clamp(erodedFbm(wx / 2300 + 40, wz / 2300 + 7, 5, 2) * 1.1 + 0.55, 0, 1);
  const crest = erodedFbm(wx / 900 + 5, wz / 900 - 60, 5, 3, true) * 0.5 + 0.5;

  // Rampa natural ao longo da direção da trilha (do lago para a crista).
  const ux = 0.771, uz = -0.637;
  const along = ((x - START.x) * ux + (z - START.z) * uz) / 2600;
  const ramp = 740 * smoothstep(0.04, 0.95, along);

  // Quanto mais longe do vale inicial, mais alpino.
  const dv = Math.hypot(x + 750, z - 650);
  // Corredor da trilha: montanhas só longe do eixo início→fim (vale suspenso ao longo da trilha).
  const ax = TRAIL_END.x - START.x, az = TRAIL_END.z - START.z;
  const tt = clamp(((x - START.x) * ax + (z - START.z) * az) / (ax * ax + az * az), 0, 1);
  const dAxis = Math.hypot(x - (START.x + ax * tt), z - (START.z + az * tt));
  const m = smoothstep(700, 2100, dv) * smoothstep(220, 1000, dAxis);

  let h = 1715 + roll * (1 - m * 0.6) + ramp;
  h += m * (150 + 1350 * Math.pow(mass, 1.5) * (0.65 + 0.5 * crest));

  // Pico principal piramidal, com facetas.
  const dh = Math.hypot(x - HORN.x, z - HORN.z);
  const cone = Math.pow(Math.max(0, 1 - dh / 1500), 1.5);
  const facet = erodedFbm(wx / 450 + 90, wz / 450 - 30, 5, 5, true);
  h += cone * (1650 + 350 * facet * (0.3 + cone));

  // Muralha periférica: garante que a borda do mundo nunca fica visível.
  const edge = Math.max(Math.abs(x), Math.abs(z)) / HALF;
  h += smoothstep(0.5, 0.95, edge) * (800 + 500 * mass);

  // Bacia do lago.
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z) / LAKE.r;
  h -= 55 * Math.exp(-dl * dl * 1.4) * (1 - smoothstep(0.9, 3.2, dl));
  // Limite suave de altitude: nenhum cume passa muito de ~4400 m (como os Alpes reais).
  return h > 3700 ? 3700 + (h - 3700) * 0.55 : h;
}

/** Amostra a trilha em passos de ~1 m. Retorna {x[], z[], h[], len}. */
export function buildTrail() {
  const c = TRAIL_CTRL, tmp = [0, 0];
  const xs = [], zs = [];
  for (let i = 0; i < c.length - 1; i++) {
    const p0 = c[Math.max(0, i - 1)], p1 = c[i], p2 = c[i + 1], p3 = c[Math.min(c.length - 1, i + 2)];
    const seg = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(2, Math.ceil(seg));
    for (let s = 0; s < steps; s++) {
      catmullRom(p0, p1, p2, p3, s / steps, tmp);
      xs.push(tmp[0]); zs.push(tmp[1]);
    }
  }
  xs.push(c[c.length - 1][0]); zs.push(c[c.length - 1][1]);
  const n = xs.length;
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = baseHeight(xs[i], zs[i]);
  // Suaviza o perfil longitudinal (janela ±40 m) para a subida ser contínua.
  const tmpH = new Float32Array(n);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      let s = 0, k = 0;
      for (let j = Math.max(0, i - 40); j <= Math.min(n - 1, i + 40); j++) { s += h[j]; k++; }
      tmpH[i] = s / k;
    }
    h.set(tmpH);
  }
  // Limita a inclinação da trilha (≤ 26%, ~15°) e mantém o início acima do lago.
  h[0] = Math.max(h[0], WATER_LEVEL + 12);
  for (let i = 1; i < n; i++) {
    const ds = Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    h[i] = clamp(Math.max(h[i], WATER_LEVEL + 6), h[i - 1] - 0.26 * ds, h[i - 1] + 0.26 * ds);
  }
  return { x: Float32Array.from(xs), z: Float32Array.from(zs), h, len: n };
}

/**
 * Gera o mapa de altura. Retorna {data: Float32Array(N*N*STRIDE), trail}.
 * `onProgress(0..1)` e `yieldFn` permitem manter a página responsiva durante a geração.
 */
export async function generateTerrain(onProgress, yieldFn) {
  const data = new Float32Array(N * N * STRIDE);
  const rowsPerChunk = 16;
  for (let j = 0; j < N; j++) {
    const z = (j / (N - 1) - 0.5) * WORLD;
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1) - 0.5) * WORLD;
      data[(j * N + i) * STRIDE] = baseHeight(x, z);
    }
    if (j % rowsPerChunk === 0 && yieldFn) { onProgress?.(0.9 * j / N); await yieldFn(); }
  }
  const trail = buildTrail();
  carveTrail(data, trail);
  computeForest(data);
  onProgress?.(1);
  return { data, trail };
}

/** Escava a trilha: nivela o terreno em torno do caminho e grava a máscara (0..1) no canal 2. */
export function carveTrail(data, trail) {
  carveCorridor(data, trail);
  const R = 9;                                   // raio de influência (m)
  const acc = new Float32Array(N * N), wsum = new Float32Array(N * N);
  const blend = new Float32Array(N * N), mask = new Float32Array(N * N), dmin = new Float32Array(N * N).fill(R);
  const r = Math.ceil(R / CELL) + 1;
  for (let k = 0; k < trail.len; k++) {
    const px = (trail.x[k] / WORLD + 0.5) * (N - 1), pz = (trail.z[k] / WORLD + 0.5) * (N - 1);
    for (let j = Math.max(0, Math.floor(pz) - r); j <= Math.min(N - 1, Math.ceil(pz) + r); j++) {
      for (let i = Math.max(0, Math.floor(px) - r); i <= Math.min(N - 1, Math.ceil(px) + r); i++) {
        const d = Math.hypot((i - px) * CELL, (j - pz) * CELL);
        if (d > R) continue;
        const idx = j * N + i;
        const w = 1 - smoothstep(2.2, R, d);
        acc[idx] += w * trail.h[k]; wsum[idx] += w;
        if (w > blend[idx]) blend[idx] = w;
        if (d < dmin[idx]) dmin[idx] = d;
        const m = 1 - smoothstep(1.2, 3.2, d);
        if (m > mask[idx]) mask[idx] = m;
      }
    }
  }
  for (let idx = 0; idx < N * N; idx++) {
    if (wsum[idx] > 0) data[idx * STRIDE] = lerp(data[idx * STRIDE], acc[idx] / wsum[idx], blend[idx]);
    data[idx * STRIDE + 1] = mask[idx];
    data[idx * STRIDE + 3] = dmin[idx] / R;
  }
}

/**
 * Corredor largo (~150 m): puxa o relevo para o perfil da trilha, de modo que ela
 * corra sobre uma encosta/degrau plausível e não sobre um penhasco.
 */
function carveCorridor(data, trail) {
  const R = 70, step = 3;
  const acc = new Float32Array(N * N), wsum = new Float32Array(N * N), near = new Float32Array(N * N).fill(1e9);
  const r = Math.ceil(R / CELL) + 1;
  for (let k = 0; k < trail.len; k += step) {
    const px = (trail.x[k] / WORLD + 0.5) * (N - 1), pz = (trail.z[k] / WORLD + 0.5) * (N - 1);
    for (let j = Math.max(0, Math.floor(pz) - r); j <= Math.min(N - 1, Math.ceil(pz) + r); j++) {
      for (let i = Math.max(0, Math.floor(px) - r); i <= Math.min(N - 1, Math.ceil(px) + r); i++) {
        const d = Math.hypot((i - px) * CELL, (j - pz) * CELL);
        if (d > R) continue;
        const idx = j * N + i, w = 1 / (1 + d * d * 0.002);
        acc[idx] += w * trail.h[k]; wsum[idx] += w;
        if (d < near[idx]) near[idx] = d;
      }
    }
  }
  for (let idx = 0; idx < N * N; idx++) {
    if (wsum[idx] === 0) continue;
    const w = 0.85 * (1 - smoothstep(6, R, near[idx]));
    data[idx * STRIDE] = lerp(data[idx * STRIDE], acc[idx] / wsum[idx], w * w * (3 - 2 * w));
  }
}

// ---------- Consultas (usadas pela física e pela colocação de objetos) ----------

/** Amostra bilinear do canal `c` do mapa em (x,z). */
function sampleChannel(data, x, z, c) {
  const fx = clamp((x / WORLD + 0.5) * (N - 1), 0, N - 1.001);
  const fz = clamp((z / WORLD + 0.5) * (N - 1), 0, N - 1.001);
  const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j;
  const a = (j * N + i) * STRIDE + c, b = a + STRIDE, cc = a + N * STRIDE, d = cc + STRIDE;
  return lerp(lerp(data[a], data[b], tx), lerp(data[cc], data[d], tx), tz);
}

/** Altura bilinear em (x,z), em metros. Fora do mundo, prende à borda. */
export const heightAt = (data, x, z) => sampleChannel(data, x, z, 0);
/** Máscara da trilha (0..1) em (x,z). */
export const trailAt = (data, x, z) => sampleChannel(data, x, z, 1);
/** Densidade de floresta (0..1) em (x,z). */
export const forestAt = (data, x, z) => sampleChannel(data, x, z, 2);

/** Componente Y da normal (1 = plano, 0 = vertical) por diferenças centrais. */
export function normalYAt(data, x, z) {
  const e = CELL * 1.5;
  const dx = heightAt(data, x + e, z) - heightAt(data, x - e, z);
  const dz = heightAt(data, x, z + e) - heightAt(data, x, z - e);
  return (2 * e) / Math.hypot(dx, 2 * e, dz);
}

/**
 * Densidade de floresta por texel: faixa de altitude (limite de árvores irregular),
 * encosta suave, clareiras por ruído, afastada da trilha e da margem do lago.
 * Usada para colocar pinheiros (CPU) e para escurecer o chão sob eles (shader).
 */
export function computeForest(data) {
  for (let j = 0; j < N; j++) {
    const z = (j / (N - 1) - 0.5) * WORLD;
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1) - 0.5) * WORLD;
      const idx = (j * N + i) * STRIDE;
      const h = data[idx];
      const gx = data[idx + (i < N - 1 ? STRIDE : -STRIDE)] - h;
      const gz = data[idx + (j < N - 1 ? N * STRIDE : -N * STRIDE)] - h;
      const slope = Math.hypot(gx, gz) / CELL;           // ≈ tan(inclinação)
      const line = 2230 + 140 * erodedFbm(x / 420 + 11, z / 420 - 4, 3, 21);
      const band = 1 - smoothstep(line - 220, line, h);
      const flat = 1 - smoothstep(0.45, 0.85, slope);
      const clearing = smoothstep(-0.15, 0.2, erodedFbm(x / 260 + 70, z / 260 + 9, 4, 22) + 0.1);
      const offTrail = smoothstep(0.35, 0.6, data[idx + 3]);   // ≥ ~3–5 m da trilha
      const shore = smoothstep(WATER_LEVEL + 1.5, WATER_LEVEL + 5, h);
      data[idx + 2] = band * flat * clearing * offTrail * shore;
    }
  }
}
