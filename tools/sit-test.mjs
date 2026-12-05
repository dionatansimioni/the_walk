// Teste de integração: sentar no banco do mirante, olhar o céu, levantar; e o pôr do sol automático ao chegar.
import { openPage, waitReady } from './lib.mjs';
const { browser, page, logs } = await openPage({ query: '?gfx=gl&touch=1&fixed=1', width: 900, height: 420 });
let ok = true; const check = (c, m) => { console.log(c ? 'ok  ' : 'FALHA', m); if (!c) ok = false; };
try {
  await waitReady(page);
  await page.click('#go'); await page.waitForTimeout(400);
  check(await page.evaluate(() => document.getElementById('sit').hidden), 'longe do banco não há convite para sentar');
  await page.click('[data-a=view]'); await page.waitForTimeout(500);
  check(await page.evaluate(() => !document.getElementById('sit').hidden), 'perto do banco aparece o convite');
  await page.click('#sit'); await page.waitForTimeout(2600);
  const s = await page.evaluate(() => { const w = window.__walk, sp = w.sit.spot; return { on: w.sit.on, k: w.sit.k, dx: Math.hypot(w.cam.ex - sp.x, w.cam.ez - sp.z), h: w.cam.ey - sp.y, txt: document.getElementById('sit').textContent }; });
  check(s.on && s.k === 1, `sentou (k=${s.k})`);
  check(s.dx < 0.05 && s.h > 0.9 && s.h < 1.4, `câmera no assento (desvio ${s.dx.toFixed(3)} m, altura ${s.h.toFixed(2)} m)`);
  check(/stand|levantar/i.test(s.txt), `convite muda para levantar: "${s.txt}"`);
  // olhar para o céu (arrasta para baixo no lado direito) continua funcionando sentado
  const p0 = await page.evaluate(() => window.__walk.walker.pitch);
  await page.mouse.move(700, 120); await page.mouse.down(); await page.mouse.move(700, 260, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(200);
  check(await page.evaluate((p) => window.__walk.walker.pitch !== p, p0), 'olhar em volta sentado');
  // andar levanta
  await page.mouse.move(150, 300); await page.mouse.down(); await page.mouse.move(150, 230, { steps: 4 }); await page.waitForTimeout(1800); await page.mouse.up();
  check(await page.evaluate(() => !window.__walk.sit.on && window.__walk.sit.k < 0.5), 'andar levanta do banco');
  // chegada = pôr do sol: perto do mirante a hora é puxada para ~18:42, de forma suave e só para frente
  const h = await page.evaluate(async () => { const w = window.__walk; w.state.hour = 12; const hs = [12]; for (let i = 0; i < 5; i++) { await new Promise((r) => setTimeout(r, 1000)); hs.push(w.state.hour); } return hs; });
  check(h[5] > 12.4 && h.every((x, i) => i === 0 || x >= h[i - 1]), `hora sobe suavemente ao chegar (${h.map((x) => x.toFixed(2)).join(' → ')})`);
  check(await page.evaluate(() => { const w = window.__walk; return Math.abs(w.approachHour(0) - 18.7) < 1e-9 && w.approachHour(2000) < 16.4 && w.approachHour(500) > w.approachHour(800); }), 'hora alvo cresce com a aproximação');
  check(await page.evaluate(() => window.__walk.errors.length === 0), 'sem erros de renderização');
} catch (e) { console.log('FALHA:', e.message); ok = false; }
for (const l of logs.filter((l) => /pageerror/.test(l))) { console.log(l); ok = false; }
await browser.close();
process.exit(ok ? 0 : 1);
