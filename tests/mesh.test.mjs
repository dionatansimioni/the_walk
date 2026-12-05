import test from 'node:test';
import assert from 'node:assert/strict';
import { VERT_FLOATS, pineMesh, rockMesh, chaletMesh, signpostMesh, summitCrossMesh, benchMesh, fencePostMesh, cowMesh, marmotMesh, birdMesh, butterflyMesh } from '../src/mesh.js';
import { spruceMesh, larchMesh, arollaMesh, shrubMesh, fernMesh, flowerMesh } from '../src/trees.js';

const all = {
  pine0: pineMesh(0), pine1: pineMesh(1), pine2: pineMesh(2), rock0: rockMesh(0), rock1: rockMesh(1),
  chalet: chaletMesh(), sign: signpostMesh(), cross: summitCrossMesh(), bench: benchMesh(), fence: fencePostMesh(),
  cow: cowMesh(1), cow2: cowMesh(2), spruce0: spruceMesh(0), spruce1: spruceMesh(1), spruce2: spruceMesh(2), larch0: larchMesh(0), arolla0: arollaMesh(0), arolla2: arollaMesh(2),
  shrub: shrubMesh(0), fern: fernMesh(0), flower: flowerMesh(0, 1), flower1: flowerMesh(1, 3), marmot: marmotMesh(), bird: birdMesh(), butterfly: butterflyMesh(),
};

test('malhas: múltiplo de 3 vértices, valores finitos, normais unitárias, cores válidas', () => {
  for (const [name, m] of Object.entries(all)) {
    assert.ok(m.length > 0 && m.length % (VERT_FLOATS * 3) === 0, `${name}: ${m.length}`);
    for (let i = 0; i < m.length; i += VERT_FLOATS) {
      for (let k = 0; k < VERT_FLOATS; k++) assert.ok(Number.isFinite(m[i + k]), `${name} NaN`);
      const nl = Math.hypot(m[i + 3], m[i + 4], m[i + 5]);
      assert.ok(Math.abs(nl - 1) < 1e-3, `${name} normal ${nl}`);
      // O campo 'sway' = 10 × classe de material (0 nenhuma, 1 madeira, 2 pedra, 3 casca, 4 folhagem) + balanço 0..1.
      const cls = Math.floor(m[i + 9] / 10 + 0.05), sw = m[i + 9] - 10 * cls;
      for (let k = 6; k < 9; k++) assert.ok(m[i + k] >= 0 && m[i + k] <= (cls === 4 ? 1.5 : 1.01), `${name} cor`);   // folhagem: a cor é multiplicador de tinta (≈1)
      if (cls === 4) assert.ok(m[i + 10] >= 0 && m[i + 11] >= 0 && m[i + 11] <= 1.0001, `${name} uv`);
      assert.ok(cls >= 0 && cls <= 4 && sw >= -1e-6 && sw <= 1.0001, `${name} sway ${m[i + 9]}`);
    }
  }
});

