// Grama e flores: um compute gera a lista compacta de tufos visíveis ao redor da câmera
// (densidade guiada pela máscara do solo), e o desenho indireto os renderiza.
const S: u32 = 560u;            // células por lado da grade em volta da câmera
const SPACING: f32 = 0.20;
const RADIUS: f32 = 56.0;

@group(1) @binding(0) var<storage, read_write> tuftsW: array<vec4f>;
@group(1) @binding(1) var<storage, read_write> args: array<atomic<u32>>;

@compute @workgroup_size(64)
fn gen(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= S * S) { return; }
  let cell0 = floor(G.cam.xz / SPACING);
  let cell = cell0 + vec2f(f32(i % S), f32(i / S)) - f32(S / 2u);
  let h2 = hash22(cell);
  let gp = (cell + h2) * SPACING;
  let dist = distance(gp, G.cam.xz);
  if (dist > RADIUS) { return; }
  // Afina com a distância; os tufos remanescentes ficam maiores para manter a cobertura.
  let thin = 1.0 - smoothstep(8.0, RADIUS, dist) * 0.9;
  let r3 = hash21(cell * 1.37 + 11.0);
  if (r3 > thin) { return; }

  let tf = terrainFull(gp);
  let a = auxFull(gp);
  let n = terrainNormal(a);
  if (n.y < 0.62) { return; }
  let wp = vec3f(gp.x, tf.x, gp.y);
  let gm = groundMat(wp, n, tf, dist);
  let r4 = hash21(cell * 0.71 + 3.0);
  if (r4 > gm.grass) { return; }

  // Frustum (esfera em torno do tufo).
  let c = vec4f(wp + vec3f(0.0, 0.4, 0.0), 1.0);
  for (var k = 0; k < 5; k++) {
    if (dot(G.planes[k].xyz, c.xyz) + G.planes[k].w < -1.4) { return; }
  }
  let boost = 1.0 + smoothstep(12.0, RADIUS, dist) * 1.6;
  let hs = (0.24 + 0.36 * hash21(cell + 5.5)) * boost * (0.6 + 0.6 * gm.grass) * (1.0 - tf.z * 0.5);
  let slot = atomicAdd(&args[1], 1u);
  tuftsW[slot * 2u] = vec4f(wp, hs);
  // Cor-base: albedo do solo reforçado e esverdeado; w = semente para variações.
  let tint = vec3f(0.84 + 0.3 * r4, 1.0, 0.72 + 0.25 * hash21(cell + 9.1));
  tuftsW[slot * 2u + 1u] = vec4f(clamp(gm.alb * 1.05 * tint + vec3f(0.004, 0.012, 0.0), vec3f(0.0), vec3f(0.5)), hash21(cell + 2.2));
}

// ---------------- Render ----------------
@group(1) @binding(0) var<storage, read> tufts: array<vec4f>;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) col: vec3f,
  @location(1) wp: vec3f,
  @location(2) nrm: vec3f,
  @location(3) uv: vec3f,   // xy = coordenada da flor, z = 1 se for pétala
}

fn rot2(v: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(c * v.x - s * v.y, s * v.x + c * v.y); }

