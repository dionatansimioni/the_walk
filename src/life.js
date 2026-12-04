// Vida animada (CPU, sem alocações por quadro): vacas que pastam, aves planando e borboletas.
// Cada simulação escreve direto em Float32Array pré-alocados (formato de instância de 8 floats).

import { rng, clamp } from './math.js';
import { heightAt, normalYAt, trailAt, waterDepthAt, LAKE, HALF } from './terrain.js';
import { INST_FLOATS } from './props.js';

const TAU = Math.PI * 2;

/** Rebanho: cada vaca anda devagar até um ponto do pasto, pasta parada e escolhe outro. */
export class Herd {
  constructor(data, centers, perCenter = 5, seed = 17) {
    this.data = data; this.r = rng(seed);
    const n = centers.length * perCenter;
    this.n = n; this.out = new Float32Array(Math.max(1, n) * INST_FLOATS);
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.yaw = new Float32Array(n);
    this.tx = new Float32Array(n); this.tz = new Float32Array(n); this.wait = new Float32Array(n);
    this.cx = new Float32Array(n); this.cz = new Float32Array(n);
    this.bell = new Float32Array(n);                 // contagem regressiva para o próximo toque do sino
    this.ringing = new Int16Array(16); this.nRing = 0; // vacas cujo sino tocou neste quadro
    let k = 0;
    for (const c of centers) for (let i = 0; i < perCenter; i++, k++) {
      const a = this.r() * TAU, d = 4 + this.r() * 16;
      this.cx[k] = c.x; this.cz[k] = c.z;
      this.x[k] = c.x + Math.cos(a) * d; this.z[k] = c.z + Math.sin(a) * d;
      this.yaw[k] = this.r() * TAU; this.tx[k] = this.x[k]; this.tz[k] = this.z[k];
      this.wait[k] = this.r() * 8; this.bell[k] = this.r() * 6;
    }
    this.update(0);
  }
  update(dt) {
    const d = this.data;
    this.nRing = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.wait[i] > 0) { this.wait[i] -= dt; if (this.wait[i] <= 0) this.pick(i); }
      else {
        const dx = this.tx[i] - this.x[i], dz = this.tz[i] - this.z[i], dist = Math.hypot(dx, dz);
        if (dist < 0.6) this.wait[i] = 4 + this.r() * 14;       // chegou: pasta
        else {
          const sp = 0.32 * dt, nx = this.x[i] + (dx / dist) * sp, nz = this.z[i] + (dz / dist) * sp;
          if (normalYAt(d, nx, nz) > 0.9 && (Math.hypot(nx - LAKE.x, nz - LAKE.z) > LAKE.r + 6) && trailAt(d, nx, nz) < 0.3) { this.x[i] = nx; this.z[i] = nz; }
          else this.wait[i] = 0.5;
          // Gira suavemente em direção ao alvo (yaw: frente local +Z).
          const want = Math.atan2(dx, dz); let da = want - this.yaw[i]; da = Math.atan2(Math.sin(da), Math.cos(da));
          this.yaw[i] += da * Math.min(1, dt * 2);
        }
      }
      this.bell[i] -= dt;
      if (this.bell[i] < 0) { this.bell[i] = (this.wait[i] > 0 ? 6 : 2) + this.r() * 8; if (this.nRing < 16) this.ringing[this.nRing++] = i; }
      const o = i * INST_FLOATS;
      this.out[o] = this.x[i]; this.out[o + 1] = heightAt(d, this.x[i], this.z[i]) - 0.02; this.out[o + 2] = this.z[i];
      this.out[o + 3] = 1.0; this.out[o + 4] = this.yaw[i]; this.out[o + 5] = (i * 0.37) % 1; this.out[o + 6] = 0; this.out[o + 7] = 0;
    }
  }
  pick(i) {
    for (let t = 0; t < 8; t++) {
      const a = this.r() * TAU, dd = 3 + this.r() * 18;
      this.tx[i] = this.cx[i] + Math.cos(a) * dd; this.tz[i] = this.cz[i] + Math.sin(a) * dd;
      if (normalYAt(this.data, this.tx[i], this.tz[i]) > 0.93) return;
    }
  }
}