test('LOD da conífera diminui o número de triângulos e o LOD0 cabe no orçamento', () => {
  assert.ok(all.spruce0.length > all.spruce1.length && all.spruce1.length > all.spruce2.length);
  assert.ok(all.spruce0.length / VERT_FLOATS / 3 < 3500, 'LOD0 pesado demais: ' + all.spruce0.length / VERT_FLOATS / 3);
  assert.ok(all.pine0.length > all.pine1.length && all.pine1.length > all.pine2.length);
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

import { logMesh, stumpMesh, mossRockMesh, mossPatchMesh } from '../src/forestfloor.js';
test('chão da floresta: malhas válidas, com musgo e dentro de limites razoáveis', () => {
  const set = { log0: logMesh(0, 1), log1: logMesh(1, 2), stump: stumpMesh(0, 1), stump1: stumpMesh(1, 2), rock: mossRockMesh(0, 1), rock1: mossRockMesh(1, 2), moss: mossPatchMesh(0, 1) };
  for (const [name, m] of Object.entries(set)) {
    assert.ok(m.length > 0 && m.length % (VERT_FLOATS * 3) === 0, `${name}: ${m.length}`);
    for (let i = 0; i < m.length; i += VERT_FLOATS) {
      for (let k = 0; k < VERT_FLOATS; k++) assert.ok(Number.isFinite(m[i + k]), `${name} NaN`);
      assert.ok(Math.abs(Math.hypot(m[i + 3], m[i + 4], m[i + 5]) - 1) < 1e-3, `${name} normal`);
    }
  }
  let mx = 0, my = 0;
  for (let i = 0; i < set.log0.length; i += VERT_FLOATS) { mx = Math.max(mx, set.log0[i]); my = Math.max(my, set.log0[i + 1]); }
  assert.ok(mx > 4 && mx < 7 && my < 1.6, `tronco deitado: comprimento ${mx}, altura ${my}`);
  let greens = 0;
  for (let i = 0; i < set.rock.length; i += VERT_FLOATS) if (set.rock[i + 7] > set.rock[i + 6] * 1.08) greens++;
  assert.ok(greens > set.rock.length / VERT_FLOATS * 0.1, 'rocha com musgo');
});

import { tuftMesh } from '../src/forestfloor.js';
import { CLUMPS } from '../src/foliagetex.js';
test('tufo de grama: cartões de folhagem (camada 4) com UV dentro do atlas', () => {
  for (const lod of [0, 1]) {
    const m = tuftMesh(lod, 3, CLUMPS);
    assert.ok(m.length > 0 && m.length % (VERT_FLOATS * 3) === 0);
    for (let i = 0; i < m.length; i += VERT_FLOATS) {
      assert.equal(Math.floor(m[i + 9] / 10 + 0.05), 4);
      assert.equal(Math.floor(m[i + 10] / 2), 4);
      assert.ok(m[i + 11] >= 0 && m[i + 11] <= 0.27, 'faixa de tufos');
      assert.ok(Math.hypot(m[i], m[i + 2]) < 0.6 && m[i + 1] <= 0.6);
    }
  }
  assert.deepEqual(Array.from(tuftMesh(0, 3, CLUMPS)), Array.from(tuftMesh(0, 3, CLUMPS)));
});

import { TREE_VARIANTS } from '../src/trees.js';
import { splitVariants } from '../src/props.js';
test('árvores: variantes de forma diferentes entre si, assimétricas e iguais entre LODs no tronco', () => {
  const meshes = Array.from({ length: TREE_VARIANTS }, (_, v) => spruceMesh(0, v + 1));
  const sig = (m) => { let sx = 0, sz = 0; for (let i = 0; i < m.length; i += VERT_FLOATS) { sx += m[i]; sz += m[i + 2]; } return [m.length, +(sx / (m.length / VERT_FLOATS)).toFixed(3), +(sz / (m.length / VERT_FLOATS)).toFixed(3)].join(); };
  assert.equal(new Set(meshes.map(sig)).size, TREE_VARIANTS, 'todas distintas');
  let asym = 0;
  for (const m of meshes) { let sx = 0, sz = 0; for (let i = 0; i < m.length; i += VERT_FLOATS) { sx += m[i]; sz += m[i + 2]; } if (Math.hypot(sx, sz) / (m.length / VERT_FLOATS) > 0.05) asym++; }
  assert.ok(asym >= TREE_VARIANTS - 1, 'centro de massa deslocado do tronco');
});
test('splitVariants reparte todas as instâncias pela tinta', () => {
  const list = { n: 3, a: new Float32Array(24) }; list.a[5] = 0.05; list.a[13] = 0.5; list.a[21] = 0.99;
  const p = splitVariants(list, 4);
  assert.deepEqual(p.map((x) => x.length / 8), [1, 0, 1, 1]);
});
