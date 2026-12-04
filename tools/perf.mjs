// Teste de desempenho: percorre a trilha inteira em N segundos (teletransportando ao longo dela,
// olhando em volta) e registra: tempo de quadro (rAF), tempo de GPU (timestamp queries) e picos.
// Uso: node tools/perf.mjs [largura altura segundos escala]   (escala 1 = resolução nativa, sem dinâmica)
import { openPage, waitReady } from './lib.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';

const [w = '2560', h = '1440', secs = '60', scale = '1'] = process.argv.slice(2);
const { browser, page, logs } = await openPage({ query: `?gfx=${process.env.GFX || "auto"}&nostart=1&fixed=1&scale=${scale}&t=10`, width: +w, height: +h });
await waitReady(page);
await page.waitForTimeout(2500);   // aquecimento: pipelines, bake de sombras
const info = await page.evaluate(() => ({ adapter: 'webgpu', rw: window.__walk.renderer.rw, rh: window.__walk.renderer.rh, ts: !!window.__walk.renderer.device?.features?.has('timestamp-query'), backend: window.__walk.backend }));
await page.evaluate(() => window.__walk.startRecording());
const t0 = Date.now(), total = +secs * 1000;
while (Date.now() - t0 < total) {
  const f = (Date.now() - t0) / total;
  await page.evaluate(([f]) => {
    const W = window.__walk;
    W.setTrailIndex(f * (W.trailLen - 20), Math.sin(f * 40) * 50);   // varre toda a trilha olhando em volta
    W.walker.pitch = Math.sin(f * 23) * 0.18;
    W.setHour(8 + f * 11);                                           // e todo o dia (8h → 19h)
  }, [f]);
  await page.waitForTimeout(100);
}
const rec = await page.evaluate(() => window.__walk.stopRecording());
const errs = await page.evaluate(() => window.__walk.errors);
const stats = (a) => {
  const s = [...a].sort((x, y) => x - y), n = s.length, avg = s.reduce((x, y) => x + y, 0) / n;
  return { n, avg: +avg.toFixed(2), p50: +s[n >> 1].toFixed(2), p99: +s[Math.floor(n * 0.99)].toFixed(2), max: +s[n - 1].toFixed(2) };
};
const out = { backend: info.backend, resolucao: `${info.rw}x${info.rh}`, segundos: +secs, quadro_ms: stats(rec.frames), gpu_ms: rec.gpu.length ? stats(rec.gpu) : 'timestamp-query indisponível', erros_webgpu: errs };
console.log(JSON.stringify(out, null, 2));
const slow = rec.frames.map((v, i) => [i, v]).filter(([, v]) => v > 40);
if (slow.length) console.log('CPU (frame()) nesses quadros:', slow.slice(0, 12).map(([i]) => (rec.cpu[i] ?? NaN).toFixed(1)).join(' '));
if (slow.length) console.log('quadros > 40 ms:', slow.slice(0, 12).map(([i, v]) => `#${i}=${v.toFixed(0)}ms`).join(' '), `(total ${slow.length})`);
mkdirSync('shots', { recursive: true });
writeFileSync(`shots/perf-${w}x${h}.json`, JSON.stringify({ ...out, frames: rec.frames, gpu: rec.gpu }));
for (const l of logs.filter((l) => /error|pageerror/i.test(l)).slice(0, 5)) console.log(l);
await browser.close();
