// Benchmark fixo: passeio cinematográfico determinístico pelos cenários + pontuação final.
// Tudo aqui é lógica pura (sem DOM): trajetória da câmera em função do tempo e estatísticas dos quadros.
// A interface está em src/benchui.js e a integração ao laço principal em src/main.js.

export const BENCH_VERSION = '1.0';
export const WARMUP_S = 4;                 // pré-carga na primeira posição (não conta na pontuação)
export const WEATHER_IDX = 1;              // "Nuvens esparsas": sombras de nuvens visíveis
export const HOUR_START = 10.5, HOUR_END = 17.5;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (u) => u * u * (3 - 2 * u);
const lerp = (a, b, u) => a + (b - a) * u;
/** Menor diferença angular, para interpolar guinadas sem dar a volta. */
const dAng = (a, b) => ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);                // yaw 0 olha para -Z (como o resto do jogo)

function trailAtFrac(trail, f) {
  const k = clamp(Math.floor(trail.len * f), 1, trail.len - 3), k2 = Math.min(trail.len - 1, k + 4);
  return { x: trail.x[k], z: trail.z[k], yaw: yawTo(trail.x[k2] - trail.x[k], trail.z[k2] - trail.z[k]) };
}

/**
 * Monta os planos. `ctx`: { trail, heightAt(x,z), waterLevel, lake:{x,z,r}, viewpoint:{x,z}, signs:[{x,z}], landmark:{x,z} (placa do mirante) }.
 * Cada plano tem `name` (chave de tradução `shotN`), `dur` (s) e `pose(u)` com u em [0,1] → { x, y, z, yaw, pitch }.
 */
export function buildShots(ctx) {
  const { trail, heightAt, waterLevel, lake, viewpoint } = ctx;
  // Altura do chão; sobre o lago a referência é a superfície da água (o nível do lago só vale dentro dele).
  const gy = (x, z, h) => (Math.hypot(x - lake.x, z - lake.z) < lake.r + 4 ? Math.max(heightAt(x, z), waterLevel) : heightAt(x, z)) + h;
  const orbit = (cx, cz, r, a0, a1, h, pitch, u, lookH = 1.0) => {   // órbita olhando para o centro
    const a = lerp(a0, a1, u), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const y = gy(x, z, h);
    return { x, y, z, yaw: yawTo(cx - x, cz - z), pitch: pitch + Math.atan2(gy(cx, cz, lookH) - y, r) };
  };
  const shots = [];
  // 1. Trilha na floresta: câmera na altura dos olhos, avançando devagar.
  shots.push({ name: 'shot1', dur: 16, pose: (u) => {
    const p = trailAtFrac(trail, lerp(0.004, 0.05, ease(u))), s = Math.sin(u * 6.28) * 0.06;
    return { x: p.x, y: gy(p.x, p.z, 1.7), z: p.z, yaw: p.yaw + s, pitch: 0.03 };
  } });
  // 2. Prado florido: câmera baixa, olhando de lado sobre as flores e a grama.
  shots.push({ name: 'shot2', dur: 16, pose: (u) => {
    const p = trailAtFrac(trail, lerp(0.50, 0.535, u));
    return { x: p.x, y: gy(p.x, p.z, 0.8), z: p.z, yaw: p.yaw + lerp(0.7, 0.35, ease(u)), pitch: -0.07 };
  } });
  // 3. Placa de trilha: órbita lenta.
  const sg = ctx.signs[Math.min(1, ctx.signs.length - 1)];
  if (sg) shots.push({ name: 'shot3', dur: 14, pose: (u) => orbit(sg.x, sg.z, 5.5, -1.9, -0.7, 1.9, -0.02, ease(u), 1.8) });
  // 4. Sobrevoo do vale: sobe acompanhando a trilha (estressa o relevo e o alcance das árvores).
  shots.push({ name: 'shot4', dur: 18, pose: (u) => {
    const p = trailAtFrac(trail, lerp(0.45, 0.82, ease(u))), h = lerp(60, 260, ease(u));
    return { x: p.x, y: gy(p.x, p.z, h), z: p.z, yaw: p.yaw + 0.25, pitch: lerp(-0.22, -0.12, u) };
  } });
  // 5. Mirante: órbita em torno da placa do mirante, do lado oposto ao lago, de modo que o lago apareça atrás dela.
  const cr = ctx.landmark || viewpoint, base = Math.atan2(cr.z - lake.z, cr.x - lake.x);
  shots.push({ name: 'shot5', dur: 16, pose: (u) => orbit(cr.x, cr.z, 11, base + 0.9, base - 0.3, 2.4, -0.03, ease(u), 1.5) });
  // 6. Riffelsee: dolly baixo rumo à margem, com o Matterhorn refletido.
  const toLake = yawTo(lake.x - viewpoint.x, lake.z - viewpoint.z);
  shots.push({ name: 'shot6', dur: 16, pose: (u) => {
    const d = lerp(46, 12, ease(u)), ux = (viewpoint.x - lake.x), uz = (viewpoint.z - lake.z), l = Math.hypot(ux, uz);
    const x = lake.x + ux / l * (lake.r - 18 + d * 0.4) + 0, z = lake.z + uz / l * (lake.r - 18 + d * 0.4);
    return { x, y: gy(x, z, 1.6), z, yaw: toLake + lerp(0.12, -0.05, ease(u)), pitch: lerp(0.02, 0.1, ease(u)) };
  } });
  return shots;
}

