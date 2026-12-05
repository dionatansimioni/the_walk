// Terreno REAL dos Alpes (região de Zermatt / Matterhorn): relevo swissALTI3D, imagem swissIMAGE.
// © swisstopo — dados abertos, uso livre com indicação da fonte. Gerado por tools/build_world.py.
// O mesmo mapa é enviado à GPU (renderização) e usado pelo caminhante (física),
// então o que se vê é exatamente onde se pisa.
// Coordenadas: x cresce para leste, z cresce para o sul (norte = -z); origem no centro da janela.

import MAN from '../assets/world/manifest.json' with { type: 'json' };
import { clamp, lerp, smoothstep } from './math.js';
import { routePath, smoothResample } from './trail.js';

export const WORLD = MAN.world;     // lado do mundo, em metros
export const HALF = WORLD / 2;
export const N = MAN.n;             // texels por lado (3 m/texel)
export const TRAIL_FALLOFF = 14;    // m: raio de influência da trilha no terreno
export const STRIDE = 4;            // floats por texel: [altura, trilha(0..1), floresta(0..1), distância à trilha/TRAIL_FALLOFF (0..1)]
export const CELL = WORLD / (N - 1);
export const WATER_LEVEL = MAN.lake.level;          // Riffelsee, m acima do mar
export const LAKE = { x: MAN.lake.x, z: MAN.lake.z, r: MAN.lake.r };
export const MATTERHORN = { x: MAN.matterhorn[0], z: MAN.matterhorn[1], h: MAN.matterhorn[2] };
export const SOURCE = MAN.source;

/**
 * Início: prado na borda da floresta (~2150 m), alcançável a pé até o lago (a garganta do Findelbach isola
 * Riffelalp). Fim: mirante na margem LESTE do Riffelsee, de frente para o Matterhorn refletido na água (da margem
 * oeste a montanha ficaria às costas de quem chega).
 */
export const START = { x: 1727, z: 103 };
export const TRAIL_END = { x: LAKE.x + LAKE.r + 9, z: LAKE.z + 2 };

/** Inflate (zlib) usando a API padrão de streams (navegador e Node 18+). */
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate');
  const out = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/**
 * Decodifica o relevo: bytes baixos e altos separados, delta por linha, em décimos de metro.
 * @returns Float32Array(N*N) com as alturas em metros.
 */
export function decodeHeights(raw, n = N, offset = MAN.heightOffset, scale = MAN.heightScale) {
  const lo = raw.subarray(0, n * n), hi = raw.subarray(n * n, 2 * n * n), h = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    let acc = 0;
    for (let i = 0, k = j * n; i < n; i++, k++) { acc = (acc + (lo[k] | (hi[k] << 8))) & 0xffff; h[k] = acc / scale + offset; }
  }
  return h;
}

/**
 * Monta o mapa do mundo. `assets` = { heightsZ: Uint8Array (zlib), rgb?: {data: Uint8ClampedArray RGBA, width} }.
 * Retorna {data: Float32Array(N*N*STRIDE), trail}. `onProgress(0..1)` e `yieldFn` mantêm a página responsiva.
 */
export async function generateTerrain(assets, onProgress, yieldFn) {
  const h = decodeHeights(await inflate(assets.heightsZ));
  const data = new Float32Array(N * N * STRIDE);
  for (let i = 0; i < N * N; i++) data[i * STRIDE] = h[i];
  onProgress?.(0.3); if (yieldFn) await yieldFn();
  const trail = buildTrail(data);
  onProgress?.(0.5); if (yieldFn) await yieldFn();
  carveTrail(data, trail);
  onProgress?.(0.8); if (yieldFn) await yieldFn();
  computeForest(data, assets.rgb);
  onProgress?.(1);
  return { data, trail };
}

/** Profundidade da água (m) em (x,z): só existe dentro do lago; 0 em qualquer outro lugar. */
export function waterDepthAt(data, x, z) {
  const dx = x - LAKE.x, dz = z - LAKE.z;
  if (dx * dx + dz * dz > LAKE.r * LAKE.r) return 0;
  return Math.max(0, WATER_LEVEL - heightAt(data, x, z));
}

/**
 * Roteia a trilha (A*) sobre o relevo-base, suaviza e define o perfil de altura:
 * média móvel ao longo do caminho + limite de inclinação (≤ 26%).
 */
export function buildTrail(data) {
  const w = { world: WORLD, water: WATER_LEVEL, lake: LAKE, height: (x, z) => heightAt(data, x, z), normalY: (x, z) => normalYAt(data, x, z) };
  const poly = routePath(w, START, TRAIL_END);
  if (!poly) throw new Error('Não foi possível rotear a trilha entre o início e o mirante.');
  const t = smoothResample(poly);
  const n = t.len, h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = heightAt(data, t.x[i], t.z[i]);
  const tmpH = new Float32Array(n);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      let s = 0, k = 0;
      for (let j = Math.max(0, i - 25); j <= Math.min(n - 1, i + 25); j++) { s += h[j]; k++; }
      tmpH[i] = s / k;
    }
    h.set(tmpH);
  }
  for (let i = 1; i < n; i++) {
    const ds = Math.hypot(t.x[i] - t.x[i - 1], t.z[i] - t.z[i - 1]);
    h[i] = clamp(h[i], h[i - 1] - 0.26 * ds, h[i - 1] + 0.26 * ds);
  }
  return { x: t.x, z: t.z, h, len: n };
}

