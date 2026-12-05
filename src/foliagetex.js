// Texturas de folhagem geradas proceduralmente (sem arquivos): cartões de ramos com alfa.
// Camadas: 0 abeto (ramo com agulhas), 1 lariço (tufos macios), 2 arbusto (folhas ovais), 3 samambaia.
import { rng } from './math.js';

export const FOLIAGE_SIZE = 1024, FOLIAGE_LAYERS = 5;
export const FOL = { SPRUCE: 0, LARCH: 1, SHRUB: 2, FERN: 3, GRASS: 4 };
/** Camada 4: faixa superior = tufos fotográficos (v 0..0.258); abaixo, lâminas reais (assets/tex/grass_blades.jpg, y 264..1024). Retângulos (x, y, w, h) dos tufos em pixels. */
export const CLUMPS = [[205, 10, 300, 150], [605, 15, 230, 115], [30, 135, 125, 125], [250, 145, 270, 115], [590, 125, 220, 135]];
/** Retângulos UV (u0, v0, u1, v1) de trechos limpos de lâmina para texturizar as folhas da grama. */
export const BLADE_UV = [[0.363, 0.452, 0.402, 0.808], [0.912, 0.484, 0.942, 0.928]];

const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

/** Ramo de abeto: caule central (v: 0 = ponta, 1 = base), ramos laterais caídos, cobertos de agulhas finas. */
function paintSpruce(c, S, r) {
  const stem = (t) => [S * (0.5 + 0.015 * Math.sin(t * 5)), S * (0.02 + 0.96 * t)];
  c.lineCap = 'round';
  c.strokeStyle = hsl(28, 30, 16); c.lineWidth = 7; c.beginPath(); c.moveTo(...stem(0)); for (let t = 0; t <= 1; t += 0.05) c.lineTo(...stem(t)); c.stroke();
  const needles = (x0, y0, dx, dy, len, density, scale) => {         // agulhas ao longo de um raminho
    for (let k = 0; k < density; k++) {
      const t = r(), x = x0 + dx * len * t, y = y0 + dy * len * t, side = r() < 0.5 ? -1 : 1;
      const base = Math.atan2(dy, dx), a = base + side * (0.55 + 0.5 * r()), l = (6.5 + 5.5 * r()) * scale * (1 - 0.3 * t);
      const lit = 15 + 18 * r() + 14 * t;
      c.strokeStyle = hsl(116 + 16 * r(), 34 + 14 * r(), lit); c.lineWidth = 1.15 * scale + r() * 0.5;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    }
  };
  for (let i = 0; i < 34; i++) {
    const t = 0.04 + 0.94 * (i / 34), [sx, sy] = stem(t);
    for (const side of [-1, 1]) {
      const reach = S * 0.46 * Math.sin(Math.PI * Math.min(1, 0.18 + 0.88 * t)) * (0.85 + 0.3 * r());
      const ang = side * (1.05 + 0.35 * r()), dx = Math.sin(ang) * 0.9, dy = Math.cos(ang) * 0.55 + 0.35;
      const ex = sx + dx * reach, ey = sy + dy * reach * 0.5;
      c.strokeStyle = hsl(120, 36, 15 + 7 * r(), 0.94); c.lineWidth = 30 * (1 - 0.45 * t) + 6; c.lineCap = 'round';       // massa de agulhas
      c.beginPath(); c.moveTo(sx, sy); c.quadraticCurveTo(sx + dx * reach * 0.5, sy + dy * reach * 0.1, ex, ey); c.stroke();
      c.strokeStyle = hsl(30, 28, 15); c.lineWidth = 3.4; c.beginPath(); c.moveTo(sx, sy); c.quadraticCurveTo(sx + dx * reach * 0.5, sy + dy * reach * 0.1, ex, ey); c.stroke();
      needles(sx, sy, ex - sx, ey - sy, 1, 170, 1);
    }
  }
  needles(stem(0)[0], stem(0)[1], 0, S * 0.5, 1, 300, 1.2);
  for (let k = 0; k < 520; k++) {                                     // agulhas sobre o caule
    const t = r(), [x, y] = stem(t), a = (r() - 0.5) * 2.4 + Math.PI / 2, l = 7 + 6 * r();
    c.strokeStyle = hsl(120, 28, 11 + 14 * r()); c.lineWidth = 1.3; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
  }
}

