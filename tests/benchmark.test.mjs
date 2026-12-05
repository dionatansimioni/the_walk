import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShots, sampleTour, totalDuration, computeStats, tierOf, HOUR_START, HOUR_END } from '../src/benchmark.js';
import { heightAt, LAKE, WATER_LEVEL, TRAIL_END, HALF } from '../src/terrain.js';
import { loadTerrain } from '../tools/assets-node.mjs';
import { placeLandmarks } from '../src/props.js';

const { data, trail } = await loadTerrain();
const lm = placeLandmarks(data, trail);
const a = lm.signs.data();
const ctx = { trail, heightAt: (x, z) => heightAt(data, x, z), waterLevel: WATER_LEVEL, lake: LAKE, viewpoint: TRAIL_END,
  signs: Array.from({ length: lm.signs.n }, (_, i) => ({ x: a[i * 8], z: a[i * 8 + 2] })), landmark: { x: a[(lm.signs.n - 1) * 8], z: a[(lm.signs.n - 1) * 8 + 2] } };
const shots = buildShots(ctx), total = totalDuration(shots);

test('passeio: 6 planos, duração total entre 60 e 120 s', () => {
  assert.equal(shots.length, 6); assert.ok(total >= 60 && total <= 120, String(total));
});
test('passeio é determinístico e todas as poses são finitas, dentro do mundo e acima do chão/água', () => {
  for (let t = 0; t < total; t += 0.25) {
    const p = sampleTour(shots, t), q = sampleTour(shots, t);
    assert.deepEqual(p, q);
    for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'hour', 'fade']) assert.ok(Number.isFinite(p[k]), `${k} em t=${t}`);
    assert.ok(Math.abs(p.x) < HALF && Math.abs(p.z) < HALF, `fora do mundo t=${t}`);
    const inLake = Math.hypot(p.x - LAKE.x, p.z - LAKE.z) < LAKE.r + 4, g = inLake ? Math.max(heightAt(data, p.x, p.z), WATER_LEVEL) : heightAt(data, p.x, p.z);
    assert.ok(p.y >= g + 0.5 && p.y <= g + 400, `câmera no chão t=${t} y=${p.y}`);
    assert.ok(p.hour >= HOUR_START - 1e-9 && p.hour <= HOUR_END + 1e-9 && p.fade >= 0 && p.fade <= 1);
  }
});
test('passeio: o plano avança em ordem e o movimento é contínuo dentro de cada plano', () => {
  let prev = null;
  for (let t = 0; t < total; t += 1 / 30) {
    const p = sampleTour(shots, t);
    if (prev) { assert.ok(p.shot >= prev.shot); if (p.shot === prev.shot) assert.ok(Math.hypot(p.x - prev.x, p.z - prev.z) < 6, `salto em t=${t}`); }
    prev = p;
  }
  assert.equal(sampleTour(shots, total + 10).shot, shots.length - 1);
});
test('pontuação: 60 fps constantes ≈ 6000; engasgos reduzem; ordem das notas', () => {
  const smooth = computeStats(Array(600).fill(1000 / 60));
  assert.equal(smooth.score, 6000); assert.equal(smooth.tier, 'Excelente'); assert.ok(Math.abs(smooth.avgFps - 60) < 1e-9);
  const stutter = computeStats([...Array(580).fill(1000 / 60), ...Array(20).fill(100)]);
  assert.ok(stutter.score < smooth.score && stutter.minFps < 11 && stutter.low1Fps < 11);
  assert.ok(computeStats(Array(100).fill(1000 / 30)).score < smooth.score);
  assert.equal(tierOf(100), 'Básico'); assert.equal(tierOf(3500), 'Bom'); assert.equal(tierOf(99999), 'Excelente');
  assert.equal(computeStats([]).score, 0);
});
test('estatísticas por plano somam todos os quadros', () => {
  const ms = Array(300).fill(10).concat(Array(100).fill(20)), shot = Array(300).fill(0).concat(Array(100).fill(1));
  const s = computeStats(ms, shot);
  assert.equal(s.perShot.length, 2); assert.equal(s.perShot[0].frames + s.perShot[1].frames, 400);
  assert.ok(Math.abs(s.perShot[0].fps - 100) < 1e-9 && Math.abs(s.perShot[1].fps - 50) < 1e-9);
});
test('máximo é a média do 1% mais rápido (quadro isolado não distorce)', () => {
  const s = computeStats([0.4, ...Array(999).fill(16.667)]);
  assert.ok(s.maxFps < 70, String(s.maxFps));
});
