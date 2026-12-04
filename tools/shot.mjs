// Captura uma imagem: node tools/shot.mjs <nome> "<query>" [largura altura] [esperaMs]
import { openPage, waitReady } from './lib.mjs';
import { mkdirSync } from 'node:fs';
const [name = 'shot', query = '?nostart=1&fixed=1', w = '1920', h = '1080', wait = '2500'] = process.argv.slice(2);
mkdirSync('shots', { recursive: true });
const { browser, page, logs } = await openPage({ query, width: +w, height: +h });
try {
  await waitReady(page);
  await page.waitForTimeout(+wait);
  const info = await page.evaluate(() => ({ errs: window.__walk.errors, w: window.__walk.renderer.rw, h: window.__walk.renderer.rh, gpu: window.__walk.renderer.gpuMsAvg }));
  await page.screenshot({ path: `shots/${name}.png` });
  console.log('ok', name, JSON.stringify(info));
} catch (e) { console.log('FALHA:', e.message); }
for (const l of logs.filter((l) => !/GPU stall|swiftshader/i.test(l)).slice(0, 12)) console.log(l);
await browser.close();
