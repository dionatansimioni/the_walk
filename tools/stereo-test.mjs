// Teste do modo 3D (lado a lado em metade e anáglifo) nos dois backends: captura os dois olhos de várias cenas pelo próprio
// renderizador e confere a geometria contra a previsão de src/stereo.js:
//   - disparidade medida (casamento de blocos entre os olhos) = K·e·(1/C − 1/z) em pontos perto, no meio, longe e no céu;
//   - deslocamento vertical 0 (mediana 0 nos pontos de linha definida; um ponto isolado a uma linha, até 1 em 10, é ruído do
//     casamento e é listado);
//   - todo pixel dos dois olhos dentro dos limites (−popped ≤ disparidade ≤ sunk), e a fração a meio pixel da tela;
//   - passe final: lado a lado = cada olho comprimido à metade (média de pares de pixels); anáglifo = matrizes de Dubois
//     aplicadas aos dois olhos capturados (referência em JS, src/stereo.js);
//   - poeira e pólen: uma partícula à frente do perto do ajuste não muda o ajuste e não aparece em nenhum olho; uma além da
//     transição aparece onde a previsão a põe (STEREO_SCENES=poeira roda só esta).
// Grava em shots/ cada par como lado a lado completo (.pns, com o bloco sTER) e o quadro final.
// Uso: node tools/stereo-test.mjs [gpu] [gl]   (sem argumentos testa os dois); STEREO_SIZE=1920x1080 muda o tamanho.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { waitReady, GPU_ARGS } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright-core');
import { duboisPixel } from '../src/stereo.js';

const NEAR = 0.15;
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ['gpu', 'gl'];
const [W, H] = (process.env.STEREO_SIZE || '960x540').split('x').map(Number);
const only = process.env.STEREO_SCENES ? process.env.STEREO_SCENES.split(',') : null;
mkdirSync('shots', { recursive: true });
let ok = true; const check = (c, m) => { console.log(c ? 'ok  ' : 'FALHA', m); if (!c) ok = false; };

// ---- PNG mínimo (RGB, filtro 0), com sTER opcional logo após o IHDR (PNG Extensions 1.4.0, 3.6) ----
function chunk(type, data) {
  const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b;
}
function png(w, h, rgba, ster = null) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgba[i]; raw[o + 1] = rgba[i + 1]; raw[o + 2] = rgba[i + 2]; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), ...(ster === null ? [] : [chunk('sTER', Buffer.from([ster]))]),
    chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
/** Par lado a lado completo: olho esquerdo à esquerda; a subimagem direita começa numa coluna múltipla de 8 (sTER 1). */
function sbsPair(c) {
  const pad = (8 - (c.w % 8)) % 8, w = 2 * c.w + pad, o = new Uint8Array(w * c.h * 4);
  for (let y = 0; y < c.h; y++) {
    o.set(c.left.subarray(y * c.w * 4, (y + 1) * c.w * 4), y * w * 4);
    o.set(c.right.subarray(y * c.w * 4, (y + 1) * c.w * 4), (y * w + c.w + pad) * 4);
  }
  return png(w, c.h, o, 1);
}

// ---- Análise ----
const lum = (img, w, h) => { const l = new Float32Array(w * h); for (let i = 0; i < w * h; i++) l[i] = 0.299 * img[i * 4] + 0.587 * img[i * 4 + 1] + 0.114 * img[i * 4 + 2]; return l; };
// Média 3×3: o grão do filme é por pixel da tela e igual nos dois olhos (fica no plano da tela, de propósito); num céu liso
// ele seria a única textura e casaria em 0 px. A média divide a variância do grão por nove e deixa a textura da cena.
const box3 = (l, w, h) => { const o = new Float32Array(w * h); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += l[(y + j) * w + x + i]; o[y * w + x] = s / 9; } return o; };
/** Disparidade prevista (px do canvas) para a profundidade d = near/z. */
const predict = (info, d) => info.K * info.e * (info.invC - d / NEAR);

