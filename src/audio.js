// Áudio 100% procedural (Web Audio): vento, água, insetos, passos por tipo de piso, respiração,
// sinos de vaca e cantos de ave. Nenhum arquivo de som. Só é criado após um gesto do usuário.
import { SURFACE } from './surface.js';
import { LAKE } from './terrain.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** Ruído rosa (aprox. de Paul Kellet) em Float32Array — gerado uma vez. */
export function pinkNoise(n, seed = 1) {
  const out = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const w = (s / 4294967296) * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
  }
  // Remove DC/deriva lenta (passa-altas de um polo) e faz crossfade nas pontas: loop sem "clique".
  let px = 0, py = 0;
  for (let i = 0; i < n; i++) { const x = out[i]; py = 0.997 * (py + x - px); px = x; out[i] = py; }
  const F = Math.min(2048, n >> 2);
  for (let i = 0; i < F; i++) { const t = i / F; out[i] = out[i] * t + out[n - F + i] * (1 - t); }
  return out;
}

export class WalkAudio {
  constructor() { this.ctx = null; this.muted = false; this.timers = { bird: 6, cricket: 0 }; this.lastBreath = 0; }

  /** Cria o grafo. Chamar dentro de um evento de clique/tecla. */
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    const sr = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, sr * 4, sr); this.noise.copyToChannel(pinkNoise(sr * 4, 7), 0);
    this.white = ctx.createBuffer(1, sr * 2, sr);
    const w = this.white.getChannelData(0); let s = 12345;
    for (let i = 0; i < w.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; w[i] = (s / 4294967296) * 2 - 1; }

    this.master = ctx.createGain(); this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, ctx.currentTime, 1.2);

    const loop = (buf, off) => { const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; n.start(0, off); return n; };
    // Vento: graves (rajadas) + chiado médio-agudo (folhas/capim).
    const wl = loop(this.noise, 0), wh = loop(this.noise, 1.7);
    this.windLowF = ctx.createBiquadFilter(); this.windLowF.type = 'lowpass'; this.windLowF.frequency.value = 320;
    this.windHighF = ctx.createBiquadFilter(); this.windHighF.type = 'bandpass'; this.windHighF.frequency.value = 1100; this.windHighF.Q.value = 0.5;
    this.windLowG = ctx.createGain(); this.windHighG = ctx.createGain();
    wl.connect(this.windLowF).connect(this.windLowG).connect(this.master);
    wh.connect(this.windHighF).connect(this.windHighG).connect(this.master);
    // Água do lago.
    const wa = loop(this.noise, 2.9);
    this.waterF = ctx.createBiquadFilter(); this.waterF.type = 'bandpass'; this.waterF.frequency.value = 650; this.waterF.Q.value = 0.8;
    this.waterG = ctx.createGain(); this.waterG.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.27; const lg = ctx.createGain(); lg.gain.value = 0.5;
    lfo.connect(lg); const lapG = ctx.createGain(); lapG.gain.value = 0.5; lg.connect(lapG.gain); lfo.start();
    wa.connect(this.waterF).connect(lapG).connect(this.waterG).connect(this.master);
    // Insetos (gafanhotos/grilos) de dia, nos prados.
    const ci = loop(this.white, 0);
    const cf = ctx.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 5600; cf.Q.value = 6;
    this.insectG = ctx.createGain(); this.insectG.gain.value = 0;
    const il = ctx.createOscillator(); il.type = 'square'; il.frequency.value = 9.5;
    const ilg = ctx.createGain(); ilg.gain.value = 0.5; const base = ctx.createGain(); base.gain.value = 0.5;
    il.connect(ilg).connect(base.gain); il.start();
    ci.connect(cf).connect(base).connect(this.insectG).connect(this.master);
    this.gustT = 0; this.gust = 0.3; this.gustTarget = 0.3;
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.15);
  }

  /** Atualização por quadro (apenas AudioParams). */
  update(dt, s) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    // Rajadas: passeio aleatório suave.
    this.gustT -= dt;
    if (this.gustT <= 0) { this.gustT = 1.5 + Math.random() * 3; this.gustTarget = Math.random(); }
    this.gust += (this.gustTarget - this.gust) * (1 - Math.exp(-dt / 1.6));
    const alt = clamp((s.alt - 1700) / 1200, 0, 1);
    const wind = clamp(0.12 + s.wind * 0.55 + alt * 0.35, 0, 1) * (0.55 + 0.9 * this.gust);
    this.windLowG.gain.setTargetAtTime(wind * 0.30, t, 0.25);
    this.windHighG.gain.setTargetAtTime(wind * wind * 0.22 * (s.inForest ? 1.5 : 1), t, 0.25);
    this.windHighF.frequency.setTargetAtTime(700 + wind * 1500, t, 0.3);
    this.windLowF.frequency.setTargetAtTime(220 + wind * 420, t, 0.3);
    // Água: perto do lago.
    const dl = Math.hypot(s.x - LAKE.x, s.z - LAKE.z) - LAKE.r * 0.7;
    const water = clamp(1 - dl / 140, 0, 1);
    this.waterG.gain.setTargetAtTime(water * water * 0.16, t, 0.4);
    // Insetos.
    const day = clamp((s.sunElev - 8) / 14, 0, 1);
    this.insectG.gain.setTargetAtTime(day * s.meadow * (1 - alt) * 0.035 * (1 - s.wind * 0.6), t, 0.8);
    // Respiração ofegante em esforço.
    const cyc = Math.floor(s.breath / (Math.PI * 2));
    if (cyc !== this.lastBreath) { this.lastBreath = cyc; if (s.effort > 0.32) this.breathe((s.effort - 0.3) * 1.2); }
    // Cantos de ave (dia).
    this.timers.bird -= dt;
    if (this.timers.bird <= 0) { this.timers.bird = 5 + Math.random() * 14; if (day > 0.2 && s.alt < 2500) this.chirp(); }
  }

  /** Um toque de sino: dois parciais inarmônicos com decaimento exponencial, filtrados pela distância. */
  bell(pan, dist) {
    if (!this.ctx || this.ctx.state !== 'running' || dist > 320) return;
    const ctx = this.ctx, t = ctx.currentTime, lv = 0.16 * Math.pow(1 - dist / 320, 2);
    const g = ctx.createGain(), p = ctx.createStereoPanner(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 7000 / (1 + dist / 45); p.pan.value = clamp(pan, -1, 1);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lv, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    const f0 = 760 + Math.random() * 160;
    for (const [mul, a] of [[1, 1], [2.76, 0.5], [5.4, 0.18]]) {
      const o = ctx.createOscillator(); o.frequency.value = f0 * mul; const og = ctx.createGain(); og.gain.value = a;
      o.connect(og).connect(g); o.start(t); o.stop(t + 1.6);
    }
    g.connect(f).connect(p).connect(this.master);
  }

  chirp() {
    const ctx = this.ctx, t = ctx.currentTime, p = ctx.createStereoPanner(); p.pan.value = Math.random() * 2 - 1;
    const g = ctx.createGain(); g.gain.value = 0; g.connect(p).connect(this.master);
    const n = 2 + (Math.random() * 3 | 0), f0 = 2400 + Math.random() * 1800;
    for (let i = 0; i < n; i++) {
      const st = t + i * 0.14, o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f0 * (1 + 0.2 * Math.random()), st); o.frequency.exponentialRampToValueAtTime(f0 * 0.7, st + 0.1);
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(0.018, st + 0.01); g.gain.linearRampToValueAtTime(0, st + 0.11);
      o.connect(g); o.start(st); o.stop(st + 0.12);
    }
  }

  breathe(k) {
    const ctx = this.ctx, t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9;
    f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(950, t + 0.35); f.frequency.linearRampToValueAtTime(600, t + 0.7);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.1 * clamp(k, 0, 1.2), t + 0.3); g.gain.linearRampToValueAtTime(0, t + 0.75);
    src.connect(f).connect(g).connect(this.master); src.start(t, Math.random() * 3, 0.8);
  }

  /** Passo: timbre por piso; `speed` em m/s modula volume e brilho; foot = ±1 (pan). */
  footstep(surface, speed, foot) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime, vol = clamp(0.5 + speed * 0.3, 0.4, 1.3);
    const pan = ctx.createStereoPanner(); pan.pan.value = foot * 0.12; pan.connect(this.master);
    const burst = (type, freq, q, dur, gain, delay = 0, rate = 1) => {
      const src = ctx.createBufferSource(); src.buffer = this.white; src.playbackRate.value = rate * (0.9 + Math.random() * 0.2);
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); const st = t + delay;
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(gain * vol, st + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
      src.connect(f).connect(g).connect(pan); src.start(st, Math.random(), dur + 0.05);
    };
    const thump = (freq, dur, gain) => {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(gain * vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(pan); o.start(t); o.stop(t + dur + 0.02);
    };
    switch (surface) {
      case SURFACE.GRAVEL:
        for (let i = 0; i < 5; i++) burst('highpass', 1800 + Math.random() * 3500, 0.7, 0.05 + Math.random() * 0.04, 0.10, i * 0.018 + Math.random() * 0.01);
        thump(95, 0.09, 0.22); break;
      case SURFACE.ROCK:
        burst('bandpass', 2300, 2.2, 0.06, 0.24); thump(120, 0.08, 0.28); break;
      case SURFACE.SNOW:
        burst('lowpass', 1100, 0.7, 0.2, 0.30); burst('highpass', 3200, 0.5, 0.1, 0.07, 0.05); thump(70, 0.12, 0.15); break;
      case SURFACE.WATER:
        burst('bandpass', 1300, 0.9, 0.4, 0.34); burst('highpass', 2500, 0.6, 0.25, 0.1, 0.03); break;
      case SURFACE.FOREST:
        burst('lowpass', 900, 0.7, 0.14, 0.2); if (Math.random() < 0.18) burst('bandpass', 3500, 3, 0.03, 0.12, 0.04); thump(80, 0.1, 0.14); break;
      default:
        burst('lowpass', 1500, 0.6, 0.15, 0.22); burst('bandpass', 3400, 0.8, 0.12, 0.06, 0.02); thump(85, 0.09, 0.12);
    }
  }
}
