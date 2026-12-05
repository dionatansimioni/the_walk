// Objetos instanciados (árvores, rochas, chalés...). Um compute faz o culling (frustum + distância)
// e separa as instâncias por nível de detalhe; o desenho é indireto, sem round-trip à CPU.
struct SetU { n: u32, d0: f32, d1: f32, dmax: f32, radius: f32, pad0: f32, pad1: f32, pad2: f32 }

@group(1) @binding(0) var<uniform> U: SetU;
@group(1) @binding(1) var<storage, read> inst: array<vec4f>;           // 2 vec4 por instância
@group(1) @binding(2) var<storage, read_write> vis0: array<u32>;
@group(1) @binding(3) var<storage, read_write> vis1: array<u32>;
@group(1) @binding(4) var<storage, read_write> vis2: array<u32>;
@group(1) @binding(5) var<storage, read_write> cargs: array<atomic<u32>>;  // 3 LODs × [verts, instâncias, 0, 0]

@compute @workgroup_size(64)
fn cull(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= U.n) { return; }
  let a = inst[i * 2u];
  let r = U.radius * a.w;
  let c = vec3f(a.x, a.y + r * 0.5, a.z);
  let d = distance(G.cam.xyz, c);
  if (d - r > U.dmax) { return; }
  for (var k = 0; k < 5; k++) {
    if (dot(G.planes[k].xyz, c) + G.planes[k].w < -r) { return; }
  }
  var lod = 0u;
  if (d > U.d1) { lod = 2u; } else if (d > U.d0) { lod = 1u; }
  let slot = atomicAdd(&cargs[lod * 4u + 1u], 1u);
  if (lod == 0u) { vis0[slot] = i; } else if (lod == 1u) { vis1[slot] = i; } else { vis2[slot] = i; }
}

// ---------------- Render ----------------
@group(1) @binding(0) var<storage, read> rinst: array<vec4f>;
@group(1) @binding(1) var<storage, read> rvis: array<u32>;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) col: vec3f,
  @location(1) wp: vec3f,
  @location(2) nrm: vec3f,
  @location(3) tint: f32,
  @location(4) cls: f32,
  @location(5) uv: vec2f,
}

@vertex
fn vs(@location(0) lp: vec3f, @location(1) ln: vec3f, @location(2) lc: vec3f, @location(3) sway: f32, @location(4) luv: vec2f,
      @builtin(instance_index) ii: u32) -> VOut {
  let id = rvis[ii];
  // Classe do material codificada em sway: 10 = madeira, 20 = pedra, 30 = casca (o resto, 0..1, é o balanço).
  let cls = floor(sway / 10.0 + 0.05);
  let sw = sway - 10.0 * cls;
  let A = rinst[id * 2u]; let B = rinst[id * 2u + 1u];
  let s = A.w;
  let yaw = B.x; let c = cos(yaw); let sn = sin(yaw);
  var p = lp * s;
  if (B.w > 0.01) { p.y *= B.w; }
  var swayAmt = B.z;
  if (B.z < 0.0) {
    // Modo "bater asas" (aves/borboletas): B.z = -intensidade; as pontas (sway→1) sobem e descem.
    let fl = -B.z;
    p.y += sin(G.cam.w * (3.0 + 22.0 * fl) + B.y * 6.28) * sw * abs(lp.x) * s * fl * 1.5;
    swayAmt = 0.0;
  }
  // Balanço ao vento: cresce com o quadrado da altura relativa (topo balança mais, base fica firme).
  let wnd = G.ground.w;
  let ph = A.x * 0.071 + A.z * 0.053 + B.y * 6.28;
  let w2 = sw * sw * swayAmt;
  let amp = (0.35 + 1.9 * wnd) * s;
  let gust = sin(G.cam.w * 0.8 + A.x * 0.01 + A.z * 0.008) * 0.5 + 0.5;
  p.x += (sin(G.cam.w * 1.3 + ph) * 0.6 + gust * 0.9 * wnd + sin(G.cam.w * 3.1 + ph * 2.0) * 0.12) * w2 * amp * 0.12;
  p.z += sin(G.cam.w * 1.1 + ph + 1.7) * w2 * amp * 0.07;
  var wpos = vec3f(p.x * c + p.z * sn, p.y, -p.x * sn + p.z * c) + A.xyz;
  // Rajadas: as copas se inclinam na direção do vento (metros no topo) e a folhagem vibra.
  let gv = gustAt(A.xz);
  let lean = gv * w2 * s * 0.6 * (0.85 + 0.15 * sin(G.cam.w * 2.1 + ph));
  wpos += vec3f(0.8 * lean, 0.0, 0.6 * lean);
  if (cls > 3.5) { wpos += vec3f(sin(G.cam.w * 6.0 + ph * 3.0), sin(G.cam.w * 7.3 + ph), cos(G.cam.w * 5.1 + ph * 2.0)) * gv * 0.035 * sw * s; }
  var o: VOut;
  o.wp = wpos;
  var nrm = vec3f(ln.x * c + ln.z * sn, ln.y, -ln.x * sn + ln.z * c);
  if (cls > 3.5) {   // copas e touceiras: normais suavizadas rumo à direção radial (o conjunto de cartões lê como volume, não como placas)
    let rad = normalize(vec3f(p.x * c + p.z * sn, 0.25 + 0.0 * p.y, -p.x * sn + p.z * c) + vec3f(1e-4, 0.0, 1e-4));
    nrm = normalize(mix(nrm, rad, 0.55));
  }
  o.nrm = nrm;
  o.col = lc; o.tint = B.y; o.cls = cls; o.uv = luv;
  o.pos = G.viewProj * vec4f(wpos, 1.0);
  return o;
}

