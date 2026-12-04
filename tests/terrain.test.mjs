import test from 'node:test';
import assert from 'node:assert/strict';
import { STRIDE, forestAt, generateTerrain, heightAt, trailAt, normalYAt, N, WORLD, HALF, WATER_LEVEL, START, TRAIL_END } from '../src/terrain.js';

const { data, trail } = await generateTerrain();

test('mapa tem o tamanho certo e valores finitos', () => {
  assert.equal(data.length, N * N * STRIDE);
  let bad = 0;
  for (let i = 0; i < data.length; i += 997) if (!Number.isFinite(data[i])) bad++;
  assert.equal(bad, 0);
});

test('geração é determinística', async () => {
  const again = await generateTerrain();
  for (let i = 0; i < data.length; i += 4099) assert.equal(data[i], again.data[i]);
});

test('altitudes realistas (cumes ≤ ~4500 m, vale ≥ lago)', () => {
  let mn = 1e9, mx = -1e9;
  for (let i = 0; i < N * N; i++) { const h = data[i * STRIDE]; if (h < mn) mn = h; if (h > mx) mx = h; }
  assert.ok(mx < 4600 && mx > 3500, `max ${mx}`);
  assert.ok(mn > 1500, `min ${mn}`);
});

test('borda do mundo é uma muralha alta (nunca visível a partir do início)', () => {
  for (const t of [-1, -0.5, 0, 0.5, 1]) {
    for (const [x, z] of [[t * HALF * 0.97, HALF * 0.97], [t * HALF * 0.97, -HALF * 0.97], [HALF * 0.97, t * HALF * 0.97], [-HALF * 0.97, t * HALF * 0.97]]) {
      assert.ok(heightAt(data, x, z) > 2600, `borda baixa em ${x},${z}: ${heightAt(data, x, z)}`);
    }
  }
});

test('início da trilha: seco, acima do lago e com máscara de trilha', () => {
  assert.ok(heightAt(data, START.x, START.z) > WATER_LEVEL + 3);
  assert.ok(trailAt(data, START.x, START.z) > 0.8);
});

test('trilha sobe de forma contínua e com inclinação caminhável (<30%)', () => {
  assert.ok(trail.h[trail.len - 1] - trail.h[0] > 600, 'ganho de altitude ' + (trail.h[trail.len - 1] - trail.h[0]));
  let worst = 0;
  for (let i = 10; i < trail.len; i += 10) {
    let dist = 0; for (let k = i - 9; k <= i; k++) dist += Math.hypot(trail.x[k] - trail.x[k - 1], trail.z[k] - trail.z[k - 1]);
    worst = Math.max(worst, Math.abs(trail.h[i] - trail.h[i - 10]) / Math.max(dist, 1));
  }
  for (let i = 0; i < trail.len; i++) assert.ok(trail.h[i] > 1698 + 5, `trilha na água em ${i}`);
  assert.ok(worst < 0.30, `inclinação máx ${worst}`);
});

test('terreno sobre a trilha segue o perfil (sem degraus)', () => {
  for (let k = 0; k < trail.len; k += 25) {
    const h = heightAt(data, trail.x[k], trail.z[k]);
    assert.ok(Math.abs(h - trail.h[k]) < 2.5, `k=${k} h=${h} trilha=${trail.h[k]}`);
  }
});

test('trilha liga o início ao mirante, dentro do mundo, com comprimento realista', () => {
  assert.ok(Math.hypot(trail.x[0] - START.x, trail.z[0] - START.z) < 1);
  assert.ok(Math.hypot(trail.x[trail.len - 1] - TRAIL_END.x, trail.z[trail.len - 1] - TRAIL_END.z) < 1);
  for (let i = 0; i < trail.len; i++) assert.ok(Math.abs(trail.x[i]) < HALF * 0.9 && Math.abs(trail.z[i]) < HALF * 0.9);
  assert.ok(trail.len > 2500 && trail.len < 9000, `comprimento ${trail.len} m`);
});

test('trilha não é uma trincheira: terreno 12 m ao lado fica a ≤ 40 m da altura da trilha', () => {
  let worst = 0;
  for (let k = 0; k < trail.len - 1; k += 20) {
    const tx = trail.x[k + 1] - trail.x[k], tz = trail.z[k + 1] - trail.z[k], l = Math.hypot(tx, tz) || 1;
    for (const s of [-12, 12]) worst = Math.max(worst, Math.abs(heightAt(data, trail.x[k] - tz / l * s, trail.z[k] + tx / l * s) - trail.h[k]));
  }
  assert.ok(worst < 40, `desnível lateral máx ${worst.toFixed(1)} m`);
});

test('normalYAt em (0..1], e heightAt é contínuo', () => {
  for (let i = 0; i < 200; i++) {
    const x = (i * 37.3) % 2000 - 1000, z = (i * 71.9) % 2000 - 1000;
    const n = normalYAt(data, x, z);
    assert.ok(n > 0 && n <= 1);
    assert.ok(Math.abs(heightAt(data, x, z) - heightAt(data, x + 0.01, z)) < 0.2);
  }
});

test('floresta: existe no vale, some acima do limite das árvores e perto da trilha', () => {
  let low = 0, high = 0, n = 0;
  for (let i = 0; i < 4000; i++) {
    const x = ((i * 53.7) % 4000) - 2000, z = ((i * 31.1) % 4000) - 2000;
    const h = heightAt(data, x, z), f = forestAt(data, x, z);
    assert.ok(f >= 0 && f <= 1);
    if (h < 2000) { low += f; n++; } else if (h > 2650) high += f;
  }
  assert.ok(low / n > 0.05, 'sem floresta nos vales');
  assert.equal(high, 0);
  for (let k = 0; k < trail.len; k += 40) assert.ok(forestAt(data, trail.x[k], trail.z[k]) < 0.15, 'árvore na trilha');
});
