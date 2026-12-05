// Importa um .glb gerado por tools/blender/*.py (com COLOR_0 = cor + oclusão assada), reduz por LOD e grava assets/models/<nome>.bin.
// Uso: node tools/import-glb.mjs <arquivo.glb> <nome> <tris-lod0,tris-lod1,...>
// Formato: u32 (0x80000000 | nLods) | u32 nVerts por LOD | por LOD: Float32[nVerts*11] (pos3, normal3, uv2, rgb3), sopa de triângulos.
import { NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';

const [file, name, lodsArg] = process.argv.slice(2);
const targets = lodsArg.split(',').map(Number);
await MeshoptSimplifier.ready;
const doc = await new NodeIO().read(file);
const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
const lods = targets.map(() => []);
for (const p of prims) {
  const pos = p.getAttribute('POSITION').getArray(), nrm = p.getAttribute('NORMAL').getArray(), col = p.getAttribute('COLOR_0');
  const cs = col ? col.getElementSize() : 0, cd = col ? Float32Array.from({ length: col.getCount() * cs }, (_, k) => col.getElement((k / cs) | 0, [0, 0, 0, 0])[k % cs]) : null;   // getElement desnormaliza (uint16 → 0..1)
  const idx = Uint32Array.from(p.getIndices().getArray());
  targets.forEach((t, li) => {
    let ind = idx;
    if (idx.length / 3 > t) ind = MeshoptSimplifier.simplify(idx, pos, 3, t * 3, 0.02, [])[0];
    for (const i of ind) lods[li].push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2], 0, 0, cd ? cd[i * cs] : 1, cd ? cd[i * cs + 1] : 1, cd ? cd[i * cs + 2] : 1);
  });
}
const header = new Uint32Array([(0x80000000 | lods.length) >>> 0, ...lods.map((l) => l.length / 11)]);
const out = Buffer.concat([Buffer.from(header.buffer), ...lods.map((l) => Buffer.from(Float32Array.from(l).buffer))]);
writeFileSync(`assets/models/${name}.bin`, out);
console.log(name, 'LODs (tris):', lods.map((l) => l.length / 33).join(', '), '→', out.length, 'bytes');