// Retângulos (x, y, largura, altura) dos ramos fotográficos no recorte assets/tex/twigs.jpg (Poly Haven, CC0).
const TWIGS = [[5, 5, 245, 280], [480, 0, 290, 340], [125, 370, 345, 385], [460, 425, 330, 385]];

/** Converte o recorte (fundo preto) em um canvas com alfa a partir da luminância máxima. */
function twigSheet(bmp, shade) {
  const cv = new OffscreenCanvas(bmp.width, bmp.height), c = cv.getContext('2d', { willReadFrequently: true });
  c.drawImage(bmp, 0, 0);
  const im = c.getImageData(0, 0, bmp.width, bmp.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const m = Math.max(d[i], d[i + 1], d[i + 2]) / 255;
    d[i + 3] = Math.max(0, Math.min(1, (m - 0.05) / 0.12)) * 255;
    d[i] *= shade[0]; d[i + 1] *= shade[1]; d[i + 2] *= shade[2];
  }
  c.putImageData(im, 0, 0);
  return cv;
}

/** Ramo de abeto com ramilhetes FOTOGRÁFICOS reais: caule central e ramilhetes em espinha de peixe, de cada lado. */
function paintSpruceReal(c, S, r, sheet) {
  c.lineCap = 'round';
  c.strokeStyle = hsl(28, 28, 14); c.lineWidth = 6; c.beginPath(); c.moveTo(S * 0.5, S * 0.02); c.lineTo(S * 0.5, S * 0.98); c.stroke();
  const put = (x, y, theta, size, flip) => {
    const [sx, sy, w, h] = TWIGS[Math.floor(r() * TWIGS.length)], k = size / h;
    c.save(); c.translate(x, y); c.rotate(theta); c.scale(flip * k, k);
    c.drawImage(sheet, sx, sy, w, h, -w / 2, -h, w, h);
    c.restore();
  };
  const N = 22;
  for (let i = N - 1; i >= 0; i--) {
    const t = 0.1 + 0.88 * (i / N), y = S * t, reach = S * (0.20 + 0.24 * Math.sin(Math.PI * Math.min(1, 0.18 + 0.85 * t)));
    for (const side of [-1, 1]) put(S * 0.5, y, side * (0.95 + 0.4 * r()), reach * (0.85 + 0.3 * r()), side);
  }
  put(S * 0.5, S * 0.26, 0, S * 0.3, r() < 0.5 ? 1 : -1);          // ponta
}

// Folhas fotográficas (Poly Haven periwinkle_plant, CC0) no recorte assets/tex/leaves.jpg: retângulos (x, y, w, h).
const LEAVES = [[38, 35, 70, 70], [100, 120, 170, 85], [490, 65, 170, 85], [480, 270, 185, 100], [455, 675, 200, 100], [240, 818, 275, 172], [510, 815, 280, 178], [40, 230, 108, 190], [800, 38, 80, 68]];

