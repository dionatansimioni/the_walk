struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) ndc: vec2f,
}

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[vi], 0.0, 1.0);          // z = 0 = plano distante (Z reverso)
  o.ndc = p[vi];
  return o;
}

fn skyDir(ndc: vec2f) -> vec3f {
  let w = G.invViewProj * vec4f(ndc, 0.0001, 1.0);
  return normalize(w.xyz / w.w - G.cam.xyz);
}

// Camada de nuvens (cúmulos/estratos) num plano; devolve (rgb pré-multiplicado, alfa).
fn cloudLayer(d: vec3f, cover: f32, t: f32) -> vec4f {
  if (d.y < 0.012) { return vec4f(0.0); }
  let alt = 4300.0;
  let tt = (alt - G.cam.y) / d.y;
  let wp = G.cam.xz + d.xz * tt;
  let uv = wp * 0.00028 + vec2f(t * 0.0021, t * 0.0009);
  let base = fbm4(uv);
  let detail = fbm4(uv * 3.1 + 7.0);
  let dens0 = base * 0.78 + detail * 0.22;
  let thr = 1.0 - cover * 0.95;
  let dens = smoothstep(thr, thr + 0.22, dens0);
  if (dens <= 0.001) { return vec4f(0.0); }
  // Auto-sombra: amostra deslocada para o sol -> bordas voltadas ao sol são mais claras.
  let sunOff = normalize(vec2f(G.sun.x, G.sun.z) + vec2f(1e-4)) * 0.014;
  let d2 = fbm4(uv + sunOff) * 0.78 + fbm4(uv * 3.1 + 7.0 + sunOff * 3.0) * 0.22;
  let lit = clamp(0.5 + (dens0 - d2) * 7.0, 0.0, 1.0);
  let mu = max(dot(d, G.sun.xyz), 0.0);
  let silver = pow(mu, 8.0) * (1.0 - dens * 0.6);
  let sunC = G.sunCol.rgb * (0.42 + 1.2 * silver);
  let shadeC = G.ambient.rgb * 1.15 + G.sunCol.rgb * 0.03;
  let col = mix(shadeC, sunC + G.ambient.rgb * 0.6, lit * (1.0 - 0.55 * dens * dens)) * (0.9 + 0.1 * detail);
  let fade = smoothstep(0.012, 0.16, d.y);
  return vec4f(col * dens * fade, dens * fade);
}

fn cirrus(d: vec3f, t: f32) -> vec3f {
  if (d.y < 0.03) { return vec3f(0.0); }
  let tt = (9000.0 - G.cam.y) / d.y;
  let wp = (G.cam.xz + d.xz * tt) * vec2f(0.00005, 0.00028) + vec2f(t * 0.0004, 0.0);
  let c = smoothstep(0.55, 0.9, fbm4(wp * 4.0 + 3.0)) * (1.0 - G.sunCol.w * 0.8);
  let mu = max(dot(d, G.sun.xyz), 0.0);
  return (G.sunCol.rgb * 0.18 * (0.4 + pow(mu, 4.0)) + G.ambient.rgb * 0.2) * c * smoothstep(0.03, 0.25, d.y);
}

@fragment
fn fs(i: VOut) -> @location(0) vec4f {
  let d = skyDir(i.ndc);
  var col = skyBase(d);
  let sunD = G.sun.xyz;
  let mu = dot(d, sunD);
  // Disco solar (HDR; o tonemap faz o brilho "estourar" naturalmente).
  let disc = smoothstep(0.99975, 0.99990, mu);
  col += G.sunCol.rgb * disc * 28.0 * (1.0 - G.sunCol.w * 0.85);

  // Estrelas (só à noite).
  if (G.ambient.w > 0.02 && d.y > 0.0) {
    let sp = d * 140.0;
    let cell = floor(sp);
    let r = hash21(cell.xy + cell.z * 13.7);
    let f = fract(sp) - 0.5;
    let star = step(0.985, r) * smoothstep(0.35, 0.0, length(f)) * (0.4 + 0.6 * hash21(cell.zx));
    col += vec3f(0.9, 0.95, 1.0) * star * G.ambient.w * 1.4;
  }

  col += cirrus(d, G.cam.w);
  let c = cloudLayer(d, G.sunCol.w, G.cam.w);
  col = col * (1.0 - c.a) + c.rgb;
  return vec4f(col, 1.0);
}
