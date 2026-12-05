// Sombras do sol em cascata (2 mapas ortográficos). As constantes R0/R1 = toward+back de CASCADES (src/shadow.js).
const SH_R0: f32 = 280.0;
const SH_R1: f32 = 580.0;
const SH_SIZE0: f32 = 4096.0;
const SH_SIZE1: f32 = 3072.0;

fn shadowPCF0(c: vec4f, bias: f32) -> f32 {
  let uv = vec2f(c.x * 0.5 + 0.5, 0.5 - c.y * 0.5);
  let t = 1.25 / SH_SIZE0;
  var s = 0.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    s += textureSampleCompareLevel(shadowTex0, shadowSamp, uv + vec2f(f32(i), f32(j)) * t, c.z - bias);
  } }
  return s / 9.0;
}
fn shadowPCF1(c: vec4f, bias: f32) -> f32 {
  let uv = vec2f(c.x * 0.5 + 0.5, 0.5 - c.y * 0.5);
  let t = 1.25 / SH_SIZE1;
  var s = 0.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    s += textureSampleCompareLevel(shadowTex1, shadowSamp, uv + vec2f(f32(i), f32(j)) * t, c.z - bias);
  } }
  return s / 9.0;
}

/** Visibilidade do sol (0 = sombra, 1 = luz) de objetos (árvores, rochas...) no ponto wp com normal n. */
fn cloudShadow(p: vec2f) -> f32 {
  let cover = G.sunCol.w;
  let q = p * 0.0011 + vec2f(G.cam.w * 0.0072, G.cam.w * 0.0029);       // as nuvens derivam com o vento (~6 m/s)
  let m = smoothstep(0.60 - 0.22 * cover, 0.74 - 0.18 * cover, vnoise(q) * 0.65 + vnoise(q * 2.07 + vec2f(5.3, 1.7)) * 0.35);
  return 1.0 - 0.62 * m * smoothstep(0.05, 0.35, cover);
}

fn sunShadow(wp: vec3f, n: vec3f) -> f32 { return sunShadowCore(wp, n) * cloudShadow(wp.xz); }

fn sunShadowCore(wp: vec3f, n: vec3f) -> f32 {
  if (G.shadowInfo.z < 0.5) { return 1.0; }
  let ndl = clamp(dot(n, G.sun.xyz), 0.0, 1.0);
  let slope = sqrt(1.0 - ndl * ndl) / max(ndl, 0.15);
  let p0 = wp + n * (2.0 * G.shadowInfo.x / SH_SIZE0) * 2.0;
  let c0 = G.shadowVP0 * vec4f(p0, 1.0);
  let e0 = max(abs(c0.x), abs(c0.y));
  var r = 1.0;
  var w0 = 1.0 - smoothstep(0.72, 0.95, e0);
  if (c0.z <= 0.0 || c0.z >= 1.0) { w0 = 0.0; }
  var s0 = 1.0;
  if (w0 > 0.0) { s0 = shadowPCF0(c0, (0.05 + 0.10 * min(slope, 3.0)) / SH_R0); }
  var s1 = 1.0;
  if (w0 < 1.0) {
    let p1 = wp + n * (2.0 * G.shadowInfo.y / SH_SIZE1) * 2.0;
    let c1 = G.shadowVP1 * vec4f(p1, 1.0);
    let e1 = max(abs(c1.x), abs(c1.y));
    let w1 = (1.0 - smoothstep(0.8, 0.97, e1)) * select(0.0, 1.0, c1.z > 0.0 && c1.z < 1.0);
    if (w1 > 0.0) { s1 = mix(1.0, shadowPCF1(c1, (0.12 + 0.2 * min(slope, 3.0)) / SH_R1), w1); }
  }
  r = mix(s1, s0, w0);
  return r;
}

/** Feixes de luz (dispersão volumétrica): marcha 10 passos do olho até o ponto contando quanto do caminho está ao sol (cascata próxima). */
fn shafts(wp: vec3f) -> vec3f {
  if (G.shadowInfo.z < 0.5) { return vec3f(0.0); }
  let v = wp - G.cam.xyz;
  let dist = max(length(v), 1e-3);
  let dir = v / dist;
  let L = min(dist, 44.0);
  let jit = hash21(wp.xz * 17.3 + wp.y * 3.1);
  var lit = 0.0;
  for (var i = 0; i < 10; i++) {
    let p = G.cam.xyz + dir * (L * (f32(i) + jit) / 10.0);
    let c = G.shadowVP0 * vec4f(p, 1.0);
    if (max(abs(c.x), abs(c.y)) > 0.97 || c.z <= 0.0 || c.z >= 1.0) { lit += 1.0; continue; }
    lit += textureSampleCompareLevel(shadowTex0, shadowSamp, vec2f(c.x * 0.5 + 0.5, 0.5 - c.y * 0.5), c.z - 0.0006);
  }
  let mu = max(dot(dir, G.sun.xyz), 0.0);
  let phase = 0.35 + 1.6 * pow(mu, 3.0);
  return G.sunCol.rgb * (lit / 10.0) * L * 0.0016 * phase * (1.0 - G.sunCol.w * 0.6);
}

fn applyFogV(col: vec3f, wp: vec3f) -> vec3f { return applyFog(col, wp) + shafts(wp); }
