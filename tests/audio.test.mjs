import test from 'node:test';
import assert from 'node:assert/strict';
import { pinkNoise } from '../src/audio.js';

test('ruído rosa: finito, limitado e sem DC', () => {
  const n = pinkNoise(44100);
  let mean = 0, peak = 0;
  for (const v of n) { assert.ok(Number.isFinite(v)); mean += v; peak = Math.max(peak, Math.abs(v)); }
  assert.ok(Math.abs(mean / n.length) < 0.02, 'DC offset');
  assert.ok(peak < 1.5 && peak > 0.05);
});

test('ruído rosa é determinístico por semente', () => {
  assert.deepEqual(Array.from(pinkNoise(100, 3)), Array.from(pinkNoise(100, 3)));
  assert.notDeepEqual(Array.from(pinkNoise(100, 3)), Array.from(pinkNoise(100, 4)));
});
