// Interface do benchmark: resultado, gráfico de FPS e exportação. Sem lógica de pontuação (ver benchmark.js).
import { BENCH_VERSION } from './benchmark.js';

const fmt = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '—');

/** Resumo em texto (para copiar/colar em fóruns). */
export function resultText(r) {
  return [`The Walk — Benchmark v${r.version}`, `Pontuação: ${r.score} (${r.tier})` + (r.allScores && r.allScores.length > 1 ? ` — mediana de ${r.allScores.join(', ')}` : ''),
    `FPS médio ${fmt(r.avgFps)} · mín ${fmt(r.minFps)} · máx ${fmt(r.maxFps)} · 1% piores ${fmt(r.low1Fps)}`,
    `Tempo de quadro médio ${fmt(r.avgMs, 2)} ms` + (r.gpuMs ? ` · GPU ${fmt(r.gpuMs, 2)} ms` : ''),
    `${r.backend} · ${r.width}×${r.height} (${r.preset}) · ${r.frames} quadros em ${fmt(r.duration, 0)} s`,
    `GPU: ${r.gpu}`, ...r.perShot.map((p) => `  ${p.name}: ${fmt(p.fps)} fps`)].join('\n');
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
  $('bver').textContent = `Benchmark v${BENCH_VERSION}${r.official ? '' : ' · execução não oficial (velocidade alterada)'}`;
  $('bscore').textContent = String(r.score); $('btier').textContent = r.tier;
  const cell = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  $('bgrid').innerHTML = cell(fmt(r.avgFps), 'FPS médio') + cell(fmt(r.minFps), 'FPS mínimo') + cell(fmt(r.maxFps), 'FPS máximo') + cell(fmt(r.low1Fps), '1% piores (FPS)') + cell(fmt(r.avgMs, 2) + ' ms', 'quadro médio') + (r.gpuMs ? cell(fmt(r.gpuMs, 2) + ' ms', 'GPU média') : '');
  drawGraph($('bgraph'), series, edges, r.refreshHz || 0);
  $('bmeta').textContent = `${r.backend} · ${r.width}×${r.height} (${r.preset}) · ${r.gpu} · ` + r.perShot.map((p) => `${p.name} ${fmt(p.fps, 0)} fps`).join(' · ') + (r.allScores && r.allScores.length > 1 ? ` · mediana de ${r.allScores.length} execuções (${r.allScores.join(', ')})` : '') + (r.best ? ` · melhor local: ${r.best}` : '');
  $('bres').classList.remove('hide');
}
