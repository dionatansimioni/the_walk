import test from 'node:test';
import assert from 'node:assert/strict';
import { N, STRIDE, WORLD, CELL } from '../src/terrain.js';
import { bakeGradients, LowBake } from '../src/cpubake.js';
import { GrassGen, grassDensity, TUFT_FLOATS, GRASS_RADIUS } from '../src/grassgen.js';

// Mundo sintético: rampa em x (altura = 2000 + 0.5·x), sem trilha nem floresta.
function ramp() {
  const d = new Float32Array(N * N * STRIDE);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (j * N + i) * STRIDE; d[o] = 1800 + 0.1 * ((i / (N - 1) - 0.5) * WORLD); }
  return d;
}
const data = ramp();

test('gradiente de uma rampa é constante', () => {
  const g = bakeGradients(data);
  const o = (N >> 1) * N * 2 + (N >> 1) * 2;
  assert.ok(Math.abs(g[o] - 0.1) < 1e-4, `dh/dx ${g[o]}`);
  assert.ok(Math.abs(g[o + 1]) < 1e-5);
});

test('sombra: sol abaixo do horizonte = 0; sol alto sobre rampa suave = 1', () => {
  const b = new LowBake(data, 64);
  b.start(0.3, -0.2, 0.1); b.step(64);
  assert.equal(b.rg[(32 * 64 + 32) * 2], 0);
  b.start(0, 1, 0); b.step(64);
  assert.equal(b.rg[(32 * 64 + 32) * 2], 255);
  assert.ok(b.done);
});

test('sombra: sol baixo atrás de uma encosta íngreme escurece o lado voltado para longe do sol', () => {
  const d = new Float32Array(N * N * STRIDE);   // altura cai com x: encosta de 27° descendo para +x
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) d[(j * N + i) * STRIDE] = 3000 - 0.5 * ((i / (N - 1) - 0.5) * WORLD);
  const b = new LowBake(d, 64);
  b.start(-0.98, 0.17, 0); b.step(64);          // sol a -x (10° de elevação), terreno ali é MAIS ALTO → o resto fica na sombra
  assert.ok(b.rg[(32 * 64 + 40) * 2] < 128, 'esperava sombra');
  b.start(0.98, 0.17, 0); b.step(64);           // sol a +x: terreno ali é mais baixo → iluminado
  assert.equal(b.rg[(32 * 64 + 40) * 2], 255);
});

test('visibilidade do céu fica em 0..255 e é alta em rampa aberta', () => {
  const b = new LowBake(data, 32); b.bakeVisibility();
  let mn = 255; for (let i = 1; i < b.rg.length; i += 2) mn = Math.min(mn, b.rg[i]);
  assert.ok(mn > 150, `min ${mn}`);
});

test('gerador de grama: estável, dentro do raio, dentro do limite e sem NaN', () => {
  const g = new GrassGen(data, 30000);
  let fresh = false, guard = 0;
  while (!fresh && guard++ < 100) fresh = g.update(0, 0, 40);
  assert.ok(fresh && g.frontCount > 1000, `tufos ${g.frontCount}`);
  for (let k = 0; k < g.frontCount; k++) {
    const o = k * TUFT_FLOATS;
    for (let c = 0; c < TUFT_FLOATS; c++) assert.ok(Number.isFinite(g.front[o + c]));
    assert.ok(Math.hypot(g.front[o], g.front[o + 2]) <= GRASS_RADIUS + 1e-6);
    assert.ok(g.front[o + 3] > 0.1 && g.front[o + 3] < 3);
  }
  // Determinismo: regenerar do mesmo ponto dá a mesma lista.
  const g2 = new GrassGen(data, 30000); fresh = false; guard = 0;
  while (!fresh && guard++ < 100) fresh = g2.update(0, 0, 40);
  assert.equal(g2.frontCount, g.frontCount);
});

test('densidade de grama: rocha íngreme, neve alta e margem não têm grama', () => {
  assert.ok(grassDensity(2600, 0.3, 0, 0) < 0.01);
  assert.ok(grassDensity(3200, 0.95, 0, 0) < 1e-6);
  assert.ok(grassDensity(1900, 0.97, 0, 0) > 0.9);
  assert.ok(grassDensity(1900, 0.97, 1, 0) < 0.05);
});
