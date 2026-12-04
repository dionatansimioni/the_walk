import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseModel, toGameMesh } from '../src/imported.js';
import { VERT_FLOATS } from '../src/mesh.js';

test('modelos importados (samambaia CC0): LODs decrescentes, valores finitos, uv válido, classe de folhagem', () => {
  for (let i = 0; i < 4; i++) {
    const lods = parseModel(readFileSync(new URL(`../assets/models/fern${i}.bin`, import.meta.url)));
    assert.equal(lods.length, 3);
    assert.ok(lods[0].length > lods[1].length && lods[1].length > lods[2].length);
    const m = toGameMesh(lods[0], { cls: 4, layer: 3, scale: 2, swayFromY: 0.9 });
    assert.equal(m.length % (VERT_FLOATS * 3), 0);
    for (let k = 0; k < m.length; k += VERT_FLOATS) {
      for (let j = 0; j < VERT_FLOATS; j++) assert.ok(Number.isFinite(m[k + j]));
      const cls = Math.floor(m[k + 9] / 10 + 0.05), sw = m[k + 9] - 10 * cls;
      assert.equal(cls, 4); assert.ok(sw >= 0 && sw <= 1.0001);
      assert.ok(m[k + 10] >= 6 && m[k + 10] <= 8.0001 && m[k + 11] >= -1e-6 && m[k + 11] <= 1.0001, 'uv na camada 3');
    }
  }
});
