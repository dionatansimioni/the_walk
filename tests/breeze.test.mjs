import test from 'node:test';
import assert from 'node:assert/strict';
import { breezeAt, breezeStrength, WIND_DIR } from '../src/breeze.js';

test('brisa: sempre em 0..1, determinística, varia no tempo e tem calmaria e rajada', () => {
  let min = 1, max = 0, sum = 0, n = 0;
  for (let t = 0; t < 600; t += 0.25) { const b = breezeAt(t); assert.ok(b >= 0 && b <= 1); assert.equal(b, breezeAt(t)); min = Math.min(min, b); max = Math.max(max, b); sum += b; n++; }
  assert.ok(min < 0.05 && max > 0.7, `min ${min} max ${max}`);
  assert.ok(sum / n > 0.15 && sum / n < 0.6, `média ${sum / n}`);
});
test('brisa: variação suave (sem saltos de um quadro ao outro)', () => {
  for (let t = 0; t < 300; t += 1 / 60) assert.ok(Math.abs(breezeAt(t + 1 / 60) - breezeAt(t)) < 0.02);
});
test('brisa efetiva cresce com o vento do clima; direção unitária', () => {
  let a = 0, b = 0; for (let t = 0; t < 300; t += 0.5) { a += breezeStrength(t, 0.1); b += breezeStrength(t, 0.7); }
  assert.ok(b > a * 1.5);
  assert.ok(Math.abs(Math.hypot(...WIND_DIR) - 1) < 1e-9);
});
