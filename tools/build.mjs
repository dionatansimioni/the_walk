// Empacota src/ em UM único index.html autocontido (dist/index.html), sem dependências externas.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const dev = process.argv.includes('--dev');
const wgslMin = {
  name: 'wgsl-min',
  setup(b) {
    b.onLoad({ filter: /\.wgsl$/ }, (a) => {
      let s = readFileSync(a.path, 'utf8');
      if (!dev) {
        s = s.replace(/\/\/[^\n]*/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n').replace(/^ /gm, '');
      }
      return { contents: `export default ${JSON.stringify(s)};`, loader: 'js' };
    });
  },
};
const out = await build({
  entryPoints: ['src/main.js'], bundle: true, write: false, format: 'iife', target: 'chrome120',
  minify: !dev, sourcemap: false, plugins: [wgslMin], legalComments: 'none',
  loader: { '.z': 'binary', '.jpg': 'binary', '.png': 'binary', '.bin': 'binary', '.opus': 'binary' },   // dados do mundo embutidos como Uint8Array (base64 no HTML)
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/template.html', 'utf8').replace('/*__SCRIPT__*/', () => js);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html);
const size = statSync('dist/index.html').size;
console.log(`dist/index.html: ${(size / 1024).toFixed(1)} KB (gzip ${(gzipSync(html).length / 1024).toFixed(1)} KB)`);
