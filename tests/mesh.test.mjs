import test from 'node:test';
import assert from 'node:assert/strict';
import { VERT_FLOATS, pineMesh, rockMesh, chaletMesh, signpostMesh, summitCrossMesh, benchMesh, fencePostMesh, cowMesh, marmotMesh, birdMesh, butterflyMesh } from '../src/mesh.js';

const all = {
  pine0: pineMesh(0), pine1: pineMesh(1), pine2: pineMesh(2), rock0: rockMesh(0), rock1: rockMesh(1),
  chalet: chaletMesh(), sign: signpostMesh(), cross: summitCrossMesh(), bench: benchMesh(), fence: fencePostMesh(),
  cow: cowMesh(1), cow2: cowMesh(2), marmot: marmotMesh(), bird: birdMesh(), butterfly: butterflyMesh(),
};

test('malhas: múltiplo de 3 vértices, valores finitos, normais unitárias, cores válidas', () => {
  for (const [name, m] of Object.entries(all)) {
    assert.ok(m.length > 0 && m.length % (VERT_FLOATS * 3) === 0, `${name}: ${m.length}`);
    for (let i = 0; i < m.length; i += VERT_FLOATS) {
      for (let k = 0; k < VERT_FLOATS; k++) assert.ok(Number.isFinite(m[i + k]), `${name} NaN`);
      const nl = Math.hypot(m[i + 3], m[i + 4], m[i + 5]);
      assert.ok(Math.abs(nl - 1) < 1e-3, `${name} normal ${nl}`);
      for (let k = 6; k < 9; k++) assert.ok(m[i + k] >= 0 && m[i + k] <= 1.01, `${name} cor`);
      assert.ok(m[i + 9] >= 0 && m[i + 9] <= 1);
    }
  }
});

test('LOD do pinheiro diminui o número de triângulos', () => {
  assert.ok(all.pine0.length > all.pine1.length && all.pine1.length > all.pine2.length);
  assert.ok(all.pine0.length / VERT_FLOATS / 3 < 600, 'LOD0 pesado demais');
});

test('pinheiro: ≈17 m de altura e raio ≤ ~5 m', () => {
  let mx = 0, mr = 0;
  for (let i = 0; i < all.pine0.length; i += VERT_FLOATS) { mx = Math.max(mx, all.pine0[i + 1]); mr = Math.max(mr, Math.hypot(all.pine0[i], all.pine0[i + 2])); }
  assert.ok(mx > 16 && mx < 18.5, String(mx));
  assert.ok(mr < 5);
});

test('malhas são determinísticas', () => {
  assert.deepEqual(Array.from(pineMesh(0, 5)), Array.from(pineMesh(0, 5)));
});
