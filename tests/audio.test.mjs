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

import { STEP_OFFSETS, STEP_STYLE } from '../src/audio.js';
import { SURFACE } from '../src/surface.js';
test('passos gravados: offsets crescentes dentro do arquivo (6,38 s) e estilo por piso', () => {
  for (let i = 1; i < STEP_OFFSETS.length; i++) assert.ok(STEP_OFFSETS[i] > STEP_OFFSETS[i - 1] + 0.25);
  assert.ok(STEP_OFFSETS.at(-1) + 0.3 <= 6.39 + 1e-6);
  for (const k of [SURFACE.GRAVEL, SURFACE.ROCK, SURFACE.SNOW, SURFACE.FOREST, 'default']) { const s = STEP_STYLE[k]; assert.ok(s.rate > 0.4 && s.gain > 0 && s.lp > s.hp); }
});
