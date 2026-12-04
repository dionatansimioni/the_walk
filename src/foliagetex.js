// Texturas de folhagem geradas proceduralmente (sem arquivos): cartões de ramos com alfa.
// Camadas: 0 abeto (ramo com agulhas), 1 lariço (tufos macios), 2 arbusto (folhas ovais), 3 samambaia.
import { rng } from './math.js';

export const FOLIAGE_SIZE = 1024, FOLIAGE_LAYERS = 4;
export const FOL = { SPRUCE: 0, LARCH: 1, SHRUB: 2, FERN: 3 };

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
export async function makeFoliage() {
  const S = FOLIAGE_SIZE, painters = [paintSpruce, paintLarch, paintShrub, paintFern], out = [];
  for (let l = 0; l < FOLIAGE_LAYERS; l++) {
    const cv = new OffscreenCanvas(S, S), c = cv.getContext('2d');
    painters[l](c, S, rng(1234 + l * 77));
    const chain = [await createImageBitmap(cv, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })];
    for (let s = S >> 1; s >= 1; s >>= 1) chain.push(await createImageBitmap(chain[chain.length - 1], { resizeWidth: s, resizeHeight: s, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    out.push(chain);
  }
  return out;
}
