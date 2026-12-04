import test from 'node:test';
import assert from 'node:assert/strict';
import { heightAt, HALF, LAKE } from '../src/terrain.js';
import { loadTerrain } from '../tools/assets-node.mjs';
import { placeLandmarks } from '../src/props.js';
import { Herd, Birds, Butterflies } from '../src/life.js';
import { surfaceAt, meadowAt, SURFACE } from '../src/surface.js';

const { data, trail } = await loadTerrain();
const lm = placeLandmarks(data, trail);

test('vacas: ficam no pasto (sem água, sem paredes) após 10 min simulados', () => {
  const herd = new Herd(data, lm.chaletSpots.length ? lm.chaletSpots : [{ x: trail.x[10], z: trail.z[10] }], 4);
  for (let i = 0; i < 60 * 600; i++) herd.update(1 / 60);
  for (let i = 0; i < herd.n; i++) {
    assert.ok(Number.isFinite(herd.x[i]) && Number.isFinite(herd.out[i * 8 + 1]));
    assert.ok(herd.out[i * 8 + 1] > 1698, 'vaca na água');
    assert.ok(Math.abs(herd.x[i]) < HALF);
  }
});

test('aves: voam acima do terreno e dentro do mundo, sem NaN', () => {
  const b = new Birds(data, 6);
  for (let i = 0; i < 6000; i++) b.update(1 / 60, i / 60);
  for (let i = 0; i < b.n; i++) {
    const o = i * 8;
    assert.ok(b.out[o + 1] > heightAt(data, b.out[o], b.out[o + 2]) + 40, 'ave rente ao chão');
    for (let k = 0; k < 8; k++) assert.ok(Number.isFinite(b.out[o + k]));
  }
});

test('borboletas: seguem a câmera e voam baixo sobre o chão', () => {
  const bf = new Butterflies(data, 20);
  const cx = trail.x[5], cz = trail.z[5];
  for (let i = 0; i < 600; i++) bf.update(i / 60, cx, cz, 1);
  for (let i = 0; i < bf.n; i++) {
    const o = i * 8, x = bf.out[o], z = bf.out[o + 2];
    assert.ok(Math.hypot(x - cx, z - cz) < 35);
    const dy = bf.out[o + 1] - heightAt(data, x, z);
    assert.ok(dy > 0.3 && dy < 1.5, `altura ${dy}`);
  }
  bf.update(11, cx, cz, 0);   // longe de prado: somem
  assert.ok(bf.out[1] < -500);
});

test('piso: trilha=cascalho, lago=água, cume nevado=neve, mundo tem prado e rocha', () => {
  assert.equal(surfaceAt(data, trail.x[50], trail.z[50]), SURFACE.GRAVEL);
  assert.equal(surfaceAt(data, LAKE.x, LAKE.z), SURFACE.WATER);
  const seen = new Set();
  for (let i = 0; i < 3000; i++) seen.add(surfaceAt(data, (i * 47.3) % 8000 - 4000, (i * 91.7) % 8000 - 4000));
  assert.ok(seen.has(SURFACE.GRASS) && seen.has(SURFACE.ROCK));
  assert.ok(meadowAt(data, trail.x[5] + 8, trail.z[5]) >= 0 && meadowAt(data, 0, 0) <= 1);
});
