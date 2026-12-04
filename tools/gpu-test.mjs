// Teste de fumaça de renderização nos dois backends (WebGPU e WebGL2): carrega a página, espera ficar
// pronta e verifica (1) backend esperado, (2) nenhum erro de GPU/shader, (3) imagem não é vazia nem preta.
// Uso: node tools/gpu-test.mjs [gpu] [gl]   (sem argumentos testa os dois)
import { openPage, waitReady } from './lib.mjs';

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ['gpu', 'gl'];
let failed = 0;
for (const gfx of wanted) {
  const expect = gfx === 'gl' ? 'webgl2' : 'webgpu';
  const { browser, page, logs } = await openPage({ query: `?gfx=${gfx}&nostart=1&fixed=1&pose=-1250,905,-140,-4&t=10`, width: 960, height: 540 });
  try {
    await waitReady(page);
    await page.waitForTimeout(2500);
    const backend = await page.evaluate(() => window.__walk.backend ?? 'webgpu');
    const errors = await page.evaluate(() => window.__walk.errors);
    const png = await page.screenshot();
    const stats = await page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d'); c.drawImage(bmp, 0, 0);
      const d = c.getImageData(0, 0, bmp.width, bmp.height).data; let s = 0, s2 = 0; const n = d.length / 4;
      for (let i = 0; i < d.length; i += 4) { const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; s += l; s2 += l * l; }
      const m = s / n; return { mean: m, std: Math.sqrt(s2 / n - m * m) };
    }, png.toString('base64'));
    const problems = [];
    if (backend !== expect) problems.push(`backend ${backend} ≠ ${expect}`);
    if (errors.length) problems.push('erros: ' + errors.join('; '));
    if (stats.mean < 15 || stats.std < 12) problems.push(`imagem suspeita (média ${stats.mean.toFixed(1)}, desvio ${stats.std.toFixed(1)})`);
    for (const l of logs.filter((l) => /\[(error|pageerror)\]/.test(l))) problems.push(l);
    console.log(problems.length ? `FALHOU ${gfx}: ${problems.join(' | ')}` : `ok ${gfx} (${backend}; média ${stats.mean.toFixed(0)}, desvio ${stats.std.toFixed(0)})`);
    if (problems.length) failed++;
  } catch (e) { console.log(`FALHOU ${gfx}: ${e.message}`); failed++; }
  await browser.close();
}
process.exit(failed ? 1 : 0);
