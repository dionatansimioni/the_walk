// Modo estereoscópico (3D): duas câmeras paralelas com o frustum deslocado (off-axis), nunca convergidas.
// Geometria: awesome-stereoscopy, docs/stereo-camera-geometry.md (2.1: limites da tela; 3.2: separação e plano da tela
// a partir do orçamento de paralaxe; 4: câmeras paralelas com translação horizontal da imagem). É a mesma regra do
// visualizador anáglifo publicado pelo Sparky Stereo OS (demos/anaglyph-webgl-viewer): o ponto visível mais perto fica no
// limite "para fora da tela", o mais longe (o céu, no infinito) no limite "para dentro".
// Funções puras: testadas em tests/stereo.test.mjs; os dois renderizadores (gpu.js e gl.js) usam as mesmas.

export const STEREO_MODES = ['off', 'sbs', 'anaglyph'];

// Limites da pessoa, os padrões do Sparky Stereo OS: paralaxe em pixels de uma tela de 1920 de largura.
// Seguem a TELA, nunca o tamanho da janela ou do canvas.
export const SUNK_PX = 10, POPPED_PX = 4, REF_WIDTH = 1920;

// Constante de tempo (s) da subida da separação: ela só sobe até o menor ajuste visto neste intervalo e chega lá com esta
// constante de tempo. A queda é imediata.
export const RISE_S = 1.0;

/** Orçamento de paralaxe em pixels do canvas: s (para dentro) e q (para fora). */
export function limitsPx(screenWidth, canvasWidth, cssWidth) {
  const k = (screenWidth / REF_WIDTH) * (canvasWidth / cssWidth);
  return { s: SUNK_PX * k, q: POPPED_PX * k };
}

/** Pixels do canvas por unidade de x/z da vista (K = largura/2 · P[0]). */
export const pxPerUnit = (canvasWidth, P0) => canvasWidth / 2 * P0;

/**
 * Ajuste do par: separação e (m) e 1/C (C = distância do plano da tela, m) para o ponto visível mais perto (n) e o
 * mais longe (f; Infinity = céu). O mais perto fica em −q px, o mais longe em +s px. null se não há profundidade a ajustar.
 */
export function fitPair(n, f, K, s, q) {
  const invF = Number.isFinite(f) ? 1 / f : 0, span = 1 / n - invF;
  if (!(span > 0) || !(K > 0) || !(s + q > 0)) return null;
  const e = (s + q) / (K * span);
  return { e, invC: invF + s / (K * e) };
}

/** Disparidade prevista em px do canvas (olho direito − esquerdo) de um ponto à distância z ao longo do eixo da vista. */
export function disparityPx(K, e, invC, z) { return K * e * (invC - (Number.isFinite(z) ? 1 / z : 0)); }

/**
 * Projeção e vista de um olho a partir das do centro (eye −1 = esquerdo, +1 = direito): o olho anda e/2 ao longo do eixo
 * "direita" da câmera e o frustum é deslocado para que os dois compartilhem a janela no plano C. Eixos paralelos: nada gira,
 * a disparidade vertical é zero e a profundidade (Z reverso, near/z) é a mesma nos dois olhos.
 */
export function eyeProjView(outP, outV, P, view, e, invC, eye) {
  const dx = eye * e / 2;
  outP.set(P); outP[8] = P[8] - P[0] * dx * invC;
  outV.set(view); outV[12] = view[12] - dx;      // T(−dx)·view (a última linha da vista é 0 0 0 1)
  return dx;
}

/**
 * Projeção de seleção (grama, modelos, chunks): um frustum único, a partir do ponto entre os olhos, que contém os dois
 * frustums dos olhos. Inclinação lateral alargada em e/(2C) e, depois de frustumPlanes, planos laterais afastados de e/2
 * (widenPlanes). Assim os dois olhos desenham exatamente a mesma grama e os mesmos níveis de detalhe.
 */
export function selectionProj(out, P, e, invC) {
  out.set(P); out[0] = 1 / (1 / P[0] + e * invC / 2);
  return out;
}
export function widenPlanes(planes, e) { planes[3] += e / 2; planes[7] += e / 2; return planes; }

/**
 * Ajuste estável quadro a quadro: a separação cai na hora (nada passa dos limites por mais que os quadros de atraso da
 * leitura) e só sobe até o menor ajuste visto nos últimos RISE_S segundos, com constante de tempo RISE_S. Assim ela não
 * "respira" ao caminhar quando a grama ou um tronco entram e saem do pé da imagem. O plano da tela segue o ponto mais
 * longe dentro do intervalo que mantém o mais perto e o mais longe dentro dos limites com a separação atual.
 */
