struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
}

@vertex
fn vs(@location(0) a: vec3f, @location(1) inst: vec4f) -> VOut {
  let xz = inst.xy + a.xy * inst.z;
  let h = terrainH(xz) - a.z * inst.w;       // a.z = 1 nos vértices de saia (esconde frestas entre LODs)
  var o: VOut;
  o.wp = vec3f(xz.x, h, xz.y);
  o.pos = G.viewProj * vec4f(o.wp, 1.0);
  return o;
}

@fragment
fn fs(i: VOut) -> @location(0) vec4f {
  let wp = i.wp;
  let dist = distance(wp, G.cam.xyz);
  let a = auxFull(wp.xz);
  let tf = terrainFull(wp.xz);
  var n = terrainNormal(a);

  // Micro-relevo: perturba a normal perto da câmera (rocha mais rugosa que grama).
  let fine = 1.0 - smoothstep(25.0, 260.0, dist);
  let g0 = groundMat(wp, n, tf, dist);
  if (fine > 0.0) {
    let e = 0.6;
    let s = 1.7;
    let c = vnoise(wp.xz * s);
    let dx = vnoise((wp.xz + vec2f(e, 0.0)) * s) - c;
    let dz = vnoise((wp.xz + vec2f(0.0, e)) * s) - c;
    let amp = (0.35 + 1.3 * g0.rock) * fine;
    n = normalize(n + vec3f(-dx, 0.0, -dz) * amp);
  }
  let m = groundMat(wp, n, tf, dist);

  let sunD = G.sun.xyz;
  let ndl = max(dot(n, sunD), 0.0);
  let direct = G.sunCol.rgb * ndl * a.z;
  let sky = mix(G.ground.rgb, G.ambient.rgb, clamp(n.y * 0.5 + 0.5, 0.0, 1.0)) * (0.30 + 0.70 * a.w);
  var col = m.alb * (direct + sky * 1.7);

  // Neve é levemente translúcida/brilhante: sobe a base ambiente e dá um brilho de espalhamento.
  col += m.snow * m.alb * G.ambient.rgb * 0.5;
  // Água molhada na margem: escurece e ganha brilho especular do céu.
  let V = normalize(G.cam.xyz - wp);
  col += m.wet * skyBase(reflect(-V, n)) * 0.08 * pow(1.0 - max(dot(V, n), 0.0), 3.0);

  col = applyFog(col, wp);
  return vec4f(col, 1.0);
}
