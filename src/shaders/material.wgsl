// Material do solo alpino (procedural). Compartilhado por terreno e grama.
struct GroundMat {
  alb: vec3f,     // albedo linear
  snow: f32,      // 0..1 cobertura de neve
  grass: f32,     // 0..1 quanto pode crescer grama aqui
  rock: f32,      // 0..1 rocha exposta
  wet: f32,       // 0..1 margem molhada
  dn: vec3f,      // perturbação da normal pelo detalhe fotográfico (espaço do mundo)
}

// Cor da fotografia aérea (sRGB 0..1) em (x,z); a mip é escolhida pela distância (1 texel = 3 m).
fn macroSample(p: vec2f, dist: f32) -> vec3f {
  let uv = p / G.world.x + 0.5;
  let lod = clamp(log2(max(dist * 0.0012 / (G.world.x / G.world.y), 1.0)), 0.0, 4.0);
  return textureSampleLevel(albedoTex, albedoSamp, uv, lod).rgb;
}

// Média linear de cada camada de detalhe (para tirar só a variação, sem mudar o brilho médio).
const DMEAN = array<vec3f, 6>(vec3f(0.1269, 0.1625, 0.0306), vec3f(0.7134, 0.6877, 0.6348), vec3f(0.082, 0.0762, 0.0628),
  vec3f(0.3365, 0.3116, 0.1104), vec3f(0.2051, 0.1274, 0.0746), vec3f(0.2683, 0.2055, 0.0884));

/** Razão textura/média (linear) da camada `layer` em coordenadas planas p (m) com repetição `tile` (m).
 *  A mip vem da distância: longe a razão tende a 1 (a textura vira só a cor média). */
fn detail(layer: i32, p: vec2f, tile: f32, dist: f32) -> vec3f {
  let lod = clamp(log2(max(dist * 1.25 / tile, 1.0)), 0.0, 10.0);
  let c = pow(textureSampleLevel(detTex, detSamp, p / tile, layer, lod).rgb, vec3f(2.2));
  let r = c / DMEAN[layer];
  let lr = pow(dot(r, vec3f(0.2126, 0.7152, 0.0722)), 0.78);   // comprime o contraste: sem pontos brancos estourados
  return clamp(mix(vec3f(lr), r, 0.3), vec3f(0.2), vec3f(1.6));   // sobretudo luminância: evita matizes falsos
}
fn detailTri(layer: i32, wp: vec3f, n: vec3f, tile: f32, dist: f32) -> vec3f {
  var w = pow(abs(n), vec3f(4.0)); w = w / (w.x + w.y + w.z);
  return detail(layer, wp.zy, tile, dist) * w.x + detail(layer, wp.xz, tile, dist) * w.y + detail(layer, wp.xy, tile, dist) * w.z;
}

/** Inclinação (x,y do normal map GL) da camada `layer`; a mip tende a plano com a distância. */
fn detailN(layer: i32, p: vec2f, tile: f32, dist: f32) -> vec2f {
  let lod = clamp(log2(max(dist * 1.25 / tile, 1.0)), 0.0, 10.0);
  return textureSampleLevel(detNTex, detSamp, p / tile, layer, lod).rg * 2.0 - 1.0;
}
fn detailNTri(layer: i32, wp: vec3f, n: vec3f, tile: f32, dist: f32) -> vec3f {
  var w = pow(abs(n), vec3f(4.0)); w = w / (w.x + w.y + w.z);
  let a = detailN(layer, wp.zy, tile, dist); let b = detailN(layer, wp.xz, tile, dist); let c = detailN(layer, wp.xy, tile, dist);
  return vec3f(0.0, -a.y, a.x) * w.x + vec3f(b.x, 0.0, -b.y) * w.y + vec3f(c.x, -c.y, 0.0) * w.z;
}

