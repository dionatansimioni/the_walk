// Malhas importadas de assets CC0 (Poly Haven), pré-processadas por tools/import-ph.mjs em assets/models/*.bin.
import { VERT_FLOATS } from './mesh.js';

/** Lê um .bin: devolve Float32Array[] por LOD, cada um com 8 floats por vértice (pos3, normal3, uv2). */
export function parseModel(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), head = dv.getUint32(0, true), rgb = (head & 0x80000000) !== 0, nl = head & 0x7fffffff, lods = [];
  const stride = rgb ? 11 : 8;       // formato com cor de vértice (Blender): 11 floats; Poly Haven: 8
  let off = 4 + 4 * nl;
  for (let i = 0; i < nl; i++) {
    const nv = dv.getUint32(4 + 4 * i, true), all = new Float32Array(u8.buffer.slice(u8.byteOffset + off, u8.byteOffset + off + nv * stride * 4));
    off += nv * stride * 4;
    if (!rgb) { lods.push(all); continue; }
    const a = new Float32Array(nv * 8), c = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) { for (let k = 0; k < 8; k++) a[v * 8 + k] = all[v * 11 + k]; for (let k = 0; k < 3; k++) c[v * 3 + k] = all[v * 11 + 8 + k]; }
    a.rgb = c; lods.push(a);
  }
  return lods;
}

/**
 * Converte um LOD importado para o formato de vértice do jogo.
 * @param {Float32Array} src 8 floats/vértice
 * @param {{cls:number, layer?:number, color?:number[], scale?:number, swayFromY?:number}} o
 *   cls 4 = folhagem (uv → camada `layer` do atlas de folhagem); swayFromY = altura (m, já escalada) em que o balanço chega a 1.
 */
export function toGameMesh(src, { cls = 4, layer = 0, color = [1, 1, 1], scale = 1, swayFromY = 0 } = {}) {
  const n = src.length / 8, out = new Float32Array(n * VERT_FLOATS);
  for (let i = 0; i < n; i++) {
    const s = i * 8, o = i * VERT_FLOATS, y = src[s + 1] * scale;
    out[o] = src[s] * scale; out[o + 1] = y; out[o + 2] = src[s + 2] * scale;
    out[o + 3] = src[s + 3]; out[o + 4] = src[s + 4]; out[o + 5] = src[s + 5];
    const vc = src.rgb;    // cor de vértice assada (Blender): albedo × oclusão
    out[o + 6] = color[0] * (vc ? vc[i * 3] : 1); out[o + 7] = color[1] * (vc ? vc[i * 3 + 1] : 1); out[o + 8] = color[2] * (vc ? vc[i * 3 + 2] : 1);
    out[o + 9] = 10 * cls + (swayFromY > 0 ? Math.min(1, Math.max(0, y / swayFromY)) : 0);
    out[o + 10] = cls === 4 ? 2 * layer + src[s + 6] : src[s + 6];
    out[o + 11] = 1 - src[s + 7];                       // glTF: v para baixo
  }
  return out;
}
