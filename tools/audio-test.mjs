// Teste de áudio no navegador: as gravações CC0 devem decodificar e os passos devem tocar sem erro.
import { openPage, waitReady } from './lib.mjs';
const { browser, page, logs } = await openPage({ query: '?nostart=1&fixed=1&gfx=gl', width: 640, height: 360, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let ok = false;
try {
  await waitReady(page);
  const r = await page.evaluate(async () => {
    const a = window.__walk.audio; a.start();
    for (let i = 0; i < 100 && a.real === null; i++) await new Promise((r) => setTimeout(r, 100));
    const out = { real: a.real, state: a.ctx.state, birds: a.birdBuf?.duration, steps: a.stepBuf?.duration };
    for (const s of [0, 1, 2, 3, 4, 5]) a.footstep(s, 1.5, 1);
    a.chirp();
    return out;
  });
  console.log(JSON.stringify(r));
  ok = r.real === true && r.birds > 30 && r.steps > 5;
} catch (e) { console.log('FALHA', e.message); }
for (const l of logs.filter((l) => /error|áudio real/i.test(l))) console.log(l);
await browser.close();
console.log(ok ? 'ok áudio' : 'FALHOU áudio'); process.exit(ok ? 0 : 1);
