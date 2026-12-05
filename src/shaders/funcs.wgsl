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


// Rajada local 0..1: manchas de vento que viajam na direção WIND_DIR (breeze.js); G.astro.w = brisa global.
fn gustAt(xz: vec2f) -> f32 {
  let q = (xz - vec2f(0.8, 0.6) * G.cam.w * 8.0) * 0.018;
  return G.astro.w * (0.12 + 0.88 * smoothstep(0.35, 0.8, vnoise(q) * 0.7 + vnoise(q * 2.3 + 4.0) * 0.3));
}

// ---------- Corpos celestes ----------
const LAT: f32 = 0.811578;   // 46,5° (atmosphere.js)
// Direção do mundo -> referencial celeste (estrelas fixas). Espelha toCelestial() de atmosphere.js.
fn toCelestial(d: vec3f) -> vec3f {
  let P = vec3f(0.0, sin(LAT), -cos(LAT));
  let c = G.astro.x; let sn = G.astro.y;
  return d * c + cross(P, d) * sn + P * dot(P, d) * (1.0 - c);
}

// Disco solar: limbo escurecido, borda nítida e aréola em três escalas (núcleo, brilho, halo largo).
fn sunDisc(d: vec3f) -> vec3f {
  let mu = dot(d, G.sun.xyz);
  let ang = sqrt(max(2.0 * (1.0 - mu), 0.0));
  let r = ang / 0.0085;
  let edge = 1.0 - smoothstep(0.93, 1.03, r);
  let limb = 0.62 + 0.38 * sqrt(max(1.0 - r * r, 0.0));
  var col = G.sunCol.rgb * edge * limb * 20.0;
  col += G.sunCol.rgb * (0.85 * exp(-ang * 80.0) + 0.22 * exp(-ang * 16.0) + 0.035 * exp(-ang * 3.2));
  return col * (1.0 - G.sunCol.w * 0.85) * G.astro.z;
}

fn starLayer(dc: vec3f, sc: f32, dens: f32, size: f32, seed: f32, t: f32) -> vec3f {
  let sp = dc * sc + vec3f(seed);
  let cell = floor(sp);
  let h = hash21(cell.xy * 1.31 + cell.z * 17.7 + seed);
  if (h < 1.0 - dens) { return vec3f(0.0); }
  let h2 = hash21(cell.yz * 2.17 + cell.x * 9.3 + seed);
  let h3 = hash21(cell.zx * 3.11 + cell.y * 5.9 + seed);
  let h4 = hash21(cell.xz * 1.77 + cell.y * 3.3 + seed);
  let f = fract(sp) - 0.5 - (vec3f(h2, h3, h4) - 0.5) * 0.4;
  let k = 1.0 - smoothstep(0.0, size, length(f));
  let mag = h3 * h3 * h3;
  let tw = 1.0 + 0.3 * sin(t * (1.5 + 5.0 * h2) + h * 50.0) * (0.4 + 0.6 * h4);   // cintilação
  let tint = mix(vec3f(1.0, 0.76, 0.58), vec3f(0.68, 0.8, 1.0), h2);
  return tint * k * k * (0.22 + 1.9 * mag) * tw;
}

fn milkyWay(dc: vec3f) -> vec3f {
  let n = normalize(vec3f(0.35, 0.8, -0.49));      // polo galáctico (referencial celeste)
  let a = normalize(cross(n, vec3f(0.0, 0.0, 1.0)));
  let b = cross(n, a);
  let lat = dot(dc, n);
  let uv = vec2f(dot(dc, a), dot(dc, b));
  let band = exp(-lat * lat / 0.02);
  let cloud = fbm4(uv * 4.5 + 3.0);
  let dust = fbm4(uv * 10.0 + vec2f(lat * 16.0, 7.0));
  let lane = 1.0 - 0.75 * smoothstep(0.5, 0.78, dust) * exp(-lat * lat / 0.006);
  let gc = normalize(a * 0.8 + b * 0.55);
  let core = 0.45 + 1.1 * pow(max(dot(dc, gc), 0.0), 2.5);
  let m = band * (0.3 + 0.9 * cloud) * lane * core;
  return mix(vec3f(0.5, 0.58, 0.85), vec3f(0.95, 0.82, 0.65), clamp(core - 0.5, 0.0, 1.0)) * m * 0.032;
}

