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
  computeSky(0, 0, s); assert.ok(s.night > 0.9 && s.sunCol[0] < 0.2, 'luz noturna fraca (luar)');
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

test('céu estrelado gira com o Sol: o Sol fica fixo no referencial celeste ao longo do dia', async () => {
  const { createSky, sunPosition, celestial, toCelestial } = await import('../src/atmosphere.js');
  const o = createSky(), ref = createSky(); sunPosition(12, ref);
  for (const h of [6, 9, 15, 18.5, 21]) {
    sunPosition(h, o); celestial(h, o);
    const c = toCelestial(o.sunDir, o.skyCos, o.skySin);
    assert.ok(Math.hypot(c[0] - ref.sunDir[0], c[1] - ref.sunDir[1], c[2] - ref.sunDir[2]) < 1e-3, `h=${h}`);
  }
});
test('Lua: vetor unitário, alta à noite no fim do verão (crescente gibosa) e nasce antes do Sol se pôr', async () => {
  const { createSky, celestial } = await import('../src/atmosphere.js');
  const o = createSky();
  for (const h of [0, 6, 12, 18, 21]) { celestial(h, o); assert.ok(Math.abs(Math.hypot(...o.moonDir) - 1) < 1e-5); }
  celestial(19.5, o); assert.ok(o.moonElevation > 30, `Lua às 19:30 = ${o.moonElevation}`);
  celestial(21.5, o); assert.ok(o.moonElevation > 15, `Lua às 21:30 = ${o.moonElevation}`);
});

test('luar: à noite a luz direcional vem da Lua (fria) e o Sol real continua guardado; de dia nada muda', () => {
  const s = createSky();
  computeSky(21, 0, s);
  assert.ok(s.moonLight > 0.9 && s.sunVis < 0.01);
  assert.ok(Math.abs(s.sunDir[1] - s.moonDir[1]) < 1e-5 && s.trueSunDir[1] < 0, 'luz = Lua; Sol abaixo do horizonte');
  assert.ok(s.sunCol[2] > s.sunCol[0] && s.sunCol[2] < 0.3, 'luar azulado e fraco');
  computeSky(13, 0, s);
  assert.equal(s.sunVis, 1); assert.equal(s.moonLight, 0);
  assert.ok(Math.abs(s.sunDir[1] - s.trueSunDir[1]) < 1e-6 && s.sunCol[0] > 3);
});
test('transição Sol → luar é contínua (sem saltos de direção ou cor)', () => {
  const a = createSky(), b = createSky();
  for (let h = 17; h < 22; h += 0.01) {
    computeSky(h, 0, a); computeSky(h + 0.01, 0, b);
    const dd = Math.hypot(a.sunDir[0] - b.sunDir[0], a.sunDir[1] - b.sunDir[1], a.sunDir[2] - b.sunDir[2]);
    assert.ok(dd < 0.06, `salto de direção ${dd} em h=${h}`);
    assert.ok(Math.abs(a.sunCol[0] - b.sunCol[0]) < 0.15, `salto de cor em h=${h}`);
  }
});
