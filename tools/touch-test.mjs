// Teste de integração dos controles de toque: começa a caminhada, arrasta o joystick e o olhar, aciona os botões.
import { openPage, waitReady } from './lib.mjs';
const { browser, page, logs } = await openPage({ query: '?gfx=gl&touch=1&fixed=1&t=12', width: 900, height: 420 });
let ok = true; const check = (c, m) => { console.log(c ? 'ok  ' : 'FALHA', m); if (!c) ok = false; };
try {
  await waitReady(page);
  await page.click('#go');
  await page.waitForTimeout(500);
  check(await page.evaluate(() => document.getElementById('tc').classList.contains('on')), 'controles visíveis após começar');
  const p0 = await page.evaluate(() => ({ x: window.__walk.walker.x, z: window.__walk.walker.z, yaw: window.__walk.walker.yaw }));
  // joystick: arrasta para cima (frente) na zona esquerda
  await page.mouse.move(150, 300); await page.mouse.down(); await page.mouse.move(150, 240, { steps: 4 });
  await page.waitForTimeout(1500);
  const moved = await page.evaluate((p) => Math.hypot(window.__walk.walker.x - p.x, window.__walk.walker.z - p.z), p0);
  await page.mouse.up();
  check(moved > 0.8, `joystick caminha (${moved.toFixed(2)} m)`);
  await page.waitForTimeout(300);
  const still = await page.evaluate(() => [window.__walk.walker.x, window.__walk.walker.z]);
  await page.waitForTimeout(600);
  const still2 = await page.evaluate(() => [window.__walk.walker.x, window.__walk.walker.z]);
  check(Math.hypot(still[0] - still2[0], still[1] - still2[1]) < 0.35, 'soltar o joystick para');
  // olhar: arrasta na zona direita
  await page.mouse.move(600, 200); await page.mouse.down(); await page.mouse.move(700, 200, { steps: 5 }); await page.mouse.up();
  await page.waitForTimeout(200);
  const yaw = await page.evaluate(() => window.__walk.walker.yaw);
  check(Math.abs(yaw - p0.yaw) > 0.2, `arrastar à direita gira a câmera (${(yaw - p0.yaw).toFixed(2)} rad)`);
  // botão de voo mostra ▲/▼
  await page.click('[data-a=fly]');
  check(await page.evaluate(() => !document.querySelector('[data-a=up]').hidden && window.__walk.free.on), 'Voo liga câmera livre e mostra ▲/▼');
  await page.click('[data-a=fly]');
  check(await page.evaluate(() => document.querySelector('[data-a=up]').hidden && !window.__walk.free.on), 'Voo desliga e esconde ▲/▼');
  await page.click('[data-a=view]'); await page.waitForTimeout(400);
  check(await page.evaluate(() => Math.hypot(window.__walk.walker.x - 4030, window.__walk.walker.z - 1136) < 30), 'Mirante teleporta ao lago');
  await page.screenshot({ path: 'shots/touch.png' });
  await page.click('[data-a=menu]');
  check(await page.evaluate(() => !document.getElementById('card').classList.contains('hide')), 'Menu reabre o cartão');
  check(await page.evaluate(() => window.__walk.errors.length === 0), 'sem erros de renderização');
} catch (e) { console.log('FALHA:', e.message); ok = false; }
for (const l of logs.filter((l) => /pageerror/.test(l))) { console.log(l); ok = false; }
await browser.close();
process.exit(ok ? 0 : 1);
