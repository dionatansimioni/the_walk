// Atmosfera: hora do dia -> posição do sol e paleta do céu (HDR, espaço linear).
// Pura e sem alocações por quadro: preenche um objeto reutilizável.

import { clamp } from './math.js';

export const LATITUDE = 46.5;      // Alpes suíços
export const DECLINATION = 12;     // fim de verão (≈ meados de agosto)
const D2R = Math.PI / 180;

/**
 * Paleta por elevação solar (graus). Cada linha:
 * [elev, zenith rgb, horizon rgb, sol rgb (radiância), ambiente-céu rgb]
 * Valores lineares escolhidos a olho para o "alpenglow" (brilho rosado dos picos).
 */
const KEYS = [
  [-9, [0.004, 0.007, 0.028], [0.020, 0.024, 0.060], [0.00, 0.00, 0.00], [0.010, 0.014, 0.040]],
  [-3, [0.012, 0.022, 0.085], [0.230, 0.110, 0.140], [0.30, 0.08, 0.05], [0.040, 0.045, 0.100]],
  [1.5, [0.045, 0.100, 0.320], [0.950, 0.440, 0.280], [3.20, 1.00, 0.38], [0.150, 0.150, 0.250]],
  [6, [0.090, 0.210, 0.560], [0.900, 0.640, 0.520], [3.70, 1.90, 1.00], [0.230, 0.260, 0.380]],
  [14, [0.130, 0.320, 0.780], [0.680, 0.760, 0.900], [3.80, 2.80, 2.00], [0.300, 0.380, 0.560]],
  [35, [0.120, 0.320, 0.800], [0.560, 0.730, 0.960], [3.90, 3.30, 2.80], [0.320, 0.430, 0.680]],
  [70, [0.105, 0.280, 0.760], [0.530, 0.710, 0.960], [4.00, 3.50, 3.10], [0.330, 0.450, 0.720]],
];

/** Objeto de saída reutilizável. */
export function createSky() {
  return {
    sunDir: new Float32Array(3), elevation: 0, azimuth: 0,
    sunCol: new Float32Array(3), zenith: new Float32Array(3),
    horizon: new Float32Array(3), ambient: new Float32Array(3), ground: new Float32Array(3),
    exposure: 1, alpenglow: 0, night: 0,
  };
}

/** Elevação e azimute (graus; azimute a partir do Norte, sentido horário) para a hora solar. */
export function sunPosition(hours, out) {
  const H = (hours - 12) * 15 * D2R, lat = LATITUDE * D2R, dec = DECLINATION * D2R;
  const sinEl = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
  const el = Math.asin(clamp(sinEl, -1, 1));
  const cosAz = (Math.sin(dec) - Math.sin(el) * Math.sin(lat)) / (Math.cos(el) * Math.cos(lat) + 1e-9);
  let az = Math.acos(clamp(cosAz, -1, 1));
  if (H > 0) az = 2 * Math.PI - az;
  out.elevation = el / D2R; out.azimuth = az / D2R;
  // Mundo: -Z = norte, +X = leste.
  out.sunDir[0] = Math.sin(az) * Math.cos(el);
  out.sunDir[1] = Math.sin(el);
  out.sunDir[2] = -Math.cos(az) * Math.cos(el);
  return out;
}

function sampleKeys(e, col, out) {
  let i = 0;
  while (i < KEYS.length - 2 && e > KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = clamp((e - a[0]) / (b[0] - a[0]), 0, 1), s = t * t * (3 - 2 * t);
  for (let k = 0; k < 3; k++) out[k] = a[col][k] + (b[col][k] - a[col][k]) * s;
}

/**
 * Calcula todo o estado de céu/luz.
 * @param cloud 0..1 cobertura de nuvens (escurece o sol, cinza o céu)
 */
export function computeSky(hours, cloud, out) {
  sunPosition(hours, out);
  const e = out.elevation;
  sampleKeys(e, 1, out.zenith); sampleKeys(e, 2, out.horizon);
  sampleKeys(e, 3, out.sunCol); sampleKeys(e, 4, out.ambient);

  // Tempo fechado: o sol enfraquece e o céu tende ao cinza (luminância preservada em parte).
  const c = clamp(cloud, 0, 1), sunKeep = 1 - 0.8 * c * c;
  for (let k = 0; k < 3; k++) {
    out.sunCol[k] *= sunKeep;
    const zl = (out.zenith[0] + out.zenith[1] + out.zenith[2]) / 3;
    const hl = (out.horizon[0] + out.horizon[1] + out.horizon[2]) / 3;
    out.zenith[k] += (zl * 0.9 - out.zenith[k]) * c * 0.75;
    out.horizon[k] += (hl * 0.95 - out.horizon[k]) * c * 0.65;
    out.ambient[k] *= 1 + 0.25 * c;
    out.ground[k] = (out.sunCol[k] * 0.07 + out.ambient[k] * 0.22) * [1.3, 1.22, 0.7][k];   // reflexo quente e esverdeado do solo e das copas
  }
  // Alpenglow: máximo com o sol de 0° a ~5°, praticamente só com céu aberto.
  out.alpenglow = clamp(1 - Math.abs(e - 1.5) / 7, 0, 1) * (1 - c);
  out.night = clamp((-e - 2) / 7, 0, 1);
  // Exposição adaptativa (como o olho): sobe no crepúsculo e à noite.
  const dusk = clamp((8 - e) / 20, 0, 1);
  out.exposure = 0.62 + 2.6 * dusk * dusk * (3 - 2 * dusk);
  return out;
}
