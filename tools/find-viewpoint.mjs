// Ferramenta de desenvolvimento: procura o melhor mirante para o fim da trilha —
// ponto plano, alto e de onde o pico principal (HORN) e as montanhas ao redor ficam mais visíveis.
import { generateTerrain, heightAt, normalYAt, HORN, START, WATER_LEVEL } from '../src/terrain.js';
const { data } = await generateTerrain();
const hornTop = (() => { let b = [0, 0, 0]; for (let dx = -300; dx <= 300; dx += 10) for (let dz = -300; dz <= 300; dz += 10) { const h = heightAt(data, HORN.x + dx, HORN.z + dz); if (h > b[2]) b = [HORN.x + dx, HORN.z + dz, h]; } return b; })();
console.log('topo do pico', hornTop.map((v) => v.toFixed(0)).join(' '));
function visible(ex, ey, ez, tx, ty, tz) {
  const d = Math.hypot(tx - ex, tz - ez), n = Math.ceil(d / 12);
  for (let i = 1; i < n; i++) { const t = i / n; if (heightAt(data, ex + (tx - ex) * t, ez + (tz - ez) * t) > ey + (ty - ey) * t - 0.5) return false; }
  return true;
}
const res = [];
for (let x = -600; x <= 900; x += 60) for (let z = -1100; z <= 300; z += 60) {
  const h = heightAt(data, x, z);
  if (h < 2250 || h > 2750 || normalYAt(data, x, z) < 0.96) continue;
  const d = Math.hypot(hornTop[0] - x, hornTop[1] - z);
  if (d < 900 || d > 3200) continue;
  // fração visível do pico: amostra pontos em anel em torno do cume, a vários níveis de altura.
  let seen = 0, tot = 0;
  for (const f of [0.55, 0.7, 0.85, 1]) for (let a = 0; a < 6; a++) {
    const tx = hornTop[0] + Math.cos(a) * 160 * (1.05 - f), tz = hornTop[1] + Math.sin(a) * 160 * (1.05 - f), ty = heightAt(data, tx, tz);
    tot++; if (visible(x, h + 1.7, z, tx, ty, tz)) seen++;
  }
  // abertura geral do horizonte (8 direções a 1.5 km: terreno não deve fechar tudo).
  let open = 0; for (let a = 0; a < 8; a++) { const ca = a * Math.PI / 4; let mx = -1e9; for (let r = 100; r <= 1500; r += 100) mx = Math.max(mx, Math.atan2(heightAt(data, x + Math.cos(ca) * r, z + Math.sin(ca) * r) - h, r)); if (mx < 0.25) open++; }
  res.push({ x, z, h: Math.round(h), d: Math.round(d), seen: seen / tot, open });
}
res.sort((a, b) => (b.seen * 3 + b.open * 0.15 + b.h / 3000) - (a.seen * 3 + a.open * 0.15 + a.h / 3000));
for (const r of res.slice(0, 12)) console.log(JSON.stringify(r));
