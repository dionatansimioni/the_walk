// Baixa áudios da Wikimedia Commons, só se a licença for CC0/domínio público. Uso: node tools/fetch-commons-audio.mjs "File:Nome.ogg" ...
import { writeFileSync } from 'node:fs';
const H = { 'User-Agent': 'the-walk-asset-fetch/1.0 (CC0 audio download script)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) { for (let i = 0; i < 6; i++) { const r = await fetch(url, { headers: H }); if (r.ok) return r; await sleep(4000 * (i + 1)); } throw new Error('falha: ' + url); }
for (const title of process.argv.slice(2)) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({ action: 'query', titles: title, prop: 'imageinfo', iiprop: 'url|extmetadata', format: 'json' }).forEach(([k, v]) => u.searchParams.set(k, v));
  const page = Object.values((await (await get(u)).json()).query.pages)[0], ii = page.imageinfo?.[0];
  if (!ii) { console.log('não encontrado:', title); continue; }
  const lic = ii.extmetadata.LicenseShortName?.value ?? '?', by = (ii.extmetadata.Artist?.value ?? '').replace(/<[^>]+>/g, '');
  console.log(title, '|', lic, '|', by);
  if (!/^(CC0|Public domain|PD)/i.test(lic)) { console.log('  → licença não é CC0/PD, ignorado'); continue; }
  const name = title.replace(/^File:/, '').replace(/[^A-Za-z0-9._-]+/g, '_');
  writeFileSync(`data/audio/${name}`, Buffer.from(await (await get(ii.url)).arrayBuffer()));
  console.log('  ok data/audio/' + name); await sleep(2500);
}
