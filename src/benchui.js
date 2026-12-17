// Interface do benchmark: resultado, gráfico de FPS e exportação. Sem lógica de pontuação (ver benchmark.js).
import { BENCH_VERSION, tierIndex } from './benchmark.js';
import { t } from './i18n.js';
import { STEREO_MODES } from './stereo.js';

const fmt = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '—');

/** Resumo em texto (para copiar/colar em fóruns). */
export function resultText(r) {
  const tier = t('tiers')[tierIndex(r.score)], multi = r.allScores && r.allScores.length > 1;
  const mode = (m) => t('mode_' + m), modes = r.bests ? STEREO_MODES.map((m) => `${mode(m)} ${r.bests[m] || '—'}`).join(' · ') : '';
  return [t('txtTitle', { v: r.version }), ...(r.stereo ? [t('txtMode', { mode: mode(r.stereo) })] : []), t('txtScore', { score: r.score, tier }) + (multi ? t('txtMedian', { scores: r.allScores.join(', ') }) : ''),
    t('txtFps', { avg: fmt(r.avgFps), min: fmt(r.minFps), max: fmt(r.maxFps), low: fmt(r.low1Fps) }),
    t('txtMs', { ms: fmt(r.avgMs, 2) }) + (r.gpuMs ? t('txtGpuMs', { ms: fmt(r.gpuMs, 2) }) : ''),
    `${r.backend} · ${r.width}×${r.height} (${r.preset}) · ${r.frames} / ${fmt(r.duration, 0)} s`,
    t('txtGpu', { gpu: r.gpu }), ...r.perShot.map((p) => t('txtShot', { name: t(p.name), fps: fmt(p.fps) })), ...(modes ? [t('txtModes', { list: modes })] : [])].join('\n');
}

/** Gráfico de FPS (média a cada ~0,5 s) com separadores dos planos. */
export function drawGraph(canvas, series, shotEdges, maxFps = 0) {
  const c = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  c.clearRect(0, 0, W, H);
  if (!series.length) return;
  const top = Math.max(maxFps, ...series.map((p) => p.fps), 30) * 1.1, T = series[series.length - 1].t || 1;
  const X = (t) => 8 + (W - 16) * t / T, Y = (f) => H - 8 - (H - 16) * f / top;
  c.strokeStyle = 'rgba(255,255,255,.12)'; c.fillStyle = 'rgba(255,255,255,.45)'; c.font = '10px ui-monospace, monospace'; c.lineWidth = 1;
  for (const f of [30, 60, 90, 120, 144]) if (f < top) { c.beginPath(); c.moveTo(8, Y(f)); c.lineTo(W - 8, Y(f)); c.stroke(); c.fillText(String(f), 10, Y(f) - 2); }
  for (const e of shotEdges) { c.beginPath(); c.moveTo(X(e), 4); c.lineTo(X(e), H - 4); c.stroke(); }
  c.strokeStyle = '#ffd9a0'; c.lineWidth = 1.6; c.beginPath();
  series.forEach((p, i) => (i ? c.lineTo(X(p.t), Y(p.fps)) : c.moveTo(X(p.t), Y(p.fps)))); c.stroke();
}

/** Agrupa os tempos de quadro em janelas de `win` s → [{t, fps}]. */
export function fpsSeries(times, frameMs, win = 0.5) {
  const out = []; let n = 0, ms = 0, t0 = 0;
  for (let i = 0; i < frameMs.length; i++) {
    n++; ms += frameMs[i];
    if (ms >= win * 1000 || i === frameMs.length - 1) { out.push({ t: times[i], fps: 1000 * n / ms }); n = 0; ms = 0; }
  }
  return out;
}

export function showResults(r, series, edges, $) {
  $('bver').textContent = `Benchmark v${BENCH_VERSION}${r.official ? '' : t('bUnofficial')}`;
  $('bscore').textContent = String(r.score); $('btier').textContent = t('tiers')[tierIndex(r.score)];
  const cell = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  $('bgrid').innerHTML = cell(fmt(r.avgFps), t('sAvg')) + cell(fmt(r.minFps), t('sMin')) + cell(fmt(r.maxFps), t('sMax')) + cell(fmt(r.low1Fps), t('sLow')) + cell(fmt(r.avgMs, 2) + ' ms', t('sFrame')) + (r.gpuMs ? cell(fmt(r.gpuMs, 2) + ' ms', t('sGpu')) : '');
  drawGraph($('bgraph'), series, edges, r.refreshHz || 0);
  // Modo do resultado e o melhor local de cada modo (um 3D nunca substitui nem é comparado em silêncio com o 2D).
  $('bmode').textContent = r.stereo ? t('bMode', { mode: t('mode_' + r.stereo) }) : '';
  $('bmodes').innerHTML = r.bests ? `<caption>${t('bModes')}</caption>` + STEREO_MODES.map((m) => `<tr${m === r.stereo ? ' class="cur"' : ''}><td>${t('mode_' + m)}</td><td>${r.bests[m] || '—'}</td></tr>`).join('') : '';
  $('bmeta').textContent = `${r.backend} · ${r.width}×${r.height} (${r.preset}) · ${r.gpu} · ` + r.perShot.map((p) => `${t(p.name)} ${fmt(p.fps, 0)} fps`).join(' · ') + (r.allScores && r.allScores.length > 1 ? t('bMedian', { n: r.allScores.length, scores: r.allScores.join(', ') }) : '') + (r.best ? t('bBest', { v: r.best }) : '');
  $('bres').classList.remove('hide');
}
