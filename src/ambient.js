// Vida do ar: poeira/pólen flutuando e folhas levadas pelo vento. Mesmo formato de instância (8 floats) da fauna;
// tudo reage à brisa (breeze.js): calmaria deixa as folhas no chão, rajadas as levantam e carregam.

import { rng, clamp } from './math.js';
import { heightAt } from './terrain.js';
import { INST_FLOATS } from './props.js';
import { WIND_DIR } from './breeze.js';

const TAU = Math.PI * 2;

/** Partículas de poeira e pólen em volta da câmera (brilham na luz do sol); derivam com o vento e giram devagar. */
export class Motes {
  constructor(n = 170, seed = 31, radius = 15) {
    this.n = n; this.R = radius; this.r = rng(seed); this.out = new Float32Array(n * INST_FLOATS);
    this.p = new Float32Array(n * 3); this.ph = new Float32Array(n); this.sz = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.ph[i] = this.r() * TAU; this.sz[i] = 0.006 + this.r() * 0.01; this.p[i * 3] = 1e9; }
  }
  update(t, dt, cx, cy, cz, breeze) {
    const R = this.R, wx = WIND_DIR[0], wz = WIND_DIR[1], drift = 0.12 + 1.6 * breeze;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3, ph = this.ph[i];
      let dx = this.p[k] - cx, dz = this.p[k + 2] - cz, dy = this.p[k + 1] - cy;
      if (dx * dx + dz * dz > R * R || dy < -3.2 || dy > 5) {          // reaparece em volta, mais denso perto
        const a = this.r() * TAU, d = R * Math.sqrt(this.r()) * 0.95;
        this.p[k] = cx + Math.cos(a) * d; this.p[k + 2] = cz + Math.sin(a) * d; this.p[k + 1] = cy - 1.8 + this.r() * 5.2;
      }
      this.p[k] += (wx * drift + Math.sin(t * 0.6 + ph) * 0.12) * dt;
      this.p[k + 2] += (wz * drift + Math.cos(t * 0.5 + ph * 1.3) * 0.12) * dt;
      this.p[k + 1] += (Math.sin(t * 0.9 + ph * 2) * 0.09 + 0.02 + breeze * 0.1) * dt;
      const o = i * INST_FLOATS;
      this.out[o] = this.p[k]; this.out[o + 1] = this.p[k + 1]; this.out[o + 2] = this.p[k + 2];
      this.out[o + 3] = this.sz[i] * (0.8 + 0.4 * Math.sin(t * 2.3 + ph));   // cintila ao girar
      this.out[o + 4] = t * 0.7 + ph; this.out[o + 5] = (ph / TAU) % 1; this.out[o + 6] = 0; this.out[o + 7] = 0;
    }
  }
}

/** Folhas: parte pousa no chão e levanta nas rajadas, o resto voa a favor do vento, girando e esvoaçando. */
export class Leaves {
  constructor(data, n = 56, seed = 77) {
    this.data = data; this.n = n; this.r = rng(seed); this.out = new Float32Array(n * INST_FLOATS);
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.ph = new Float32Array(n); this.sz = new Float32Array(n); this.rest = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.ph[i] = this.r() * TAU; this.sz[i] = 0.07 + this.r() * 0.06; this.p[i * 3] = 1e9; }
  }
  respawn(i, cx, cz) {
    const k = i * 3, a = this.r() * TAU, d = 3 + this.r() * 24;
    // Nasce a barlavento (de onde vem o vento) para cruzar a vista do jogador.
    const x = cx - WIND_DIR[0] * 14 + Math.cos(a) * d, z = cz - WIND_DIR[1] * 14 + Math.sin(a) * d;
    this.p[k] = x; this.p[k + 2] = z; this.p[k + 1] = heightAt(this.data, x, z) + 0.2 + this.r() * 4;
    this.v[k] = this.v[k + 1] = this.v[k + 2] = 0; this.rest[i] = 0;
  }
  update(t, dt, cx, cz, breeze) {
    const active = Math.ceil(this.n * clamp(0.12 + breeze * 1.4, 0, 1)), wx = WIND_DIR[0], wz = WIND_DIR[1];
    const spd = 0.25 + 6.5 * breeze * breeze + 1.2 * breeze;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3, o = i * INST_FLOATS, ph = this.ph[i];
      if (Math.hypot(this.p[k] - cx, this.p[k + 2] - cz) > 34) this.respawn(i, cx, cz);
      const gy = heightAt(this.data, this.p[k], this.p[k + 2]);
      const grounded = this.p[k + 1] <= gy + 0.06;
      const on = i < active;
      // Alvo de velocidade: horizontal a favor do vento; no ar, flutua (sobe nas rajadas, desce na calmaria).
      const flutter = Math.sin(t * 3.1 + ph * 2) * 0.5;
      const tx = on ? wx * spd * (grounded ? 0.5 : 1) + Math.sin(t * 1.7 + ph) * 0.6 * breeze : 0;
      const tz = on ? wz * spd * (grounded ? 0.5 : 1) + Math.cos(t * 1.3 + ph) * 0.6 * breeze : 0;
      const ty = grounded ? (on && breeze > 0.35 ? 1.3 + 2.5 * breeze : 0) : (-0.55 + breeze * 1.6 + flutter * 0.6);
      const f = 1 - Math.exp(-dt * (grounded ? 3 : 1.6));
      this.v[k] += (tx - this.v[k]) * f; this.v[k + 1] += (ty - this.v[k + 1]) * f; this.v[k + 2] += (tz - this.v[k + 2]) * f;
      this.p[k] += this.v[k] * dt; this.p[k + 1] += this.v[k + 1] * dt; this.p[k + 2] += this.v[k + 2] * dt;
      const g2 = heightAt(this.data, this.p[k], this.p[k + 2]);
      if (this.p[k + 1] < g2 + 0.04) this.p[k + 1] = g2 + 0.04;
      const moving = Math.hypot(this.v[k], this.v[k + 2]);
      this.out[o] = this.p[k]; this.out[o + 1] = this.p[k + 1]; this.out[o + 2] = this.p[k + 2];
      this.out[o + 3] = this.sz[i];
      this.out[o + 4] = ph + t * (0.4 + moving * 0.9) * (i % 2 ? 1 : -1);
      this.out[o + 5] = (ph / TAU) % 1;
      this.out[o + 6] = -(0.25 + Math.min(0.6, moving * 0.12));          // esvoaça (modo asas)
      this.out[o + 7] = 0;
    }
  }
}