function geometry(c, onlyLimits = false) {
  const { info, w, h, rw, rh } = c, sx = rw / w, sy = rh / h;
  // Todo pixel dos dois olhos: dentro dos limites? quantos a meio pixel da tela?
  // Na água (d < 0 na captura) conta o plano: o reflexo fica atrás dele, até o infinito (o ajuste o conta assim).
  let out = 0, total = 0, atScreen = 0, lo = Infinity, hi = -Infinity, water = 0;
  for (const dep of c.depth) for (let i = 0; i < dep.length; i++) {
    if (dep[i] < 0) water++;
    const p = predict(info, Math.abs(dep[i])); total++;
    if (p < -info.q - 1e-3 || p > info.s + 1e-3) out++;
    if (Math.abs(p) <= 0.5) atScreen++;
    lo = Math.min(lo, p); hi = Math.max(hi, p);
  }
  if (onlyLimits) return { out, total, atScreen, lo, hi, water };
  // Pontos com textura nas duas direções e profundidade uniforme no bloco (sem água: o reflexo não está no plano), por faixa:
  // perto (< 4 m), meio (4–40 m), longe (> 40 m), céu.
  const L = box3(lum(c.left, w, h), w, h), R = box3(lum(c.right, w, h), w, h), dep = c.depth[0], B = 5, M = Math.ceil(info.s + info.q) + 12;
  const dAt = (x, y) => dep[Math.min(rh - 1, Math.floor(y * sy)) * rw + Math.min(rw - 1, Math.floor(x * sx))];
  const cand = { perto: [], meio: [], longe: [], ceu: [] };
  for (let y = B + 3; y < h - B - 3; y += 6) for (let x = M + B; x < w - M - B; x += 6) {
    // Textura nas duas direções (menor autovalor do tensor de estrutura, Shi e Tomasi): bordas retas (lâminas de grama,
    // rastros de nuvem) casam igualmente bem ao longo de si mesmas e dariam deslocamentos falsos.
    let sxx = 0, syy = 0, sxy = 0, dmin = Infinity, dmax = -Infinity;
    for (let j = -B; j <= B; j++) for (let i = -B; i <= B; i++) {
      const o = (y + j) * w + x + i, gx = (L[o + 1] - L[o - 1]) / 2, gy = (L[o + w] - L[o - w]) / 2;
      sxx += gx * gx; syy += gy * gy; sxy += gx * gy;
      const d = dAt(x + i, y + j); dmin = Math.min(dmin, d); dmax = Math.max(dmax, d);
    }
    if (dmin < 0) continue;
    const n = (2 * B + 1) ** 2, sd = ((sxx + syy) / 2 - Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy)) / n;
    if (sd < 0.5) continue;
    if (dmax === 0) { cand.ceu.push({ x, y, sd, d: 0 }); continue; }
    if (dmin <= 0 || dmax / dmin > 1.02) continue;
    const z = NEAR / dAt(x, y), k = z < 4 ? 'perto' : z < 40 ? 'meio' : 'longe';
    cand[k].push({ x, y, sd, d: dAt(x, y) });
  }
  // Casamento de blocos em toda a faixa possível (−popped − 6 a +sunk + 6 px, sem olhar a previsão); um ponto só conta se o
  // melhor casamento é único (o segundo mínimo, a mais de 1,5 px, é ao menos 15 % pior: folhagem repetida e céu liso saem)
  // e não está na borda da busca.
  const rows = [], x0 = Math.floor(-info.q) - 6, x1 = Math.ceil(info.s) + 6; let ambiguous = 0;
  for (const [k, list] of Object.entries(cand)) {
    list.sort((a, b) => b.sd - a.sd);
    let taken = 0;
    for (const p of list) {
      if (taken >= 10) break;
      if (p.x + x0 - B < 0 || p.x + x1 + B >= w) continue;
      let best = Infinity, bx = 0, by = 0; const sad = {};
      for (let dy = -2; dy <= 2; dy++) for (let dx = x0; dx <= x1; dx++) {
        let e = 0;
        for (let j = -B; j <= B; j++) for (let i = -B; i <= B; i++) e += Math.abs(L[(p.y + j) * w + p.x + i] - R[(p.y + j + dy) * w + p.x + i + dx]);
        sad[dy + ',' + dx] = e;
        if (e < best) { best = e; bx = dx; by = dy; }
      }
      let second = Infinity;
      for (let dx = x0; dx <= x1; dx++) {
        if (Math.abs(dx - bx) < 2) continue;
        const v = sad[by + ',' + dx], l = sad[by + ',' + (dx - 1)] ?? Infinity, r = sad[by + ',' + (dx + 1)] ?? Infinity;
        if (v <= l && v <= r) second = Math.min(second, v);
      }
      if (second < best * 1.15 || bx === x0 || bx === x1 || Math.abs(by) === 2) { ambiguous++; continue; }   // na borda da busca: sem mínimo
      // Qualidade do casamento: correlação normalizada no melhor deslocamento. Folhagem com dither de cobertura (fixo na tela,
      // igual nos dois olhos) e frondes finas que cada olho vê por outro lado casam mal; abaixo de 0,9 o ponto é ambíguo.
      let sl = 0, sr = 0, sll = 0, srr = 0, slr = 0; const m = (2 * B + 1) ** 2;
      for (let j = -B; j <= B; j++) for (let i = -B; i <= B; i++) { const u = L[(p.y + j) * w + p.x + i], v = R[(p.y + j + by) * w + p.x + i + bx]; sl += u; sr += v; sll += u * u; srr += v * v; slr += u * v; }
      const ncc = (slr - sl * sr / m) / Math.sqrt(Math.max(1e-9, (sll - sl * sl / m) * (srr - sr * sr / m)));
      if (ncc < 0.9) { ambiguous++; continue; }
      // A linha só conta quando a linha 0 casa claramente pior (a mesma margem de 15 % da horizontal): numa textura que quase
      // não muda de uma linha para a outra, a linha vizinha ganha por ruído e o ponto não diz qual é o deslocamento vertical.
      const b0 = Math.min(sad['0,' + (bx - 1)] ?? Infinity, sad['0,' + bx], sad['0,' + (bx + 1)] ?? Infinity);
      const vAmb = by !== 0 && b0 < best * 1.15;
      const a = sad[by + ',' + (bx - 1)], b = sad[by + ',' + (bx + 1)];   // subpixel: parábola nos vizinhos
      const sub = a !== undefined && b !== undefined && a + b - 2 * best > 0 ? 0.5 * (a - b) / (a + b - 2 * best) : 0;
      rows.push({ faixa: k, x: p.x, y: p.y, z: p.d ? NEAR / p.d : Infinity, previsto: predict(info, p.d), medido: bx + sub, vertical: by, vAmb, ncc });
      taken++;
    }
  }
  return { out, total, atScreen, lo, hi, rows, ambiguous, water };
}

/** Regra do deslocamento vertical (ver o uso): entre os pontos de linha definida (ao menos metade), mediana 0, no máximo 1 em
 *  10 a uma linha, nenhum além. */