@fragment
fn fs(i: VOut) -> @location(0) vec4f {
  var n = normalize(i.nrm);
  let V = normalize(G.cam.xyz - i.wp);
  if (dot(n, V) < 0.0) { n = -n; }                    // dupla face
  let a = auxFull(i.wp.xz);
  let nz = vnoise(i.wp.xz * 1.9 + i.wp.y * 1.3);
  let nz2 = vnoise(i.wp.xz * 7.3 + i.wp.y * 5.1);
  // Folhagem (classe 4): cartão com alfa; a cor da textura é pintada, o vértice só a tinge.
  let fl = floor(i.uv.x * 0.5);
  let ft = textureSample(folTex, folSamp, vec2f(i.uv.x - 2.0 * fl, i.uv.y), i32(fl));
  let isFol = i.cls > 3.5;
  let alpha = select(1.0, clamp(ft.a * 2.2, 0.0, 1.0), isFol);
  let tint3 = mix(vec3f(0.80, 0.92, 0.78), vec3f(1.25, 1.1, 0.8), i.tint);
  let shade = 0.55 + 0.9 * nz * nz2 + 0.2 * nz;
  var base = select(i.col * tint3 * shade, pow(ft.rgb, vec3f(2.2)) * i.col * tint3 * (0.75 + 0.5 * nz), isFol);
  if (isFol && fl > 2.5) { base += vec3f(0.030, 0.042, 0.012); }
  // Profundidade: copas mais escuras e frias perto do chão e do tronco; base do tronco com oclusão e musgo.
  let hg = i.wp.y - terrainFull(i.wp.xz).x;
  if (isFol && fl < 2.5) { base *= mix(0.55, 1.0, smoothstep(0.5, 9.0, hg)) * mix(vec3f(0.92, 1.0, 0.95), vec3f(1.0), smoothstep(0.5, 9.0, hg)); }
  if (i.cls > 2.5 && i.cls < 3.5) {
    base *= mix(0.45, 1.0, smoothstep(0.0, 1.4, hg));
    base = mix(base, base * vec3f(0.7, 1.25, 0.6) + vec3f(0.006, 0.012, 0.004), (1.0 - smoothstep(0.0, 0.7, hg)) * smoothstep(0.35, 0.7, nz2) * 0.6);   // musgo na base
  }     // folhagem baixa (samambaias/touceiras): piso de cor oliva, não preto
  if (i.cls > 0.5 && i.cls < 3.5) {                                    // textura fotográfica em espaço do mundo (triplanar)
    let dd = distance(G.cam.xyz, i.wp);
    var dl = 5; var tl = 1.1;
    if (i.cls < 1.5) { dl = 4; tl = 1.3; } else if (i.cls < 2.5) { dl = 2; tl = 1.6; }
    base *= detailTri(dl, i.wp, n, tl, dd);
    n = normalize(n + detailNTri(dl, i.wp, n, tl, dd) * 0.9);
  }
  let sunD = G.sun.xyz;
  let ndl = max(dot(n, sunD), 0.0);
  let wrap = max(dot(n, sunD) * 0.5 + 0.5, 0.0);
  let sh = sunShadow(i.wp, n);
  let direct = G.sunCol.rgb * mix(ndl, wrap * wrap, 0.35) * a.z * sh;
  let sky = mix(G.ground.rgb, G.ambient.rgb, clamp(n.y * 0.5 + 0.5, 0.0, 1.0)) * (0.30 + 0.70 * a.w);
  let back = pow(max(dot(-V, sunD), 0.0), 4.0) * a.z * sh;
  var col = base * (direct + sky * 2.5) + base * G.sunCol.rgb * back * 0.35;
  // Translucência da folhagem: a luz atravessa a folha e ela brilha em verde-dourado contra o sol (contraluz).
  let tr = select(0.0, 1.0, isFol) * pow(max(dot(-V, sunD), 0.0), 2.0) * a.z * sh;
  col += base * vec3f(1.1, 1.4, 0.4) * G.sunCol.rgb * tr * 1.3;
  col = applyFogV(col, i.wp);
  return vec4f(col, alpha);
}

// Sombra de folhagem recortada: descarta onde o cartão é transparente.
@fragment
fn fs_shadow(i: VOut) {
  let fl = floor(i.uv.x * 0.5);
  let ft = textureSample(folTex, folSamp, vec2f(i.uv.x - 2.0 * fl, i.uv.y), i32(fl));
  if (i.cls > 3.5 && ft.a * 2.2 < 0.5) { discard; }
}
