import test from 'node:test';
import assert from 'node:assert/strict';
import { createWalker, updateWalker, placeWalker, WALK_SPEED, RUN_SPEED, EYE_HEIGHT } from '../src/walker.js';
import { WATER_LEVEL } from '../src/terrain.js';

const flat = { height: () => 2000, normalY: () => 1 };
const slope = (g) => ({ height: (x, z) => 2000 + g * -z, normalY: () => 1 / Math.hypot(1, g) }); // sobe ao ir para -Z
const DT = 1 / 60;
const run = (w, secs, fwd = 1, strafe = 0, sprint = false) => { for (let i = 0; i < secs * 60; i++) updateWalker(w, DT, fwd, strafe, sprint); };

test('anda para frente (-Z com yaw 0) à velocidade de caminhada', () => {
  const w = createWalker(flat, 0, 0);
  run(w, 10);
  assert.ok(w.z < -10 && w.z > -15, `z=${w.z}`);
  assert.ok(Math.abs(w.x) < 0.01);
  assert.ok(Math.abs(w.speed - WALK_SPEED) < 0.05);
});

test('Shift acelera, mas dentro do limite', () => {
  const w = createWalker(flat, 0, 0); run(w, 8, 1, 0, true);
  assert.ok(w.speed > WALK_SPEED * 1.5 && w.speed <= RUN_SPEED + 0.01);
});

test('inércia: não atinge a velocidade instantaneamente e para suavemente', () => {
  const w = createWalker(flat, 0, 0);
  updateWalker(w, DT, 1, 0, false);
  assert.ok(w.speed < WALK_SPEED * 0.2);
  run(w, 5);
  run(w, 2, 0);
  assert.ok(w.speed < 0.01);
});

test('subir é mais lento que andar no plano; descer é um pouco mais rápido', () => {
  const up = createWalker(slope(0.3), 0, 0); run(up, 6);
  const dn = createWalker(slope(-0.3), 0, 0); run(dn, 6);
  const fl = createWalker(flat, 0, 0); run(fl, 6);
  assert.ok(up.speed < fl.speed * 0.85, `${up.speed} vs ${fl.speed}`);
  assert.ok(dn.speed >= fl.speed);
});

test('esforço sobe com a inclinação e a respiração acompanha', () => {
  const up = createWalker(slope(0.35), 0, 0); run(up, 30);
  const fl = createWalker(flat, 0, 0); run(fl, 30);
  assert.ok(up.effort > fl.effort + 0.1, `${up.effort} vs ${fl.effort}`);
});

test('paredes íngremes bloqueiam o avanço', () => {
  const wall = { height: (x, z) => 2000 + (z < -5 ? 100 : 0), normalY: (x, z) => (z < -5 ? 0.3 : 1) };
  const w = createWalker(wall, 0, 0); run(w, 20);
  assert.ok(w.z > -5.5, `atravessou a parede z=${w.z}`);
});

test('água funda bloqueia; água rasa é permitida e retarda', () => {
  const deep = { height: (x, z) => (z < -5 ? WATER_LEVEL - 3 : 2000), normalY: () => 1, waterDepth: (x, z) => (z < -5 ? 3 : 0) };
  const w = createWalker(deep, 0, 0); run(w, 20);
  assert.ok(w.z > -5.5);
  const shallow = { height: () => WATER_LEVEL - 0.5, normalY: () => 1, waterDepth: () => 0.5 };
  const s = createWalker(shallow, 0, 0); run(s, 8);
  assert.ok(s.speed < WALK_SPEED * 0.85 && s.speed > 0.3);
});

test('passos: ~1 evento a cada 0,74 m, alternando pé esquerdo/direito', () => {
  const w = createWalker(flat, 0, 0);
  const evs = [];
  for (let i = 0; i < 20 * 60; i++) { updateWalker(w, DT, 1, 0, false); if (w.stepEvent) evs.push(w.stepEvent); }
  const dist = -w.z;
  assert.ok(Math.abs(evs.length - dist / 0.74) < 2, `${evs.length} passos em ${dist} m`);
  for (let i = 1; i < evs.length; i++) assert.notEqual(evs[i], evs[i - 1]);
});

test('olho acompanha o chão (+ altura dos olhos) com balanço pequeno', () => {
  const w = createWalker(flat, 0, 0);
  let mn = 1e9, mx = -1e9;
  for (let i = 0; i < 15 * 60; i++) {
    updateWalker(w, DT, 1, 0, false);
    if (i > 5 * 60) { mn = Math.min(mn, w.eyeY); mx = Math.max(mx, w.eyeY); }
  }
  assert.ok(mn > 2000 + EYE_HEIGHT - 0.08 && mx < 2000 + EYE_HEIGHT + 0.05, `${mn - 2000}..${mx - 2000}`);
  assert.ok(mx - mn > 0.02, 'sem balanço vertical');
});

test('parado: sem balanço de passada', () => {
  const w = createWalker(flat, 0, 0); run(w, 3, 0);
  assert.equal(w.stepCount, 0);
  assert.ok(Math.abs(w.roll) < 1e-6);
});

test('limite do mundo é respeitado', () => {
  const w = createWalker(flat, 4400, 0); w.yaw = -Math.PI / 2; run(w, 60);
  assert.ok(Math.abs(w.x) <= 4608 * 0.9 + 1e-6);
});

test('sem NaN após movimento aleatório longo', () => {
  const w = createWalker(slope(0.2), 0, 0);
  for (let i = 0; i < 5000; i++) { w.yaw += 0.01; updateWalker(w, DT, Math.sin(i * 0.01), Math.cos(i * 0.013), i % 300 < 100); }
  for (const k of ['x', 'z', 'eyeY', 'speed', 'effort', 'roll']) assert.ok(Number.isFinite(w[k]), k);
});

test('placeWalker: pousa no ponto se caminhável; senão no mais próximo; falha se não há nenhum', () => {
  const w = createWalker(flat, 0, 0);
  assert.equal(placeWalker(w, 120, -80), true);
  assert.deepEqual([w.x, w.z, w.speed], [120, -80, 0]);
  // Água funda em x < 50: o ponto é deslocado para a margem (x >= 50).
  const lake = { height: () => 2000, normalY: () => 1, waterDepth: (x) => (x < 50 ? 5 : 0) };
  const w2 = createWalker(lake, 100, 0);
  assert.equal(placeWalker(w2, 40, 0), true);
  assert.ok(w2.x >= 50 && w2.x < 62, `x=${w2.x}`);
  // Tudo íngreme: não há onde pousar e o caminhante não se move.
  const wall = { height: () => 2000, normalY: () => 0.2 };
  const w3 = createWalker(wall, 5, 5);
  assert.equal(placeWalker(w3, 40, 0), false);
  assert.deepEqual([w3.x, w3.z], [5, 5]);
});
