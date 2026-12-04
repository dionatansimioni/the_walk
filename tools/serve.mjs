// Servidor estático para testar na rede local. HTTPS com certificado autoassinado, porque o
// WebGPU exige contexto seguro (http://IP-da-rede não expõe navigator.gpu).
// Uso: node tools/serve.mjs [porta=9443] [host=0.0.0.0]   — serve apenas dist/ (somente leitura).
import https from 'node:https';
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { join, resolve, extname } from 'node:path';

const port = +(process.argv[2] || 9443), host = process.argv[3] || '0.0.0.0';
const root = resolve('dist'), certDir = resolve('.certs');
const ips = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
if (!existsSync(join(certDir, 'key.pem'))) {
  mkdirSync(certDir, { recursive: true });
  const san = ['DNS:localhost', 'IP:127.0.0.1', ...ips.map((a) => 'IP:' + a)].join(',');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=the-walk-dev',
    '-addext', 'subjectAltName=' + san, '-keyout', join(certDir, 'key.pem'), '-out', join(certDir, 'cert.pem')], { stdio: 'ignore' });
}
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const handler = (req, res) => {
  const url = new URL(req.url, 'https://x').pathname;
  const file = resolve(root, '.' + (url === '/' ? '/index.html' : url));
  if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404).end('404'); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(file));
};
https.createServer({ key: readFileSync(join(certDir, 'key.pem')), cert: readFileSync(join(certDir, 'cert.pem')) }, handler)
  .listen(port, host, () => { console.log(`HTTPS em ${host}:${port}`); for (const a of ips) console.log(`  https://${a}:${port}/`); });
