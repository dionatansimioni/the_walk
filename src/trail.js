// Roteamento da trilha: A* sobre o relevo, como faria quem desenha trilhas de verdade.
// Prefere contornar a encosta (inclinação moderada), faz zigue-zagues onde é íngreme e evita água.
// Puro: recebe funções de consulta, sem depender do mapa concreto (testável isoladamente).

import { catmullRom } from './math.js';

const MOVES = [];
for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
  [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]]) MOVES.push([dx, dz, Math.hypot(dx, dz)]);

/** Heap binário mínimo (chaves float) para a fila de prioridade do A*. */
class Heap {
  constructor(cap) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  push(key, val) {
    let i = this.n++; const k = this.k, v = this.v;
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0]; const key = k[--this.n], val = v[this.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1; if (c >= this.n) break;
      if (c + 1 < this.n && k[c + 1] < k[c]) c++;
      if (k[c] >= key) break;
      k[i] = k[c]; v[i] = v[c]; i = c;
    }
    k[i] = key; v[i] = val; return top;
  }
}

/**
 * @param w  { world, water, lake?:{x,z,r}, height(x,z), normalY(x,z) }
 * @param cell tamanho da célula do grafo (m)
 * @returns Float32Array intercalado [x0,z0,x1,z1,...] da polilinha bruta (nós do A*), ou null.
 */
export function routePath(w, start, end, { cell = 14, maxGrade = 0.15 } = {}) {
  const M = Math.floor(w.world / cell), half = w.world / 2;
  const px = (i) => (i + 0.5) * cell - half;
  const H = new Float32Array(M * M), NY = new Float32Array(M * M);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { H[j * M + i] = w.height(px(i), px(j)); NY[j * M + i] = w.normalY(px(i), px(j)); }
  // Relevo local: amplitude de altura numa vizinhança de ±2 células (evita rasar paredões/penhascos).
  const REL = new Float32Array(M * M);
  for (let j = 2; j < M - 2; j++) for (let i = 2; i < M - 2; i++) {
    const h0 = H[j * M + i]; let r = 0;
    for (const [a, b] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) r = Math.max(r, Math.abs(H[(j + b) * M + i + a] - h0));
    REL[j * M + i] = r;
  }
  const toNode = (x, z) => Math.min(M - 1, Math.max(0, Math.floor((z + half) / cell))) * M + Math.min(M - 1, Math.max(0, Math.floor((x + half) / cell)));
  const s = toNode(start.x, start.z), e = toNode(end.x, end.z);
  const g = new Float32Array(M * M).fill(Infinity), from = new Int32Array(M * M).fill(-1), done = new Uint8Array(M * M);
  const heap = new Heap(M * M * 4);
  const ex = e % M, ez = (e / M) | 0;
  g[s] = 0; heap.push(0, s);
  while (heap.n) {
    const u = heap.pop();
    if (done[u]) continue; done[u] = 1;
    if (u === e) break;
    const ui = u % M, uj = (u / M) | 0;
    for (let m = 0; m < MOVES.length; m++) {
      const vi = ui + MOVES[m][0], vj = uj + MOVES[m][1];
      if (vi < 1 || vj < 1 || vi >= M - 1 || vj >= M - 1) continue;
      const v = vj * M + vi; if (done[v]) continue;
      if (NY[v] < 0.6 || (w.lake && Math.hypot(px(vi) - w.lake.x, px(vj) - w.lake.z) < w.lake.r + 6 && H[v] < w.water + 1.5)) continue;   // sem lago, sem paredões
      const d = MOVES[m][2] * cell;
      const grade = Math.abs(H[v] - H[u]) / d;
      let cost = d * (1 + 18 * Math.max(0, grade - maxGrade * 0.55) ** 2 + 900 * Math.max(0, grade - maxGrade) ** 1);
      cost *= 1 + Math.max(0, 0.9 - NY[v]) * 6;                        // evita travessias de encosta muito inclinada
      cost *= 1 + Math.max(0, REL[v] / (2 * cell) - 0.22) * 9;         // e o pé de paredões
      const ng = g[u] + cost;
      if (ng < g[v]) {
        g[v] = ng; from[v] = u;
        heap.push(ng + Math.hypot(vi - ex, vj - ez) * cell, v);
      }
    }
  }
  if (!done[e]) return null;
  const nodes = [];
  for (let u = e; u !== -1; u = from[u]) nodes.push(px(u % M), px((u / M) | 0));
  // Inverte pares (x,z).
  const out = new Float32Array(nodes.length);
  for (let i = 0; i < nodes.length; i += 2) { out[nodes.length - 2 - i] = nodes[i]; out[nodes.length - 1 - i] = nodes[i + 1]; }
  out[0] = start.x; out[1] = start.z; out[out.length - 2] = end.x; out[out.length - 1] = end.z;
  return out;
}

/** Suaviza cantos (média móvel mantendo as pontas) e reamostra por Catmull-Rom a ~1 m. */
export function smoothResample(poly, passes = 5, spacing = 1) {
  const n = poly.length / 2;
  let a = Float32Array.from(poly), b = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    b[0] = a[0]; b[1] = a[1]; b[a.length - 2] = a[a.length - 2]; b[a.length - 1] = a[a.length - 1];
    for (let i = 1; i < n - 1; i++) for (let k = 0; k < 2; k++) b[i * 2 + k] = 0.25 * a[(i - 1) * 2 + k] + 0.5 * a[i * 2 + k] + 0.25 * a[(i + 1) * 2 + k];
    [a, b] = [b, a];
  }
  const xs = [], zs = [], tmp = [0, 0];
  const P = (i) => [a[Math.min(n - 1, Math.max(0, i)) * 2], a[Math.min(n - 1, Math.max(0, i)) * 2 + 1]];
  for (let i = 0; i < n - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const seg = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), steps = Math.max(1, Math.round(seg / spacing));
    for (let s = 0; s < steps; s++) { catmullRom(p0, p1, p2, p3, s / steps, tmp); xs.push(tmp[0]); zs.push(tmp[1]); }
  }
  xs.push(a[(n - 1) * 2]); zs.push(a[(n - 1) * 2 + 1]);
  return { x: Float32Array.from(xs), z: Float32Array.from(zs), len: xs.length };
}