/** Aves (milhafres) em círculos amplos sobre as encostas, subindo e descendo com a "térmica". */
export class Birds {
  constructor(data, n = 6, seed = 5) {
    this.data = data; this.n = n; this.out = new Float32Array(n * INST_FLOATS);
    const r = rng(seed);
    this.cx = new Float32Array(n); this.cz = new Float32Array(n); this.rad = new Float32Array(n);
    this.ang = new Float32Array(n); this.w = new Float32Array(n); this.alt = new Float32Array(n); this.ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, d = 300 + r() * 1400;
      this.cx[i] = Math.cos(a) * d - 400; this.cz[i] = Math.sin(a) * d * 0.7 - 300;
      this.rad[i] = 80 + r() * 160; this.ang[i] = r() * TAU; this.w[i] = (0.08 + r() * 0.06) * (r() < 0.5 ? -1 : 1);
      this.alt[i] = 90 + r() * 260; this.ph[i] = r();
    }
    this.update(0, 0);
  }
  update(dt, t) {
    for (let i = 0; i < this.n; i++) {
      this.ang[i] += this.w[i] * dt;
      const x = this.cx[i] + Math.cos(this.ang[i]) * this.rad[i], z = this.cz[i] + Math.sin(this.ang[i]) * this.rad[i];
      const ground = heightAt(this.data, clamp(x, -HALF, HALF), clamp(z, -HALF, HALF));
      const y = ground + this.alt[i] + Math.sin(t * 0.05 + this.ph[i] * TAU) * 30;
      // Direção do voo = tangente do círculo (+Z local é a frente da ave).
      const sgn = Math.sign(this.w[i]);
      const hx = -Math.sin(this.ang[i]) * sgn, hz = Math.cos(this.ang[i]) * sgn;
      const o = i * INST_FLOATS;
      this.out[o] = x; this.out[o + 1] = y; this.out[o + 2] = z; this.out[o + 3] = 1.5;
      this.out[o + 4] = Math.atan2(hx, hz); this.out[o + 5] = this.ph[i]; this.out[o + 6] = -0.12; this.out[o + 7] = 0;
    }
  }
}

/** Borboletas em torno da câmera: revoam entre as flores e reaparecem do outro lado ao se afastar. */
export class Butterflies {
  constructor(data, n = 28, seed = 9) {
    this.data = data; this.n = n; this.r = rng(seed); this.out = new Float32Array(n * INST_FLOATS);
    this.ax = new Float32Array(n); this.az = new Float32Array(n); this.ph = new Float32Array(n); this.sp = new Float32Array(n);
    this.visible = new Uint8Array(n);
    for (let i = 0; i < n; i++) { this.ph[i] = this.r() * TAU; this.sp[i] = 0.6 + this.r() * 0.9; this.ax[i] = 1e9; }
  }
  /** `meadow` 0..1: quanto o local é prado florido (some perto de rocha/neve/floresta densa). */
  update(t, camX, camZ, meadow) {
    for (let i = 0; i < this.n; i++) {
      if (Math.hypot(this.ax[i] - camX, this.az[i] - camZ) > 26) {
        const a = this.r() * TAU, d = 5 + this.r() * 18;
        this.ax[i] = camX + Math.cos(a) * d; this.az[i] = camZ + Math.sin(a) * d;
      }
      const p = this.ph[i], s = this.sp[i];
      const x = this.ax[i] + Math.sin(t * 0.7 * s + p) * 2.2 + Math.sin(t * 1.9 * s + p * 2) * 0.6;
      const z = this.az[i] + Math.cos(t * 0.6 * s + p * 1.3) * 2.2 + Math.cos(t * 2.3 * s + p) * 0.6;
      const y = heightAt(this.data, x, z) + 0.55 + 0.5 * (0.5 + 0.5 * Math.sin(t * 0.9 * s + p * 3)) + Math.sin(t * 7 + p) * 0.06;
      const vx = Math.cos(t * 0.7 * s + p) * 2.2 * 0.7 * s, vz = -Math.sin(t * 0.6 * s + p * 1.3) * 2.2 * 0.6 * s;
      const o = i * INST_FLOATS;
      const vis = meadow > 0.25;
      this.out[o] = x; this.out[o + 1] = vis ? y : -1000; this.out[o + 2] = z; this.out[o + 3] = 1.0;
      this.out[o + 4] = Math.atan2(vx, vz); this.out[o + 5] = (p / TAU) % 1; this.out[o + 6] = -1.0; this.out[o + 7] = 0;
    }
  }
}
