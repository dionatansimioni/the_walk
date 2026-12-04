import test from 'node:test';
import assert from 'node:assert/strict';
import { createSky, computeSky, sunPosition } from '../src/atmosphere.js';

test('meio-dia solar: sol alto ao sul (≈55°)', () => {
  const s = sunPosition(12, createSky());
  assert.ok(s.elevation > 50 && s.elevation < 60, String(s.elevation));
  assert.ok(Math.abs(s.azimuth - 180) < 1);
  assert.ok(s.sunDir[2] > 0.5, 'sul = +Z');
});

test('manhã: sol a leste; tarde: a oeste', () => {
  const am = sunPosition(7, createSky()), pm = sunPosition(18, createSky());
  assert.ok(am.sunDir[0] > 0.3 && pm.sunDir[0] < -0.3);
});

test('vetor do sol é unitário', () => {
  for (let h = 0; h < 24; h += 0.5) {
    const s = sunPosition(h, createSky());
    assert.ok(Math.abs(Math.hypot(...s.sunDir) - 1) < 1e-5);
  }
});

test('paleta finita e não negativa em todas as horas e coberturas', () => {
  const s = createSky();
  for (let h = 0; h < 24; h += 0.25) for (const c of [0, 0.5, 1]) {
    computeSky(h, c, s);
    for (const arr of [s.sunCol, s.zenith, s.horizon, s.ambient, s.ground])
      for (const v of arr) assert.ok(Number.isFinite(v) && v >= 0, `h=${h} c=${c} v=${v}`);
  }
});

test('noite sem sol e com exposição maior; dia sem noite', () => {
  const s = createSky();
  computeSky(0, 0, s); assert.ok(s.night > 0.9 && s.sunCol[0] < 0.01);
  computeSky(12, 0, s); assert.equal(s.night, 0);
});

test('alpenglow só perto do nascer/pôr do sol e com céu aberto', () => {
  const s = createSky();
  computeSky(12, 0, s); assert.equal(s.alpenglow, 0);
  let best = 0; for (let h = 17; h < 21; h += 0.05) { computeSky(h, 0, s); best = Math.max(best, s.alpenglow); }
  assert.ok(best > 0.9);
  for (let h = 17; h < 21; h += 0.05) { computeSky(h, 1, s); assert.equal(s.alpenglow, 0); }
});

test('nuvens reduzem o sol', () => {
  const a = createSky(), b = createSky();
  computeSky(12, 0, a); computeSky(12, 1, b);
  assert.ok(b.sunCol[0] < a.sunCol[0] * 0.4);
});