function vertOk(rows) {
  const det = rows.filter((r) => !r.vAmb), v = det.map((r) => r.vertical).sort((a, b) => a - b), med = v.length ? v[v.length >> 1] : NaN;
  const off = det.filter((r) => r.vertical !== 0), amb = rows.length - det.length;
  const list = (off.length ? ': ' + off.map((r) => `(${r.x}, ${r.y}) ${Number.isFinite(r.z) ? r.z.toFixed(1) + ' m' : 'céu'} dy ${r.vertical} ncc ${r.ncc.toFixed(2)}`).join('; ') : '')
    + (amb ? `; ${amb} sem linha definida (a linha 0 a menos de 15 % da melhor)` : '');
  const ok = det.length >= Math.max(4, Math.ceil(rows.length / 2)) && med === 0 && off.length <= Math.floor(det.length / 10) && off.every((r) => Math.abs(r.vertical) <= 1);
  return { ok, med, list, det: det.length, off: off.length };
}

/** Disco claro (a Lua à noite): centróide dos pixels acima do limiar em cada olho → disparidade e desvio vertical. */
function disc(c) {
  // O disco da Lua, não o halo: o contorno do halo (um degradê largo) anda com o grão, que fica no plano da tela, e puxa o
  // centro para 0 px. Conta só o que está a 25 níveis do mais claro do quadro central, pesado pelo excesso, na luminância média 3×3.
  const x0 = (c.w >> 1) - 100, y0 = (c.h >> 1) - 100;   // a câmera olha para a Lua: só o quadro central (estrelas fora)
  const cen = (img) => {
    const L = box3(lum(img, c.w, c.h), c.w, c.h); let top = 0;
    for (let y = y0; y < y0 + 200; y++) for (let x = x0; x < x0 + 200; x++) top = Math.max(top, L[y * c.w + x]);
    const thr = top - 25; let n = 0, sw = 0, sx = 0, sy = 0;
    for (let y = y0; y < y0 + 200; y++) for (let x = x0; x < x0 + 200; x++) { const v = L[y * c.w + x] - thr; if (v > 0) { n++; sw += v; sx += v * x; sy += v * y; } }
    return n ? { n, x: sx / sw, y: sy / sw } : null;
  };
  const l = cen(c.left), r = cen(c.right);
  return l && r ? { n: l.n, dx: r.x - l.x, dy: r.y - l.y, x: l.x, y: l.y } : null;
}

/** Passe final contra os olhos capturados: máximo desvio por canal (níveis de 8 bits). */
function finalPass(c, mode) {
  const { w, h, left: Lf, right: Rf, out } = c; let max = 0, n1 = 0;
  if (mode === 'sbs') {
    const hw = Math.floor(w / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const src = x < hw ? Lf : Rf, xs = x < hw ? x : x - hw, ww = x < hw ? hw : w - hw;
      const u = (xs + 0.5) / ww * w - 0.5, x0 = Math.max(0, Math.floor(u)), x1 = Math.min(w - 1, x0 + 1), f = u - Math.floor(u);
      for (let ch = 0; ch < 3; ch++) {
        const v = src[(y * w + x0) * 4 + ch] * (1 - f) + src[(y * w + x1) * 4 + ch] * f, dlt = Math.abs(v - out[(y * w + x) * 4 + ch]);
        max = Math.max(max, dlt); if (dlt > 1.01) n1++;
      }
    }
  } else {
    for (let i = 0; i < w * h; i++) {
      const o = duboisPixel([0, 1, 2].map((k) => Lf[i * 4 + k] / 255), [0, 1, 2].map((k) => Rf[i * 4 + k] / 255));
      for (let ch = 0; ch < 3; ch++) { const dlt = Math.abs(o[ch] * 255 - out[i * 4 + ch]); max = Math.max(max, dlt); if (dlt > 1.01) n1++; }
    }
  }
  return { max, n1 };
}

// ---- Cenas ----
const SCENES = [
  { name: 'floresta', query: '&t=10', setup: async (pg) => pg.evaluate(() => window.__walk.setTrailIndex(400)) },
  { name: 'campo', query: '&t=11', setup: async (pg) => pg.evaluate(() => window.__walk.setTrailIndex(Math.floor(window.__walk.trailLen * 0.55))) },
  { name: 'lago', query: '&t=15', setup: async (pg) => { await pg.keyboard.press('KeyG'); } },
  { name: 'banco', query: '&t=17', setup: async (pg) => { await pg.keyboard.press('KeyG'); await pg.waitForTimeout(300); await pg.keyboard.press('KeyE'); await pg.waitForTimeout(2600); } },
  { name: 'neve', query: '&t=12&w=4', setup: async (pg) => pg.evaluate(() => window.__walk.setTrailIndex(Math.floor(window.__walk.trailLen * 0.3))) },
  { name: 'noite-lua', query: '&t=22', setup: async (pg) => {
    await pg.keyboard.press('KeyV');
    await pg.evaluate(() => { const w = window.__walk, m = w.cam.sky.moonDir; Object.assign(w.free, { yaw: Math.atan2(-m[0], -m[2]), pitch: Math.asin(m[1]) }); });
  } },
  { name: 'camera-livre', query: '&t=13', setup: async (pg) => {
    await pg.keyboard.press('KeyV');
    await pg.evaluate(() => { const f = window.__walk.free; f.y += 120; f.pitch = -0.35; });
  } },
];

// O relógio de quadros do próprio navegador, como a pessoa usa a página. Com --disable-vsync e --disable-frame-rate-limit
// (os testes de desempenho do projeto) o Chromium deixa a GPU ficar segundos atrás da página (medido numa GPU integrada:
// 10 s em 2D, 15 s em 3D, contra 0,3 s e 0,6 s com o relógio normal), e toda leitura da GPU chega com esse atraso.
const FRAME_CLOCK_ARGS = GPU_ARGS.filter((a) => a !== '--disable-vsync' && a !== '--disable-frame-rate-limit');

