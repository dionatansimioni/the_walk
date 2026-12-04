// Importa um glTF da Poly Haven (CC0), reduz a malha por LOD (meshoptimizer) e grava assets/models/<nome>.bin.
// Uso: node tools/import-ph.mjs <id> <nome> <tris-lod0,tris-lod1,...> [--scale=1] [--prim=0,1]
// Formato do .bin: u32 nLods | por LOD: u32 nVerts | por LOD: Float32[nVerts*8] (pos3, normal3, uv2) em sopa de triângulos.
import { NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';

const [id, name, lodsArg, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, '').split('=')));
const scale = +(opt.scale ?? 1), only = opt.prim ? opt.prim.split(',').map(Number) : null;
const targets = lodsArg.split(',').map(Number);
await MeshoptSimplifier.ready;
const doc = await new NodeIO().read(`data/ph/${id}/${id}.gltf`);
const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).filter((_, i) => !only || only.includes(i));

const lods = targets.map(() => []);
for (const p of prims) {
  const pos = p.getAttribute('POSITION').getArray(), nrm = p.getAttribute('NORMAL')?.getArray(), uv = p.getAttribute('TEXCOORD_0')?.getArray();
  const idx = p.getIndices() ? Uint32Array.from(p.getIndices().getArray()) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
  const tris = idx.length / 3;
  targets.forEach((t, li) => {
    const per = Math.max(60, Math.round(t / prims.length));
    let ind = idx;
    if (tris > per) {
      const [out] = MeshoptSimplifier.simplify(idx, pos, 3, per * 3, 0.2, ['LockBorder'].slice(0, 0));
      ind = out;
      if (ind.length / 3 > per * 1.6) ind = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, per * 3, 0.5)[0];   // malha sem vértices soldados: simplificação "sloppy"
    }
    for (const i of ind) {
      lods[li].push(pos[i * 3] * scale, pos[i * 3 + 1] * scale, pos[i * 3 + 2] * scale, nrm ? nrm[i * 3] : 0, nrm ? nrm[i * 3 + 1] : 1, nrm ? nrm[i * 3 + 2] : 0, uv ? uv[i * 2] : 0, uv ? uv[i * 2 + 1] : 0);
    }
  });
}
const header = new Uint32Array([lods.length, ...lods.map((l) => l.length / 8)]);
const body = lods.map((l) => Float32Array.from(l));
writeFileSync(`assets/models/${name}.bin`, Buffer.concat([Buffer.from(header.buffer), ...body.map((b) => Buffer.from(b.buffer))]));
console.log(name, 'LODs (tris):', lods.map((l) => l.length / 24).join(', '), '→', Buffer.concat([Buffer.from(header.buffer), ...body.map((b) => Buffer.from(b.buffer))]).length, 'bytes');
