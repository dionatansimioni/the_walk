import test from 'node:test';
import assert from 'node:assert/strict';
import { heightAt, trailAt, trailDistAt, normalYAt, waterDepthAt, HALF } from '../src/terrain.js';
import { loadTerrain } from '../tools/assets-node.mjs';
import { placeLandmarks, placeForest, placeRocks, INST_FLOATS } from '../src/props.js';

const { data, trail } = await loadTerrain();
const lm = placeLandmarks(data, trail);
const forest = placeForest(data, lm.exclusions);
const trees = { n: forest.spruce.n + forest.larch.n + forest.arolla.n, data() { const o = new Float32Array(this.n * INST_FLOATS); let k = 0; for (const l of [forest.spruce, forest.larch, forest.arolla]) { const a = l.data(); o.set(a.subarray(0, l.n * INST_FLOATS), k); k += l.n * INST_FLOATS; } return o; } };
const rocks = placeRocks(data, lm.exclusions);

const each = (list, fn) => { const a = list.data(); for (let i = 0; i < list.n; i++) fn(a.subarray(i * INST_FLOATS, (i + 1) * INST_FLOATS)); };

test('há árvores em número razoável e todas dentro do mundo, acima d\'água', () => {
  assert.ok(trees.n > 8000 && trees.n < 180000, `árvores: ${trees.n}`);
  each(trees, (t) => {
    assert.ok(Math.abs(t[0]) < HALF && Math.abs(t[2]) < HALF);
    assert.equal(waterDepthAt(data, t[0], t[2]), 0, 'árvore na água');
    assert.ok(t[3] > 0.2 && t[3] < 2);
  });
});

test('árvores não nascem na trilha nem em zonas de exclusão', () => {
  each(trees, (t) => {
    assert.ok(trailDistAt(data, t[0], t[2]) >= 6.9, 'árvore perto demais da trilha');
    for (const e of lm.exclusions) assert.ok(Math.hypot(t[0] - e[0], t[2] - e[1]) >= e[2] - 1e-6, 'árvore em exclusão');
  });
});

test('árvores ficam em terreno de inclinação suave', () => {
  let steep = 0; each(trees, (t) => { if (normalYAt(data, t[0], t[2]) < 0.7) steep++; });
  assert.ok(steep / trees.n < 0.02, `${steep} árvores em parede`);
});

test('rochas: quantidade, fora da trilha', () => {
  assert.ok(rocks.n > 1000, `rochas: ${rocks.n}`);
  each(rocks, (t) => { assert.ok(trailAt(data, t[0], t[2]) <= 0.02); assert.ok(t[3] > 0.3); });
});

test('marcos: chalés em terreno plano, placas, cruz de cume', () => {
  assert.ok(lm.chalets.n >= 1, 'sem chalés');
  each(lm.chalets, (c) => assert.ok(normalYAt(data, c[0], c[2]) > 0.95));
  assert.equal(lm.signs.n, 3);
  assert.equal(lm.crosses.n, 1);
  assert.ok(lm.benches.n >= 1);
});

test('colocação é determinística', async () => {
  const again = placeForest(data, lm.exclusions).spruce;
  assert.equal(again.n, forest.spruce.n);
  assert.equal(again.a[100], forest.spruce.a[100]);
});