// Como openPage de lib.mjs, mais um interruptor que congela o relógio da cena: com window.__twFreeze o quadro recebe sempre o
// mesmo instante (vento, água, bichos e grão parados) e continua sendo desenhado; o ajuste do par segue o seu próprio relógio.
async function openPage({ query, width, height }) {
  const browser = await chromium.launch({ headless: true, args: FRAME_CLOCK_ARGS });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window); let last = 0;
    window.requestAnimationFrame = (cb) => raf((t) => { if (!window.__twFreeze) last = t; cb(window.__twFreeze ? last : t); });
  });
  const html = readFileSync('dist/index.html', 'utf8');
  await page.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('http://localhost/index.html' + query);
  return { browser, page, logs };
}

async function settle(page, frozen) {
  // Espera a cena carregar (a grama do WebGL2 é gerada aos poucos, como o benchmark espera) e o par assentar: separação e
  // plano da tela estáveis a 0,5 % (o vento mexe a grama mais perto; cada captura traz os parâmetros do seu quadro).
  await page.waitForTimeout(3000);
  await page.waitForFunction(() => { const g = window.__walk.renderer.grass; return !g || !(g.row < g.S); }, null, { timeout: 30000 });
  // Um número parado não basta: sem medidas novas o ajuste também fica parado. Cada amostra cobre 250 ms de quadros e conta as
  // medidas que chegaram neles. Assentou = estável numa janela de pelo menos 2 s com pelo menos 3 medidas novas (a janela cresce
  // quando as medidas são raras: com a GPU atrás do relógio de quadros, como no lago em 3D na RTX 3060 a 18 ms por quadro, chega
  // uma a cada 1,5 s). Com a cena parada, antes da janela chegam pelo menos 5 medidas: o anel de leitura tem no máximo 4 cópias em
  // voo (3 no WebGL2), então toda medida depois dessas vem de um quadro desenhado com a cena já parada.
  const S = [], need = 3, limit = frozen ? 60000 : 30000;
  for (let t = 0; t < limit; t += 250) {
    S.push(await page.evaluate(async () => {
      let fresh = 0; const t0 = performance.now();
      while (performance.now() - t0 < 250) { await new Promise((r) => requestAnimationFrame(r)); if (window.__walk.renderer.stereoInfo?.measured) fresh++; }
      return { ...window.__walk.renderer.stereoInfo, fresh };
    }));
    let k = S.length - 1, fresh = 0, n = 0;
    while (k >= 0 && (n < 8 || fresh < need)) { fresh += S[k].fresh; n++; k--; }
    if (n < 8 || fresh < need) continue;
    const win = S.slice(k + 1), last = win[win.length - 1], before = S.slice(0, k + 1).reduce((a, x) => a + x.fresh, 0);
    const stable = last.e > 0 && win.every((x) => x.e > 0 && Math.abs(x.e - last.e) <= 5e-3 * last.e && Math.abs(x.invC - last.invC) <= 5e-3 * Math.abs(last.invC) + 1e-9);
    if (stable && (!frozen || before >= 5)) return { ...last, window: { s: n / 4, fresh } };
  }
  const last = S[S.length - 1], total = S.reduce((a, x) => a + x.fresh, 0);
  if (last) console.log(`     não assentou: ${total} medidas novas em ${S.length / 4} s; última: e = ${(last.e * 1000).toFixed(2)} mm, perto ${last.n?.toFixed(3)} m`);
  return null;
}

// O mesmo quadro parado sem a poeira: em 3D ela não escreve profundidade (o ajuste lê só a cena), então a profundidade capturada
// sob uma partícula é a do fundo, e um ponto de casamento sobre ela mediria a disparidade da partícula contra a profundidade do
// fundo. A disparidade, o vertical, os controles e a Lua são medidos nesta captura; a poeira tem a sua própria conferência.
async function captureWithoutSpecks(page) {
  await page.evaluate(() => { const m = window.__walk.renderer.setByName.motes; window.__twSpecksN = m.n; m.n = 0; if (m.counts) m.counts[0] = 0; });
  try { await page.waitForTimeout(300); return await capture(page); } finally {
    await page.evaluate(() => { const m = window.__walk.renderer.setByName.motes; m.n = window.__twSpecksN; if (m.counts) m.counts[0] = m.n; });
  }
}

async function capture(page) {
  return page.evaluate(async () => {
    const c = await window.__walk.renderer.captureStereo();
    const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    return { ...c, left: b64(c.left), right: b64(c.right), out: b64(c.out), depth: c.depth.map((d) => b64(new Uint8Array(d.buffer))) };
  }).then((c) => {
    const u8 = (s) => new Uint8Array(Buffer.from(s, 'base64'));
    return { ...c, left: u8(c.left), right: u8(c.right), out: u8(c.out), depth: c.depth.map((s) => { const b = u8(s); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); }) };
  });
}

