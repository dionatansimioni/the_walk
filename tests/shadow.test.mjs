import test from 'node:test';
import assert from 'node:assert/strict';
import { cascade, CASCADES } from '../src/shadow.js';

const apply = (m, p) => { const o = [0, 0, 0, 0]; for (let r = 0; r < 4; r++) o[r] = m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]; return o; };
const sun = [0.5, 0.6, 0.3];
const l = Math.hypot(...sun), S = sun.map((v) => v / l);

test('o centro da cascata cai no meio do mapa e a profundidade fica em (0,1)', () => {
  const c = cascade([100, 2000, -50], S, CASCADES[0]);
  const o = apply(c.m, c.center);
  assert.ok(Math.abs(o[0]) < 1e-5 && Math.abs(o[1]) < 1e-5 && o[2] > 0 && o[2] < 1 && o[3] === 1);
});

test('pontos mais perto do sol têm profundidade menor', () => {
  const c = cascade([0, 2000, 0], S, CASCADES[0]);
  const a = apply(c.m, c.center), b = apply(c.m, c.center.map((v, i) => v + S[i] * 30));
  assert.ok(b[2] < a[2]);
});

test('ancoragem em texels: mover a câmera menos que 1 texel não muda a matriz', () => {
  const k = CASCADES[0], texel = (2 * k.half) / k.size;
  const a = cascade([10, 2000, 10], S, k), b = cascade([10 + texel * 0.01, 2000, 10], S, k);
  for (const i of [0, 1, 4, 5, 8, 9, 12, 13]) assert.equal(a.m[i], b.m[i]);   // x e y ancorados; z (profundidade) pode variar
});

test('planos de culling: aceitam pontos na caixa e rejeitam fora dela', () => {
  const k = CASCADES[1], c = cascade([0, 2000, 0], S, k);
  const inside = (p) => { for (let i = 0; i < 5; i++) if (c.planes[i * 4] * p[0] + c.planes[i * 4 + 1] * p[1] + c.planes[i * 4 + 2] * p[2] + c.planes[i * 4 + 3] < 0) return false; return true; };
  assert.ok(inside(c.center));
  assert.ok(inside(c.center.map((v, i) => v + S[i] * 100)));                        // entre o centro e o sol
  assert.ok(!inside(c.center.map((v, i) => v + S[i] * (k.toward + 50))));           // além do lado do sol
  assert.ok(!inside([c.center[0] + 2000, c.center[1], c.center[2]]));
});