/**
 * Assenta a trilha no relevo: o desnível entre o perfil da trilha e o terreno original (Δ)
 * é espalhado por ~60 m com perfil suave (sem paredes). Também grava a máscara da trilha
 * (canal 1, ~3 m de largura) e a distância a ela (canal 3, saturada em TRAIL_FALLOFF).
 */
export function carveTrail(data, trail) {
  const R = TRAIL_FALLOFF, R2 = 60;
  const base = new Float32Array(trail.len);
  for (let k = 0; k < trail.len; k++) base[k] = heightAt(data, trail.x[k], trail.z[k]);
  const acc = new Float32Array(N * N), wsum = new Float32Array(N * N);
  const dnear = new Float32Array(N * N).fill(1e9), mask = new Float32Array(N * N);
  const r = Math.ceil(R2 / CELL) + 1;
  for (let k = 0; k < trail.len; k++) {
    const dh = trail.h[k] - base[k];
    const px = (trail.x[k] / WORLD + 0.5) * (N - 1), pz = (trail.z[k] / WORLD + 0.5) * (N - 1);
    for (let j = Math.max(0, Math.floor(pz) - r); j <= Math.min(N - 1, Math.ceil(pz) + r); j++) {
      for (let i = Math.max(0, Math.floor(px) - r); i <= Math.min(N - 1, Math.ceil(px) + r); i++) {
        const d = Math.hypot((i - px) * CELL, (j - pz) * CELL);
        if (d > R2) continue;
        const idx = j * N + i, q = d / 7, w = 1 / (1 + q * q);
        acc[idx] += w * dh; wsum[idx] += w;
        if (d < dnear[idx]) dnear[idx] = d;
        const m = 1 - smoothstep(1.2, 3.2, d);
        if (m > mask[idx]) mask[idx] = m;
      }
    }
  }
  for (let idx = 0; idx < N * N; idx++) {
    if (wsum[idx] > 0) {
      const t = 1 - smoothstep(1.5, R2, dnear[idx]);
      data[idx * STRIDE] += (acc[idx] / wsum[idx]) * t * t * (3 - 2 * t);
    }
    data[idx * STRIDE + 1] = mask[idx];
    data[idx * STRIDE + 3] = Math.min(dnear[idx], R) / R;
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
/** Distância aproximada à trilha em metros (saturada em TRAIL_FALLOFF). */
export const trailDistAt = (data, x, z) => sampleChannel(data, x, z, 3) * TRAIL_FALLOFF;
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
 * Densidade de floresta por texel (0..1). Com a imagem aérea (`rgb`), as florestas reais são
 * reconhecidas pela cor (verde escuro) e as árvores nascem onde existem de verdade; sem ela,
 * usa só altitude e inclinação. Sempre: sem árvores acima do limite da vegetação arbórea,
 * em encostas íngremes, sobre a trilha ou dentro do lago.
 */
export function computeForest(data, rgb) {
  const raw = new Float32Array(N * N);
  const S = rgb ? rgb.width : 0, scale = S / N;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const idx = (j * N + i) * STRIDE, h = data[idx];
      let v;
      if (rgb) {
        const k = ((Math.min(S - 1, Math.floor((j + 0.5) * scale)) * S) + Math.min(S - 1, Math.floor((i + 0.5) * scale))) * 4;
        const r = rgb.data[k], g = rgb.data[k + 1], b = rgb.data[k + 2], lum = (r + g + b) / 3;
        // Floresta (principalmente coníferas): escura e esverdeada; rocha/sombra são neutras ou azuladas.
        v = smoothstep(2, 9, g - Math.max(r, b) * 1.0) * (1 - smoothstep(88, 125, lum)) * smoothstep(18, 40, lum);
      } else v = 1 - smoothstep(1900, 2250, h);
      raw[j * N + i] = v * (1 - smoothstep(2150, 2350, h));
    }
  }
  // Suaviza (caixa 5×5 separável) para formar manchas contínuas em vez de pontos soltos.
  const tmp = new Float32Array(N * N), R = 2;
  for (let pass = 0; pass < 2; pass++) {
    const a = pass ? tmp : raw, b = pass ? raw : tmp;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let s = 0, c = 0;
      if (!pass) { for (let q = Math.max(0, i - R); q <= Math.min(N - 1, i + R); q++) { s += a[j * N + q]; c++; } }
      else { for (let q = Math.max(0, j - R); q <= Math.min(N - 1, j + R); q++) { s += a[q * N + i]; c++; } }
      b[j * N + i] = s / c;
    }
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const idx = (j * N + i) * STRIDE, h = data[idx];
      const gx = data[idx + (i < N - 1 ? STRIDE : -STRIDE)] - h;
      const gz = data[idx + (j < N - 1 ? N * STRIDE : -N * STRIDE)] - h;
      const slope = Math.hypot(gx, gz) / CELL;
      const flat = 1 - smoothstep(0.55, 1.0, slope);
      const offTrail = smoothstep(4.5, 8.0, data[idx + 3] * TRAIL_FALLOFF);
      const x = (i / (N - 1) - 0.5) * WORLD, z = (j / (N - 1) - 0.5) * WORLD;
      const lakeD = Math.hypot(x - LAKE.x, z - LAKE.z) / LAKE.r;
      const noLake = smoothstep(1.0, 1.3, lakeD);
      data[idx + 2] = clamp(raw[j * N + i] * 1.25 - 0.05, 0, 1) * flat * offTrail * noLake;
    }
  }
}
