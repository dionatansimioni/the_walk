// Gerador de tufos de grama/flores na CPU para o renderizador WebGL2 (sem compute shaders).
// Grade de células ancorada no mundo (os tufos não "nadam" quando a lista é refeita) e gerada
// em faixas de linhas por quadro, com buffer duplo: o desenho usa sempre uma lista completa.
import { heightAt, trailAt, forestAt, WATER_LEVEL, LAKE, WORLD } from './terrain.js';

export const GRASS_SPACING = 0.20;
export const GRASS_RADIUS = 36;
export const TUFT_FLOATS = 8;                 // pos.xyz, altura | cor rgb, semente

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash(ix, iz, salt) {                 // hash inteiro de célula → [0,1)
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Densidade de grama 0..1 (versão sem ruído do material do terreno). */
export function grassDensity(h, ny, trail, forest, lakeD = 1e9, veg = 1) {
  const slope = 1 - ny;
  const rock = smooth(0.42, 0.75, slope * 1.7 + (h - 3000) / 900);
  const shore = lakeD < LAKE.r + 6 ? 1 - smooth(0, 2.2, h - WATER_LEVEL) : 0;
  return (1 - rock) * (1 - smooth(2650, 2950, h)) * (0.42 + 0.58 * veg) * (1 - smooth(0.1, 0.8, trail)) * (1 - shore) * (1 - forest * 0.75);
}

export class GrassGen {
  constructor(data, maxTufts = 40000, rgb = null) {
    this.data = data; this.max = maxTufts; this.rgb = rgb;
    this.front = new Float32Array(maxTufts * TUFT_FLOATS); this.back = new Float32Array(maxTufts * TUFT_FLOATS);
    this.frontCount = 0; this.count = 0;
    this.cx = 1e9; this.cz = 1e9;               // centro da geração em curso/última
    this.S = Math.ceil(2 * GRASS_RADIUS / GRASS_SPACING) + 1;
    this.row = this.S;                           // S = sem geração em curso
    this.ix0 = 0; this.iz0 = 0;
  }
  /** Chame todo quadro: inicia nova geração quando a câmera andou o bastante e processa algumas linhas. */
  update(camX, camZ, rowsPerFrame = 20) {
    if (this.row >= this.S && Math.hypot(camX - this.cx, camZ - this.cz) > 3.5) {
      this.cx = camX; this.cz = camZ; this.row = 0; this.count = 0;
      this.ix0 = Math.floor(camX / GRASS_SPACING) - (this.S >> 1); this.iz0 = Math.floor(camZ / GRASS_SPACING) - (this.S >> 1);
    }
    if (this.row >= this.S) return false;
    this.stepRows(rowsPerFrame);
    if (this.row >= this.S) { [this.front, this.back] = [this.back, this.front]; this.frontCount = this.count; return true; }  // true = lista nova
    return false;
  }
  stepRows(rows) {
    const { data, S, back } = this, R = GRASS_RADIUS, sp = GRASS_SPACING, end = Math.min(S, this.row + rows);
    for (let r = this.row; r < end; r++) {
      const iz = this.iz0 + r;
      for (let c = 0; c < S; c++) {
        const ix = this.ix0 + c;
        const gx = (ix + hash(ix, iz, 1)) * sp, gz = (iz + hash(ix, iz, 2)) * sp;
        const dist = Math.hypot(gx - this.cx, gz - this.cz);
        if (dist > R) continue;
        const thin = 1 - smooth(8, R, dist) * 0.9;
        if (hash(ix, iz, 3) > thin) continue;
        if (this.count >= this.max) return void (this.row = S);
        const h = heightAt(data, gx, gz);
        const gxh = heightAt(data, gx + 0.6, gz) - h, gzh = heightAt(data, gx, gz + 0.6) - h;
        const ny = 1 / Math.sqrt(1 + (gxh / 0.6) ** 2 + (gzh / 0.6) ** 2);
        if (ny < 0.62) continue;
        const trail = trailAt(data, gx, gz), forest = forestAt(data, gx, gz);
        let veg = 1, pr = 0, pg = 0, pb = 0;
        if (this.rgb) {                       // cor e vegetação reais, lidas da fotografia aérea
          const S = this.rgb.width, px = Math.min(S - 1, Math.max(0, Math.floor((gx / WORLD + 0.5) * S))), pz = Math.min(S - 1, Math.max(0, Math.floor((gz / WORLD + 0.5) * S)));
          const k = (pz * S + px) * 4; pr = this.rgb.data[k] / 255; pg = this.rgb.data[k + 1] / 255; pb = this.rgb.data[k + 2] / 255;
          veg = 0.12 + 0.88 * smooth(0.012, 0.075, pg - Math.max(pr, pb) * 0.97);
        }
        const dens = grassDensity(h, ny, trail, forest, Math.hypot(gx - LAKE.x, gz - LAKE.z), veg);
        const r4 = hash(ix, iz, 4);
        if (r4 > dens) continue;
        const boost = 1 + smooth(12, R, dist) * 1.6;
        const hs = (0.30 + 0.42 * hash(ix, iz, 5)) * boost * (0.6 + 0.6 * dens) * (1 - forest * 0.5);
        // Cor: verde-viçoso ↔ seco com a altitude e ruído de baixa frequência; chão de floresta escurece.
        const n1 = 0.5 + 0.25 * Math.sin(gx * 0.011 + Math.sin(gz * 0.007) * 2) + 0.25 * Math.sin(gz * 0.013 - gx * 0.005);
        const dry = Math.min(1, smooth(0.35, 0.85, n1) * 0.55 + smooth(1850, 2350, h) * 0.55), tun = smooth(2200, 2650, h);
        let cr = 0.055 + (0.150 - 0.055) * dry, cg = 0.105 + (0.140 - 0.105) * dry, cb = 0.028 + (0.052 - 0.028) * dry;
        cr += (0.115 - cr) * tun; cg += (0.105 - cg) * tun; cb += (0.062 - cb) * tun;
        if (this.rgb) {                       // aproxima o albedo do shader: foto linearizada × 0.46, realçada
          const lr = Math.pow(pr, 2.2) * 0.46 * 1.45, lg = Math.pow(pg, 2.2) * 0.46 * 1.45, lb = Math.pow(pb, 2.2) * 0.46 * 1.45;
          cr = cr * 0.25 + lr * 0.75; cg = cg * 0.25 + lg * 0.75; cb = cb * 0.25 + lb * 0.75;
        }
        const k = (0.7 + 0.5 * n1) * (this.rgb ? 0.72 : 1.45), fo = 1 - forest * 0.6;   // 1.0: iguala o brilho da grama ao do WebGPU
        const t1 = 0.70 + 0.5 * r4, t3 = 0.55 + 0.35 * hash(ix, iz, 6), o = this.count++ * TUFT_FLOATS;
        back[o] = gx; back[o + 1] = h; back[o + 2] = gz; back[o + 3] = hs;
        back[o + 4] = Math.min(0.5, cr * k * t1 * fo + 0.004); back[o + 5] = Math.min(0.5, cg * k * fo * (this.rgb ? 0.9 : 1) + 0.012); back[o + 6] = Math.min(0.5, cb * k * t3 * fo);
        back[o + 7] = hash(ix, iz, 7);
      }
    }
    this.row = end;
  }
}
