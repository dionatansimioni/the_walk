// Lago alpino: absorção por profundidade (turquesa glacial), ondulação pelo vento, Fresnel e
// REFLEXO de montanhas obtido por raymarch no mapa de altura (sem passe de render extra).
struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
}

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  // Quad só em volta do lago: o teste de profundidade o esconde onde o terreno está acima da água.
  var c = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, 1));
  let h = G.lake.z + 4.0;
  var o: VOut;
  o.wp = vec3f(G.lake.x + c[vi].x * h, G.world.w, G.lake.y + c[vi].y * h);
  o.pos = G.viewProj * vec4f(o.wp, 1.0);
  return o;
}

// Cor aproximada do solo em um ponto (para o reflexo): material + luz direta/ambiente + névoa.
fn groundShade(p: vec3f) -> vec3f {
  let a = auxFull(p.xz);
  let tf = terrainFull(p.xz);
  let n = terrainNormal(a);
  let dist = distance(p, G.cam.xyz);
  let m = groundMat(p, n, tf, max(dist, 400.0));
  let ndl = max(dot(n, G.sun.xyz), 0.0);
  let sky = mix(G.ground.rgb, G.ambient.rgb, clamp(n.y * 0.5 + 0.5, 0.0, 1.0)) * (0.3 + 0.7 * a.w);
  var col = m.alb * (G.sunCol.rgb * ndl * a.z + sky * 1.7);
  // Árvores: escurece onde há floresta (o reflexo não tem as árvores reais).
  col *= 1.0 - 0.45 * tf.z;
  return applyFogV(col, p);
}

fn waterNormal(p: vec2f, t: f32, wind: f32) -> vec3f {
  let w = 0.08 + 0.92 * wind;
  let q1 = p * 0.35 + vec2f(t * 0.05, t * 0.03);
  let q2 = p * 1.1 + vec2f(-t * 0.11, t * 0.07);
  let q3 = p * 3.3 + vec2f(t * 0.2, -t * 0.15);
  let d1 = vnoised(q1); let d2 = vnoised(q2); let d3 = vnoised(q3);
  let g = vec2f(d1.y * 0.35, d1.z * 0.35) + vec2f(d2.y * 1.1, d2.z * 1.1) * 0.5 + vec2f(d3.y * 3.3, d3.z * 3.3) * 0.18;
  return normalize(vec3f(-g.x * 0.05 * w, 1.0, -g.y * 0.05 * w));
}

@fragment
fn fs(i: VOut) -> @location(0) vec4f {
  let wp = i.wp;
  let floorH = terrainH(wp.xz);
  let depth = wp.y - floorH;
  if (depth <= 0.0 || distance(wp.xz, G.lake.xy) > G.lake.z) { discard; }

  let V = normalize(G.cam.xyz - wp);
  let dist = distance(G.cam.xyz, wp);
  // Ondas suavizam com a distância (evita cintilação de alta frequência).
  var n = waterNormal(wp.xz, G.cam.w, G.ground.w);
  n = normalize(mix(n, vec3f(0.0, 1.0, 0.0), smoothstep(150.0, 1500.0, dist)));
  let R = reflect(-V, n);
  let ndv = max(dot(n, V), 0.0);
  let fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

  // Reflexo: raymarch no relevo; se não atinge, é céu.
  let Ru = vec3f(R.x, abs(R.y), R.z);
  var refl = skyBase(Ru) + nightSky(Ru) * 0.9;
  if (R.y > 0.0) {
    var t = 3.0;
    var hit = false;
    var prev = 0.0;
    for (var s = 0; s < 76; s++) {
      let q = wp + R * t;
      if (q.y > 4800.0) { break; }
      let th = terrainH(q.xz);
      if (q.y < th) { hit = true; break; }
      prev = t;
      t += max(6.0, t * 0.1);
    }
    if (hit) {
      // Refina por bisseção entre prev e t.
      var lo = prev; var hi = t;
      for (var k = 0; k < 5; k++) {
        let mid = 0.5 * (lo + hi);
        let q = wp + R * mid;
        if (q.y < terrainH(q.xz)) { hi = mid; } else { lo = mid; }
      }
      refl = groundShade(wp + R * hi);
    }
  }
  // Brilho especular do sol (glitter).
  let sunSpec = pow(max(dot(R, G.sun.xyz), 0.0), 900.0) * 18.0 + pow(max(dot(R, G.sun.xyz), 0.0), 80.0) * 0.5;
  refl += G.sunCol.rgb * sunSpec * (1.0 - G.sunCol.w * 0.8);

  // Água: cor de fundo (leito) atenuada + dispersão turquesa que cresce com a profundidade.
  let bed = vec3f(0.09, 0.085, 0.075) * (G.sunCol.rgb * 0.18 + G.ambient.rgb * 0.7);
  let absorb = exp(-depth * vec3f(0.55, 0.16, 0.10));
  let scatter = vec3f(0.010, 0.11, 0.125) * (G.sunCol.rgb * 0.22 + G.ambient.rgb * 0.9) * (1.0 - exp(-depth * 0.7));
  var col = bed * absorb + scatter;
  col = mix(col, refl, fres);
  col = applyFogV(col, wp);
  // Transparência: rasa na borda, opaca no fundo; o reflexo (Fresnel) também a torna visível.
  let alpha = clamp(max(1.0 - exp(-depth * 1.3), fres * 0.8), 0.0, 1.0) * smoothstep(0.0, 0.06, depth);
  return vec4f(col, alpha);
}
