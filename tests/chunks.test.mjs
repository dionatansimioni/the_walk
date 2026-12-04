import test from 'node:test';
import assert from 'node:assert/strict';
import { makeChunkMesh, ChunkSet, CHUNKS, LOD_CELLS } from '../src/chunks.js';
import { generateTerrain } from '../src/terrain.js';
import { perspectiveRevInf, viewFromEuler, mul, frustumPlanes } from '../src/mat4.js';

test('malha do chunk: contagens e índices válidos', () => {
  for (const n of LOD_CELLS) {
    const m = makeChunkMesh(n), nv = m.verts.length / 3;
    assert.ok(nv >= (n + 1) ** 2);
    for (const i of m.indices) assert.ok(i < nv);
    assert.ok(nv < 65536);
    // saia: vértices com z=1 existem
    let skirt = 0; for (let i = 2; i < m.verts.length; i += 3) if (m.verts[i] === 1) skirt++;
    assert.equal(skirt, 4 * n);
  }
});

test('seleção de chunks: LOD0 perto, menos chunks que o total, preenchimento coerente', async () => {
  const { data } = await generateTerrain();
  const cs = new ChunkSet(data);
  const v = viewFromEuler(new Float32Array(16), -1100, 1750, 900, 0.9, -0.05, 0);
  const vp = mul(new Float32Array(16), perspectiveRevInf(new Float32Array(16), 1.2, 16 / 9, 0.3), v);
  const pl = frustumPlanes(new Float32Array(24), vp);
  const c = cs.select(-1100, 1750, 900, pl);
  const total = c.reduce((a, b) => a + b, 0);
  assert.ok(total > 50 && total < CHUNKS * CHUNKS, `total ${total}`);
  assert.ok(c[0] > 0 && c[1] > 0, 'LOD próximo ausente');
  // chunks do LOD0 devem estar perto
  for (let k = 0; k < c[0]; k++) {
    const x = cs.instances[0][k * 4] + 32, z = cs.instances[0][k * 4 + 1] + 32;
    assert.ok(Math.hypot(x + 1100, z - 900) < 320 + 70);
  }
});
