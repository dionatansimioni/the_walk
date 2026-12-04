// Gera shots/terrain.png (mapa sombreado + trilha) para inspeção rápida do relevo. Requer PIL (python3).
import { generateTerrain, N, WORLD, WATER_LEVEL, heightAt } from '../src/terrain.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const t0 = performance.now();
const { data, trail } = await generateTerrain(null, null);
console.log('geração', (performance.now() - t0).toFixed(0), 'ms');
let mn = 1e9, mx = -1e9;
for (let i = 0; i < N * N; i++) { const h = data[i * 4]; if (h < mn) mn = h; if (h > mx) mx = h; }
console.log('altura min/max', mn.toFixed(0), mx.toFixed(0));
console.log('trilha: início', trail.h[0].toFixed(0), 'fim', trail.h[trail.len - 1].toFixed(0), 'm; comprimento', trail.len, 'm');
const S = 768, img = Buffer.alloc(S * S * 3);
for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
  const x = (i / S - 0.5) * WORLD, z = (j / S - 0.5) * WORLD;
  const h = heightAt(data, x, z), hx = heightAt(data, x - 30, z - 30), sh = Math.max(0.25, Math.min(1.2, 0.75 + (h - hx) * 0.012));
  const t = Math.max(0, Math.min(1, (h - 1500) / 3200));
  let r = 40 + 200 * t, g = 90 + 130 * t, b = 50 + 190 * t;
  if (h < WATER_LEVEL) { r = 30; g = 80; b = 140; }
  const k = (j * S + i) * 3; img[k] = Math.min(255, r * sh); img[k + 1] = Math.min(255, g * sh); img[k + 2] = Math.min(255, b * sh);
}
for (let k = 0; k < trail.len; k += 1) {
  const i = Math.round((trail.x[k] / WORLD + 0.5) * S), j = Math.round((trail.z[k] / WORLD + 0.5) * S), q = (j * S + i) * 3;
  img[q] = 255; img[q + 1] = 40; img[q + 2] = 40;
}
mkdirSync('shots', { recursive: true });
writeFileSync('shots/terrain.ppm', Buffer.concat([Buffer.from(`P6 ${S} ${S} 255\n`), img]));
execFileSync('python3', ['-c', "from PIL import Image;Image.open('shots/terrain.ppm').save('shots/terrain.png')"]);