const controlled = new Set();
for (const gfx of wanted) {
  for (const sc of SCENES.filter((s) => !only || only.includes(s.name))) {
    const mode = sc.name === 'lago' ? 'anaglyph' : 'sbs';   // as duas saídas são conferidas; o par (olhos) é o mesmo nas duas
    // Uma página por carga, até 3. No WebGL2 a cena com o relógio parado pode seguir mudando: logo depois de parar, por alguns
    // segundos (medido no campo na AMD: 11 e 8 mil amostras de profundidade diferentes entre capturas com a poeira, depois
    // nenhuma, rig/creep-probe.mjs); e em algumas cargas não para: a ponta de uma folha de grama perto do ponto mais perto entra
    // e sai do único valor de profundidade do pixel (o perto vai de 1,49 a 1,34 m a cada ~1,1 s no campo) e o par vai junto.
    // A comparação com e sem a poeira só vale com a cena parada de fato (o controle abaixo); senão, outra página.
    let browser = null, page, logs = [], info = null, c, c0, tries = 0, still = false, loads = 0;
    try {
      for (;;) {
        loads++;
        ({ browser, page, logs } = await openPage({ query: `?gfx=${gfx}&nostart=1&fixed=1&stereo=${mode}${sc.query}`, width: W, height: H }));
        await waitReady(page);
        await sc.setup(page);
        // Com a cena andando, a medida que cada quadro usa vem de quadros anteriores (o atraso da GPU): o que chega mais perto
        // nesse meio tempo (grama ao vento) pode passar do limite até a próxima medida. É informação, não reprova.
        const moving = await settle(page, false);
        if (moving) {
          const cm = await capture(page), gm = geometry(cm, true);
          console.log(`     ${gfx} ${sc.name}: em movimento: fora dos limites ${gm.out} de ${gm.total} pixels (${(100 * gm.out / gm.total).toFixed(4)} %; faixa ${gm.lo.toFixed(2)} a ${gm.hi.toFixed(2)} px; e = ${(cm.info.e * 1000).toFixed(2)} mm)`);
        } else console.log(`     ${gfx} ${sc.name}: em movimento: o par não assentou em 30 s`);
        await page.evaluate(() => { window.__twFreeze = true; });
        info = await settle(page, true);
        if (info) {
          // A captura como entregue (c), a mesma sem a poeira (c0) e de novo com ela (c2, o controle): a cena ficou parada quando
          // c2 tem a profundidade de c amostra por amostra, as três o mesmo perto, e o par de c2 o de c dentro do critério de
          // assentado. Até 6 vezes, 1,5 s entre elas.
          tries = 0;
          do {
            if (tries++) await page.waitForTimeout(1500);
            c = await capture(page); c0 = await captureWithoutSpecks(page); const c2 = await capture(page);
            let d2 = 0; for (let k = 0; k < 2; k++) for (let i = 0; i < c.depth[k].length; i++) if (c.depth[k][i] !== c2.depth[k][i]) d2++;
            still = d2 === 0 && c.info.n === c0.info.n && c.info.n === c2.info.n
              && Math.abs(c2.info.e - c.info.e) <= 5e-3 * c.info.e && Math.abs(c2.info.invC - c.info.invC) <= 5e-3 * Math.abs(c.info.invC);
          } while (!still && tries < 6);
          if (still) break;
        }
        if (loads >= 3) break;
        console.log(`     ${gfx} ${sc.name}: página ${loads}: ${info ? `a cena não ficou parada em ${tries} tentativas` : 'o par não assentou'}; outra página`);
        for (const l of logs.filter((l) => /pageerror|\[error\]/.test(l))) { console.log(l); ok = false; }
        await browser.close(); browser = null;
      }
      check(!!info, `${gfx} ${sc.name}: com a cena parada, o par assentou (${info ? `e = ${(info.e * 1000).toFixed(2)} mm, C = ${(1 / info.invC).toFixed(2)} m, perto ${info.n.toFixed(2)} m, longe ${Number.isFinite(info.f) ? info.f.toFixed(0) + ' m' : '∞'}; estável ${info.window.s} s com ${info.window.fresh} medidas novas; páginas: ${loads}` : `não, em ${loads} páginas`})`);
      if (!info) continue;
      writeFileSync(`shots/stereo_${gfx}_${sc.name}.pns`, sbsPair(c));
      // STEREO_DEPTH=1 guarda a profundidade dos dois olhos (float32, esquerdo e depois direito) para refazer a análise sem a GPU.
      if (process.env.STEREO_DEPTH === '1') writeFileSync(`shots/stereo_${gfx}_${sc.name}.depth`, Buffer.concat(c.depth.map((d) => Buffer.from(d.buffer, d.byteOffset, d.byteLength))));
      writeFileSync(`shots/stereo_${gfx}_${sc.name}_${mode}.png`, png(c.w, c.h, c.out));
      const gAll = geometry(c, true), lim = `−${c.info.q.toFixed(2)} a +${c.info.s.toFixed(2)} px`;
      // Sem a poeira a medida é a mesma (ela não decide a profundidade): o mesmo perto e toda amostra de profundidade igual. A
      // separação e o plano da tela seguem chegando ao alvo com o tempo (constante de 1 s): iguais dentro do critério de assentado.
      const same = (a, b) => Math.abs(a - b) <= 1e-9 * Math.abs(b), settled = (a, b) => Math.abs(a - b) <= 5e-3 * Math.abs(b);
      let covered = 0; for (let i = 0; i < c.left.length; i += 4) for (const [a, b] of [[c.left, c0.left], [c.right, c0.right]]) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 2) covered++;
      let dDiff = 0; for (let k = 0; k < 2; k++) for (let i = 0; i < c.depth[k].length; i++) if (c.depth[k][i] !== c0.depth[k][i]) dDiff++;
      check(still && same(c0.info.n, c.info.n) && dDiff === 0 && settled(c0.info.e, c.info.e) && settled(c0.info.invC, c.info.invC), `${gfx} ${sc.name}: sem a poeira, a mesma medida e a mesma profundidade (perto ${c.info.n.toFixed(4)} e ${c0.info.n.toFixed(4)} m; e ${(c.info.e * 1000).toFixed(4)} e ${(c0.info.e * 1000).toFixed(4)} mm; amostras de profundidade diferentes: ${dDiff}; pixels que a poeira cobre nos dois olhos: ${covered}; a cena parada, o controle com a poeira igual: ${still ? 'sim' : 'não'}; páginas: ${loads}; tentativas: ${tries})`);
      const g = { ...geometry(c0), out: gAll.out, total: gAll.total, atScreen: gAll.atScreen, lo: gAll.lo, hi: gAll.hi, water: gAll.water };
      check(g.out === 0, `${gfx} ${sc.name}: todo pixel dos dois olhos dentro dos limites ${lim} (fora: ${g.out} de ${g.total}; faixa ${g.lo.toFixed(2)} a ${g.hi.toFixed(2)} px; a meio pixel da tela: ${(100 * g.atScreen / g.total).toFixed(1)} %)`);
      const err = g.rows.map((r) => Math.abs(r.medido - r.previsto)).sort((a, b) => a - b);
      const med = err.length ? err[err.length >> 1] : NaN, p90 = err.length ? err[Math.floor(err.length * 0.9)] : NaN;
      for (const k of ['perto', 'meio', 'longe', 'ceu']) {
        const rs = g.rows.filter((r) => r.faixa === k); if (!rs.length) { console.log(`     ${gfx} ${sc.name}: ${k}: nenhum ponto com textura`); continue; }
        const e = rs.map((r) => Math.abs(r.medido - r.previsto)).sort((a, b) => a - b);
        console.log(`     ${gfx} ${sc.name}: ${k}: ${rs.length} pontos, previsto ${rs.map((r) => r.previsto.toFixed(2)).slice(0, 4).join(' ')} … medido ${rs.map((r) => r.medido.toFixed(2)).slice(0, 4).join(' ')} …, erro mediano ${e[e.length >> 1].toFixed(2)} px, máximo ${e[e.length - 1].toFixed(2)} px`);
      }
      check(g.rows.length >= 4 && med <= 0.25 && p90 <= 1, `${gfx} ${sc.name}: disparidade medida = prevista (${g.rows.length} pontos, ${g.ambiguous} ambíguos fora; erro mediano ${med.toFixed(2)} px, 90 % ≤ ${p90.toFixed(2)} px)`);
      if (g.water) check(!Number.isFinite(c.info.f ?? Infinity), `${gfx} ${sc.name}: com água à vista o mais longe é o infinito (${g.water} pixels de água)`);
      // As duas câmeras têm o mesmo termo vertical por construção (tests/stereo.test.mjs): um erro vertical de verdade desloca
      // quase todos os pontos (o controle de uma linha abaixo desloca todos). Um ponto isolado numa linha vizinha é ruído do
      // casamento (folhagem com dither de cobertura, textura fina longe): passa com mediana 0, no máximo 1 ponto em 10 a uma
      // linha e nenhum além, contando só os pontos de linha definida (a linha 0 ao menos 15 % pior que a melhor; ao menos
      // metade dos pontos); cada ponto fora é listado para quem quiser olhar o par.
      const vs0 = vertOk(g.rows);
      check(vs0.ok, `${gfx} ${sc.name}: deslocamento vertical 0 (mediana ${vs0.med}; ${vs0.off} de ${vs0.det} pontos a uma linha${vs0.list})`);
      if (!controlled.has(gfx)) {
        // Controles negativos, uma vez por backend: a medida tem de reprovar um par errado com a mesma captura.
        controlled.add(gfx);
        const sw = geometry({ ...c0, left: c0.right, right: c0.left });
        const se = sw.rows.map((r) => Math.abs(r.medido - r.previsto)).sort((a, b) => a - b), sm = se.length ? se[se.length >> 1] : NaN;
        check(!(sw.rows.length >= 4 && sm <= 0.25), `${gfx} ${sc.name}: controle: olhos trocados reprovam a disparidade (${sw.rows.length} pontos, erro mediano ${sm.toFixed(2)} px)`);
        const down = new Uint8Array(c0.right.length); down.set(c0.right.subarray(0, c0.right.length - c0.w * 4), c0.w * 4);
        const vs = geometry({ ...c0, right: down }), vk = vertOk(vs.rows);
        check(vs.rows.length > 0 && !vk.ok && vk.med === 1, `${gfx} ${sc.name}: controle: o olho direito uma linha abaixo reprova o vertical, mediana +1 (${vk.off} de ${vk.det} pontos de linha definida com outra; mediana ${vk.med})`);
      }
      if (sc.name === 'noite-lua') {
        const m = disc(c0), inf = c0.info.K * c0.info.e * c0.info.invC;
        // Vertical até 0,25 px, como o horizontal: o centro do disco varia de captura para captura com o mesmo par e a mesma
        // cena (−0,04 a 0,09 px em 24 capturas na AMD, com as nuvens e sem elas, &cloud=0: rig/moon-cloud-probe.mjs), e 0,1 px
        // era mais justo que a própria medida. O vertical medido em pontos (acima) segue estrito.
        check(!!m && Math.abs(m.dx - inf) <= 0.25 && Math.abs(m.dy) <= 0.25, `${gfx} ${sc.name}: a Lua na paralaxe do infinito (${m ? `disco de ${m.n} px em (${m.x.toFixed(0)}, ${m.y.toFixed(0)}): ${m.dx.toFixed(2)} px, previsto ${inf.toFixed(2)} px; vertical ${m.dy.toFixed(2)} px` : 'disco não achado'})`);
      }
      const fp = finalPass(c, mode);
      check(fp.max <= 2 && fp.n1 / (c.w * c.h * 3) < 0.001, `${gfx} ${sc.name}: passe final ${mode === 'sbs' ? 'lado a lado = cada olho comprimido à metade' : 'anáglifo = matrizes de Dubois nos olhos'} (desvio máximo ${fp.max.toFixed(2)} níveis; acima de 1: ${fp.n1})`);
      writeFileSync(`shots/stereo_${gfx}_${sc.name}.json`, JSON.stringify({ info: c.info, w: c.w, h: c.h, rw: c.rw, rh: c.rh, limites: { fora: g.out, total: g.total, aTela: g.atScreen, min: g.lo, max: g.hi, agua: g.water }, ambiguos: g.ambiguous, pontos: g.rows, final: fp }, null, 1));
      check(await page.evaluate(() => window.__walk.errors.length === 0), `${gfx} ${sc.name}: sem erros de renderização`);
    } catch (e) { console.log(`FALHA ${gfx} ${sc.name}:`, e.message); ok = false; } finally {
      // finally: o "continue" de uma cena que não assentou também fecha o navegador (senão a página segue desenhando e
      // ocupa a GPU das cenas seguintes; medido na RTX 3060 em 2026-12-17)
      for (const l of logs.filter((l) => /pageerror|\[error\]/.test(l))) { console.log(l); ok = false; }
      if (browser) await browser.close();
    }
  }
}
// ---- Poeira e pólen em 3D ----
// Três partículas postas pelo teste numa cena parada (campo): uma à metade do ponto mais perto que o ajuste usa, uma dentro da
// transição e uma além dela. A primeira não pode decidir o ajuste (não escreve profundidade) nem ser desenhada (fica à frente
// do limite "para fora"); a do meio, menor; a última, inteira e visível nos dois olhos onde a previsão a põe.
// Em b2f8203 (a poeira escrevia profundidade e era desenhada inteira) as três primeiras conferências reprovam.
// As fotos e medidas da conferência da poeira numa página já parada (i0: o quadro assentado). Devolve tudo para as conferências.
async function specksShots(page, i0) {
  // Partícula k na direção da vista à distância z, deslocada na tela por (a, b)·z; o tamanho (raio) fixo em 2 cm. As outras
  // ficam com tamanho 0 durante a conferência: só as três do teste podem mudar entre as duas capturas.
  await page.evaluate(() => {
    const r = window.__walk.renderer, m = r.setByName.motes, o = m.update.bind(m);
    window.__twPut = {};
    m.update = (arr) => {
      const c = window.__walk.cam, B = r.basis;
      for (let k = 3; k * 8 < arr.length; k++) arr[k * 8 + 3] = 0;
      for (const [k, [z, a, b]] of Object.entries(window.__twPut)) for (let i = 0; i < 3; i++) {
        arr[k * 8 + i] = [c.ex, c.ey, c.ez][i] + B[6 + i] * z + B[i] * a * z + B[3 + i] * b * z;
        arr[k * 8 + 3] = 0.02;
      }
      o(arr);
    };
  });
  // O perto como o ajuste o usa: o menor das medidas de 3 s (a separação segue o mínimo do último segundo), mais longo que
  // o pulo de um quadro da grama no WebGL2 (~1,1 s).
  const nearOver = (ms) => page.evaluate(async (ms) => { const v = [], t0 = performance.now();
    while (performance.now() - t0 < ms) { await new Promise((r) => requestAnimationFrame(r)); const i = window.__walk.renderer.stereoInfo; if (i?.measured) v.push(i.n); }
    return v; }, ms);
  const nb = await nearOver(3000);
  const fade = i0.specks;
  const n0 = i0.n, zMid = (fade ? (fade.near + fade.full) / 2 : n0 * 1.04) + 0.02, zFar = Math.max(2.5, n0 * 1.6);
  const put = (p) => page.evaluate((p) => { window.__twPut = p; }, p);
  const bake = () => page.evaluate(() => { const l = window.__walk.renderer.low; return l ? `${Math.min(l.row, l.M)} de ${l.M}` : 'sem ciclo na CPU'; });
  const shot = async () => { await settle(page, true); await page.waitForTimeout(8000); const b = await bake(); const c = await capture(page); c.bake = b; return c; };   // o ajuste converge (1 s) antes da foto
  await put({ 0: [n0 / 2, 0.25, 0.02], 1: [zMid, 0, -0.1], 2: [zFar, -0.25, 0.05] });
  const c1 = await shot(), na = await nearOver(3000), mb = Math.min(...nb), ma = Math.min(...na);
  const fitOk = nb.length >= 3 && na.length >= 3 && Math.abs(ma - mb) <= 0.005 * mb;
  const sz = await page.evaluate(() => { const d = window.__walk.renderer.setByName.motes.drawn; return d ? [d[3], d[11], d[19]] : null; });
  // Onde cada partícula cai em cada olho (px da captura), pelas matrizes dos olhos deste quadro.
  const proj = await page.evaluate(([w, h]) => {
    const r = window.__walk.renderer, st = r.st, c = window.__walk.cam, B = r.basis;
    return Object.entries(window.__twPut).map(([, [z, a, b]]) => {
      const p = [0, 1, 2].map((i) => [c.ex, c.ey, c.ez][i] + B[6 + i] * z + B[i] * a * z + B[3 + i] * b * z);
      return [0, 1].map((k) => { const v = st.vp[k], q = [0, 1, 3].map((i) => v[i] * p[0] + v[4 + i] * p[1] + v[8 + i] * p[2] + v[12 + i]); return [(q[0] / q[2] * 0.5 + 0.5) * w, (0.5 - q[1] / q[2] * 0.5) * h]; });
    });
  }, [c1.w, c1.h]);
  await put({ 0: [-5, 0, 0], 1: [zMid, 0, -0.1], 2: [-5, 0, 0] });   // a primeira e a última para trás dos olhos; a do meio fica
  // As duas fotos só se comparam desenhadas com o mesmo par (o mesmo perto, a mesma separação e o mesmo plano): qualquer
  // diferença no par desloca as bordas por uma fração de pixel e muda níveis perto da partícula. Até 6 fotos.
  const samePair = (a, b) => a.n === b.n && Math.abs(a.e - b.e) <= 1e-6 * a.e && Math.abs(a.invC - b.invC) <= 1e-6 * Math.abs(a.invC);
  let c2 = await shot(), tries = 1;
  while (tries < 6 && !samePair(c1.info, c2.info)) { tries++; await page.waitForTimeout(500); c2 = await capture(page); c2.bake = await bake(); }
  return { nb, na, mb, ma, fade, n0, sz, proj, c1, c2, tries, samePair, fitOk, pairOk: samePair(c1.info, c2.info) };
}

