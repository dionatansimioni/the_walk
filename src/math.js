// Utilidades numéricas puras (sem DOM/WebGPU), testáveis em Node.
// Ruído de valor com derivadas analíticas (técnica de Inigo Quilez) — usado para
// gerar o relevo com "erosão falsa": a amplitude cai onde a inclinação já é alta.

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** PRNG determinístico (mulberry32): mesma semente => mesmo mundo. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash inteiro 2D -> [0,1). */
export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Saída pré-alocada para noised(): [valor, d/dx, d/dy]. Evita alocações no laço quente. */
export const N3 = new Float64Array(3);

// Tabela de 256 gradientes unitários (evita cos/sin no laço quente).
const GT = new Float64Array(512);
for (let i = 0; i < 256; i++) { GT[i * 2] = Math.cos(i * 2.399963); GT[i * 2 + 1] = Math.sin(i * 2.399963); }
const gidx = (ix, iy, seed) => {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) & 255) * 2;
};

/**
 * Ruído de gradiente (Perlin) 2D, aprox. em [-1,1], com derivadas analíticas.
 * Escreve [valor, dx, dy] em `out` (padrão N3). Mais suave que ruído de valor:
 * dá cristas e vales orgânicos em vez de vincos alinhados à grade.
 */
export function noised(x, y, seed = 0, out = N3) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const dux = 30 * fx * fx * (fx - 1) * (fx - 1);
  const duy = 30 * fy * fy * (fy - 1) * (fy - 1);
  let g = gidx(ix, iy, seed); const ax = GT[g], ay = GT[g + 1];
  g = gidx(ix + 1, iy, seed); const bx = GT[g], by = GT[g + 1];
  g = gidx(ix, iy + 1, seed); const cx = GT[g], cy = GT[g + 1];
  g = gidx(ix + 1, iy + 1, seed); const dx = GT[g], dy = GT[g + 1];
  const va = ax * fx + ay * fy, vb = bx * (fx - 1) + by * fy;
  const vc = cx * fx + cy * (fy - 1), vd = dx * (fx - 1) + dy * (fy - 1);
  const k4 = va - vb - vc + vd;
  const S = 1.45; // normaliza para ~[-1,1]
  out[0] = S * (va + ux * (vb - va) + uy * (vc - va) + ux * uy * k4);
  out[1] = S * (ax + ux * (bx - ax) + uy * (cx - ax) + ux * uy * (ax - bx - cx + dx) +
    dux * (uy * k4 + vb - va));
  out[2] = S * (ay + ux * (by - ay) + uy * (cy - ay) + ux * uy * (ay - by - cy + dy) +
    duy * (ux * k4 + vc - va));
  return out[0];
}

/**
 * fBm "erodido": cada oitava é atenuada por 1/(1+|gradiente acumulado|²), o que
 * deixa as encostas íngremes lisas e os vales/cumes detalhados (parece erosão).
 * `ridged` dobra o ruído em cristas afiadas — bom para espigões alpinos.
 * Retorno ≈ [-1,1] (normal) ou ≈ [-1,1] com cristas positivas (ridged).
 */
export function erodedFbm(x, y, octaves, seed, ridged = false) {
  let sum = 0, amp = 0.5, dx = 0, dy = 0, norm = 0;
  let px = x, py = y;
  for (let i = 0; i < octaves; i++) {
    noised(px, py, seed + i * 31);
    let v = N3[0], ddx = N3[1], ddy = N3[2];
    if (ridged) {
      const sg = v < 0 ? -1 : 1;
      v = 1 - 2 * Math.abs(v); ddx *= -2 * sg; ddy *= -2 * sg;
    }
    dx += ddx; dy += ddy;
    sum += (amp * v) / (1 + (dx * dx + dy * dy) * 0.5);
    norm += amp;
    // Rotação + escala por oitava quebra o alinhamento da grade.
    const nx = 0.8 * px - 0.6 * py, ny = 0.6 * px + 0.8 * py;
    px = nx * 2.03 + 17.1; py = ny * 2.03 - 9.7;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Spline Catmull-Rom 2D uniforme; escreve em out[0..1]. */
export function catmullRom(p0, p1, p2, p3, t, out) {
  const t2 = t * t, t3 = t2 * t;
  for (let k = 0; k < 2; k++) {
    out[k] = 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t +
      (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
      (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
  }
  return out;
}
