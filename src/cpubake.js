// Pré-cálculos do relevo na CPU, usados pelo renderizador WebGL2 (que não tem compute shaders).
//  - gradientes (dh/dx, dh/dz) em resolução total;
//  - visibilidade do céu (oclusão ambiente do relevo) e sombra do sol em resolução reduzida (LOW × LOW).
// A sombra é refeita em faixas de poucas linhas por quadro quando o sol se move.
import { WORLD, N, CELL, STRIDE, heightAt } from './terrain.js';

export const LOW = 512;

/** Gradientes por diferenças centrais: Float32Array(N*N*2) = [dh/dx, dh/dz] por texel. */
export function bakeGradients(data) {
  const out = new Float32Array(N * N * 2), inv = 1 / (2 * CELL);
  const H = (i, j) => data[(Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))) * STRIDE];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = (j * N + i) * 2;
    out[o] = (H(i + 1, j) - H(i - 1, j)) * inv;
    out[o + 1] = (H(i, j + 1) - H(i, j - 1)) * inv;
  }
  return out;
}

export class LowBake {
  constructor(data, size = LOW) {
    this.data = data; this.M = size;
    this.rg = new Uint8Array(size * size * 2);   // R = sombra do sol, G = visibilidade do céu
    this.rg.fill(255);
    this.sun = new Float32Array([0, 1, 0]);
    this.row = size;                              // size = ciclo concluído
  }
  /** Visibilidade do céu: sobe 6 amostras em 8 direções e mede o ângulo máximo do horizonte. */
  bakeVisibility() {
    const { data, M, rg } = this, d = data;
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = (i / (M - 1) - 0.5) * WORLD, z = (j / (M - 1) - 0.5) * WORLD, h0 = heightAt(d, x, z);
      let occ = 0;
      for (let k = 0; k < 8; k++) {
        const a = k * 0.785398 + 0.2, dx = Math.cos(a), dz = Math.sin(a);
        let mt = 0, dist = 9;
        for (let s = 0; s < 6; s++) { const t = (heightAt(d, x + dx * dist, z + dz * dist) - h0) / dist; if (t > mt) mt = t; dist *= 2.4; }
        occ += mt / Math.sqrt(1 + mt * mt);
      }
      rg[(j * M + i) * 2 + 1] = Math.round(Math.min(1, Math.max(0, 1 - occ / 8)) * 255);
    }
  }
  /** Reinicia o ciclo de sombra para uma nova direção do sol. */
  start(sx, sy, sz) { this.sun[0] = sx; this.sun[1] = sy; this.sun[2] = sz; this.row = 0; }
  get done() { return this.row >= this.M; }
  /** Processa até `rows` linhas; devolve a primeira linha processada e quantas (para upload parcial). */
  step(rows, out) {
    const { data, M, rg, sun } = this, r0 = this.row, r1 = Math.min(M, r0 + rows);
    const sx = sun[0], sy = sun[1], sz = sun[2], half = WORLD * 0.5;
    for (let j = r0; j < r1; j++) {
      const z = (j / (M - 1) - 0.5) * WORLD;
      for (let i = 0; i < M; i++) {
        const x = (i / (M - 1) - 0.5) * WORLD;
        let res = 1;
        if (sy < 0) res = 0;
        else {
          const oy = heightAt(data, x, z) + 1.5;
          let t = 5;
          for (let s = 0; s < 120; s++) {
            const qx = x + sx * t, qy = oy + sy * t, qz = z + sz * t;
            if (qy > 4900 || qx > half || qx < -half || qz > half || qz < -half) break;
            const v = (qy - heightAt(data, qx, qz)) / (t * 0.05 + 2);
            const c = v < 0 ? 0 : v > 1 ? 1 : v;
            if (c < res) res = c;
            if (res < 0.002) break;
            t += Math.max(4, t * 0.065);
          }
          res = res * res * (3 - 2 * res);
        }
        rg[(j * M + i) * 2] = Math.round(res * 255);
      }
    }
    this.row = r1;
    if (out) { out.row = r0; out.rows = r1 - r0; }
    return r1 - r0;
  }
}
