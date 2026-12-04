// Carrega os dados do mundo no Node (testes e ferramentas): relevo real e, opcionalmente, a imagem aérea.
import { readFileSync } from 'node:fs';
import { generateTerrain } from '../src/terrain.js';

export const heightsZ = new Uint8Array(readFileSync(new URL('../assets/world/heights.z', import.meta.url)));
/** Terreno real do mundo (sem imagem aérea: a floresta usa a regra por altitude). */
export const loadTerrain = () => generateTerrain({ heightsZ });
