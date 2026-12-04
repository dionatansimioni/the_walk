// Classificação do piso sob os pés (usada pelo som dos passos e pelo comportamento da fauna).
import { heightAt, normalYAt, trailAt, forestAt, waterDepthAt, LAKE } from './terrain.js';

export const SURFACE = { GRASS: 0, GRAVEL: 1, ROCK: 2, SNOW: 3, WATER: 4, FOREST: 5 };

/** Piso em (x,z) dado o mapa do terreno e a neve do clima (0..1). */
export function surfaceAt(data, x, z, snow = 0) {
  const h = heightAt(data, x, z);
  if (waterDepthAt(data, x, z) > 0.05) return SURFACE.WATER;
  if (trailAt(data, x, z) > 0.55) return h > 2650 - 800 * snow ? SURFACE.SNOW : SURFACE.GRAVEL;
  const ny = normalYAt(data, x, z);
  if (h > 2680 - 800 * snow && ny > 0.7) return SURFACE.SNOW;
  if ((1 - ny) * 1.7 + (h - 2150) / 850 > 0.55) return SURFACE.ROCK;
  if (forestAt(data, x, z) > 0.4) return SURFACE.FOREST;
  return SURFACE.GRASS;
}

/** 0..1: quanto o local é prado florido (para borboletas e insetos). */
export function meadowAt(data, x, z) {
  const h = heightAt(data, x, z);
  if (h > 2450 || waterDepthAt(data, x, z) > -1 && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 4) return 0;
  return Math.max(0, 1 - forestAt(data, x, z) * 1.5) * (normalYAt(data, x, z) > 0.85 ? 1 : 0) * (trailAt(data, x, z) > 0.5 ? 0.6 : 1);
}
