// Simulação do caminhante em primeira pessoa (pura; sem DOM/WebGPU).
// Em vez de só mover a câmera, modelamos o corpo: passada com cadência própria,
// balanço vertical/lateral sincronizado aos passos, esforço na subida (ritmo e
// respiração), contato com o chão suavizado e bloqueio por encostas íngremes/água.

import { clamp } from './math.js';
import { HALF } from './terrain.js';

export const EYE_HEIGHT = 1.68;
export const WALK_SPEED = 1.45;      // m/s — passo de caminhada contemplativa
export const RUN_SPEED = 2.7;        // m/s — Shift: marcha rápida de trilha
const STEP_LEN = 0.74;               // comprimento de um passo (m)
const MIN_NORMAL_Y = 0.62;           // acima de ~52° de inclinação é parede
const MAX_WADE = 0.9;                // profundidade máx. caminhável na água (m)

/** Cria o estado do caminhante. `ground` = { height(x,z), normalY(x,z) }. */
export function createWalker(ground, x, z, yaw = 0) {
  const gy = ground.height(x, z);
  return {
    ground,
    x, z, yaw, pitch: 0,
    speed: 0,            // velocidade horizontal suavizada (m/s)
    vx: 0, vz: 0,
    groundY: gy,         // altura suavizada do chão sob os pés
    phase: 0,            // fase do ciclo de passada (2 passos = 1.0)
    stepCount: 0,
    stepEvent: 0,        // 0 = nada; ±1 = pé esquerdo(-1)/direito(+1) acabou de pousar neste quadro
    effort: 0,           // 0..1, esforço (inclinação × velocidade), suavizado
    breath: 0,           // fase da respiração (rad)
    wading: 0,           // 0..1 profundidade relativa na água
    grade: 0,            // inclinação percorrida (m/m, + = subindo)
    // Saídas para a câmera:
    eyeX: x, eyeY: gy + EYE_HEIGHT, eyeZ: z,
    roll: 0, pitchBob: 0, fovKick: 0,
    lastStepSpeed: 0,
  };
}

/**
 * Avança a simulação `dt` segundos.
 * @param w  estado do caminhante
 * @param fwd/strafe  entrada em [-1,1] (W/S, D/A)
 * @param run  Shift pressionado
 */
