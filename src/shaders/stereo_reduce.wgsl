// Modo 3D: profundidade do ponto mais perto e do mais longe em TODOS os pixels (e amostras do MSAA) de cada olho, para o
// ajuste do par (src/stereo.js). Z reverso: d = near/z; d = 0 é o céu (infinito). O lago não escreve profundidade: onde o
// plano da água está à frente do que foi desenhado (a mesma regra de visibilidade de water.wgsl), o mais perto é a água e
// o mais longe é o infinito: o reflexo mostra a imagem virtual do que reflete, atrás da superfície, até o céu.
@group(0) @binding(0) var<uniform> G: Globals;
@group(0) @binding(1) var dep: DEPTH_TYPE;
@group(0) @binding(2) var<storage, read_write> R: array<atomic<u32>, 2>;   // [0] = máx(bits de d), [1] = máx(0x7F800000 − bits de d)
@group(0) @binding(3) var<storage, read_write> D: array<f32>;             // só na captura dos testes: d de cada pixel (−d na água)

var<workgroup> wn: atomic<u32>;
var<workgroup> wf: atomic<u32>;

// d do plano da água neste pixel (0 se o raio não o cruza dentro do lago).
fn waterD(px: vec2u, sz: vec2u) -> f32 {
  let ndc = vec2f((f32(px.x) + 0.5) / f32(sz.x) * 2.0 - 1.0, 1.0 - (f32(px.y) + 0.5) / f32(sz.y) * 2.0);
  let w = G.invViewProj * vec4f(ndc, 0.0001, 1.0);
  let dir = normalize(w.xyz / w.w - G.cam.xyz);
  if (dir.y >= 0.0 || G.cam.y <= G.world.w) { return 0.0; }
  let hp = G.cam.xyz + dir * ((G.world.w - G.cam.y) / dir.y);
  if (distance(hp.xz, G.lake.xy) > G.lake.z) { return 0.0; }
  let c = G.viewProj * vec4f(hp, 1.0);
  return c.z / c.w;
}

@compute @workgroup_size(8, 8)
fn reduce(@builtin(global_invocation_id) gid: vec3u, @builtin(local_invocation_index) li: u32) {
  if (li == 0u) { atomicStore(&wn, 0u); atomicStore(&wf, 0u); }
  workgroupBarrier();
  let sz = textureDimensions(dep);
  if (gid.x < sz.x && gid.y < sz.y) {
    let dw = waterD(gid.xy, sz);
    var dmax = 0.0;
    var dmin = 1.0;
    for (var s = 0; s < SAMPLES; s++) {
      let d = textureLoad(dep, vec2i(gid.xy), s);
      dmax = max(dmax, max(d, dw)); dmin = min(dmin, select(d, 0.0, dw > d));
    }
    // Para d ≥ 0 a ordem dos bits é a ordem dos valores: máximo e mínimo com atomicMax.
    atomicMax(&wn, bitcast<u32>(dmax));
    atomicMax(&wf, 0x7F800000u - bitcast<u32>(dmin));
  }
  workgroupBarrier();
  if (li == 0u) { atomicMax(&R[0], atomicLoad(&wn)); atomicMax(&R[1], atomicLoad(&wf)); }
}

@compute @workgroup_size(8, 8)
fn copyDepth(@builtin(global_invocation_id) gid: vec3u) {
  let sz = textureDimensions(dep);
  if (gid.x >= sz.x || gid.y >= sz.y) { return; }
  // A amostra mais perto do pixel, como a redução conta (geometria que cobre só parte do pixel entra no ajuste).
  var d = 0.0;
  for (var s = 0; s < SAMPLES; s++) { d = max(d, textureLoad(dep, vec2i(gid.xy), s)); }
  let dw = waterD(gid.xy, sz);
  D[gid.y * sz.x + gid.x] = select(d, -dw, dw > d);
}
