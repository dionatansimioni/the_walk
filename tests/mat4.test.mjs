import test from 'node:test';
import assert from 'node:assert/strict';
import { perspectiveRevInf, viewFromEuler, mul, invert, frustumPlanes, sphereVisible } from '../src/mat4.js';

const M = () => new Float32Array(16);
const apply = (m, x, y, z, w = 1) => [
  m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w,
  m[2] * x + m[6] * y + m[10] * z + m[14] * w, m[3] * x + m[7] * y + m[11] * z + m[15] * w];

test('view: olho na origem, yaw 0 olha para -Z', () => {
  const v = viewFromEuler(M(), 0, 0, 0, 0, 0, 0);
  const p = apply(v, 0, 0, -5);
  assert.ok(Math.abs(p[0]) < 1e-6 && Math.abs(p[1]) < 1e-6 && Math.abs(p[2] + 5) < 1e-6);
});

test('view: yaw positivo gira para a esquerda (olha para -X)', () => {
  const v = viewFromEuler(M(), 0, 0, 0, Math.PI / 2, 0, 0);
  const p = apply(v, -5, 0, 0);
  assert.ok(Math.abs(p[2] + 5) < 1e-5, JSON.stringify(p));
});

test('view: pitch positivo olha para cima', () => {
  const v = viewFromEuler(M(), 0, 0, 0, 0, Math.PI / 4, 0);
  const p = apply(v, 0, 5, -5);
  assert.ok(Math.abs(p[0]) < 1e-5 && Math.abs(p[1]) < 1e-5 && p[2] < -6);
});

test('view: posição do olho entra como translação', () => {
  const v = viewFromEuler(M(), 10, 20, 30, 0, 0, 0);
  const p = apply(v, 10, 20, 25);
  assert.ok(Math.abs(p[2] + 5) < 1e-5 && Math.abs(p[0]) < 1e-5);
});

test('inversa: M * M^-1 = I', () => {
  const v = viewFromEuler(M(), 3, 4, 5, 0.7, -0.3, 0.1), p = perspectiveRevInf(M(), 1.2, 16 / 9, 0.3);
  const vp = mul(M(), p, v), inv = invert(M(), vp), id = mul(M(), vp, inv);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(id[i] - (i % 5 === 0 ? 1 : 0)) < 1e-3, `i=${i} ${id[i]}`);
});

test('Z reverso: ponto no near -> z/w = 1; muito longe -> ~0', () => {
  const p = perspectiveRevInf(M(), 1.0, 1, 0.5);
  const a = apply(p, 0, 0, -0.5), b = apply(p, 0, 0, -50000);
  assert.ok(Math.abs(a[2] / a[3] - 1) < 1e-6);
  assert.ok(b[2] / b[3] < 1e-4 && b[2] / b[3] > 0);
});

test('frustum: esfera à frente visível, atrás e muito lateral não', () => {
  const v = viewFromEuler(M(), 0, 0, 0, 0, 0, 0), p = perspectiveRevInf(M(), 1.0, 1.5, 0.3);
  const pl = frustumPlanes(new Float32Array(24), mul(M(), p, v));
  assert.ok(sphereVisible(pl, 0, 0, -100, 1));
  assert.ok(!sphereVisible(pl, 0, 0, 100, 1));
  assert.ok(!sphereVisible(pl, 500, 0, -10, 1));
  assert.ok(sphereVisible(pl, 500, 0, -10, 600));
  assert.ok(sphereVisible(pl, 0, 0, -1e6, 1), 'longe infinito');
});