// Estrela cadente: a cada ~7 s (probabilidade 0.7), um risco rápido que some em ~0.8 s.
fn meteor(d: vec3f, t: f32) -> f32 {
  let per = 7.0;
  let id = floor(t / per);
  let f = (t - id * per);
  if (hash21(vec2f(id, 3.1)) > 0.7 || f > 0.8) { return 0.0; }
  let u = f / 0.8;
  let s0 = normalize(vec3f(hash21(vec2f(id, 1.7)) - 0.5, 0.35 + 0.5 * hash21(vec2f(id, 9.3)), hash21(vec2f(id, 5.1)) - 0.5));
  let v0 = normalize(cross(s0, vec3f(hash21(vec2f(id, 2.2)) - 0.5, 0.2, hash21(vec2f(id, 7.7)) - 0.5)));
  let head = normalize(s0 + v0 * (u * 0.32));
  let tg = normalize(v0 - head * dot(v0, head));
  let rel = d - head;
  let along = -dot(rel, tg);
  let perp = length(rel + tg * along);
  let tail = 0.10 * min(1.0, u * 5.0);
  let m = smoothstep(0.0, 0.01, along) * (1.0 - smoothstep(0.0, tail, along));
  return m * m * (1.0 - smoothstep(0.0, 0.0018, perp)) * (1.0 - u * u) * smoothstep(0.02, 0.2, d.y);
}

// Lua: esfera iluminada pelo Sol (fase correta), mares e crateras procedurais, halo.
fn craterLayer(q: vec2f, sc: f32, seed: f32) -> f32 {
  let p = q * sc; let id = floor(p);
  if (hash21(id + seed) < 0.5) { return 0.0; }
  let c = vec2f(hash21(id * 1.7 + seed + 3.0), hash21(id * 2.3 + seed + 9.0)) * 0.5 + 0.25;
  let r = 0.12 + 0.17 * hash21(id + seed + 5.0);
  let dd = length(fract(p) - c);
  let bowl = -0.55 * (1.0 - smoothstep(0.0, r, dd));
  let rim = 0.5 * smoothstep(r * 0.7, r, dd) * (1.0 - smoothstep(r, r * 1.3, dd));
  return bowl + rim;
}

