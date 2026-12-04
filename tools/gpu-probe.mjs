// Diagnóstico: informa se o Chromium tem WebGPU e qual adaptador usa.
import { chromium } from 'playwright-core';
const args = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-unsafe-webgpu', ...args] });
const p = await b.newPage();
await p.route('http://localhost/', r => r.fulfill({ contentType: 'text/html', body: '<html></html>' }));
await p.goto('http://localhost/');
console.log(await p.evaluate(async () => {
  if (!navigator.gpu) return 'navigator.gpu ausente';
  const a = await navigator.gpu.requestAdapter();
  return a ? JSON.stringify({ vendor: a.info.vendor, arch: a.info.architecture, desc: a.info.description, fallback: a.isFallbackAdapter }) : 'sem adaptador';
}));
await b.close();
