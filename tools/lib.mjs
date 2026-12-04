// Utilidades compartilhadas pelas ferramentas de captura/desempenho (Playwright + Chromium com WebGPU).
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';

export const GPU_ARGS = ['--no-sandbox', '--enable-unsafe-webgpu', '--enable-webgpu-developer-features',
  '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist', '--disable-vsync', '--disable-frame-rate-limit'];

export async function openPage({ query = '', width = 1920, height = 1080, args = GPU_ARGS, file = 'dist/index.html' } = {}) {
  const browser = await chromium.launch({ headless: true, args });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  const html = readFileSync(file, 'utf8');
  await page.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('http://localhost/index.html' + query);
  return { browser, page, logs };
}

export async function waitReady(page, timeout = 120000) {
  await page.waitForFunction(() => window.__walk?.ready || window.__walkError, null, { timeout });
  const err = await page.evaluate(() => window.__walkError);
  if (err) throw new Error(err);
}
