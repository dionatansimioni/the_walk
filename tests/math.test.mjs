import test from 'node:test';
import assert from 'node:assert/strict';
import { noised, N3, erodedFbm, hash2, rng, smoothstep, clamp } from '../src/math.js';

test('rng é determinístico', () => {
  const a = rng(42), b = rng(42);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
});

test('hash2 fica em [0,1) e varia', () => {
  const seen = new Set();
  for (let i = 0; i < 100; i++) { const h = hash2(i, i * 7, 3); assert.ok(h >= 0 && h < 1); seen.add(h); }
  assert.ok(seen.size > 90);
});

test('noised: derivadas analíticas batem com diferenças finitas', () => {
  const e = 1e-5;
  for (const [x, y] of [[0.3, 0.7], [5.12, -3.4], [100.9, 42.2]]) {
    noised(x, y, 1);
    const v = N3[0], dx = N3[1], dy = N3[2];
    const fx = (noised(x + e, y, 1) - noised(x - e, y, 1)) / (2 * e);
    const fy = (noised(x, y + e, 1) - noised(x, y - e, 1)) / (2 * e);
    assert.ok(Math.abs(dx - fx) < 1e-3, `dx ${dx} vs ${fx}`);
    assert.ok(Math.abs(dy - fy) < 1e-3, `dy ${dy} vs ${fy}`);
    assert.ok(Math.abs(v) < 1.6);
  }
});

test('noised é contínuo entre células', () => {
  const a = noised(2 - 1e-7, 3.3, 0), b = noised(2 + 1e-7, 3.3, 0);
  assert.ok(Math.abs(a - b) < 1e-5);
});

test('erodedFbm é limitado', () => {
  for (let i = 0; i < 500; i++) {
    const v = erodedFbm(i * 0.37, i * 0.11, 6, 7, i % 2 === 0);
    assert.ok(Number.isFinite(v) && Math.abs(v) <= 1.6, String(v));
  }
});

test('smoothstep/clamp', () => {
  assert.equal(smoothstep(0, 1, -1), 0);
  assert.equal(smoothstep(0, 1, 2), 1);
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
  assert.equal(clamp(5, 0, 1), 1);
});
