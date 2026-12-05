@group(0) @binding(0) var<uniform> G: Globals;
@group(0) @binding(1) var hdr: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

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

@fragment
fn fs(i: VOut) -> @location(0) vec4f {
  var c = textureSampleLevel(hdr, samp, i.uv, 0.0).rgb;
  // Bloom barato: média de amostras em anel (só realça o que passa de ~1.5).
  var bl = vec3f(0.0);
  let px = G.screen.zw;
  for (var k = 0; k < 8; k++) {
    let a = f32(k) * 0.785398;
    let o = vec2f(cos(a), sin(a));
    bl += max(textureSampleLevel(hdr, samp, i.uv + o * px * 7.0, 0.0).rgb - vec3f(1.4), vec3f(0.0));
    bl += max(textureSampleLevel(hdr, samp, i.uv + o * px * 19.0, 0.0).rgb - vec3f(1.4), vec3f(0.0)) * 0.7;
  }
  c += bl * 0.045;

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