fn groundMat(wp: vec3f, n: vec3f, tf: vec4f, dist: f32) -> GroundMat {
  let h = wp.y;
  let fine = 1.0 - smoothstep(35.0, 380.0, dist);
  let n1 = fbm2(wp.xz * 0.04);
  var n2 = 0.5;
  if (dist < 900.0) { n2 = mix(0.5, vnoise(wp.xz * 0.33), 1.0 - smoothstep(200.0, 900.0, dist)); }
  var n3 = 0.5;
  if (fine > 0.0) { n3 = mix(0.5, vnoise(wp.xz * 5.5) * 0.6 + vnoise(wp.xz * 17.0) * 0.4, fine); }
  let slope = 1.0 - n.y;

  // ---- Rocha x grama ----
  let rockBias = slope * 1.7 + (h - 3000.0) / 900.0 + (n1 - 0.5) * 0.3;
  let rock = smoothstep(0.42, 0.75, rockBias);

  let lush = vec3f(0.055, 0.105, 0.028);
  let dry = vec3f(0.150, 0.140, 0.052);
  let tundra = vec3f(0.115, 0.105, 0.062);
  var grassC = mix(lush, dry, clamp(smoothstep(0.35, 0.85, n1) * 0.55 + smoothstep(1850.0, 2350.0, h) * 0.55, 0.0, 1.0));
  grassC = mix(grassC, tundra, smoothstep(2200.0, 2650.0, h));
  grassC *= 0.7 + 0.5 * n2 + (n3 - 0.5) * 0.25;
  grassC = mix(grassC, vec3f(0.032, 0.036, 0.016), tf.z * 0.85);   // chão de floresta

  let strata = mix(0.5, 0.5 + 0.5 * sin(h * 0.15 + n1 * 5.0 + wp.x * 0.003), 1.0 - smoothstep(50.0, 500.0, dist));
  var rockC = mix(vec3f(0.085, 0.080, 0.075), vec3f(0.185, 0.168, 0.148), clamp(n2 * 0.55 + strata * 0.45, 0.0, 1.0));
  rockC = mix(rockC, vec3f(0.045, 0.043, 0.045), smoothstep(0.5, 0.95, slope) * 0.6);
  rockC *= 0.85 + 0.3 * n3;
  let scree = smoothstep(0.25, 0.5, slope) * (1.0 - smoothstep(0.5, 0.75, slope)) * smoothstep(1900.0, 2500.0, h);
  rockC = mix(rockC, vec3f(0.22, 0.205, 0.185) * (0.8 + 0.4 * n3), scree * 0.6);

  // Base: a fotografia real (linearizada, com a luminância comprimida: tira parte das sombras "assadas"),
  // modulada por detalhe procedural; o material procedural só entra como complemento.
  let ms = macroSample(wp.xz, dist);
  let mc = pow(ms, vec3f(2.2));
  let ml = max(dot(mc, vec3f(0.2126, 0.7152, 0.0722)), 1e-4);
  let mcn0 = mc * (pow(ml, 0.85) * 0.8 / ml);
  let veg = smoothstep(0.012, 0.075, ms.g - max(ms.r, ms.b) * 0.97);
  let mx = max(ms.r, max(ms.g, ms.b)); let mn = min(ms.r, min(ms.g, ms.b));
  let photoSnow = smoothstep(0.66, 0.82, mn) * (1.0 - smoothstep(0.07, 0.18, mx - mn));
  // A foto já contém a iluminação do dia em que foi tirada: reduz para albedo (neve fica mais clara).
  let mcn1 = mcn0 * mix(0.46, 0.95, photoSnow);
  let ml2 = dot(mcn1, vec3f(0.2126, 0.7152, 0.0722));   // a foto aérea é pálida e dessaturada: realça o matiz e escurece um pouco (exceto neve)
  let mcn = max(mix(vec3f(ml2), mcn1, mix(1.55, 1.0, photoSnow)), vec3f(0.0)) * mix(0.86, 1.0, photoSnow) * mix(1.0, 0.76, veg);
  let photoW = mix(0.9, 0.5, (1.0 - rock) * (1.0 - photoSnow) * (1.0 - smoothstep(2300.0, 2700.0, h)));   // prados: mais material de grama, menos foto pálida
  var alb = mix(mix(grassC, rockC, rock), mcn * (0.78 + 0.44 * n3), photoW);

  // ---- Neve e gelo ----
  let snowline = 2680.0 - 800.0 * G.horizon.w + (n1 - 0.5) * 300.0;
  let above = smoothstep(snowline, snowline + 260.0, h + (n2 - 0.5) * 40.0);
  let hold = 1.0 - smoothstep(0.32, 0.72, slope + (n2 - 0.5) * 0.18);
  let dust = above * (1.0 - hold) * 0.28 * smoothstep(0.55, 0.9, n3 + n2 * 0.5);   // poeira nas paredes
  let snowProc = clamp(above * hold + dust, 0.0, 1.0) * smoothstep(0.04, 0.4, G.horizon.w);   // neve do clima
  let snow = max(snowProc, photoSnow);
  let snowC = mix(vec3f(0.62, 0.67, 0.75), vec3f(0.80, 0.83, 0.90), n3);
  let glacier = smoothstep(2950.0, 3150.0, h) * (1.0 - smoothstep(0.12, 0.3, slope)) * smoothstep(0.35, 0.6, n1);
  let crev = smoothstep(0.78, 0.9, abs(sin(wp.x * 0.05 + n1 * 9.0) * sin(wp.z * 0.043 - n2 * 6.0)));
  let iceC = mix(vec3f(0.42, 0.62, 0.78), vec3f(0.14, 0.30, 0.46), crev * fine);
  alb = mix(alb, mix(snowC, iceC, glacier * 0.7), snowProc);

  // ---- Trilha (terra batida com cascalho) ----
  let tm0 = tf.y * (1.0 - snow * 0.7);
  // Borda irregular: a grama invade a trilha e a terra avança sobre o prado em manchas.
  let tm = clamp(tm0 + (vnoise(wp.xz * 3.1) * 0.6 + vnoise(wp.xz * 9.0) * 0.4 - 0.5) * 0.6 * smoothstep(0.0, 0.3, tm0) * (1.0 - smoothstep(0.85, 1.0, tm0)), 0.0, 1.0);
  let pbl = vnoise(wp.xz * 11.0) * 0.6 + vnoise(wp.xz * 29.0) * 0.4;
  var dirt = mix(vec3f(0.112, 0.092, 0.068), vec3f(0.070, 0.058, 0.045), n2);       // terra batida acastanhada com cascalho
  dirt = mix(dirt, vec3f(0.16, 0.14, 0.115), smoothstep(0.62, 0.8, n3) * 0.5);        // seixos claros
  dirt = mix(dirt, vec3f(0.045, 0.039, 0.031), smoothstep(0.58, 0.74, pbl) * 0.55 * fine);   // seixos escuros e lama seca
  dirt *= (0.8 + 0.4 * n3) * (1.0 - 0.28 * smoothstep(0.55, 0.8, vnoise(wp.xz * 0.9 + 7.0)));   // manchas úmidas
  alb = mix(alb, dirt, smoothstep(0.3, 0.72, tm));

  // ---- Margem do lago ----
  let dh = h - G.world.w;
  let shore = (1.0 - smoothstep(0.0, 2.2, dh)) * (1.0 - smoothstep(G.lake.z, G.lake.z + 6.0, distance(wp.xz, G.lake.xy)));
  let pebble = mix(vec3f(0.07, 0.065, 0.06), vec3f(0.19, 0.175, 0.155), n3);
  alb = mix(alb, pebble, shore * 0.9);

  // ---- Detalhe fotográfico (CC0): grama, rocha, terra e cascalho reais sob a cor da foto aérea ----
  let rG = detail(0, wp.xz + vec2f(3.1, 7.7), 2.3, dist) * detail(0, wp.xz * 0.37, 8.5, dist);
  let rR = detailTri(2, wp, n, 3.2, dist) * detailTri(2, wp + vec3f(9.0), n, 11.0, dist);
  let rP = mix(detail(3, wp.xz, 1.7, dist), detail(1, wp.xz + vec2f(5.0), 1.1, dist), 0.45 + 0.4 * n3);
  let rS = detail(1, wp.xz, 1.3, dist);
  var rr = mix(rG, rR, rock);
  rr = mix(rr, rP * 0.82, smoothstep(0.05, 0.85, tm));
  rr = mix(rr, rS, shore * 0.9);
  alb *= mix(rr, vec3f(1.0), snowProc * 0.75);
  // Normais de detalhe: mesmas camadas/escalas do albedo.
  let nG = detailN(0, wp.xz + vec2f(3.1, 7.7), 2.3, dist); let nGw = vec3f(nG.x, 0.0, -nG.y);
  let nP0 = mix(detailN(3, wp.xz, 1.7, dist), detailN(1, wp.xz + vec2f(5.0), 1.1, dist), 0.45 + 0.4 * n3); let nPw = vec3f(nP0.x, 0.0, -nP0.y);
  let nS0 = detailN(1, wp.xz, 1.3, dist); let nSw = vec3f(nS0.x, 0.0, -nS0.y);
  var dnv = mix(nGw * 0.9, detailNTri(2, wp, n, 3.2, dist) * 1.3, rock);
  dnv = mix(dnv, nPw * 1.7, smoothstep(0.05, 0.85, tm));
  dnv = mix(dnv, nSw, shore * 0.9);

  var gm: GroundMat;
  gm.alb = alb;
  gm.snow = snow;
  gm.rock = rock;
  gm.wet = shore;
  gm.dn = dnv * (1.0 - snowProc * 0.6);
  gm.grass = (1.0 - rock) * (1.0 - snow) * (1.0 - smoothstep(2650.0, 2950.0, h + (n1 - 0.5) * 120.0)) * mix(0.42, 1.0, veg) *
             (1.0 - smoothstep(0.1, 0.8, tf.y)) * (1.0 - shore) * (1.0 - tf.z * 0.75);
  return gm;
}
