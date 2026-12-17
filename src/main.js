// Ponto de entrada: carrega o mundo, liga entrada/HUD e roda o laço de simulação + render.
import { generateTerrain, heightAt, normalYAt, waterDepthAt, LAKE, WATER_LEVEL } from './terrain.js';
import heightsZ from '../assets/world/heights.z';
import albedoJpg from '../assets/world/albedo.jpg';
import detailJpg from '../assets/tex/detail.jpg';
import normalJpg from '../assets/tex/normal.jpg';
import twigsJpg from '../assets/tex/twigs.jpg';
import fern0Bin from '../assets/models/fern0.bin';
import fern1Bin from '../assets/models/fern1.bin';
import fern2Bin from '../assets/models/fern2.bin';
import fern3Bin from '../assets/models/fern3.bin';
import leavesJpg from '../assets/tex/leaves.jpg';
import fernPng from '../assets/tex/fern.png';
import boulderBin from '../assets/models/boulder.bin';
import deadlogBin from '../assets/models/deadlog.bin';
import { t, setLang, applyLang, detectLang, getLang } from './i18n.js';
import { buildShots, sampleTour, totalDuration, computeStats, BENCH_VERSION, WARMUP_S, WEATHER_IDX } from './benchmark.js';
import { showResults, fpsSeries, resultText } from './benchui.js';
import { STEREO_MODES } from './stereo.js';
import { SbsMirror } from './sbsui.js';
import { breezeStrength } from './breeze.js';
import { Motes, Leaves } from './ambient.js';
import { TouchControls, isTouchDevice } from './touch.js';
import benchBin from '../assets/models/bench.bin';
import signBin from '../assets/models/sign.bin';
import rock0Bin from '../assets/models/rock0.bin';
import rock1Bin from '../assets/models/rock1.bin';
import rock2Bin from '../assets/models/rock2.bin';
import { parseModel, toGameMesh } from './imported.js';
import { mossify, tuftMesh } from './forestfloor.js';
import { CLUMPS, BLADE_UV } from './foliagetex.js';
import grassClumpsJpg from '../assets/tex/grass_clumps.jpg';
import grassBladesJpg from '../assets/tex/grass_blades.jpg';
import { loadAlbedo, loadDetail } from './world.js';
import { INST_FLOATS } from './props.js';
import { logMesh, stumpMesh, mossRockMesh, mossPatchMesh } from './forestfloor.js';
import { makeFoliage } from './foliagetex.js';
import { createWalker, updateWalker, placeWalker, EYE_HEIGHT } from './walker.js';
import { createSky, computeSky } from './atmosphere.js';
import { Renderer } from './gpu.js';
import { GLRenderer } from './gl.js';
import { placeLandmarks, placeForest, placeRocks, placeTufts, placeFlowerFields, splitVariants } from './props.js';
import { spruceMesh, larchMesh, arollaMesh, shrubMesh, fernMesh, flowerMesh, TREE_VARIANTS } from './trees.js';
import * as M from './mesh.js';
import { Herd, Birds, Butterflies } from './life.js';
import { WalkAudio } from './audio.js';
import windOpus from '../assets/audio/wind.opus';
import waterOpus from '../assets/audio/water.opus';
import birdsOpus from '../assets/audio/birds.opus';
import stepsOpus from '../assets/audio/steps.opus';
import { surfaceAt, meadowAt } from './surface.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let canvas = $('c');
// Gráficos: 'auto' (WebGPU se houver GPU real, senão WebGL2), 'gpu' (só WebGPU) ou 'gl' (WebGL2 compatível).
const gfxPref = params.get('gfx') || (() => { try { return localStorage.getItem('walk.gfx'); } catch { return null; } })() || 'auto';
// 3D: 'off' (padrão), 'sbs' (lado a lado em metade) ou 'anaglyph' (vermelho-ciano). ?stereo= > escolha salva > desligado.
const stereoPref = params.get('stereo') ?? (() => { try { return localStorage.getItem('walk.stereo'); } catch { return null; } })() ?? 'off';
let stereoWanted = stereoPref;   // a escolha vale mesmo se feita antes de o renderizador existir
const sbsUi = new SbsMirror($('ui'), $('ui2'));   // lado a lado: a interface uma vez em cada metade (src/sbsui.js)

const state = {
  hour: parseFloat(params.get('t') ?? '9.2'),
  timeFlow: params.has('t') ? 0 : 1 / 180,   // horas de jogo por segundo real (1 h a cada 3 min)
  paused: false,
  weatherIdx: 0, hud: true, perf: params.has('perf'),
};
// Presets de clima: [nuvens, névoa, neve, vento]
const WEATHER = [
  { name: 'wClear', cloud: 0.18, fog: 0.05, snow: 0.0, wind: 0.25 },
  { name: 'wSparse', cloud: 0.5, fog: 0.15, snow: 0.0, wind: 0.5 },
  { name: 'wOvercast', cloud: 0.92, fog: 0.4, snow: 0.1, wind: 0.7 },
  { name: 'wFog', cloud: 0.4, fog: 0.85, snow: 0.0, wind: 0.15 },
  { name: 'wSnow', cloud: 0.75, fog: 0.3, snow: 0.8, wind: 0.6 },
];
const weather = { cloud: WEATHER[0].cloud, fog: WEATHER[0].fog, snow: WEATHER[0].snow, wind: WEATHER[0].wind };
if (params.has('w')) state.weatherIdx = Math.min(WEATHER.length - 1, +params.get('w') | 0);
if (params.has('cloud')) WEATHER[state.weatherIdx].cloud = +params.get('cloud');

const keys = new Set();
// Câmera livre (voo): V liga/desliga; WASD + Q/E (ou Espaço) para subir/descer; Shift = turbo; roda do mouse ajusta a velocidade.
const free = { on: false, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 80 };
let locked = false, yawInput = 0, pitchInput = 0;
let renderer, walker, ground, terrain, herd, birds, butterflies, motes, leaves;
const audio = new WalkAudio({ wind: windOpus, water: waterOpus, birds: birdsOpus, steps: stepsOpus });
const sky = createSky();
const cam = { ex: 0, ey: 0, ez: 0, yaw: 0, pitch: 0, roll: 0, pitchBob: 0, fovKick: 0, time: 0, sky, weather };

