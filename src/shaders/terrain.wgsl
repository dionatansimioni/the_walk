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
  // Material calculado UMA vez (com a normal da malha); a micro-perturbação só altera iluminação/tom.
  var m = groundMat(wp, n, tf, dist);
  let g0 = m;
  n = normalize(n + g0.dn);                       // relevo fotográfico de detalhe (esmaece com a distância pelas mips)
  if (fine > 0.0) {
    let e = 0.6;
    let s = 1.7;
    let c = vnoise(wp.xz * s);
    let dx = vnoise((wp.xz + vec2f(e, 0.0)) * s) - c;
    let dz = vnoise((wp.xz + vec2f(0.0, e)) * s) - c;
    let amp = (0.35 + 1.3 * g0.rock) * fine;
    n = normalize(n + vec3f(-dx, 0.0, -dz) * amp);
  }
  // Relevo de rocha: ruído triplanar (sem esticar nas paredes) com derivadas para a normal.
  let slope0 = 1.0 - n.y;
  var rk = 0.5;
  if (g0.rock > 0.05 || slope0 > 0.25) {
    let far = 1.0 - smoothstep(300.0, 4000.0, dist) * 0.85;
    let w = smoothstep(0.1, 0.4, max(slope0, g0.rock * 0.6)) * far;
    let tw = pow(abs(n), vec3f(3.0)); let tws = tw / (tw.x + tw.y + tw.z);
    // Estratos horizontais (compõem fraturas) + blocos: duas escalas.
    let a1 = vnoised(vec2f(wp.z, wp.y * 2.2) * 0.16);
    let a2 = vnoised(vec2f(wp.x, wp.y * 2.2) * 0.16);
    let a3 = vnoised(wp.xz * 0.16);
    let b1 = vnoised(vec2f(wp.z, wp.y * 1.6) * 0.9);
    let b2 = vnoised(vec2f(wp.x, wp.y * 1.6) * 0.9);
    let b3 = vnoised(wp.xz * 0.9);
    let big = a1 * tws.x + a2 * tws.z + a3 * tws.y;
    let sm = (b1 * tws.x + b2 * tws.z + b3 * tws.y) * fine;
    // Gradiente 3D aproximado de cada plano.
    let gx = a2.y * tws.z * 0.16 + a3.y * tws.y * 0.16 + (b2.y * tws.z + b3.y * tws.y) * 0.9 * fine * 0.5;
    let gz = a1.y * tws.x * 0.16 + a3.z * tws.y * 0.16 + (b1.y * tws.x + b3.z * tws.y) * 0.9 * fine * 0.5;
    n = normalize(n + clamp(vec3f(-gx, 0.0, -gz) * 0.5 * w, vec3f(-0.6), vec3f(0.6)));
    rk = mix(0.5, big.x * 0.75 + sm.x * 0.25, w);
  }
  m.alb *= mix(1.0, 0.62 + 0.75 * rk, g0.rock);

  let sunD = G.sun.xyz;
  let ndl = max(dot(n, sunD), 0.0);
  let direct = G.sunCol.rgb * ndl * a.z * sunShadow(wp, n);
  let sky = mix(G.ground.rgb, G.ambient.rgb, clamp(n.y * 0.5 + 0.5, 0.0, 1.0)) * (0.30 + 0.70 * a.w) * vec3f(1.08, 1.06, 0.78);
  var col = m.alb * (direct + sky * 2.5);

  // Neve é levemente translúcida/brilhante: sobe a base ambiente e dá um brilho de espalhamento.
  col += m.snow * m.alb * G.ambient.rgb * 0.5;
  // Água molhada na margem: escurece e ganha brilho especular do céu.
  let V = normalize(G.cam.xyz - wp);
  col += m.wet * skyBase(reflect(-V, n)) * 0.08 * pow(1.0 - max(dot(V, n), 0.0), 3.0);

  col = applyFogV(col, wp);
  return vec4f(col, 1.0);
}