// Posição de um ponto do talo: t ao longo da altura, side em [-1,1] na largura.
fn bladePoint(base: vec3f, hs: f32, seed: f32, blade: u32, t: f32, side: f32, widthMul: f32) -> vec3f {
  let bs = seed * 31.7 + f32(blade) * 7.13;
  let ang = hash11(bs) * 6.2831;
  let off = rot2(vec2f(0.0, 0.09 * hash11(bs + 1.0)), hash11(bs + 2.0) * 6.2831);
  let H = hs * (0.62 + 0.55 * hash11(bs + 3.0));
  let W = 0.0135 * (0.8 + 0.5 * hash11(bs + 4.0)) * widthMul * (0.7 + 0.3 * min(hs, 2.0));
  let fwd = vec2f(cos(ang), sin(ang));
  let perp = vec2f(-fwd.y, fwd.x);
  // Curvatura natural + vento (ondas que viajam pelo prado + rajadas).
  let bend = (0.18 + 0.35 * hash11(bs + 5.0)) * H;
  let wnd = G.ground.w;
  let ph = base.x * 0.35 + base.z * 0.21;
  let sway = (sin(G.cam.w * (1.4 + wnd * 1.2) + ph) * 0.6 + sin(G.cam.w * 2.7 + ph * 2.1) * 0.25 + 0.3 * (vnoise(base.xz * 0.08 + vec2f(G.cam.w * 0.4, 0.0)) - 0.5) * 4.0) * (0.04 + 0.16 * wnd) * H;
  let tt = t * t;
  var p = base + vec3f(off.x, 0.0, off.y);
  p += vec3f(fwd.x, 0.0, fwd.y) * bend * tt + vec3f(1.0, 0.0, 0.35) * sway * tt;
  p += vec3f(0.8, 0.0, 0.6) * gustAt(base.xz) * 0.32 * H * tt * (0.8 + 0.2 * sin(G.cam.w * 3.0 + ph));
  p.y += H * t * (1.0 - 0.25 * tt * (bend / max(H, 0.01)));
  p += vec3f(perp.x, 0.0, perp.y) * side * W * (1.0 - 0.92 * t);
  return p;
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let t0 = tufts[ii * 2u];
  let t1 = tufts[ii * 2u + 1u];
  let base = t0.xyz; let hs = t0.w; let seed = t1.w;
  var o: VOut;
  var rowT = array<f32, 5>(0.0, 0.3, 0.6, 0.85, 1.0);
  var rowW = array<f32, 5>(1.0, 0.86, 0.62, 0.32, 0.0);
  var wp: vec3f; var col = t1.rgb; var nrm = vec3f(0.0, 1.0, 0.0);

  if (vi < 63u) {
    let blade = vi / 21u; let li = vi % 21u; let tri = li / 3u; let cn = li % 3u;
    var row = 0u; var side = -1.0;
    if (tri < 6u) {
      let q = tri / 2u; let up = tri % 2u;
      // (A,B,C) e (B,D,C): A=(q,-1) B=(q,+1) C=(q+1,-1) D=(q+1,+1)
      var r = q; var sd = -1.0;
      if (up == 0u) { if (cn == 0u) { r = q; sd = -1.0; } else if (cn == 1u) { r = q; sd = 1.0; } else { r = q + 1u; sd = -1.0; } }
      else { if (cn == 0u) { r = q; sd = 1.0; } else if (cn == 1u) { r = q + 1u; sd = 1.0; } else { r = q + 1u; sd = -1.0; } }
      row = r; side = sd;
    } else {
      if (cn == 0u) { row = 3u; side = -1.0; } else if (cn == 1u) { row = 3u; side = 1.0; } else { row = 4u; side = 0.0; }
    }
    let t = rowT[row];
    wp = bladePoint(base, hs, seed, blade, t, side * rowW[row], 1.0);
    // Cor: raiz escura (oclusão) → ponta clara, com variação por talo.
    let bv = hash11(seed * 13.0 + f32(blade));
    col = col * mix(0.44, 1.12, pow(t, 0.7)) * (0.85 + 0.3 * bv);
    col = mix(col, col * vec3f(1.5, 1.25, 0.6), smoothstep(0.7, 1.0, hash11(seed * 5.0)) * t * 0.7);   // pontas secas
    nrm = normalize(vec3f(0.0, 1.0, 0.0) + vec3f(hash11(seed + f32(blade)) - 0.5, 0.0, hash11(seed * 3.0 + f32(blade)) - 0.5) * 0.8);
  } else {
    // Cabeça da flor: dois quadrados cruzados no topo do talo 0 (só em ~7% dos tufos).
    let fl = hash11(seed * 17.0 + 4.0);
    let li = vi - 63u; let quad = li / 6u; let k = li % 6u;
    var corner = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, 1));
    let c2 = corner[k];
    if (fl > 0.028) {
      o.pos = vec4f(0.0, 0.0, 2.0, 1.0); o.col = vec3f(0.0); o.wp = vec3f(0.0); o.nrm = nrm; o.uv = vec3f(0.0); return o;
    }
    let top = bladePoint(base, hs, seed, 0u, 1.0, 0.0, 1.0);
    let sz = 0.032 + 0.026 * hash11(seed * 3.3);
    let ang = hash11(seed * 7.7) * 6.2831;
    if (quad == 0u) { wp = top + vec3f(c2.x * cos(ang), 0.012, c2.x * sin(ang)) * sz + vec3f(-c2.y * sin(ang), 0.0, c2.y * cos(ang)) * sz; }
    else { wp = top + vec3f(c2.x * cos(ang), 0.0, c2.x * sin(ang)) * sz + vec3f(0.0, c2.y * sz * 0.8 + sz * 0.4, 0.0); }
    let sel = hash11(seed * 29.0);
    var fc = vec3f(0.85, 0.84, 0.78);
    if (sel < 0.28) { fc = vec3f(0.95, 0.62, 0.04); }
    else if (sel < 0.5) { fc = vec3f(0.62, 0.09, 0.30); }
    else if (sel < 0.7) { fc = vec3f(0.10, 0.10, 0.70); }
    else if (sel < 0.82) { fc = vec3f(0.75, 0.06, 0.05); }
    col = fc;
    o.uv = vec3f(c2, 1.0);
  }
  if (vi < 63u) { o.uv = vec3f(0.0); }
  o.wp = wp; o.col = col; o.nrm = nrm;
  o.pos = G.viewProj * vec4f(wp, 1.0);
  return o;
}

@fragment
fn fs(i: VOut) -> @location(0) vec4f {
  var base = i.col;
  if (i.uv.z > 0.5) {
    // Flor de 5 pétalas desenhada proceduralmente no quadrado; fora do contorno, descarta.
    let r = length(i.uv.xy); let an = atan2(i.uv.y, i.uv.x);
    let petal = 0.55 + 0.4 * cos(5.0 * an);
    if (r > petal) { discard; }
    if (r < 0.22) { base = vec3f(0.95, 0.72, 0.08); }
  }
  let wp = i.wp;
  let a = auxFull(wp.xz);
  let n = normalize(mix(terrainNormal(a), i.nrm, 0.55));
  let V = normalize(G.cam.xyz - wp);
  let sunD = G.sun.xyz;
  let ndl = max(dot(n, sunD), 0.0) * 0.8 + 0.2 * max(dot(-n, sunD), 0.0);
  let sh = sunShadow(wp, n);
  let direct = G.sunCol.rgb * ndl * a.z * sh;
  // Translucência: o sol atravessa a folha quando estamos contra a luz.
  let back = pow(max(dot(-V, sunD), 0.0), 3.0) * a.z * sh;
  let trans = G.sunCol.rgb * base * back * 0.9;
  let sky = mix(G.ground.rgb, G.ambient.rgb, 0.65) * (0.35 + 0.65 * a.w) * vec3f(1.08, 1.06, 0.78);
  var col = base * (direct + sky * 2.5) + trans;
  col = applyFogV(col, wp);
  return vec4f(col, 1.0);
}
