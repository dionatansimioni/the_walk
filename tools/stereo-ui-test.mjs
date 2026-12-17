// Teste do HTML sobre o par no modo lado a lado (metade): o que se lê sobre a cena (cartão inicial, HUD, avisos, o convite
// para sentar, o menu) aparece uma vez em cada metade, na mesma posição relativa, espremido à metade como a imagem; toques e
// cliques pela metade direita agem como pela esquerda; redimensionar e a tela cheia mantêm as duas metades alinhadas.
// Página do tamanho de um celular deitado, com toque (?touch=1), como tools/touch-test.mjs.
// Uso: node tools/stereo-ui-test.mjs [gl|gpu]
import { openPage, waitReady } from './lib.mjs';
const gfx = process.argv[2] || 'gl';
let ok = true; const check = (c, m) => { console.log(c ? 'ok  ' : 'FALHA', m); if (!c) ok = false; };

// Original (#ui, metade esquerda) e cópia (#ui2, metade direita) de um elemento: retângulos, visibilidade e texto.
const pair = (page, sel) => page.evaluate((sel) => {
  const a = document.querySelector('#ui ' + sel), b = document.querySelector('#ui2 ' + sel);
  if (!a || !b) return null;
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
  const vis = (el, r) => r.width > 0 && r.height > 0 && !el.closest('[hidden]') && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).opacity !== '0';
  return { half: innerWidth / 2, a: [ra.x, ra.y, ra.width, ra.height], b: [rb.x, rb.y, rb.width, rb.height], layoutW: a.offsetWidth, va: vis(a, ra), vb: vis(b, rb), ta: a.textContent.trim(), tb: b.textContent.trim() };
}, sel);
const twin = (p) => !!p && p.va && p.vb && Math.abs(p.b[0] - p.a[0] - p.half) < 1.5 && Math.abs(p.b[1] - p.a[1]) < 1.5 && Math.abs(p.b[2] - p.a[2]) < 1.5
  && p.a[0] >= -1 && p.a[0] + p.a[2] <= p.half + 1.5 && Math.abs(p.a[2] - p.layoutW / 2) < 1.5 && p.ta === p.tb;
const say = (p) => (p ? `esquerda x ${p.a[0].toFixed(0)} largura ${p.a[2].toFixed(0)} (de ${p.layoutW}), direita x ${p.b[0].toFixed(0)}; visível ${p.va}/${p.vb}; "${p.ta.slice(0, 40)}"` : 'não achado');
// Centro da cópia na metade direita (onde a pessoa toca).
const twinCenter = async (page, sel) => { const p = await pair(page, sel); return { x: p.b[0] + p.b[2] / 2, y: p.b[1] + p.b[3] / 2 }; };

