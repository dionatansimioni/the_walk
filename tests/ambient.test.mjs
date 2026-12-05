import test from 'node:test';
import assert from 'node:assert/strict';
import { Motes, Leaves } from '../src/ambient.js';
import { heightAt } from '../src/terrain.js';
import { loadTerrain } from '../tools/assets-node.mjs';
import { INST_FLOATS } from '../src/props.js';
import { leafMesh, moteMesh } from '../src/mesh.js';

const { data } = await loadTerrain();
const CX = 3000, CZ = 1000, CY = heightAt(data, CX, CZ) + 1.7;

test('poeira: fica numa bolha em volta da câmera, finita e pequena', () => {
  const m = new Motes(120); let t = 0;
  for (let i = 0; i < 400; i++) { t += 1 / 30; m.update(t, 1 / 30, CX, CY, CZ, 0.3); }
  for (let i = 0; i < m.n; i++) {
    const o = i * INST_FLOATS; for (let k = 0; k < 8; k++) assert.ok(Number.isFinite(m.out[o + k]));
    assert.ok(Math.hypot(m.out[o] - CX, m.out[o + 2] - CZ) <= 16.5 && m.out[o + 3] < 0.03 && m.out[o + 3] > 0.003);
  }
});
test('poeira acompanha a câmera quando ela anda longe', () => {
  const m = new Motes(60); let t = 0; for (let i = 0; i < 100; i++) { t += 0.05; m.update(t, 0.05, CX, CY, CZ, 0); }
  for (let i = 0; i < 300; i++) { t += 0.05; m.update(t, 0.05, CX + 200, CY, CZ, 0); }
  for (let i = 0; i < m.n; i++) assert.ok(Math.hypot(m.out[i * INST_FLOATS] - (CX + 200), m.out[i * INST_FLOATS + 2] - CZ) <= 16.5);
});
test('folhas: sempre acima do chão, finitas e determinísticas', () => {
  const run = () => { const l = new Leaves(data, 40); let t = 0; for (let i = 0; i < 600; i++) { t += 1 / 30; l.update(t, 1 / 30, CX, CZ, 0.1 + 0.8 * Math.abs(Math.sin(t * 0.2))); } return l; };
  const a = run(), b = run();
  assert.deepEqual(a.out, b.out);
  for (let i = 0; i < a.n; i++) { const o = i * INST_FLOATS; assert.ok(Number.isFinite(a.out[o]) && a.out[o + 1] >= heightAt(data, a.out[o], a.out[o + 2]) + 0.03, `folha ${i}`); }
});
test('folhas viajam a favor do vento nas rajadas e quase não se movem na calmaria', () => {
  const dist = (breeze) => { const l = new Leaves(data, 40); let t = 0; for (let i = 0; i < 90; i++) { t += 1 / 30; l.update(t, 1 / 30, CX, CZ, breeze); } const p0 = Float32Array.from(l.p); for (let i = 0; i < 90; i++) { t += 1 / 30; l.update(t, 1 / 30, CX, CZ, breeze); } let s = 0; for (let i = 0; i < l.n; i++) s += Math.hypot(l.p[i * 3] - p0[i * 3], l.p[i * 3 + 2] - p0[i * 3 + 2]); return s / l.n; };
  assert.ok(dist(0.9) > 6 * dist(0.0) + 1, `rajada ${dist(0.9)} calmaria ${dist(0.0)}`);
});
test('malhas das partículas: normais unitárias e tamanhos coerentes', () => {
  for (const mesh of [moteMesh(), leafMesh()]) {
    assert.ok(mesh.length % 36 === 0 && mesh.length > 0);
    for (let i = 0; i < mesh.length; i += 12) { assert.ok(Math.abs(Math.hypot(mesh[i + 3], mesh[i + 4], mesh[i + 5]) - 1) < 1e-4); for (let k = 0; k < 12; k++) assert.ok(Number.isFinite(mesh[i + k])); }
  }
});
