// Mapas de sombra em cascata para o sol: caixas ortográficas alinhadas à luz, ancoradas em texels
// (o mapa não "nada" quando a câmera se move). Matemática pura: serve aos dois backends.

/** Perfis das cascatas: meia-largura (m), tamanho do mapa, distância até o sol e para trás. */
export const CASCADES = [
  { half: 48, size: 4096, toward: 110, back: 170 },
  { half: 240, size: 3072, toward: 160, back: 420 },
];

const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Calcula a matriz (coluna-maior, clip = M·[p,1], z em [0,1], 0 = perto do sol) e os 5 planos de
 * culling (dentro: dot(n,p)+w ≥ 0) de uma cascata.
 * @param center centro desejado (mundo); @param sun direção PARA o sol (unitária)
 * @returns {{m: Float32Array, planes: Float32Array, center: number[]}}
 */
export function cascade(center, sun, { half, size, toward, back }) {
  const s = norm(sun);
  const ref = Math.abs(s[1]) > 0.98 ? [1, 0, 0] : [0, 1, 0];
  const right = norm(cross(ref, s)), up = cross(s, right);
  const texel = (2 * half) / size;
  // Ancoragem: o centro, no plano da luz, cai numa grade de texels.
  const cx = Math.round(dot(right, center) / texel) * texel, cy = Math.round(dot(up, center) / texel) * texel;
  const cz = dot(s, center);
  const c = [right[0] * cx + up[0] * cy + s[0] * cz, right[1] * cx + up[1] * cy + s[1] * cz, right[2] * cx + up[2] * cy + s[2] * cz];
  const R = toward + back, m = new Float32Array(16);
  // linhas: x = right/half, y = up/half, z = (toward + s·c − s·p)/R, w = 1
  const rows = [
    [right[0] / half, right[1] / half, right[2] / half, -dot(right, c) / half],
    [up[0] / half, up[1] / half, up[2] / half, -dot(up, c) / half],
    [-s[0] / R, -s[1] / R, -s[2] / R, (toward + dot(s, c)) / R],
    [0, 0, 0, 1],
  ];
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) m[k * 4 + r] = rows[r][k];
  const planes = new Float32Array(24);
  const set = (i, n, w) => { planes.set([n[0], n[1], n[2], w], i * 4); };
  set(0, right, half - dot(right, c)); set(1, [-right[0], -right[1], -right[2]], half + dot(right, c));
  set(2, up, half - dot(up, c)); set(3, [-up[0], -up[1], -up[2]], half + dot(up, c));
  set(4, [-s[0], -s[1], -s[2]], toward + dot(s, c));          // lado do sol: casters além disso não projetam aqui
  set(5, [0, 0, 0], 1);
  return { m, planes, center: c };
}
