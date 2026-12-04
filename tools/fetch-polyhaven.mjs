// Baixa modelos CC0 da Poly Haven (https://polyhaven.com, licença CC0) para data/ph/<id>/ (ignorado pelo git).
// Uso: node tools/fetch-polyhaven.mjs fern_02 dead_tree_trunk [--skip-bin-over=50]   (limite em MB; padrão 60)
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2), ids = args.filter((a) => !a.startsWith('--'));
const limitMB = +(args.find((a) => a.startsWith('--skip-bin-over='))?.split('=')[1] ?? 60);
for (const id of ids) {
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  const g = files.gltf['1k'].gltf, out = join('data/ph', id);
  const list = [[g.url, `${id}.gltf`], ...Object.entries(g.include).map(([rel, v]) => [v.url, rel, v.size])];
  const alpha = files.blend?.['1k']?.blend?.include?.[`textures/${id}_alpha_1k.png`];   // o glTF perde o alfa: baixa o mapa à parte
  if (alpha) list.push([alpha.url, `${id}_alpha_1k.png`, alpha.size]);
  for (const [url, rel, size] of list) {
    if (size && size > limitMB * 1e6) { console.log('pulando (grande):', rel, (size / 1e6).toFixed(0), 'MB'); continue; }
    const dst = join(out, rel); if (existsSync(dst)) continue;
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, Buffer.from(await (await fetch(url)).arrayBuffer()));
    console.log('ok', dst);
  }
}