/** Arbusto com folhas fotográficas reais: galhos finos com folhas de tamanhos variados. */
function paintShrubReal(c, S, r, sheet) {
  c.lineCap = 'round';
  const stem = (x0, y0, x1, y1, w) => { c.strokeStyle = hsl(26, 30, 17); c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
  stem(S * 0.5, S * 0.02, S * 0.5, S * 0.98, 6);
  const leaf = (x, y, ang, len) => {
    const [sx, sy, w, h] = LEAVES[Math.floor(r() * LEAVES.length)], k = len / Math.max(w, h);
    c.save(); c.translate(x, y); c.rotate(ang); c.scale(k, k * (r() < 0.5 ? 1 : -1)); c.drawImage(sheet, sx, sy, w, h, -w * 0.15, -h / 2, w, h); c.restore();
  };
  for (let i = 0; i < 26; i++) {
    const t = 0.05 + 0.9 * (i / 26), y = S * t, reach = S * (0.14 + 0.2 * Math.sin(Math.PI * Math.min(1, 0.2 + 0.85 * t)));
    for (const side of [-1, 1]) {
      const a = side > 0 ? -0.9 - 0.4 * r() : Math.PI + 0.9 + 0.4 * r(), ex = S * 0.5 + Math.cos(a) * reach, ey = y + Math.sin(a) * reach;
      stem(S * 0.5, y, ex, ey, 2.2);
      for (let k = 0; k < 3; k++) { const u = (k + 1) / 3; leaf(S * 0.5 + (ex - S * 0.5) * u, y + (ey - y) * u, a + (r() - 0.5) * 1.1, S * (0.10 + 0.07 * r())); }
    }
  }
  leaf(S * 0.5, S * 0.04, -Math.PI / 2, S * 0.16);
}

/** Lariço: tufos de agulhas macias saindo de gemas ao longo do ramo (verde claro e fresco). */
function paintLarch(c, S, r) {
  c.lineCap = 'round';
  c.strokeStyle = hsl(30, 30, 20); c.lineWidth = 8; c.beginPath(); c.moveTo(S * 0.5, S * 0.02); c.lineTo(S * 0.5, S * 0.98); c.stroke();
  const tuft = (x, y, ang) => {
    for (let k = 0; k < 90; k++) {
      const a = ang + (r() - 0.5) * 1.7, l = 9 + 9 * r();
      c.strokeStyle = hsl(84 + 18 * r(), 36 + 12 * r(), 22 + 16 * r()); c.lineWidth = 1.1 + r() * 0.4;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    }
  };
  for (let i = 0; i < 30; i++) {
    const t = 0.04 + 0.94 * (i / 30), y = S * t, side = i % 2 ? 1 : -1, reach = S * 0.4 * Math.sin(Math.PI * Math.min(1, 0.2 + 0.85 * t)) * (0.8 + 0.4 * r());
    const ex = S * 0.5 + side * reach, ey = y + reach * 0.3;
    c.strokeStyle = hsl(88, 40, 22, 0.9); c.lineWidth = 26; c.beginPath(); c.moveTo(S * 0.5, y); c.quadraticCurveTo(S * 0.5 + side * reach * 0.5, y + reach * 0.05, ex, ey); c.stroke();
    c.strokeStyle = hsl(30, 26, 22); c.lineWidth = 2.4; c.beginPath(); c.moveTo(S * 0.5, y); c.quadraticCurveTo(S * 0.5 + side * reach * 0.5, y + reach * 0.05, ex, ey); c.stroke();
    for (let k = 0; k < 7; k++) { const u = (k + 1) / 7; tuft(S * 0.5 + (ex - S * 0.5) * u, y + (ey - y) * u, side > 0 ? 0.3 : Math.PI - 0.3); }
  }
}

/** Ramo de arbusto/rododendro: folhas ovais brilhantes com nervura central, em pares. */
function paintShrub(c, S, r) {
  c.strokeStyle = hsl(28, 30, 18); c.lineWidth = 4; c.lineCap = 'round';
  c.beginPath(); c.moveTo(S * 0.5, S * 0.02); c.lineTo(S * 0.5, S * 0.98); c.stroke();
  const leaf = (x, y, ang, len) => {
    c.save(); c.translate(x, y); c.rotate(ang);
    const g = c.createLinearGradient(0, 0, len, 0), h = 100 + 16 * r(), l = 20 + 14 * r();
    g.addColorStop(0, hsl(h, 38, l - 10)); g.addColorStop(1, hsl(h + 6, 42, l + 2));
    c.fillStyle = g; c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(len * 0.25, -len * 0.42, len * 0.75, -len * 0.38, len, 0); c.bezierCurveTo(len * 0.75, len * 0.38, len * 0.25, len * 0.42, 0, 0); c.fill();
    c.strokeStyle = hsl(h + 20, 40, l + 22, 0.8); c.lineWidth = 1.4; c.beginPath(); c.moveTo(0, 0); c.lineTo(len * 0.92, 0); c.stroke();
    c.restore();
  };
  for (let i = 0; i < 16; i++) {
    const y = S * (0.08 + 0.86 * (i / 16)), len = S * (0.2 + 0.1 * Math.sin(Math.PI * (i / 16))) * (0.85 + 0.3 * r());
    leaf(S * 0.5, y, -0.95 - 0.35 * r(), len); leaf(S * 0.5, y + 6, Math.PI + 0.95 + 0.35 * r(), len);
  }
  leaf(S * 0.5, S * 0.02, -Math.PI / 2, S * 0.2);
}

/** Samambaia: raque central e pínulas finas que diminuem para a ponta. */
function paintFern(c, S, r) {
  c.lineCap = 'round';
  c.strokeStyle = hsl(95, 30, 24); c.lineWidth = 5; c.beginPath(); c.moveTo(S * 0.5, S * 0.02); c.lineTo(S * 0.5, S * 0.98); c.stroke();
  for (let i = 0; i < 44; i++) {
    const t = 0.03 + 0.95 * (i / 44), y = S * t, len = S * 0.46 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + 0.94 * t)), 0.7) * (0.9 + 0.2 * r());
    for (const side of [-1, 1]) {
      const ex = S * 0.5 + side * len, ey = y + len * 0.28, h = 92 + 16 * r(), l = 16 + 14 * r();
      c.strokeStyle = hsl(h, 50, l); c.lineWidth = 3.4; c.beginPath(); c.moveTo(S * 0.5, y); c.lineTo(ex, ey); c.stroke();
      c.strokeStyle = hsl(h + 6, 42, l + 8); c.lineWidth = 1.2;
      for (let k = 1; k <= 7; k++) {                                   // pínulas menores ao longo do eixo
        const u = k / 7.5, px = S * 0.5 + (ex - S * 0.5) * u, py = y + (ey - y) * u, pl = len * 0.22 * (1 - u * 0.6);
        c.beginPath(); c.moveTo(px, py); c.lineTo(px + side * 2, py - pl); c.moveTo(px, py); c.lineTo(px - side * 2, py + pl); c.stroke();
      }
    }
  }
}

