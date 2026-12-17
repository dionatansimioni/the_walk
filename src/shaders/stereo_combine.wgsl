// Modo 3D: passe final que junta os dois olhos (cada um já pós-processado no tamanho do canvas) no formato da tela.
// Lado a lado (metade): olho esquerdo primeiro, cada metade é a imagem inteira comprimida à metade da largura (média dos
// dois pixels de cada par, sem mexer na vertical). Anáglifo vermelho-ciano: matrizes de Dubois em luz linear (src/stereo.js).
@group(0) @binding(0) var eyeL: texture_2d<f32>;
@group(0) @binding(1) var eyeR: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

struct VOut { @builtin(position) pos: vec4f }

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  return o;
}

@fragment
fn sbs(i: VOut) -> @location(0) vec4f {
  let sz = vec2f(textureDimensions(eyeL));
  let hw = floor(sz.x * 0.5);
  if (i.pos.x < hw) { return vec4f(textureSampleLevel(eyeL, samp, vec2f(i.pos.x / hw, i.pos.y / sz.y), 0.0).rgb, 1.0); }
  return vec4f(textureSampleLevel(eyeR, samp, vec2f((i.pos.x - hw) / (sz.x - hw), i.pos.y / sz.y), 0.0).rgb, 1.0);
}

fn dec(c: vec3f) -> vec3f { return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045)); }
fn enc(c0: vec3f) -> vec3f {
  let c = clamp(c0, vec3f(0.0), vec3f(1.0));
  return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}

@fragment
fn anaglyph(i: VOut) -> @location(0) vec4f {
  let p = vec2i(i.pos.xy);
  let l = dec(textureLoad(eyeL, p, 0).rgb);
  let r = dec(textureLoad(eyeR, p, 0).rgb);
  let o = vec3f(dot(vec3f(0.456, 0.500, 0.176), l) + dot(vec3f(-0.043, -0.088, -0.002), r),
                dot(vec3f(-0.040, -0.038, -0.016), l) + dot(vec3f(0.378, 0.734, -0.018), r),
                dot(vec3f(-0.015, -0.021, -0.005), l) + dot(vec3f(-0.072, -0.113, 1.226), r));
  return vec4f(enc(o), 1.0);
}
