// Executa o benchmark (acelerado: resultado "não oficial") nos dois backends e confere o resultado + capturas de cada cena.
import { openPage, waitReady } from './lib.mjs';
let ok = true; const check = (c, m) => { console.log(c ? 'ok  ' : 'FALHA', m); if (!c) ok = false; };
for (const gfx of ['gpu', 'gl']) {
  const { browser, page, logs } = await openPage({ query: `?gfx=${gfx}&bench=${gfx === 'gl' ? 3 : 1}&benchspeed=${gfx === 'gl' ? 12 : 6}`, width: 1280, height: 720 });
  try {
    await waitReady(page);
    const shots = new Set();
    for (let i = 0; i < 150; i++) {
      await page.waitForTimeout(1000);
      const s = await page.evaluate(() => document.getElementById('bttl').textContent + '|' + (window.__bench ? 'done' : ''));
      const [name, done] = s.split('|');
      if (name && !shots.has(name) && !done) { shots.add(name); await page.waitForTimeout(150); await page.screenshot({ path: `shots/bench_${gfx}_${shots.size}.png` }); }
      if (done) break;
    }
    const r = await page.evaluate(() => window.__bench);
    check(!!r, `${gfx}: benchmark terminou`);
    if (r) {
      console.log(`     ${gfx}: pontuação ${r.score} (${r.tier}), ${r.avgFps.toFixed(1)} fps, ${r.frames} quadros, ${r.width}x${r.height}, ${r.gpu}`);
      check(r.frames > 20 && r.score > 0 && r.perShot.length === 6 && r.official === false, `${gfx}: resultado coerente (6 cenas, não oficial por benchspeed)`);
      if (gfx === 'gl') check(r.allScores?.length === 3 && r.allScores.includes(r.score), `gl: ×3 devolve a mediana (${r.allScores})`);
      check(shots.size >= 3, `${gfx}: ${shots.size} cenas capturadas`);
      check(await page.evaluate(() => !document.getElementById('bres').classList.contains('hide') && document.getElementById('bscore').textContent === String(window.__bench.score)), `${gfx}: tela de resultado exibida`);
      await page.screenshot({ path: `shots/bench_${gfx}_result.png` });
    }
    check(await page.evaluate(() => window.__walk.errors.length === 0), `${gfx}: sem erros de renderização`);
  } catch (e) { console.log('FALHA:', e.message); ok = false; }
  for (const l of logs.filter((l) => /pageerror/.test(l))) { console.log(l); ok = false; }
  await browser.close();
}
process.exit(ok ? 0 : 1);
