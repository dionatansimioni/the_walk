// Terreno em chunks com LOD por distância (CPU). Tudo pré-alocado: nenhuma alocação por quadro.
import { WORLD, N, STRIDE, CELL } from './terrain.js';
import { sphereVisible } from './mat4.js';

export const CHUNK = 64;                         // metros por chunk
export const CHUNKS = WORLD / CHUNK;             // chunks por lado (96)
/** Células por lado em cada LOD, e distância máxima (m) de cada um. */
export const LOD_CELLS = [32, 16, 8, 4, 2];
export const LOD_DIST = [320, 800, 1800, 3800, 1e9];
export const SKIRT = [3, 6, 12, 24, 48];         // profundidade da saia por LOD (m)

/** Malha de um chunk com `n` células por lado + saia nas 4 bordas. Vértice = (u, v, saia). */
export function makeChunkMesh(n) {
  const w = n + 1;
  const verts = [], idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) verts.push(i / n, j / n, 0);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // Saia: duplica o anel de borda abaixando-o.
  const ring = [];
  for (let i = 0; i <= n; i++) ring.push(i);                       // topo (j=0)
  for (let j = 1; j <= n; j++) ring.push(j * w + n);               // direita
  for (let i = n - 1; i >= 0; i--) ring.push(n * w + i);           // base
  for (let j = n - 1; j >= 1; j--) ring.push(j * w);               // esquerda
  const base = verts.length / 3;
  for (const v of ring) verts.push(verts[v * 3], verts[v * 3 + 1], 1);
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], b = ring[(k + 1) % ring.length], sa = base + k, sb = base + (k + 1) % ring.length;
    idx.push(a, sa, b, b, sa, sb, a, b, sa, b, sb, sa);            // dupla face (sem culling)
  }
  return { verts: new Float32Array(verts), indices: new Uint16Array(idx) };
}

export class ChunkSet {
  constructor(terrainData) {
    const n = CHUNKS * CHUNKS;
    this.minH = new Float32Array(n); this.maxH = new Float32Array(n);
    // Altura mín/máx por chunk, para o teste de frustum.
    const per = CHUNK / CELL;
    for (let cj = 0; cj < CHUNKS; cj++) for (let ci = 0; ci < CHUNKS; ci++) {
      let mn = 1e9, mx = -1e9;
      const i0 = Math.floor(ci * per), j0 = Math.floor(cj * per);
      for (let j = j0; j <= Math.min(N - 1, Math.ceil((cj + 1) * per)); j += 2)
        for (let i = i0; i <= Math.min(N - 1, Math.ceil((ci + 1) * per)); i += 2) {
          const h = terrainData[(j * N + i) * STRIDE]; if (h < mn) mn = h; if (h > mx) mx = h;
        }
      this.minH[cj * CHUNKS + ci] = mn; this.maxH[cj * CHUNKS + ci] = mx;
    }
    this.instances = LOD_CELLS.map(() => new Float32Array(n * 4));
    this.counts = new Uint32Array(LOD_CELLS.length);
  }

  /** Seleciona chunks visíveis e preenche instâncias (x0, z0, tamanho, saia) por LOD. */
  select(camX, camY, camZ, planes) {
    this.counts.fill(0);
    const half = CHUNK / 2, R = CHUNK * 0.7072;
    for (let cj = 0; cj < CHUNKS; cj++) {
      const z0 = cj * CHUNK - WORLD / 2, cz = z0 + half;
      for (let ci = 0; ci < CHUNKS; ci++) {
        const k = cj * CHUNKS + ci;
        const x0 = ci * CHUNK - WORLD / 2, cx = x0 + half;
        const mn = this.minH[k], mx = this.maxH[k];
        const cy = (mn + mx) * 0.5, r = Math.hypot(R, (mx - mn) * 0.5);
        if (!sphereVisible(planes, cx, cy, cz, r)) continue;
        // Distância horizontal ao chunk (borda mais próxima) para escolher o LOD.
        const dx = Math.max(Math.abs(camX - cx) - half, 0), dz = Math.max(Math.abs(camZ - cz) - half, 0);
        const dy = camY < mn ? mn - camY : camY > mx ? camY - mx : 0;
        const d = Math.hypot(dx, dz, dy * 0.5);
        let lod = 0; while (d > LOD_DIST[lod]) lod++;
        const arr = this.instances[lod], o = this.counts[lod]++ * 4;
        arr[o] = x0; arr[o + 1] = z0; arr[o + 2] = CHUNK; arr[o + 3] = SKIRT[lod];
      }
    }
    return this.counts;
  }
}
