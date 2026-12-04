// Mostra a estrutura de um glTF: node tools/inspect-gltf.mjs data/ph/<id>/<id>.gltf
import { NodeIO } from '@gltf-transform/core';
const doc = await new NodeIO().read(process.argv[2]);
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
  const pos = p.getAttribute('POSITION'), idx = p.getIndices(), mat = p.getMaterial();
  const mn = pos.getMin([]), mx = pos.getMax([]);
  console.log(mesh.getName(), 'verts', pos.getCount(), 'tris', (idx ? idx.getCount() : pos.getCount()) / 3, 'mat', mat?.getName(), 'alpha', mat?.getAlphaMode(), 'bbox', mn.map((v) => +v.toFixed(2)), mx.map((v) => +v.toFixed(2)));
}
