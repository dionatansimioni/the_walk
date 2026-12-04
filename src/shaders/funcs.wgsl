const PI: f32 = 3.14159265;

// ---------- Ruído ----------
fn hash21(p: vec2f) -> f32 {
  var q = fract(p * vec2f(0.1031, 0.1030));
  q += dot(q, q.yx + 33.33);
  return fract((q.x + q.y) * q.x);
}
fn hash22(p: vec2f) -> vec2f {
  var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
// Hash de inteiros (PCG): sem correlação visível entre células vizinhas, ao contrário dos hashes por seno/fract.
fn pcg2d(v: vec2u) -> vec2u {
  var x = v * 1664525u + 1013904223u;
  x.x += x.y * 1664525u; x.y += x.x * 1664525u;
  x ^= x >> vec2u(16u);
  x.x += x.y * 1664525u; x.y += x.x * 1664525u;
  x ^= x >> vec2u(16u);
  return x;
}
fn hashi(p: vec2f) -> f32 {
  let h = pcg2d(bitcast<vec2u>(vec2i(floor(p))));
  return f32(h.x >> 8u) * (1.0 / 16777216.0);
}
fn hash11(x: f32) -> f32 {
  var p = fract(x * 0.1031); p *= p + 33.33; p *= p + p; return fract(p);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hashi(i), hashi(i + vec2f(1, 0)), u.x),
             mix(hashi(i + vec2f(0, 1)), hashi(i + vec2f(1, 1)), u.x), u.y);
}
// Ruído de valor com derivadas analíticas: (valor, d/dx, d/dy).
fn vnoised(p: vec2f) -> vec3f {
  let i = floor(p); let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f); let du = 6.0 * f * (1.0 - f);
  let a = hashi(i); let b = hashi(i + vec2f(1, 0)); let c = hashi(i + vec2f(0, 1)); let d = hashi(i + vec2f(1, 1));
  let v = a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
  return vec3f(v, du.x * ((b - a) + (a - b - c + d) * u.y), du.y * ((c - a) + (a - b - c + d) * u.x));
}
fn fbm4(p0: vec2f) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0;
  for (var i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2f(17.1, -9.7); a *= 0.5; }
  return s / 0.9375;
}
fn fbm2(p0: vec2f) -> f32 {
  return (vnoise(p0) * 0.65 + vnoise(p0 * 2.07 + vec2f(5.3, 1.7)) * 0.35);
}

// ---------- Terreno (mapa de altura em buffer, amostragem bilinear manual) ----------
fn tIdx(i: i32, j: i32) -> u32 {
  let n = i32(G.world.y);
  return u32(clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1));
}
fn terrainFull(p: vec2f) -> vec4f {
  let n = G.world.y;
  let f = clamp((p / G.world.x + 0.5) * (n - 1.0), vec2f(0.0), vec2f(n - 1.001));
  let i = vec2i(floor(f)); let t = fract(f);
  return mix(mix(terr[tIdx(i.x, i.y)], terr[tIdx(i.x + 1, i.y)], t.x),
             mix(terr[tIdx(i.x, i.y + 1)], terr[tIdx(i.x + 1, i.y + 1)], t.x), t.y);
}
fn terrainH(p: vec2f) -> f32 {
  let n = G.world.y;
  let f = clamp((p / G.world.x + 0.5) * (n - 1.0), vec2f(0.0), vec2f(n - 1.001));
  let i = vec2i(floor(f)); let t = fract(f);
  return mix(mix(terr[tIdx(i.x, i.y)].x, terr[tIdx(i.x + 1, i.y)].x, t.x),
             mix(terr[tIdx(i.x, i.y + 1)].x, terr[tIdx(i.x + 1, i.y + 1)].x, t.x), t.y);
}
fn auxFull(p: vec2f) -> vec4f {
  let n = G.world.y;
  let f = clamp((p / G.world.x + 0.5) * (n - 1.0), vec2f(0.0), vec2f(n - 1.001));
  let i = vec2i(floor(f)); let t = fract(f);
  return mix(mix(aux[tIdx(i.x, i.y)], aux[tIdx(i.x + 1, i.y)], t.x),
             mix(aux[tIdx(i.x, i.y + 1)], aux[tIdx(i.x + 1, i.y + 1)], t.x), t.y);
}
fn terrainNormal(a: vec4f) -> vec3f { return normalize(vec3f(-a.x, 1.0, -a.y)); }

// ---------- Céu ----------
// Gradiente analítico alimentado pela paleta da CPU (atmosphere.js). Barato o bastante
// para ser reavaliado por pixel como cor de névoa (perspectiva aérea consistente).
fn skyBase(d: vec3f) -> vec3f {
  let sunD = G.sun.xyz;
  let y = d.y;
  var col = mix(G.horizon.rgb, G.zenith.rgb, pow(clamp(y, 0.0, 1.0), 0.45));
  let mu = max(dot(d, sunD), 0.0);
  // Espalhamento frontal ao redor do sol (halo largo + núcleo) tingido pela cor do sol.
  let warm = G.sunCol.rgb * (0.012 + 0.10 * pow(mu, 5.0) + 0.5 * pow(mu, 28.0));
  col += warm * (1.0 - G.sunCol.w * 0.7);
  // Faixa rosada do alpenglow no horizonte oposto ao sol.
  let anti = max(-dot(normalize(vec3f(d.x, 0.0, d.z) + vec3f(1e-4)), normalize(vec3f(sunD.x, 0.0, sunD.z) + vec3f(1e-4))), 0.0);
  col += vec3f(0.42, 0.20, 0.30) * G.misc.y * anti * exp(-abs(y) * 9.0) * 0.55;
  col = mix(col, G.horizon.rgb * 0.45, clamp(-y * 6.0, 0.0, 1.0));
  return col;
}

// ---------- Névoa / perspectiva aérea ----------
fn applyFog(col: vec3f, wp: vec3f) -> vec3f {
  let v = wp - G.cam.xyz;
  let dist = max(length(v), 1e-3);
  let dir = v / dist;
  let dens = G.zenith.w;
  // Extinção seletiva: o azul sobrevive mais ao longe (montanhas distantes ficam azuladas).
  let beta = vec3f(1.00, 1.45, 2.30) * 1.0e-5 * (1.0 + 3.0 * dens);
  // Névoa de vale: densidade exponencial em altura (analítica ao longo do raio).
  let k = 0.0021;
  let h0 = G.cam.y - 1500.0;
  let hd = 0.00007 + 0.0011 * dens * dens + 0.00012 * dens;
  let base = hd * exp(-k * h0);
  var od: f32;
  if (abs(dir.y) < 2e-3) { od = base * dist; }
  else { od = base * (1.0 - exp(-k * dir.y * dist)) / (k * dir.y); }
  od = clamp(od, 0.0, 12.0);
  let T = exp(-beta * dist - vec3f(od * vec3f(1.0, 0.95, 0.9)));
  // Cor da névoa: céu no ângulo do horizonte, com luz do sol dispersa na direção dele.
  let fd = normalize(vec3f(dir.x, max(dir.y, 0.0) * 0.6, dir.z));
  var fog = skyBase(fd);
  let mu = max(dot(dir, G.sun.xyz), 0.0);
  fog += G.sunCol.rgb * (0.020 + 0.07 * pow(mu, 6.0)) * (1.0 - G.sunCol.w * 0.6);
  return col * T + fog * (vec3f(1.0) - T);
}