// Idioma: ?lang= > preferência salva > idioma do navegador. Trocar no seletor recarrega a página.
{
  let saved = null; try { saved = localStorage.getItem('walk.lang'); } catch { /* armazenamento bloqueado */ }
  setLang(detectLang(location.search, saved, navigator.languages?.length ? [...navigator.languages] : navigator.language)); applyLang();
  const sel = $('lang'); sel.value = getLang();
  sel.addEventListener('change', () => {
    try { localStorage.setItem('walk.lang', sel.value); } catch { /* ignora */ }
    const u = new URL(location.href); u.searchParams.delete('lang'); location.href = u.toString();
  });
}
function setStatus(t, p) { $('status').textContent = t; if (p != null) $('bar').style.width = (p * 100).toFixed(0) + '%'; }
function toast(msg, ms = 1800) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), ms); }
function showError(e) {
  console.error(e);
  $('barWrap').hidden = true; $('go').hidden = true;
  setStatus(t('failed'));
  const el = $('err'); el.hidden = false;
  el.textContent = String(e && e.message || e) +
    t('failedHint');
}

/** Cria o renderizador conforme a preferência; em 'auto', cai para WebGL2 se o WebGPU faltar, falhar ou for por software. */
async function createRenderer(models, world) {
  const data = world.data;
  // Celular: menos pixels e MSAA 2x (a resolução ainda se adapta ao desempenho).
  const base = { albedo: world.albedo, detail: world.detail, detailN: world.detailN, foliage: world.foliage, rgb: world.rgb, scale: +(params.get('scale') || (isTouchDevice() ? 0.75 : 1)), msaa: +(params.get('msaa') || (isTouchDevice() ? 2 : 4)), models, off: params.get('off') || '' };
  let why = '';
  if (gfxPref !== 'gl') {
    try {
      if (!navigator.gpu) throw new Error(t('noWebgpu'));
      const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!ad) throw new Error('nenhum adaptador WebGPU (GPU/driver sem suporte)');
      if (gfxPref === 'auto' && (ad.isFallbackAdapter || ad.info?.isFallbackAdapter)) throw new Error('o WebGPU roda por software (lento)');
      return { r: await Renderer.create(canvas, data, base), why };
    } catch (e) {
      if (gfxPref === 'gpu') throw e;
      why = String(e && e.message || e);
      const c2 = canvas.cloneNode(false); canvas.replaceWith(c2); canvas = c2; bindCanvas();   // o canvas pode já ter contexto WebGPU
    }
  }
  return { r: await GLRenderer.create(canvas, data, base), why };
}

// ---------- Entrada ----------
addEventListener('keydown', (e) => {
  if (e.repeat && 'cCmMfFhHpP'.includes(e.key)) return;
  keys.add(e.code);
  switch (e.code) {
    case 'KeyC': cycleWeather(); break;
    case 'KeyM': audio.start(); audio.setMuted(!audio.muted); toast(t(audio.muted ? 'soundOff' : 'soundOn')); break;
    case 'KeyP': state.paused = !state.paused; toast(t(state.paused ? 'timeFixed' : 'timeRunning')); break;
    case 'KeyV': toggleFree(); break;
    case 'KeyG': goViewpoint(); break;
    case 'KeyE': if (!free.on) toggleSit(); break;
    case 'KeyB': landWhereFlown = !landWhereFlown; toast(t(landWhereFlown ? 'landOn' : 'landBack')); break;
    case 'KeyH': state.hud = !state.hud; $('hud').classList.toggle('on', state.hud); break;
    case 'KeyF': state.perf = !state.perf; $('perf').style.display = state.perf ? 'block' : 'none'; break;
  }
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('mousemove', (e) => {
  if (!locked) return;
  yawInput -= e.movementX * 0.0022; pitchInput -= e.movementY * 0.0022;
});
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  $('card').classList.toggle('hide', locked || !renderer);
  if (!locked && renderer) { $('go').hidden = false; $('go').textContent = t('resume'); $('keys').hidden = false; }
});
function cycleWeather() { state.weatherIdx = (state.weatherIdx + 1) % WEATHER.length; toast(t('weather', { name: t(WEATHER[state.weatherIdx].name) })); }
function goViewpoint() {   // vai direto ao mirante, olhando para o lago
  if (!viewpoint || !walker) return;
  if (free.on) { free.on = false; touch?.setFlying(false); }
  placeWalker(walker, viewpoint.x, viewpoint.z, 10); walker.yaw = Math.atan2(-(LAKE.x - walker.x), -(LAKE.z - walker.z)); walker.pitch = 0.02;
  toast(t('atViewpoint'), 3000);
}
// ---------- Sentar no banco do mirante ----------
const SIT_EYE = 1.12, SIT_REACH = 5;     // altura dos olhos sentado (m) e distância para poder sentar
const sit = { on: false, k: 0, spot: null };
const ease01 = (u) => u * u * (3 - 2 * u);
const nearSeat = () => { let b = null, bd = SIT_REACH; for (const s of seats) { const d = Math.hypot(walker.x - s.x, walker.z - s.z); if (d < bd) { bd = d; b = s; } } return b; };
function toggleSit() {
  if (!walker || free.on || bench.active) return;
  if (sit.on) { sit.on = false; return; }               // levanta: k volta a 0
  const s = nearSeat(); if (!s) return;
  sit.spot = s; sit.on = true;
  walker.yaw = Math.atan2(-(LAKE.x - s.x), -(LAKE.z - s.z)); walker.pitch = 0.1;
}
// Chegada = pôr do sol: a hora alvo sobe com a aproximação do mirante (16h20 a 900 m → 18h42 ao chegar) e a hora real
// é puxada até ela com aceleração suave (nunca volta atrás; vale também para quem chega voando ou com a tecla G).
const SUNSET_HOUR = 18.7, APPROACH_FAR = 900, APPROACH_NEAR = 40, APPROACH_SPAN = 2.4, APPROACH_MAX_RATE = 0.12;   // horas, m, m, h, h/s
const approachHour = (d) => { const u = Math.min(1, Math.max(0, (d - APPROACH_NEAR) / (APPROACH_FAR - APPROACH_NEAR))); return SUNSET_HOUR - APPROACH_SPAN * u * u * (3 - 2 * u); };
/** Taxa extra (h/s) para a hora real alcançar a hora alvo da aproximação; 0 se já passou dela ou se a hora é fixa. */
function approachPull(hour, cx, cz) {
  if (!viewpoint || params.has('t')) return 0;
  const d = Math.hypot(cx - viewpoint.x, cz - viewpoint.z);
  if (d > APPROACH_FAR) return 0;
  const delta = (approachHour(d) - hour + 24) % 24;
  return delta > 1e-3 && delta < 14 ? Math.min(APPROACH_MAX_RATE, delta * 0.25) : 0;
}
for (const ev of ['pointerdown', 'pointerup', 'touchstart']) $('sit').addEventListener(ev, (e) => e.stopPropagation());   // não vira arrasto de olhar
$('sit').addEventListener('click', () => { toggleSit(); $('sit').blur(); });
let landWhereFlown = true;      // B: ao sair do voo, o caminhante pousa onde a câmera estava (atalho para chegar ao mirante)
function toggleFree() {
  free.on = !free.on; touch?.setFlying(free.on);
  if (!free.on && landWhereFlown) {
    const ok = placeWalker(walker, free.x, free.z);
    walker.yaw = free.yaw; walker.pitch = 0;
    toast(t(ok ? 'landed' : 'noGround'));
    return;
  }
  if (free.on) { free.x = cam.ex; free.y = cam.ey + 30; free.z = cam.ez; free.yaw = walker.yaw; free.pitch = walker.pitch; }
  toast(free.on ? t('freeCam', { speed: Math.round(free.speed), hint: t(touch ? 'freeHintTouch' : 'freeHintDesk') }) : t('backOnTrail'));
}
addEventListener('wheel', (e) => {
  if (!free.on) return;
  free.speed = Math.min(2500, Math.max(5, free.speed * Math.exp(-e.deltaY * 0.0015)));
  toast(t('freeSpeed', { speed: Math.round(free.speed) }));
}, { passive: true });
// Toque: sem trava de ponteiro; "locked" vale enquanto os controles na tela estão ativos.
const touchMode = isTouchDevice();
const touch = touchMode ? new TouchControls({
  look: (y, p) => { yawInput += y; pitchInput += p; },
  key: (c, d) => (d ? keys.add(c) : keys.delete(c)),
  press: (a) => { if (a === 'fly') toggleFree(); else if (a === 'view') goViewpoint(); else if (a === 'weather') cycleWeather(); },
  menu: () => { locked = false; touch.show(false); $('card').classList.remove('hide'); $('go').hidden = false; $('go').textContent = t('resume'); $('keys').hidden = false; },
}, $('ui')) : null;
if (touch) { $('keys').dataset.i18nHtml = 'keysTouch'; $('keys').innerHTML = t('keysTouch'); }
if (touch) {   // hora do dia e pausa no menu (no desktop são as teclas [ ] P)
  const bar = document.createElement('div'); bar.className = 'actions'; bar.style.marginTop = '14px';
  for (const [label, fn] of [[t('hourMinus'), () => { state.hour = (state.hour + 23) % 24; }], [t('hourPlus'), () => { state.hour = (state.hour + 1) % 24; }], [t('pauseResume'), () => { state.paused = !state.paused; toast(t(state.paused ? 'timeFixed' : 'timeRunning')); }]]) {
    const b = document.createElement('button'); b.textContent = label; b.className = 'sec'; b.style.cssText = 'flex:1 1 28%;padding:8px 12px'; b.addEventListener('click', fn); bar.append(b);
  }
  $('keys').after(bar);
}