/** Duração total do passeio (s), sem o pré-carregamento. */
export const totalDuration = (shots) => shots.reduce((a, s) => a + s.dur, 0);

/** Pose no instante t (s) do passeio: plano atual, u local, hora do dia e fade (0 = imagem normal, 1 = preto). */
export function sampleTour(shots, t) {
  const total = totalDuration(shots);
  const tt = clamp(t, 0, total - 1e-6);
  let acc = 0, i = 0;
  while (i < shots.length - 1 && tt >= acc + shots[i].dur) { acc += shots[i].dur; i++; }
  const u = (tt - acc) / shots[i].dur, p = shots[i].pose(u);
  const edge = Math.min(tt - acc, acc + shots[i].dur - tt);
  const fade = i === 0 && tt - acc < 0.6 && t >= 0 ? 0 : clamp(1 - edge / 0.5, 0, 1);   // corte suave entre os planos
  return { ...p, shot: i, shotName: shots[i].name, u, hour: lerp(HOUR_START, HOUR_END, tt / total), t: tt, fade: i === shots.length - 1 && total - tt < 0.5 ? clamp(1 - (total - tt) / 0.5, 0, 1) : fade };
}

// ---------------- Pontuação ----------------
export const TIERS = [[1500, 'basic'], [3000, 'medium'], [4500, 'good'], [6000, 'high'], [Infinity, 'excellent']];   // ids; os rótulos vêm de i18n (`tiers`, mesma ordem)
export const tierIndex = (score) => TIERS.findIndex(([lim]) => score < lim);
export const tierOf = (score) => TIERS.find(([lim]) => score < lim)[1];

/**
 * Estatísticas a partir dos tempos de quadro (ms) e do plano de cada quadro (opcional).
 * Pontuação = 100 × (0,7 × FPS médio + 0,3 × FPS dos 1% piores quadros): premia fluidez e pune engasgos.
 * Atenção: o navegador limita a taxa à da tela (60 Hz → máx. ≈ 6000 pontos).
 */
export function computeStats(frameMs, shotOf = null) {
  const n = frameMs.length;
  if (!n) return { frames: 0, avgFps: 0, minFps: 0, maxFps: 0, low1Fps: 0, avgMs: 0, score: 0, tier: tierOf(0), perShot: [] };
  const total = frameMs.reduce((a, b) => a + b, 0);
  const sorted = Float64Array.from(frameMs).sort();
  const worst = Math.max(1, Math.ceil(n * 0.01));
  let w = 0; for (let i = n - worst; i < n; i++) w += sorted[i];
  let bst = 0; for (let i = 0; i < worst; i++) bst += sorted[i];
  const low1Fps = 1000 / (w / worst), avgFps = 1000 * n / total, maxFps = 1000 / (bst / worst);   // máx. = média do 1% mais rápido (um quadro isolado seria ruído)
  const score = Math.round(100 * (0.7 * avgFps + 0.3 * low1Fps));
  const perShot = [];
  if (shotOf) {
    const acc = new Map();
    for (let i = 0; i < n; i++) { const a = acc.get(shotOf[i]) || { ms: 0, n: 0 }; a.ms += frameMs[i]; a.n++; acc.set(shotOf[i], a); }
    for (const [s, a] of [...acc].sort((x, y) => x[0] - y[0])) perShot.push({ shot: s, fps: 1000 * a.n / a.ms, frames: a.n });
  }
  return { frames: n, avgFps, minFps: 1000 / sorted[n - 1], maxFps, low1Fps, avgMs: total / n, score, tier: tierOf(score), perShot };
}
