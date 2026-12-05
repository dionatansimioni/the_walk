// Brisa: intensidade global 0..1 que varia no tempo (determinística) e direção do vento.
// Alimenta o balanço das árvores/grama (shaders), as folhas e a poeira (ambient.js) e o som do vento (audio.js),
// para que tudo reaja à mesma rajada.

export const WIND_DIR = [0.8, 0.6];      // direção (x, z) para onde o vento sopra; espelhada em funcs.wgsl / glsl.js (gustAt)

const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const vnoise1 = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i) * (1 - u) + hash(i + 1) * u; };

/** Rajada no instante t (s), 0..1: brisa suave com picos ocasionais (períodos de ~9 s e ~3 s). */
export function breezeAt(t) {
  const n = vnoise1(t * 0.11) * 0.65 + vnoise1(t * 0.37 + 9) * 0.35;
  return Math.min(1, Math.max(0, (n - 0.28) / 0.5));
}

/** Brisa efetiva: a rajada escalada pelo clima (`wind` 0..1 do preset). */
export const breezeStrength = (t, wind) => Math.min(1, breezeAt(t) * (0.35 + 0.9 * wind));