// ---------- Benchmark ----------
const bench = { active: false };
const BEST_KEY = 'walk.bench.best';
const bestKey = (m) => (m === 'off' ? BEST_KEY : BEST_KEY + '.' + m);   // melhor local por modo; o de 2D é o de sempre
const benchSpeed = +(params.get('benchspeed') || 1), benchAt = +(params.get('benchat') || 0);   // depuração: velocidade e instante inicial do passeio     // só para testes: acelera o passeio (resultado marcado como não oficial)
function startBench(plan = 1) {
  if (!renderer || !benchCtx || bench.active) return;
  const H = +$('bpre').value, ch = renderer.canvas.height;
  Object.assign(bench, { active: true, plan, runs: [], shots: buildShots(benchCtx), prevScale: renderer.scale, preset: H ? H + 'p' : t('bNative'), stereo: renderer.stereo || 'off' });
  bench.total = totalDuration(bench.shots);
  renderer.resize(H ? Math.max(0.25, Math.min(3, H / ch)) : 1);
  Object.assign(weather, { cloud: WEATHER[WEATHER_IDX].cloud, fog: WEATHER[WEATHER_IDX].fog, snow: 0, wind: WEATHER[WEATHER_IDX].wind }); state.weatherIdx = WEATHER_IDX;
  locked = false; touch?.show(false); free.on = false;
  $('card').classList.add('hide'); $('bres').classList.add('hide'); $('hud').classList.remove('on'); $('toast').classList.remove('on');
  $('bov').classList.add('on');
  beginRun();
}
/** Zera o estado de uma execução (o benchmark pode encadear várias para tirar a mediana). */
function beginRun() {
  Object.assign(bench, { t0: 0, runT0: 0, phase: 'warm', ms: [], tt: [], shotOf: [], liveT: 0, lastShot: -1 });
  $('bttl').textContent = t(bench.shots[0].name); $('bfade').style.opacity = 0; $('bprog').style.width = '0';
  $('bsub').textContent = (bench.plan > 1 ? t('bRunOf', { i: bench.runs.length + 1, n: bench.plan }) + ' · ' : '') + t('bPreload');
}
function endBench(done) {
  if (!done) { bench.active = false; renderer.recording = false; $('bov').classList.remove('on'); renderer.resize(bench.prevScale); $('hud').classList.add('on'); $('card').classList.remove('hide'); $('go').hidden = false; $('go').textContent = t('resume'); return; }
  renderer.recording = false;
  const st = computeStats(bench.ms, bench.shotOf), gs = renderer.gpuSamples, gpuMs = gs.length ? gs.reduce((a, b) => a + b, 0) / gs.length : 0;
  bench.runs.push({ version: BENCH_VERSION, official: benchSpeed === 1 && !benchAt, ...st, perShot: st.perShot.map((p) => ({ ...p, name: bench.shots[p.shot].name })), gpuMs,
    backend: renderer.backend === 'webgl2' ? 'WebGL2' : 'WebGPU', gpu: renderer.info || 'n/d', width: renderer.rw, height: renderer.rh, preset: bench.preset,
    duration: bench.total / benchSpeed, date: new Date().toISOString(), stereo: bench.stereo, series: fpsSeries(bench.tt, bench.ms) });
  if (bench.runs.length < bench.plan) { beginRun(); return; }
  bench.active = false;
  $('bov').classList.remove('on'); renderer.resize(bench.prevScale); $('hud').classList.add('on');
  const sorted = [...bench.runs].sort((a, b) => a.score - b.score), r = { ...sorted[sorted.length >> 1] };   // mediana (a execução do meio)
  r.allScores = bench.runs.map((x) => x.score);
  let best = 0; try { best = +localStorage.getItem(bestKey(r.stereo)) || 0; if (r.score > best && r.official) { localStorage.setItem(bestKey(r.stereo), r.score); best = r.score; } } catch {}
  r.best = best;
  r.bests = {}; for (const m of STEREO_MODES) { let v = 0; try { v = +localStorage.getItem(bestKey(m)) || 0; } catch {} r.bests[m] = v; }   // o cartão mostra os três
  const series = r.series; delete r.series;
  bench.result = r; window.__bench = r;
  const edges = []; let acc = 0; for (const s of bench.shots.slice(0, -1)) { acc += s.dur; edges.push(acc); }
  showResults(r, series, edges, $);
}
/** Pré-carga: parte parado, visita rapidamente cada cena (carrega chunks, texturas e pipelines) e volta ao início. */
const WARM_HOLD = 1500, WARM_SHOT = 800;
function warmPose(el) {
  const sh = bench.shots, n = sh.length;
  if (el >= WARM_HOLD && el < WARM_HOLD + n * WARM_SHOT) {
    const i = Math.floor((el - WARM_HOLD) / WARM_SHOT); let t = 0; for (let k = 0; k < i; k++) t += sh[k].dur;
    return sampleTour(bench.shots, t + sh[i].dur * 0.5);
  }
  return sampleTour(bench.shots, 0);
}
/** Avança o passeio por quadro: pré-carga, depois mede cada quadro (ms) até o fim. Devolve a pose da câmera. */
function benchTick(now, dtMs) {
  if (bench.phase === 'warm') {
    if (!bench.t0) bench.t0 = now;
    const el = now - bench.t0, p = warmPose(el); p.fade = 0;
    $('bfade').style.opacity = Math.max(0, 1 - el / 600);
    const grassBusy = renderer.grass && renderer.grass.row < renderer.grass.S;
    if (el >= WARM_HOLD * 2 + bench.shots.length * WARM_SHOT && !grassBusy) { bench.phase = 'run'; bench.runT0 = now; renderer.gpuSamples.length = 0; renderer.recording = true; $('bsub').textContent = (bench.plan > 1 ? t('bRunOf', { i: bench.runs.length + 1, n: bench.plan }) : 'Benchmark'); }
    return p;
  }
  const ts = benchAt + ((now - bench.runT0) / 1000) * benchSpeed;
  if (ts >= bench.total) { endBench(true); return sampleTour(bench.shots, bench.total); }
  const p = sampleTour(bench.shots, ts);
  if (dtMs > 0 && bench.ms.length < 1e6 && ts > 0.05) { bench.ms.push(dtMs); bench.tt.push(ts / benchSpeed); bench.shotOf.push(p.shot); }
  if (p.shot !== bench.lastShot) { bench.lastShot = p.shot; $('bttl').textContent = t(p.shotName); $('bsub').textContent = (bench.plan > 1 ? t('bRunOf', { i: bench.runs.length + 1, n: bench.plan }) + ' · ' : '') + t('bSceneOf', { i: p.shot + 1, n: bench.shots.length }); }
  $('bfade').style.opacity = p.fade; $('bprog').style.width = (100 * ts / bench.total) + '%';
  bench.liveT += dtMs; if (bench.liveT > 250 && dtMs > 0) { bench.liveT = 0; $('blive').textContent = `${(1000 / dtMs).toFixed(0)} fps\n${dtMs.toFixed(1)} ms`; }
  return p;
}
$('bench').addEventListener('click', () => startBench(1));
$('bench3').addEventListener('click', () => startBench(3));
$('bagain').addEventListener('click', () => { $('bres').classList.add('hide'); startBench(bench.plan || 1); });
$('bback').addEventListener('click', () => { $('bres').classList.add('hide'); $('card').classList.remove('hide'); });
$('bcancel').addEventListener('click', () => endBench(false));
addEventListener('keydown', (e) => { if (e.code === 'Escape' && bench.active) endBench(false); });
$('bcopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(resultText(bench.result)); toast(t('bCopied')); } catch { toast(t('bCopyFail')); } });
$('bjson').addEventListener('click', () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(bench.result, null, 2)], { type: 'application/json' }));
  a.download = `the-walk-benchmark-${bench.result.score}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
function startWalk() {
  if (touch) {
    locked = true; $('card').classList.add('hide'); touch.show(true);
    (document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }) ?? Promise.resolve()).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  } else canvas.requestPointerLock?.();
  canvas.focus(); audio.start();
}
$('go').addEventListener('click', startWalk);
function bindCanvas() { canvas.addEventListener('click', () => { if (renderer && !locked && !touch) startWalk(); }); }
bindCanvas();
addEventListener('resize', () => renderer?.resize());

// ---------- Câmera de bancada (para capturas e testes) ----------
const AUTO = params.has('auto');       // caminhada automática pela trilha (testes de desempenho)
let autoIdx = 0;

function applyPose() {
  // ?pose=x,z,yawGraus,pitchGraus
  // ?trail=K[,yawExtraGraus[,pitchGraus]] coloca o caminhante no índice K da trilha, olhando ao longo dela.
  const tk = params.get('trail');
  if (tk) {
    const [k, dyaw = 0, pit = 0] = tk.split(',').map(Number), t = terrain.trail;
    const i = Math.min(t.len - 12, Math.max(0, k | 0));
    walker.x = t.x[i]; walker.z = t.z[i];
    walker.yaw = Math.atan2(-(t.x[i + 10] - t.x[i]), -(t.z[i + 10] - t.z[i])) + dyaw * Math.PI / 180;
    walker.pitch = pit * Math.PI / 180; walker.groundY = heightAt(terrain.data, walker.x, walker.z);
    return;
  }
  const g = params.get('goto');   // ?goto=logs|stumps|moss|boulders0[,n]: aproxima-se da n-ésima instância (depuração)
  if (g && window.__forest) {
    const [nm, nth = 0, dist = 5] = g.split(','), l = /\d$/.test(nm) ? window.__forest[nm.slice(0, -1)][+nm.slice(-1)] : window.__forest[nm];
    const a = l.a, t0 = terrain.trail, idx = Array.from({ length: l.n }, (_, i) => i);
    idx.sort((p, q) => Math.hypot(a[p * 8] - t0.x[0], a[p * 8 + 2] - t0.z[0]) - Math.hypot(a[q * 8] - t0.x[0], a[q * 8 + 2] - t0.z[0]));   // da mais próxima do início
    const o = idx[Math.min(l.n - 1, +nth)] * INST_FLOATS;
    walker.x = a[o] - dist; walker.z = a[o + 2] + 0.2; walker.yaw = -Math.PI / 2; walker.pitch = -Math.atan(0.9 / dist); walker.groundY = heightAt(terrain.data, walker.x, walker.z);
    return;
  }
  const p = params.get('pose');
  if (!p) return;
  const [x, z, yaw, pitch] = p.split(',').map(Number);
  walker.x = x; walker.z = z; walker.yaw = yaw * Math.PI / 180; walker.pitch = pitch * Math.PI / 180;
  walker.groundY = heightAt(terrain.data, x, z);
}

function steerAuto(w, dt) {
  // Persegue um ponto 14 m à frente na trilha e olha levemente em volta.
  const t = terrain.trail;
  let best = autoIdx, bd = 1e9;
  for (let i = Math.max(0, autoIdx - 30); i < Math.min(t.len, autoIdx + 60); i++) {
    const d = Math.hypot(t.x[i] - w.x, t.z[i] - w.z); if (d < bd) { bd = d; best = i; }
  }
  autoIdx = best;
  const k = Math.min(t.len - 1, best + 14);
  const dx = t.x[k] - w.x, dz = t.z[k] - w.z;
  const want = Math.atan2(-dx, -dz);
  let da = want - w.yaw; da = Math.atan2(Math.sin(da), Math.cos(da));
  w.yaw += da * Math.min(1, dt * 2.5);
  w.pitch = -0.04 + Math.sin(w.stepCount * 0.05 + performance.now() * 0.0003) * 0.1;
}

// ---------- Laço principal ----------
const frameLog = new Float32Array(1 << 16), cpuLog = new Float32Array(1 << 16); let frameN = 0; let recording = false;
let audioT = 0, last = 0, hudT = 0, adaptT = 0, avgDt = 1 / 60, perfT = 0;

let healthT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  // Rede de segurança: em "Automático", se o WebGPU gerar erros de validação (driver/limites do aparelho), recarrega em WebGL2.
  if (++healthT === 90 && renderer?.backend !== 'webgl2' && renderer?.errors?.length && gfxPref === 'auto' && !params.has('gfx')) {
    const u = new URL(location.href); u.searchParams.set('gfx', 'gl'); location.replace(u);
  }
  if (!renderer) return;
  const dtMs = last ? now - last : 16.7; last = now;
  const dt = Math.min(dtMs / 1000, 0.05);
  if (recording && frameN < frameLog.length) frameLog[frameN++] = dtMs;
  avgDt += (dt - avgDt) * 0.05;

  const bp = bench.active ? benchTick(now, dtMs) : null;   // benchmark: a câmera e a hora vêm do passeio
  // Hora do dia.
  if (!bp && (locked || AUTO)) {
    let rate = state.paused ? 0 : state.timeFlow;
    if (keys.has('BracketRight') || keys.has('Period')) rate += 0.6;
    if (keys.has('BracketLeft') || keys.has('Comma')) rate -= 0.6;
    if (sit.on) rate *= 2;                                       // sentado, o tempo passa um pouco mais rápido
    if (!state.paused) rate = Math.max(rate, approachPull(state.hour, cam.ex, cam.ez));
    state.hour = (state.hour + rate * dt + 24) % 24;
  }
  if (bp) state.hour = bp.hour;
  // Clima: aproxima suavemente do preset escolhido.
  const wt = WEATHER[state.weatherIdx], k = 1 - Math.exp(-dt / 2.5);
  weather.cloud += (wt.cloud - weather.cloud) * k; weather.fog += (wt.fog - weather.fog) * k;
  weather.snow += (wt.snow - weather.snow) * k; weather.wind += (wt.wind - weather.wind) * k;
  computeSky(state.hour, weather.cloud, sky);

  // Câmera livre: voa sem corpo simulado (o caminhante fica parado onde estava).
  if (bp) { /* câmera do benchmark: sem física nem entrada */ } else
  if (free.on) {
    free.yaw += yawInput; free.pitch = Math.max(-1.55, Math.min(1.55, free.pitch + pitchInput)); yawInput = 0; pitchInput = 0;
    if (locked || AUTO) {
      const sp = free.speed * (keys.has('ShiftLeft') || keys.has('ShiftRight') || touch?.run ? 5 : 1) * dt;
      const cy = Math.cos(free.yaw), sy = Math.sin(free.yaw), cp = Math.cos(free.pitch), sp2 = Math.sin(free.pitch);
      const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) + (touch?.fwd || 0);
      const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + (touch?.strafe || 0);
      const u = (keys.has('KeyE') || keys.has('Space') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
      free.x += (-sy * cp * f + cy * r) * sp; free.z += (-cy * cp * f - sy * r) * sp; free.y += (sp2 * f + u) * sp;
    }
    const lim = 4140;                                           // mantém dentro do mundo (o mirante do lago fica em x≈4030)
    free.x = Math.max(-lim, Math.min(lim, free.x)); free.z = Math.max(-lim, Math.min(lim, free.z));
    free.y = Math.max(heightAt(terrain.data, free.x, free.z) + 2, Math.min(6000, free.y));   // nunca atravessa o chão
  } else
  // Caminhada.
  if (locked || AUTO) {
    walker.yaw += yawInput; walker.pitch = Math.max(-1.45, Math.min(1.45, walker.pitch + pitchInput));
    yawInput = 0; pitchInput = 0;
    let fwd = 0, strafe = 0;
    if (AUTO) { steerAuto(walker, dt); fwd = 1; }
    else {
      if (keys.has('KeyW') || keys.has('ArrowUp')) fwd += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) fwd -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;
      if (touch) { fwd += touch.fwd; strafe += touch.strafe; }
    }
    if (sit.on && (Math.abs(fwd) > 0.2 || Math.abs(strafe) > 0.2)) sit.on = false;   // andar levanta
    if (sit.on || sit.k > 0) { fwd = 0; strafe = 0; }
    updateWalker(walker, dt, fwd, strafe, keys.has('ShiftLeft') || keys.has('ShiftRight') || !!touch?.run);
  } else {
    updateWalker(walker, dt, 0, 0, false);     // parado: só assenta no chão
  }

  if (bp) {
    cam.ex = bp.x; cam.ey = bp.y; cam.ez = bp.z; cam.yaw = bp.yaw; cam.pitch = bp.pitch; cam.roll = 0; cam.pitchBob = 0; cam.fovKick = 0;
    walker.x = bp.x; walker.z = bp.z;
  } else if (free.on) {
    cam.ex = free.x; cam.ey = free.y; cam.ez = free.z; cam.yaw = free.yaw; cam.pitch = free.pitch; cam.roll = 0; cam.pitchBob = 0; cam.fovKick = 0;
  } else {
    cam.ex = walker.eyeX; cam.ey = walker.eyeY; cam.ez = walker.eyeZ;
    cam.yaw = walker.yaw; cam.pitch = walker.pitch; cam.roll = walker.roll; cam.pitchBob = walker.pitchBob; cam.fovKick = walker.fovKick;
  }
  // Sentado: a câmera desliza até o assento (e volta ao levantar); respiração suave.
  if (!bp && !free.on) {
    sit.k = Math.max(0, Math.min(1, sit.k + (sit.on ? dt / 1.6 : -dt / 1.2)));
    if (sit.k > 0 && sit.spot) {
      const e = ease01(sit.k), s = sit.spot, sw = Math.sin(now / 1000 * 0.9) * 0.004;
      cam.ex += (s.x - cam.ex) * e; cam.ez += (s.z - cam.ez) * e; cam.ey += (s.y + SIT_EYE + sw - cam.ey) * e;
      cam.pitchBob = 0; cam.fovKick = 0; cam.roll *= 1 - e;
    }
    const sh = $('sit'), want = sit.on ? (touch ? 'standTap' : 'standKey') : (!locked && !AUTO && !touch) || !walker || bench.active || free.on || !nearSeat() ? null : (touch ? 'sitTap' : 'sitKey');
    const txt = want && (sit.on || sit.k === 0) ? t(want) : null;
    if (txt) { if (sh.hidden || sh.textContent !== txt) { sh.textContent = txt; sh.hidden = false; } } else if (!sh.hidden) sh.hidden = true;
  }
  // Marcos da caminhada: mensagens únicas ao chegar a cada ponto (bancos, lago).
  if (!free.on && terrain) for (const m of milestones) {
    if (!m.done && Math.hypot(walker.x - m.x, walker.z - m.z) < m.r) { m.done = true; toast(m.msg, 6000); if (m.sunset) toast(t('msgSunset'), 5000); }
  }
  cam.time = bp ? bp.t + 100 : now / 1000;
  cam.breeze = breezeStrength(cam.time, weather.wind);     // a mesma rajada move árvores, grama, folhas, poeira e o som do vento
  // Fauna.
  herd.update(dt); renderer.setByName.cows.update(herd.out);
  birds.update(dt, cam.time); renderer.setByName.birds.update(birds.out);
  butterflies.update(cam.time, walker.x, walker.z, meadowAt(terrain.data, walker.x, walker.z)); renderer.setByName.butterflies.update(butterflies.out);
  motes.update(cam.time, dt, cam.ex, cam.ey, cam.ez, cam.breeze); renderer.setByName.motes.update(motes.out);
  leaves.update(cam.time, dt, cam.ex, cam.ez, cam.breeze); renderer.setByName.leaves.update(leaves.out);
  // Áudio: passos e ambiente.
  if (!free.on && walker.stepEvent) audio.footstep(surfaceAt(terrain.data, walker.x, walker.z, weather.snow), walker.lastStepSpeed, walker.stepEvent);
  audioT += dt;
  if (audioT > 0.1) {
    audio.update(audioT, { wind: weather.wind, breeze: cam.breeze, alt: free.on ? free.y : walker.groundY, x: free.on ? free.x : walker.x, z: free.on ? free.z : walker.z, sunElev: sky.elevation, night: sky.night, effort: walker.effort, breath: walker.breath, meadow: meadowAt(terrain.data, walker.x, walker.z), inForest: false });
    audioT = 0;
  }
  const c0 = performance.now();
  renderer.frame(cam);
  if (recording && frameN < frameLog.length) cpuLog[frameN - 1] = performance.now() - c0;

  // Resolução dinâmica: mantém a fluidez trocando nitidez por velocidade quando necessário.
  adaptT += dt;
  if (adaptT > 2.5 && !params.has('fixed') && !bench.active) {
    adaptT = 0;
    const ms = avgDt * 1000, target = +(params.get('fps') || 60);
    const budget = 1000 / target;
    if (ms > budget * 1.1 && renderer.scale > 0.55) renderer.resize(Math.max(0.55, +(renderer.scale - 0.1).toFixed(2)));
    else if (ms < budget * 0.78 && renderer.scale < 1) renderer.resize(Math.min(1, +(renderer.scale + 0.05).toFixed(2)));
  }

  // HUD a ~4 Hz.
  hudT += dt;
  if (hudT > 0.25 && !bench.active) {
    hudT = 0;
    $('alt').textContent = Math.round(free.on ? free.y : walker.groundY + EYE_HEIGHT);
    const deg = ((-(free.on ? free.yaw : walker.yaw) * 180 / Math.PI) % 360 + 360) % 360;
    $('hdg').textContent = t('compass')[Math.round(deg / 45) % 8] + ' ' + Math.round(deg) + '°';
    if (viewpoint) {   // destino: distância e direção relativa ao olhar
      const px = free.on ? free.x : walker.x, pz = free.on ? free.z : walker.z, dx = viewpoint.x - px, dz = viewpoint.z - pz, d = Math.hypot(dx, dz);
      const rel = ((Math.atan2(dx, -dz) * 180 / Math.PI - deg) % 360 + 360) % 360;
      $('dest').textContent = d < 25 ? t('destArrived') : t('dest', { arrow: ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][Math.round(rel / 45) % 8], dist: d >= 1000 ? t('km', { v: (d / 1000).toFixed(1).replace('.', getLang() === 'pt' ? ',' : '.') }) : t('m', { v: Math.round(d) }) });
    }
    const hh = Math.floor(state.hour), mm = Math.floor((state.hour - hh) * 60);
    $('clock').textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
    if (state.perf) {
      $('perf').textContent = `${(1000 * avgDt).toFixed(1)} ms (${(1 / avgDt).toFixed(0)} fps)\n${renderer.backend === 'webgl2' ? 'WebGL2' : 'WebGPU'}  GPU ${renderer.gpuMsAvg ? renderer.gpuMsAvg.toFixed(2) + ' ms' : 'n/d'}\nescala ${renderer.scale.toFixed(2)}  ${renderer.rw}×${renderer.rh}\nchunks ${renderer.drawStats.chunks}`;
    }
  }
}

// ---------- Boot ----------
const milestones = [];
let benchCtx = null;      // dados para o passeio do benchmark
let seats = [];           // bancos do mirante: { x, y, z } (voltados para o lago)
let viewpoint = null;     // fim da trilha: mirante do Riffelsee
async function boot() {
  try {
    setStatus(t('loadTerrain'), 0.02);
    setStatus(t('loadAerial'), 0.03);
    const alb = await loadAlbedo(albedoJpg);
    terrain = await generateTerrain({ heightsZ, rgb: alb.rgb }, (p) => setStatus(t('loadTerrain'), 0.1 + p * 0.7), () => new Promise((r) => setTimeout(r, 0)));
    terrain.albedo = alb.levels; terrain.rgb = alb.rgb; terrain.detail = await loadDetail(detailJpg); terrain.detailN = await loadDetail(normalJpg); terrain.foliage = await makeFoliage(twigsJpg, fernPng, leavesJpg, { clumps: grassClumpsJpg, blades: grassBladesJpg });
    setStatus(t('loadGpu'), 0.85);
    setStatus(t('loadForest'), 0.82);
    await new Promise((r) => setTimeout(r, 0));
    const lm = placeLandmarks(terrain.data, terrain.trail);
    const forest = placeForest(terrain.data, lm.exclusions, terrain.rgb);
    placeFlowerFields(forest.flowers, terrain.data, terrain.trail, lm.exclusions, terrain.rgb);
    const tufts = placeTufts(terrain.data, terrain.trail, lm.exclusions, terrain.rgb);
    const rocks = placeRocks(terrain.data, lm.exclusions);
    forest.tufts = tufts; forest.rockList = rocks; window.__forest = forest;   // inspeção em ferramentas/depuração
    const kEnd = terrain.trail.len - 1;
    viewpoint = { x: terrain.trail.x[kEnd], z: terrain.trail.z[kEnd] };
    const bd = lm.benches.data(); seats = [lm.benches.n - 2, lm.benches.n - 1].filter((i) => i >= 0).map((i) => ({ x: bd[i * 8], y: bd[i * 8 + 1], z: bd[i * 8 + 2] }));
    const sg = lm.signs.data(), last = (lm.signs.n - 1) * 8;
    benchCtx = { trail: terrain.trail, heightAt: (x, z) => heightAt(terrain.data, x, z), waterLevel: WATER_LEVEL, lake: LAKE, viewpoint,
      signs: Array.from({ length: lm.signs.n }, (_, i) => ({ x: sg[i * 8], z: sg[i * 8 + 2] })), landmark: { x: sg[last], z: sg[last + 2] } };
    milestones.push({ x: LAKE.x, z: LAKE.z, r: 140, msg: t('msgLake'), done: false },
      { x: terrain.trail.x[kEnd], z: terrain.trail.z[kEnd], r: 22, msg: t('msgViewpoint'), done: false, sunset: true });
    const bellSpots = lm.chaletSpots.length ? lm.chaletSpots : [{ x: terrain.trail.x[200], z: terrain.trail.z[200] }];
    herd = new Herd(terrain.data, bellSpots, 5);
    birds = new Birds(terrain.data, 6);
    butterflies = new Butterflies(terrain.data, 28);
    motes = new Motes(170); leaves = new Leaves(terrain.data, 56);
    const fernModels = [fern0Bin, fern1Bin, fern2Bin, fern3Bin].map((b) => parseModel(b).map((l) => toGameMesh(l, { cls: 4, layer: 3, scale: 2.3, swayFromY: 0.9, color: [0.72, 0.9, 0.62] })));
    const realBoulder = parseModel(boulderBin).map((l) => mossify(toGameMesh(l, { cls: 2, color: [0.30, 0.285, 0.265], scale: 1.6 }), 0.8));
    const blenderModel = (bin, cls, color = [1, 1, 1]) => parseModel(bin).map((l) => toGameMesh(l, { cls, color }));   // tools/blender/make_signs.py
    const realBench = parseModel(benchBin).map((l) => toGameMesh(l, { cls: 1, color: [0.5, 0.5, 0.56] }));   // modelado no Blender (tools/blender/make_bench.py)
    const realLog = parseModel(deadlogBin).map((l) => mossify(toGameMesh(l, { cls: 3, color: [0.12, 0.092, 0.074], scale: 1.6 }), 0.45));
    const models = [
      { name: 'cows', lods: [M.cowMesh(1)], instances: herd.out, dynamic: true, radius: 2 },
      { name: 'birds', lods: [M.birdMesh()], instances: birds.out, dynamic: true, radius: 6 },
      { name: 'butterflies', lods: [M.butterflyMesh()], instances: butterflies.out, dynamic: true, radius: 1 },
      { name: 'motes', lods: [M.moteMesh()], instances: motes.out, dynamic: true, radius: 1, particles: true },
      { name: 'leaves', lods: [M.leafMesh()], instances: leaves.out, dynamic: true, radius: 1 },
      ...[['spruce', spruceMesh, [180, 700, 9000], 9], ['larch', larchMesh, [180, 700, 9000], 8], ['arolla', arollaMesh, [160, 600, 9000], 6]].flatMap(([name, mk, dist, radius]) => {
        const parts = splitVariants(forest[name], TREE_VARIANTS);
        return parts.map((inst, v) => ({ name: name + v, lods: [mk(0, v + 1), mk(1, v + 1), mk(2, v + 1)], instances: inst, dist, radius }));
      }),
      ...fernModels.map((lods, k) => ({ name: 'ferns' + k, lods, instances: forest.ferns[k].data(), dist: [30, 90, 160], radius: 1.0 })),
      ...[0, 1, 2, 3].map((k) => ({ name: 'flowers' + k, lods: [flowerMesh(0, k, 1), flowerMesh(1, k, 1)], instances: forest.flowers[k].data(), dist: [30, 90, 140], radius: 0.6 })),
      { name: 'shrubs', lods: [shrubMesh(0, 1), shrubMesh(1, 1)], instances: forest.shrubs.data(), dist: [70, 300, 380], radius: 1.6 },
      { name: 'tufts', lods: [tuftMesh(0, 1, CLUMPS), tuftMesh(1, 2, CLUMPS)], instances: tufts.data(), dist: [40, 90, 110], radius: 0.9 },
      { name: 'logs', lods: realLog, instances: forest.logs.data(), dist: [120, 260, 260], radius: 4 },
      { name: 'stumps', lods: [stumpMesh(0, 1), stumpMesh(1, 2)], instances: forest.stumps.data(), dist: [100, 220, 220], radius: 1 },
      { name: 'boulders0', lods: realBoulder, instances: forest.boulders[0].data(), dist: [140, 320, 320], radius: 2.5 },
      { name: 'boulders1', lods: [mossRockMesh(0, 2), mossRockMesh(1, 2)], instances: forest.boulders[1].data(), dist: [140, 320, 320], radius: 2.5 },
      { name: 'moss', lods: [mossPatchMesh(0, 1), mossPatchMesh(1, 1)], instances: forest.moss.data(), dist: [45, 110, 110], radius: 1 },
      ...splitVariants(rocks, 3).map((inst, v) => ({ name: 'rocks' + v, lods: blenderModel([rock0Bin, rock1Bin, rock2Bin][v], 2, [0.5, 0.5, 0.53]), instances: inst, dist: [260, 9000, 9000], radius: 1.6 })),   // tools/blender/make_rocks.py
      { name: 'chalets', lods: [M.chaletMesh()], instances: lm.chalets.data(), dist: [9e9, 9e9, 9e9], radius: 9 },
      { name: 'signs', lods: blenderModel(signBin, 1, [0.66, 0.64, 0.62]), instances: lm.signs.data(), dist: [60, 9e9, 9e9], radius: 3 },
      { name: 'benches', lods: realBench, instances: lm.benches.data(), dist: [60, 9e9, 9e9], radius: 2 },
      { name: 'fences', lods: [M.fencePostMesh()], instances: lm.fences.data(), dist: [9e9, 9e9, 9e9], radius: 2 },
      { name: 'marmots', lods: [M.marmotMesh()], instances: lm.marmots.data(), dist: [9e9, 9e9, 9e9], radius: 0.6 },
    ];
    setStatus(t('loadGpu'), 0.9);
    const made = await createRenderer(models, terrain);
    renderer = made.r;
    $('mode').textContent = renderer.backend === 'webgl2'
      ? t('modeGl') + (made.why ? t('modeGlWhy', { why: made.why }) : '')
      : t('modeGpu');
    ground = { height: (x, z) => heightAt(terrain.data, x, z), normalY: (x, z) => normalYAt(terrain.data, x, z), waterDepth: (x, z) => waterDepthAt(terrain.data, x, z) };
    const tr = terrain.trail, dx = tr.x[12] - tr.x[0], dz = tr.z[12] - tr.z[0];
    walker = createWalker(ground, tr.x[0], tr.z[0], Math.atan2(-dx, -dz));
    walker.pitch = 0.02;
    applyPose();
    for (let i = 0; i < 30; i++) updateWalker(walker, 1 / 60, 0, 0, false);
    setStatus(t('ready'), 1);
    $('hud').classList.add('on');
    if (state.perf) $('perf').style.display = 'block';
    await setStereoMode(stereoWanted);
    requestAnimationFrame(frame);
    if (params.has('bench')) { $('card').classList.add('hide'); startBench(+params.get('bench') === 3 ? 3 : 1); }
    else if (AUTO || params.has('nostart')) {
      $('card').classList.add('hide');
    } else {
      $('barWrap').hidden = true; $('go').hidden = false; $('bench').hidden = false; $('bench3').hidden = false; $('keys').hidden = false;
      setStatus(t(touchMode ? 'tapToEnter' : 'clickToEnter'));
    }
    window.__walk = { audio, setStereo: setStereoMode, sbsUi,
      ready: true, free, backend: renderer.backend, renderer, walker, state, weather, cam, sit, get seats() { return seats; }, approachHour, approachPull,
      startRecording() { frameN = 0; recording = true; renderer.gpuSamples.length = 0; renderer.recording = true; },
      stopRecording() { recording = false; renderer.recording = false; return { frames: Array.from(frameLog.subarray(1, frameN)), cpu: Array.from(cpuLog.subarray(1, frameN)), gpu: renderer.gpuSamples.slice() }; },
      setHour(h) { state.hour = h; state.timeFlow = 0; },
      /** Teletransporta ao índice k da trilha (usado pelo teste de desempenho para cobrir o percurso). */
      setTrailIndex(k, dyawDeg = 0) {
        const t = terrain.trail, i = Math.min(t.len - 12, Math.max(0, k | 0));
        walker.x = t.x[i]; walker.z = t.z[i]; walker.groundY = heightAt(terrain.data, walker.x, walker.z);
        walker.yaw = Math.atan2(-(t.x[i + 10] - t.x[i]), -(t.z[i + 10] - t.z[i])) + dyawDeg * Math.PI / 180;
      },
      trailLen: terrain.trail.len,
      errors: renderer.errors,
    };
  } catch (e) { showError(e); window.__walkError = String(e && e.message || e); }
}
// 3D: liga na hora, sem recarregar. Falha ou valor desconhecido: dito na tela e o 3D fica desligado (nada silencioso).
const stereoSel = $('stereo');
async function setStereoMode(mode) {
  if (!STEREO_MODES.includes(mode)) { toast(t('stereoUnknown', { v: mode }), 4000); mode = 'off'; }
  try { await renderer.setStereo(mode); }
  catch (e) { console.error(e); toast(t('stereoFailed', { why: String(e && e.message || e) }), 5000); mode = 'off'; await renderer.setStereo('off'); }
  stereoSel.value = mode; sbsUi.set(mode === 'sbs');
  if (touch) touch.mapX = mode === 'sbs' ? (x) => (x % (innerWidth / 2)) * 2 : null;   // toque: posição na metade → coordenada da interface
}
stereoSel.value = STEREO_MODES.includes(stereoPref) ? stereoPref : 'off';
stereoSel.addEventListener('change', () => {
  try { localStorage.setItem('walk.stereo', stereoSel.value); } catch { /* armazenamento bloqueado */ }
  stereoWanted = stereoSel.value;
  if (params.has('stereo')) { const u = new URL(location.href); u.searchParams.delete('stereo'); history.replaceState(null, '', u); }
  if (renderer) setStereoMode(stereoSel.value);
});
const gfxSel = $('gfx');
gfxSel.value = ['auto', 'gpu', 'gl'].includes(gfxPref) ? gfxPref : 'auto';
gfxSel.addEventListener('change', () => {
  try { localStorage.setItem('walk.gfx', gfxSel.value); } catch { /* armazenamento bloqueado */ }
  const u = new URL(location.href); u.searchParams.delete('gfx'); location.href = u.toString();   // recarrega: o canvas não troca de API
});
boot();
