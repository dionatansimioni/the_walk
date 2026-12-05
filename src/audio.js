// Áudio (Web Audio). Vento, água, passos e canto de ave vêm de gravações reais CC0 (Wikimedia Commons, ver CREDITS.md),
// embutidas em Opus; insetos e respiração continuam sintetizados. Se a decodificação falhar, tudo cai de volta
// para a síntese procedural. Só é criado após um gesto do usuário.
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

/** Início (s) de cada passo no arquivo steps.opus (cascalho), detectado por energia. */
export const STEP_OFFSETS = [0.27, 0.95, 1.4, 1.68, 2.29, 2.7, 3.02, 3.7, 4.11, 4.39, 5.01, 5.35, 5.65, 6.0];
const STEP_LEN = 0.3;
/** Como cada piso reaproveita o passo gravado: velocidade (timbre), filtros e ganho. */
export const STEP_STYLE = {
  [SURFACE.GRAVEL]: { rate: 1.0, lp: 12000, hp: 120, gain: 1.0 },
  [SURFACE.ROCK]: { rate: 1.22, lp: 12000, hp: 500, gain: 0.85 },
  [SURFACE.SNOW]: { rate: 0.62, lp: 1700, hp: 60, gain: 0.8 },
  [SURFACE.FOREST]: { rate: 0.7, lp: 2200, hp: 60, gain: 0.55 },
  default: { rate: 0.82, lp: 2800, hp: 60, gain: 0.5 },   // grama
};

export class WalkAudio {
  constructor(samples = null) { this.samples = samples; this.real = null; this.ctx = null; this.muted = false; this.timers = { bird: 6, cricket: 0 }; this.lastBreath = 0; }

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
    this.loadReal();
  }

  /** Decodifica as gravações; ao terminar, silencia a síntese de vento/água e passa a usar as reais. */
  async loadReal() {
    if (!this.samples) return;
    try {
      const ctx = this.ctx, dec = (b) => ctx.decodeAudioData(b.slice().buffer);
      const [wind, water, birds, steps] = await Promise.all([dec(this.samples.wind), dec(this.samples.water), dec(this.samples.birds), dec(this.samples.steps)]);
      const loopOf = (buf) => { const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; n.start(0, Math.random() * buf.duration); return n; };
      const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 3000; this.rWindF = wf;
      this.rWindG = ctx.createGain(); this.rWindG.gain.value = 0; loopOf(wind).connect(wf).connect(this.rWindG).connect(this.master);
      const af = ctx.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 2600;
      this.rWaterG = ctx.createGain(); this.rWaterG.gain.value = 0; loopOf(water).connect(af).connect(this.rWaterG).connect(this.master);
      this.birdBuf = birds; this.stepBuf = steps; this.real = true;
      this.windLowG.gain.cancelScheduledValues(0); this.windHighG.gain.cancelScheduledValues(0); this.waterG.gain.cancelScheduledValues(0);
    } catch (e) { console.warn('áudio real indisponível, usando síntese:', e); this.real = false; }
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
    // Vento: base muito baixa e grave; só as rajadas (breeze, a mesma que move as árvores) o fazem subir um pouco.
    const br = s.breeze ?? 0.3;
    const wind = clamp(0.1 + s.wind * 0.35 + alt * 0.15, 0, 1) * (0.35 + 0.65 * br);
    if (this.real) {
      this.windLowG.gain.value = 0; this.windHighG.gain.value = 0; this.waterG.gain.value = 0;
      this.rWindG.gain.setTargetAtTime((0.004 + wind * wind * 0.06 + br * 0.012) * (s.inForest ? 0.7 : 1) * (1 - 0.35 * (s.night || 0)), t, 0.9);
      this.rWindF.frequency.setTargetAtTime(230 + wind * 420 + br * 160, t, 0.9);
    } else {
      this.windLowG.gain.setTargetAtTime(wind * 0.08, t, 0.5);
      this.windHighG.gain.setTargetAtTime(wind * wind * 0.04, t, 0.5);
      this.windHighF.frequency.setTargetAtTime(500 + wind * 700, t, 0.5);
      this.windLowF.frequency.setTargetAtTime(160 + wind * 220, t, 0.5);
    }
    // Água: perto do lago.
    const dl = Math.hypot(s.x - LAKE.x, s.z - LAKE.z) - LAKE.r * 0.7;
    const water = clamp(1 - dl / 140, 0, 1);
    if (this.real) this.rWaterG.gain.setTargetAtTime(water * water * 0.5, t, 0.4);
    else this.waterG.gain.setTargetAtTime(water * water * 0.16, t, 0.4);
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

  chirp() {
    if (this.real) return this.birdReal();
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

  /** Trecho aleatório do canto gravado (tentilhão), com entrada/saída suaves, posição e distância aleatórias. */
  birdReal() {
    const ctx = this.ctx, t = ctx.currentTime, buf = this.birdBuf, dur = 4 + Math.random() * 5;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3500 + Math.random() * 6000;
    const p = ctx.createStereoPanner(); p.pan.value = Math.random() * 1.6 - 0.8;
    const g = ctx.createGain(), peak = 0.10 + Math.random() * 0.22;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.4); g.gain.setValueAtTime(peak, t + dur - 0.8); g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(lp).connect(g).connect(p).connect(this.master); src.start(t, Math.random() * (buf.duration - dur), dur);
  }

  breathe(k) {
    const ctx = this.ctx, t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9;
    f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(950, t + 0.35); f.frequency.linearRampToValueAtTime(600, t + 0.7);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.1 * clamp(k, 0, 1.2), t + 0.3); g.gain.linearRampToValueAtTime(0, t + 0.75);
    src.connect(f).connect(g).connect(this.master); src.start(t, Math.random() * 3, 0.8);
  }

  /** Passo gravado (cascalho) retimbrado por piso: velocidade de reprodução, filtros e ganho. */
  stepReal(surface, vol, foot) {
    const ctx = this.ctx, t = ctx.currentTime, st = STEP_STYLE[surface] ?? STEP_STYLE.default;
    const src = ctx.createBufferSource(); src.buffer = this.stepBuf; src.playbackRate.value = st.rate * (0.94 + Math.random() * 0.12);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = st.lp;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = st.hp;
    const pan = ctx.createStereoPanner(); pan.pan.value = foot * 0.12;
    const g = ctx.createGain(), a = STEP_OFFSETS[(Math.random() * STEP_OFFSETS.length) | 0], len = STEP_LEN / src.playbackRate.value;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(st.gain * vol * 1.6, t + 0.006); g.gain.setValueAtTime(st.gain * vol * 1.6, t + len * 0.55); g.gain.linearRampToValueAtTime(0, t + len);
    src.connect(lp).connect(hp).connect(g).connect(pan).connect(this.master); src.start(t, Math.max(0, a - 0.025), STEP_LEN + 0.03);
  }

  /** Passo: timbre por piso; `speed` em m/s modula volume e brilho; foot = ±1 (pan). */
  footstep(surface, speed, foot) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime, vol = clamp(0.5 + speed * 0.3, 0.4, 1.3);
    if (this.real && surface !== SURFACE.WATER) return this.stepReal(surface, vol, foot);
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