export function updateWalker(w, dt, fwd, strafe, run) {
  const g = w.ground;
  w.stepEvent = 0;

  // Direção desejada no plano (yaw=0 olha para -Z).
  const sy = Math.sin(w.yaw), cy = Math.cos(w.yaw);
  let dx = -sy * fwd + cy * strafe;
  let dz = -cy * fwd - sy * strafe;
  const len = Math.hypot(dx, dz);
  if (len > 1) { dx /= len; dz /= len; }
  const want = Math.min(1, len);

  // Velocidade-alvo modulada pela inclinação percorrida e pela água.
  let target = (run ? RUN_SPEED : WALK_SPEED) * want;
  if (want > 0.001) {
    const e = 2.0;
    const ux = dx / Math.max(len, 1e-6), uz = dz / Math.max(len, 1e-6);
    w.grade = (g.height(w.x + ux * e, w.z + uz * e) - g.height(w.x - ux * e, w.z - uz * e)) / (2 * e);
    // Subir cansa e atrasa; descer acelera um pouco (limitado, pois o joelho segura).
    const k = w.grade > 0 ? 1 - 0.85 * clamp(w.grade, 0, 0.9) : 1 + 0.3 * clamp(-w.grade, 0, 0.6);
    target *= clamp(k, 0.4, 1.2);
  } else {
    w.grade = 0;
  }
  const depth = g.waterDepth ? g.waterDepth(w.x, w.z) : 0;
  w.wading = clamp(depth / MAX_WADE, 0, 1);
  target *= 1 - 0.55 * w.wading;

  // Aceleração suave (inércia do corpo): sobe mais devagar do que freia.
  const tau = target > w.speed ? 0.28 : 0.16;
  w.speed += (target - w.speed) * (1 - Math.exp(-dt / tau));
  if (w.speed < 0.005 && target === 0) w.speed = 0;

  // Mantém a direção de movimento suavizada (para não "patinar" ao soltar a tecla).
  if (want > 0.001) {
    const k = 1 - Math.exp(-dt / 0.12);
    w.vx += (dx / Math.max(len, 1e-6) - w.vx) * k;
    w.vz += (dz / Math.max(len, 1e-6) - w.vz) * k;
    const vl = Math.hypot(w.vx, w.vz);
    if (vl > 1e-6) { w.vx /= vl; w.vz /= vl; }
  }

  // Deslocamento com bloqueio: encostas muito íngremes e água funda são paredes.
  let nx = w.x + w.vx * w.speed * dt, nz = w.z + w.vz * w.speed * dt;
  if (w.speed > 0 && !walkable(g, nx, nz)) {
    // Tenta deslizar ao longo de cada eixo antes de parar.
    if (walkable(g, nx, w.z)) nz = w.z;
    else if (walkable(g, w.x, nz)) nx = w.x;
    else { nx = w.x; nz = w.z; w.speed *= 0.5; }
  }
  // Borda do mundo (a muralha de montanhas já a esconde; isto é só proteção).
  const lim = HALF * 0.9;
  nx = clamp(nx, -lim, lim); nz = clamp(nz, -lim, lim);
  const moved = Math.hypot(nx - w.x, nz - w.z);
  w.x = nx; w.z = nz;

  // Chão suavizado: absorve irregularidades pequenas como um passo real.
  const gh = g.height(w.x, w.z);
  w.groundY += (gh - w.groundY) * (1 - Math.exp(-dt / 0.07));

  // Passada: a fase avança com a distância realmente percorrida.
  const prev = w.phase;
  w.phase += moved / (STEP_LEN * 2);
  const a = Math.floor(prev * 2), b = Math.floor(w.phase * 2);
  if (b > a) {
    w.stepCount++;
    w.stepEvent = (b & 1) ? 1 : -1;
    w.lastStepSpeed = w.speed;
  }
  if (w.phase > 1e4) w.phase -= 1e4;

  // Esforço: cresce com subida e velocidade, decai em repouso.
  const exert = clamp(w.speed / RUN_SPEED * 0.6 + Math.max(0, w.grade) * 1.4, 0, 1);
  w.effort += (exert - w.effort) * (1 - Math.exp(-dt / (exert > w.effort ? 6 : 4)));
  w.breath += dt * (2.2 + w.effort * 3.2);

  // Saídas da câmera: balanço sincronizado aos passos.
  const sp = clamp(w.speed / WALK_SPEED, 0, 1.9);
  const twoPi = Math.PI * 2;
  const stepPhase = w.phase * twoPi * 2;
  // Queda máxima da cabeça no instante em que o pé pousa (cos negativo).
  const bobY = -0.042 * sp * (0.5 - 0.5 * Math.cos(stepPhase)) + 0.02 * sp;
  const sway = Math.sin(w.phase * twoPi) * 0.028 * sp;
  const breathY = Math.sin(w.breath) * 0.004 * (0.4 + w.effort);
  w.eyeX = w.x + Math.cos(w.yaw) * sway;
  w.eyeZ = w.z - Math.sin(w.yaw) * sway;
  w.eyeY = w.groundY + EYE_HEIGHT + bobY + breathY;
  w.roll = Math.sin(w.phase * twoPi) * 0.006 * sp;
  w.pitchBob = Math.sin(stepPhase) * 0.0035 * sp;
  w.fovKick += ((run && w.speed > WALK_SPEED * 1.2 ? 1 : 0) - w.fovKick) * (1 - Math.exp(-dt / 0.4));
}

/**
 * Pousa o caminhante em (x, z) — usado ao sair do voo. Se o ponto não é caminhável (encosta íngreme ou água funda),
 * procura em espiral o ponto caminhável mais próximo (até `maxR` m). Retorna false se não achou (o caminhante não se move).
 */
export function placeWalker(w, x, z, maxR = 60) {
  const g = w.ground, lim = 0.9 * (g.half ?? 4608);
  for (let r = 0; r <= maxR; r += 2) {
    const n = r === 0 ? 1 : Math.ceil(r * 0.8);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, px = clamp(x + Math.cos(a) * r, -lim, lim), pz = clamp(z + Math.sin(a) * r, -lim, lim);
      if (!walkable(g, px, pz)) continue;
      w.x = px; w.z = pz; w.vx = 0; w.vz = 0; w.speed = 0; w.groundY = g.height(px, pz);
      return true;
    }
  }
  return false;
}

function walkable(g, x, z) {
  if (g.normalY(x, z) < MIN_NORMAL_Y) return false;
  return (g.waterDepth ? g.waterDepth(x, z) : 0) < MAX_WADE;
}