fn moonDisc(d: vec3f) -> vec3f {
  let M = G.moon.xyz;
  let c = dot(d, M);
  let ang = sqrt(max(2.0 * (1.0 - c), 0.0));
  let R = 0.085;
  var col = vec3f(0.0);
  let low = smoothstep(-0.02, 0.25, M.y);
  let tint = mix(vec3f(1.0, 0.72, 0.5), vec3f(1.0, 0.97, 0.92), low);
  // Halo (mais forte com a lua cheia).
  let up0 = normalize(vec3f(0.0, 1.0, 0.0) - M * M.y + vec3f(1e-5));
  let rgt = normalize(cross(up0, M));
  let ph = clamp(dot(-M, G.sunTrue.xyz) * 0.5 + 0.5, 0.0, 1.0);          // fração iluminada aproximada
  col += vec3f(0.55, 0.65, 0.9) * (0.04 * exp(-ang * 22.0) + 0.010 * exp(-ang * 5.0)) * (0.35 + 0.65 * ph) * low;
  if (ang < R * 1.05) {
    let x = dot(d, rgt) / R; let y = dot(d, up0) / R;
    let r2 = x * x + y * y;
    let z = sqrt(max(1.0 - r2, 0.0));
    let nrm = rgt * x + up0 * y - M * z;
    let ndl = dot(nrm, G.sunTrue.xyz);
    let lit = smoothstep(-0.02, 0.10, ndl) * (0.72 + 0.28 * clamp(ndl, 0.0, 1.0));
    let q = vec2f(x, y);
    // Mares escuros (manchas conhecidas do lado visível) com bordas irregulares.
    var mare = 0.0;
    mare += exp(-dot(q - vec2f(-0.30, 0.42), q - vec2f(-0.30, 0.42)) / 0.075);
    mare += exp(-dot(q - vec2f(0.17, 0.50), q - vec2f(0.17, 0.50)) / 0.028);
    mare += exp(-dot(q - vec2f(0.37, 0.16), q - vec2f(0.37, 0.16)) / 0.040);
    mare += exp(-dot(q - vec2f(0.60, -0.12), q - vec2f(0.60, -0.12)) / 0.030);
    mare += exp(-dot(q - vec2f(0.76, 0.30), q - vec2f(0.76, 0.30)) / 0.012);
    mare += exp(-dot(q - vec2f(-0.66, 0.08), q - vec2f(-0.66, 0.08)) / 0.11);
    mare += exp(-dot(q - vec2f(-0.22, -0.40), q - vec2f(-0.22, -0.40)) / 0.028);
    mare += exp(-dot(q - vec2f(-0.50, -0.30), q - vec2f(-0.50, -0.30)) / 0.012);
    let edgeN = fbm4(q * 5.0 + 11.0);
    mare = smoothstep(0.26, 0.5, mare * (0.55 + 0.9 * edgeN));
    let fine = fbm4(q * 22.0 + 3.0);                       // terreno áspero das terras altas
    let crat = fbm4(q * 46.0 + 19.0);
    var alb = mix(0.95, 0.20, mare) * (0.80 + 0.36 * fine) * (0.9 + 0.2 * crat);
    alb *= 1.0 + 0.95 * (craterLayer(q, 6.0, 1.0) + 0.8 * craterLayer(q, 13.0, 4.0) + 0.6 * craterLayer(q, 29.0, 9.0) + 0.4 * craterLayer(q, 61.0, 2.0));
    // Tycho e Copernicus: manchas claras com raios.
    let ty = q - vec2f(-0.12, -0.72); let co = q - vec2f(-0.34, 0.18);
    alb += 0.55 * exp(-dot(ty, ty) / 0.0016) + 0.18 * exp(-length(ty) * 5.0) * (0.5 + 0.5 * fbm4(ty * 12.0 + atan2(ty.y, ty.x) * 3.0));
    alb += 0.40 * exp(-dot(co, co) / 0.0012);
    // Escurecimento de limbo leve + brilho do "earthshine" no lado escuro.
    let limbF = 0.82 + 0.18 * z;
    let shine = vec3f(0.30, 0.38, 0.55) * 0.012 * (1.0 - lit);
    let moonC = tint * (alb * lit * limbF * 0.21) + shine * alb;
    let edge = 1.0 - smoothstep(0.96, 1.02, sqrt(r2));
    col += moonC * edge;
  }
  return col;
}

// Céu noturno (estrelas, Via Láctea, estrela cadente, Lua); usado no céu e no reflexo do lago.
fn nightSky(d: vec3f) -> vec3f {
  var col = moonDisc(d) * (0.06 + 0.94 * smoothstep(0.8, 2.0, G.misc.x));   // de dia a Lua some no céu claro
  let night = G.ambient.w;
  if (night > 0.02 && d.y > -0.05) {
    let dc = toCelestial(d);
    let t = G.cam.w;
    var st = starLayer(dc, 60.0, 0.15, 0.22, 1.0, t) * 1.1 + starLayer(dc, 120.0, 0.19, 0.20, 7.0, t) * 0.8 + starLayer(dc, 240.0, 0.24, 0.19, 13.0, t) * 0.6;
    st += milkyWay(dc);
    let hz = smoothstep(0.0, 0.16, d.y);                          // extinção perto do horizonte
    col += (st * hz + vec3f(0.85, 0.92, 1.0) * meteor(d, t) * 1.6) * night * (1.0 - G.sunCol.w * 0.7);
  }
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
