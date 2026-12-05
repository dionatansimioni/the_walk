@group(0) @binding(0) var<uniform> G: Globals;
@group(0) @binding(1) var hdr: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var dep: DEPTH_TYPE;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  o.uv = vec2f(p[vi].x * 0.5 + 0.5, 0.5 - p[vi].y * 0.5);
  return o;
}

// ACES (aproximação de Narkowicz): contraste cinematográfico com roll-off suave nas luzes.
fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

// Distância linear à câmera (Z reverso, plano distante infinito: z = near / d). 0 = céu.
fn linZ(p: vec2i) -> f32 {
  let s = vec2i(G.screen.xy);
  let d = textureLoad(dep, clamp(p, vec2i(0), s - vec2i(1)), 0);
  return select(1e9, G.shadowInfo.w / d, d > 0.0);
}

// Oclusão ambiente em tela só com profundidade: pares de amostras opostas medem a CONCAVIDADE local
// (2·z − z₁ − z₂ > 0 quando as duas vizinhas estão mais perto), o que dispensa normais e ignora planos inclinados.
fn ssao(pix: vec2f) -> f32 {
  let zc = linZ(vec2i(pix));
  if (zc > 110.0) { return 1.0; }   // só campo próximo: a distância a concavidade em pixels vira ruído em grade
  let R = clamp(0.7 * G.lake.w / zc, 3.0, 48.0);            // raio de ~0,7 m projetado, limitado em px
  let rot = fract(52.9829189 * fract(dot(pix, vec2f(0.06711056, 0.00583715)))) * 6.2831853;
  var occ = 0.0;
  for (var k = 0; k < 6; k++) {
    let a = rot + f32(k) * 1.0471976;
    let r = R * (0.35 + 0.65 * fract(f32(k) * 0.618 + rot));
    let o = vec2f(cos(a), sin(a)) * r;
    let z1 = linZ(vec2i(pix + o)); let z2 = linZ(vec2i(pix - o));
    let w = 0.7 + 0.2 * zc * 0.01;
    let c = (2.0 * zc - z1 - z2);
    occ += clamp(c / (0.35 * w), 0.0, 1.0) * (1.0 - smoothstep(0.7, 2.2, max(zc - z1, zc - z2)));   // ignora grandes saltos (silhuetas)
  }
  return 1.0 - 0.55 * occ / 6.0 * (1.0 - smoothstep(35.0, 110.0, zc));
}

@fragment
fn fs(i: VOut) -> @location(0) vec4f {
  var c = textureSampleLevel(hdr, samp, i.uv, 0.0).rgb;
  c *= ssao(i.uv * G.screen.xy);
  // Bloom: espiral de 24 amostras com rotação por pixel (ruído de gradiente intercalado) e pesos gaussianos.
  // Sem anéis regulares (que viravam "pétalas" ao redor do sol): o resíduo é grão fino, escondido pelo grão de filme.
  var bl = vec3f(0.0);
  let px = G.screen.zw;
  let sc = G.screen.y / 1080.0;
  let rot = fract(52.9829189 * fract(dot(i.pos.xy, vec2f(0.06711056, 0.00583715)))) * 6.2831853;
  var wsum = 0.0;
  for (var k = 0; k < 24; k++) {
    let fk = (f32(k) + 0.5) / 24.0;
    let r = 46.0 * sc * fk * fk + 2.0;                        // mais amostras perto, cauda longa
    let a = rot + f32(k) * 2.399963;
    let w = exp(-fk * fk * 3.2) + 0.06;
    let s = textureSampleLevel(hdr, samp, i.uv + vec2f(cos(a), sin(a)) * r * px, 0.0).rgb;
    bl += min(max(s - vec3f(1.2), vec3f(0.0)), vec3f(6.0)) * w;
    wsum += w;
  }
  c += bl / wsum * 0.34;

  c *= G.misc.x;
  // Balanço de cor: sombras levemente frias, luzes quentes.
  let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  c = mix(c * vec3f(0.96, 0.99, 1.06), c * vec3f(1.05, 1.0, 0.94), smoothstep(0.1, 1.0, l));
  var t = aces(c);
  // Vinheta suave.
  let q = i.uv - 0.5;
  t *= 1.0 - dot(q, q) * 0.55;
  // sRGB + dither (evita faixas no céu).
  t = pow(t, vec3f(1.0 / 2.2));
  // Acabamento de filme: curva em S suave, saturação levemente maior e grão fino (mais visível nos tons médios).
  t = mix(t, t * t * (3.0 - 2.0 * t), 0.22);
  let lg = dot(t, vec3f(0.2126, 0.7152, 0.0722));
  t = mix(vec3f(lg), t, 1.1);
  let g1 = fract(sin(dot(i.pos.xy, vec2f(12.9898, 78.233)) + G.cam.w) * 43758.5453) - 0.5;
  let g2 = fract(sin(dot(i.pos.xy, vec2f(39.346, 11.135)) + G.cam.w * 1.7) * 24634.6345) - 0.5;
  t += (g1 + g2) * (0.016 * (1.0 - abs(lg - 0.45) * 1.2));
  return vec4f(t, 1.0);
}
