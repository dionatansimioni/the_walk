import test from 'node:test';
import assert from 'node:assert/strict';
import { joystickVector, lookDelta, isTouchDevice } from '../src/touch.js';

test('joystick: zona morta zera o comando', () => {
  const v = joystickVector(3, -3);
  assert.equal(v.fwd, 0); assert.equal(v.strafe, 0); assert.equal(v.mag, 0);
});
test('joystick: para cima = frente, para a direita = direita, módulo ≤ 1', () => {
  const f = joystickVector(0, -100), r = joystickVector(100, 0), b = joystickVector(0, 100);
  assert.ok(f.fwd > 0.99 && Math.abs(f.strafe) < 1e-9);
  assert.ok(r.strafe > 0.99 && Math.abs(r.fwd) < 1e-9);
  assert.ok(b.fwd < -0.99);
  const d = joystickVector(300, -300); assert.ok(Math.hypot(d.fwd, d.strafe) <= 1.0001);
});
test('joystick: monotônico e a haste visual fica dentro do raio', () => {
  let prev = -1;
  for (let l = 0; l <= 80; l += 4) { const v = joystickVector(0, -l); assert.ok(v.mag >= prev - 1e-12); prev = v.mag; assert.ok(Math.hypot(v.kx, v.ky) <= 56.0001); }
});
test('olhar: direita gira para a direita (yaw diminui), arrastar para baixo olha para baixo', () => {
  const d = lookDelta(100, 0); assert.ok(d.yaw < 0 && d.pitch === 0);
  assert.ok(lookDelta(0, 50).pitch < 0);
});
test('detecção de toque: ?touch força; mouse+hover não é toque', () => {
  assert.equal(isTouchDevice({ location: { search: '?touch=1' } }), true);
  assert.equal(isTouchDevice({ location: { search: '?touch=0' }, navigator: { maxTouchPoints: 5 } }), false);
  const mm = (m) => ({ matches: m.includes('fine') || m.includes('hover') });
  assert.equal(isTouchDevice({ location: { search: '' }, matchMedia: mm, navigator: { maxTouchPoints: 0 } }), false);
  assert.equal(isTouchDevice({ location: { search: '' }, matchMedia: () => ({ matches: false }), navigator: { maxTouchPoints: 3 } }), true);
});