const { browser, page, logs } = await openPage({ query: `?gfx=${gfx}&touch=1&fixed=1&t=12&stereo=sbs`, width: 900, height: 420 });
try {
  await waitReady(page);
  check(await page.evaluate(() => document.body.classList.contains('sbs') && !document.getElementById('ui2').hidden), 'lado a lado: as duas metades do HTML ligadas');
  let p = await pair(page, '#card');
  check(twin(p), `cartão inicial nas duas metades, espremido à metade (${say(p)})`);
  await page.screenshot({ path: `shots/stereo-ui_${gfx}_inicio.png` });

  // Começar pela metade direita: o toque na cópia aciona o botão original (e a tela cheia, como no celular).
  let c = await twinCenter(page, '#go');
  await page.mouse.click(c.x, c.y);
  await page.waitForTimeout(800);
  check(await page.evaluate(() => document.getElementById('card').classList.contains('hide') && document.querySelector('#ui2 #card').classList.contains('hide')), 'tocar "Começar" na metade direita começa a caminhada; o cartão some nas duas');
  check(await page.evaluate(() => document.getElementById('tc').classList.contains('on')), 'controles de toque visíveis');
  check(await page.evaluate(() => !!document.fullscreenElement), `tela cheia ao começar (${await page.evaluate(() => `${innerWidth}x${innerHeight}`)})`);
  p = await pair(page, '#hud');
  check(twin(p), `HUD nas duas metades (${say(p)})`);
  p = await pair(page, '#tc');
  check(!!p && p.va && p.vb && Math.abs(p.b[0] - p.a[0] - p.half) < 1.5, `controles de toque nas duas metades (${say(p)})`);

  // Joystick: a zona do joystick da interface (x 150 de 900) fica em 75 na metade esquerda e em 450 + 75 na direita. Confere a
  // entrada do próprio joystick com o dedo parado no meio do arrasto (o polegar desenhado em translate(kx, ky), o vetor que vira
  // frente e lado): o mesmo arrasto nas duas metades dá o mesmo vetor, só para a frente. A distância andada não serve de
  // medida: depende do quadro da placa (100 a 200 ms em 3D na integrada) e o caminho do caminhante segue o terreno.
  const half = await page.evaluate(() => innerWidth / 2);   // só a largura é espremida; a altura fica
  const stick = async (x) => {
    const a = await page.evaluate(() => ({ x: window.__walk.walker.x, z: window.__walk.walker.z }));
    await page.mouse.move(x, 300); await page.mouse.down(); await page.mouse.move(x, 240, { steps: 4 });
    await page.waitForTimeout(800);
    const k = await page.evaluate(() => { const m = /translate\(([-\d.]+)px, ?([-\d.]+)px\)/.exec(document.querySelector('#ui .stick').firstElementChild.style.transform) || []; return [+m[1], +m[2]]; });
    const b = await page.evaluate(() => ({ x: window.__walk.walker.x, z: window.__walk.walker.z }));
    await page.mouse.up(); await page.waitForTimeout(600);
    return { k, d: Math.hypot(b.x - a.x, b.z - a.z) };
  };
  const sl = await stick(75), sr = await stick(half + 75);
  check(sl.k[1] < -5 && Math.abs(sl.k[0]) < 0.5 && Math.abs(sr.k[0] - sl.k[0]) < 0.5 && Math.abs(sr.k[1] - sl.k[1]) < 0.5 && sr.d > 0.2,
    `joystick pela metade direita = pela esquerda: polegar em (${sr.k.map((v) => v.toFixed(1))}) contra (${sl.k.map((v) => v.toFixed(1))}), só para a frente; andou ${sr.d.toFixed(2)} m (esquerda ${sl.d.toFixed(2)} m)`);
  const p0 = await page.evaluate(() => ({ yaw: window.__walk.walker.yaw }));
  // Olhar pela metade direita: arrastar na zona direita da interface (x 600→700) = 750→800 na tela.
  await page.mouse.move(half + 300, 200); await page.mouse.down(); await page.mouse.move(half + 350, 200, { steps: 5 }); await page.mouse.up();
  await page.waitForTimeout(200);
  const yaw = await page.evaluate(() => window.__walk.walker.yaw);
  check(Math.abs(yaw - p0.yaw) > 0.2, `arrastar na metade direita gira a câmera (${(yaw - p0.yaw).toFixed(2)} rad)`);

  // Mirante (botão pela metade direita): vai ao lago, ao lado de um banco; aviso e convite para sentar nas duas metades.
  c = await twinCenter(page, '[data-a=view]');
  await page.mouse.click(c.x, c.y);
  // O aviso fica 3 s (classe "on") e entra por transição de opacidade: lê as duas metades quando o original está aceso, não
  // depois de um tempo fixo (em 3D numa GPU integrada um quadro leva 100 a 200 ms e o aviso pode acender antes ou depois).
  await page.waitForFunction(() => document.querySelector('#ui #toast')?.classList.contains('on'), null, { timeout: 8000, polling: 50 }).catch(() => {});
  await page.waitForTimeout(300);
  p = await pair(page, '#toast');
  check(twin(p) && p.ta.length > 0, `aviso nas duas metades (${say(p)})`);
  await page.waitForFunction(() => !document.getElementById('sit').hidden, null, { timeout: 8000 }).catch(() => {});
  p = await pair(page, '#sit');
  check(twin(p), `convite para sentar nas duas metades (${say(p)})`);
  await page.screenshot({ path: `shots/stereo-ui_${gfx}_lago.png` });
  if (p?.va) {
    c = await twinCenter(page, '#sit');
    await page.mouse.click(c.x, c.y);
    await page.waitForTimeout(400);
    check(await page.evaluate(() => window.__walk.sit.on), 'tocar o convite na metade direita senta');
  }

  // Redimensionar: as metades seguem a nova largura.
  for (const [w, h] of [[700, 360], [1180, 560]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(700);
    p = await pair(page, '#hud');
    const cv = await page.evaluate(() => { const c = document.querySelector('canvas'); return { w: c.width, cw: c.clientWidth, iw: innerWidth }; });
    check(twin(p) && cv.cw === cv.iw, `redimensionado para ${w}x${h}: HUD nas duas metades, imagem na largura toda (${say(p)}; canvas ${cv.w} px para ${cv.cw} px)`);
  }

  // Menu pela metade direita: o cartão volta nas duas metades.
  c = await twinCenter(page, '[data-a=menu]');
  await page.mouse.click(c.x, c.y);
  await page.waitForTimeout(400);
  p = await pair(page, '#card');
  check(twin(p), `menu pela metade direita: cartão nas duas metades (${say(p)})`);
  await page.screenshot({ path: `shots/stereo-ui_${gfx}_menu.png` });
  check(await page.evaluate(() => window.__walk.errors.length === 0), 'sem erros de renderização');
} catch (e) { console.log('FALHA:', e.message); ok = false; }
for (const l of logs.filter((l) => /pageerror/.test(l))) { console.log(l); ok = false; }
await browser.close();
process.exit(ok ? 0 : 1);