async function specksCheck(gfx) {
  // Uma página por carga, até 3: no WebGL2 há cargas em que o campo parado não fica parado (a grama, como nas cenas acima):
  // ou não assenta, ou as duas fotos nunca saem com o mesmo par. Outra página só quando a partícula deixou o ajuste igual
  // (então o par que muda é o da cena); se ela muda o ajuste, a falha é dela e fica nesta página.
  let browser = null, page, logs = [], i0 = null, loads = 0, R = null;
  try {
    for (;;) {
      loads++;
      ({ browser, page, logs } = await openPage({ query: `?gfx=${gfx}&nostart=1&fixed=1&stereo=sbs&t=11`, width: W, height: H }));
      await waitReady(page);
      await page.evaluate(() => window.__walk.setTrailIndex(Math.floor(window.__walk.trailLen * 0.55)));
      await page.evaluate(() => { window.__twFreeze = true; });
      i0 = await settle(page, true);
      R = i0 ? await specksShots(page, i0) : null;
      if ((R && (R.pairOk || !R.fitOk)) || loads >= 3) break;
      console.log(`     ${gfx} poeira: página ${loads}: ${i0 ? `o ajuste igual, mas as duas fotos sem o mesmo par em ${R.tries} fotos (perto ${R.c1.info.n.toFixed(4)} e ${R.c2.info.n.toFixed(4)} m)` : 'a cena parada não assentou'}; outra página`);
      for (const l of logs.filter((l) => /pageerror|\[error\]/.test(l))) { console.log(l); ok = false; }
      await browser.close(); browser = null;
    }
    check(!!i0, `${gfx} poeira: a cena parada assentou antes das partículas do teste (páginas: ${loads})`);
    if (!i0) return;
    const { nb, na, mb, ma, fade, n0, sz, proj, c1, c2, tries, samePair } = R;
    check(!!fade && fade.near > 0 && fade.full > fade.near, `${gfx} poeira: o quadro diz a distância e a largura da transição (${fade ? `${fade.near.toFixed(3)} m a ${fade.full.toFixed(3)} m` : 'nada'})`);
    check(R.fitOk, `${gfx} poeira: uma partícula a ${(n0 / 2).toFixed(2)} m não muda o ajuste (o menor perto de 3 s de medidas: ${mb.toFixed(3)} m antes, em ${nb.length}; ${ma.toFixed(3)} m depois, em ${na.length})`);
    check(!!sz && sz[0] === 0 && sz[1] > 0 && sz[1] < 0.02 && Math.abs(sz[2] - 0.02) < 1e-6, `${gfx} poeira: tamanhos enviados à GPU: antes do perto 0, na transição entre 0 e inteiro, além inteiro (${sz ? sz.map((x) => x.toFixed(4)).join(', ') + ' m' : 'nenhum: a poeira não passa pela redução'})`);
    const diff = (A, Bm, [x, y], R) => {
      let max = 0, sx = 0, sy = 0, sw = 0;
      for (let j = Math.max(0, Math.floor(y - R)); j <= Math.min(c1.h - 1, Math.ceil(y + R)); j++) for (let i = Math.max(0, Math.floor(x - R)); i <= Math.min(c1.w - 1, Math.ceil(x + R)); i++) {
        if ((i - x) ** 2 + (j - y) ** 2 > R * R) continue;
        const o = (j * c1.w + i) * 4, d = Math.max(...[0, 1, 2].map((ch) => Math.abs(A[o + ch] - Bm[o + ch])));
        max = Math.max(max, d); if (d > 8) { sx += (i + 0.5) * d; sy += (j + 0.5) * d; sw += d; }   // centro do pixel
      }
      return { max, cx: sw ? sx / sw : NaN, cy: sw ? sy / sw : NaN };
    };
    const eyes = [[c1.left, c2.left], [c1.right, c2.right]];
    const near = eyes.map(([a, b], k) => diff(a, b, proj[0][k], 40)), far = eyes.map(([a, b], k) => diff(a, b, proj[2][k], 14));
    check(samePair(c1.info, c2.info) && near.every((d) => d.max <= 4), `${gfx} poeira: a partícula à frente do perto não aparece em nenhum olho (diferença máxima ${near.map((d) => d.max).join(' e ')} níveis num raio de 40 px; o mesmo par nas duas fotos: ${samePair(c1.info, c2.info) ? 'sim' : 'não'}, em ${tries} foto(s); perto ${c1.info.n.toFixed(4)} e ${c2.info.n.toFixed(4)} m; sombra do relevo: linha ${c1.bake} e ${c2.bake})`);
    check(far.every((d, k) => d.max >= 24 && Math.hypot(d.cx - proj[2][k][0], d.cy - proj[2][k][1]) <= 2), `${gfx} poeira: a partícula além da transição aparece nos dois olhos onde a previsão a põe (${far.map((d, k) => `${k ? 'direito' : 'esquerdo'}: ${d.max} níveis, centro (${d.cx.toFixed(1)}, ${d.cy.toFixed(1)}) previsto (${proj[2][k][0].toFixed(1)}, ${proj[2][k][1].toFixed(1)})`).join('; ')})`);
    check(await page.evaluate(() => window.__walk.errors.length === 0), `${gfx} poeira: sem erros de renderização`);
  } catch (e) { console.log(`FALHA ${gfx} poeira:`, e.message); ok = false; } finally {
    for (const l of logs.filter((l) => /pageerror|\[error\]/.test(l))) { console.log(l); ok = false; }
    if (browser) await browser.close();
  }
}
if (!only || only.includes('poeira')) for (const gfx of wanted) await specksCheck(gfx);

process.exit(ok ? 0 : 1);