/** Gera as camadas e a cadeia de mips: [camada][mip] de ImageBitmap. Só no navegador (OffscreenCanvas). */
export async function makeFoliage(twigsBytes = null, fernBytes = null, leavesBytes = null, grassBytes = null) {
  const S = FOLIAGE_SIZE, painters = [paintSpruce, paintLarch, paintShrub, paintFern], out = [];
  let sheet = null;
  if (twigsBytes) sheet = twigSheet(await createImageBitmap(new Blob([twigsBytes], { type: 'image/jpeg' })), [0.95, 1.0, 0.82]);
  if (fernBytes) {                                   // samambaia real: a própria malha importada recorta a silhueta
    const fb = await createImageBitmap(new Blob([fernBytes], { type: 'image/png' }));
    painters[3] = (c, S2) => { c.drawImage(fb, 0, 0, S2, S2); };
  }
  if (leavesBytes) {
    const lsheet = twigSheet(await createImageBitmap(new Blob([leavesBytes], { type: 'image/jpeg' })), [0.5, 0.66, 0.4]);
    painters[2] = (c, S2, r) => paintShrubReal(c, S2, r, lsheet);
  }
  if (grassBytes) {                                   // tufos e lâminas fotográficos de grama (Poly Haven grass_medium_01/02)
    const [cb, bb] = await Promise.all([createImageBitmap(new Blob([grassBytes.clumps], { type: 'image/jpeg' })), createImageBitmap(new Blob([grassBytes.blades], { type: 'image/jpeg' }))]);
    const cs = twigSheet(cb, [0.66, 0.78, 0.38]), bs = twigSheet(bb, [0.8, 0.95, 0.62]);
    painters[4] = (c, S2) => { c.drawImage(cs, 0, 0); c.drawImage(bs, 0, 264, S2, S2 - 264); };
  } else painters[4] = () => {};
  if (sheet) {
    painters[0] = (c, S2, r) => paintSpruceReal(c, S2, r, sheet);
    const bmp = await createImageBitmap(new Blob([twigsBytes], { type: 'image/jpeg' }));   // lariço: os mesmos ramilhetes, em verde-amarelado claro e fresco
    const lar = twigSheet(bmp, [1.0, 1.12, 0.5]);
    painters[1] = (c, S2, r) => paintSpruceReal(c, S2, r, lar);
  }
  for (let l = 0; l < FOLIAGE_LAYERS; l++) {
    const cv = new OffscreenCanvas(S, S), c = cv.getContext('2d');
    painters[l](c, S, rng(1234 + l * 77));
    const chain = [await createImageBitmap(cv, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })];
    for (let s = S >> 1; s >= 1; s >>= 1) chain.push(await createImageBitmap(chain[chain.length - 1], { resizeWidth: s, resizeHeight: s, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    out.push(chain);
  }
  return out;
}