export class StereoFit {
  constructor() { this.reset(); }
  reset() { this.ready = false; this.e = 0; this.invC = 0; this.n = NaN; this.f = NaN; this.t = 0; this.tm = 0; this.win = []; }
  /** n, f: distâncias medidas (f = Infinity com céu); K, s, q: px; dt: s. Sem medida nova (n null) mantém o par. */
  update(n, f, K, s, q, dt) {
    this.t += Math.max(dt, 0);
    if (n == null) return this;
    const fit = fitPair(n, f, K, s, q);
    if (!fit) return this;
    this.n = n; this.f = f;
    // Mínimo da janela (fila monotônica): o maior valor que a separação pode alcançar agora.
    const w = this.win;
    while (w.length && w[w.length - 1].e >= fit.e) w.pop();
    w.push({ t: this.t, e: fit.e });
    while (w[0].t < this.t - RISE_S) w.shift();
    if (!this.ready) { this.e = fit.e; this.invC = fit.invC; this.ready = true; this.tm = this.t; return this; }
    // A subida segue o tempo desde a medida anterior, não o quadro: com a GPU atrás as medidas chegam a cada vários quadros,
    // e o passo de um quadro só faria a separação subir tantas vezes mais devagar (medido na RTX 3060, lago em 3D).
    const a = 1 - Math.exp(-Math.max(this.t - this.tm, 0) / RISE_S); this.tm = this.t;
    this.e = Math.min(fit.e, this.e + Math.max(0, w[0].e - this.e) * a);
    const invF = Number.isFinite(f) ? 1 / f : 0;
    const hi = invF + s / (K * this.e), lo = 1 / n - q / (K * this.e);
    this.invC = Math.min(hi, Math.max(lo, this.invC + (hi - this.invC) * a));
    return this;
  }
}

/**
 * Partículas perto da câmera em 3D (poeira e pólen): nenhuma fica à frente do ponto mais perto que o ajuste usa (n), onde o
 * par põe o limite "para fora" (a separação nunca passa do ajuste para n). O tamanho vai suavemente a zero quando o ponto
 * mais perto da partícula chega a n, então ela some encolhendo, sem sumir de um quadro para o outro.
 * Largura da transição: o lado "para fora" inteiro (POPPED_PX numa vista de 1920, como os limites), do plano da tela do par
 * assentado até n: 1/full = 1/n − POPPED_PX·(1/n − 1/f)/(SUNK_PX + POPPED_PX). Atrás da tela a partícula fica inteira; à
 * frente dela encolhe e chega a zero no limite. Por quê: com um só pixel (mediana de 0,10 a 0,15 m de fundo) a partícula anda
 * até 13 cm por quadro (vento e caminhada) e mudava mais da metade do tamanho num quadro de 5 a 20 vezes em 23 s; com o lado
 * inteiro (mediana de 0,50 a 0,77 m) de 0 a 2 vezes, só quando o próprio perto pulou (medido na caminhada do lago nas duas
 * placas). null antes da primeira medida (par plano).
 */
export function particleFade(n, f) {
  if (!(n > 0)) return null;
  const invF = Number.isFinite(f) ? 1 / f : 0;
  return { near: n, full: 1 / (1 / n - POPPED_PX * (1 / n - invF) / (SUNK_PX + POPPED_PX)) };
}

/**
 * Copia as instâncias (8 floats: x, y, z, tamanho, ...) de src para out com o tamanho reduzido por particleFade. A partícula é
 * um octaedro de raio = tamanho (src/mesh.js, moteMesh), então seu ponto mais perto está a z − tamanho ao longo do eixo da
 * vista (z = distância do centro, a mesma nos dois olhos: eixos paralelos). Se esse ponto está antes de near, tamanho 0; a
 * partir de full, tamanho inteiro; entre os dois, suave (smoothstep). Uma partícula inteira atrás do plano dos olhos fica
 * como está (não aparece na vista; a sombra dela segue a do 2D). fade null: cópia sem mudança. Devolve quantas encolheram.
 */
export function fadeParticles(out, src, count, view, fade) {
  out.set(src.subarray(0, count * 8));
  if (!fade) return 0;
  const { near, full } = fade, w = full - near;
  let k = 0;
  for (let i = 0, o = 0; i < count; i++, o += 8) {
    const r = src[o + 3], z = -(view[2] * src[o] + view[6] * src[o + 1] + view[10] * src[o + 2] + view[14]);
    if (z + r <= 0) continue;
    const t = Math.min(1, Math.max(0, (z - r - near) / w));
    if (t < 1) { out[o + 3] = r * t * t * (3 - 2 * t); k++; }
  }
  return k;
}

// Anáglifo vermelho-ciano de Dubois (mínimos quadrados), em luz linear: coeficientes do FFmpeg (vf_stereo3d.c,
// ANAGLYPH_RC_DUBOIS), como em awesome-stereoscopy, docs/anaglyph-math-and-matrices.md, 3.2. Linhas = R, G, B de saída.
export const DUBOIS_L = [0.456, 0.500, 0.176, -0.040, -0.038, -0.016, -0.015, -0.021, -0.005];
export const DUBOIS_R = [-0.043, -0.088, -0.002, 0.378, 0.734, -0.018, -0.072, -0.113, 1.226];
const dec = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const enc = (c) => { c = Math.min(1, Math.max(0, c)); return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };
/** Referência em JS do passe final do anáglifo: l, r em [0,1] (sRGB) → [r,g,b] em [0,1]. */
export function duboisPixel(l, r) {
  const L = l.map(dec), R = r.map(dec), o = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    let v = 0;
    for (let k = 0; k < 3; k++) v += DUBOIS_L[i * 3 + k] * L[k] + DUBOIS_R[i * 3 + k] * R[k];
    o[i] = enc(v);
  }
  return o;
}
