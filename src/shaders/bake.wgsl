// Pré-cálculos sobre o mapa de altura (compute):
//  bakeStatic: gradiente + visibilidade do céu (oclusão ambiente do relevo) — uma vez.
//  bakeShadow: sombra projetada pelo relevo na direção do sol (macia) — refeita quando o sol anda,
//              em faixas de linhas por quadro para não causar travadas.
@group(1) @binding(0) var<uniform> job: vec4u;   // x = linha inicial, y = nº de linhas

@compute @workgroup_size(8, 8)
fn bakeStatic(@builtin(global_invocation_id) id: vec3u) {
  let n = u32(G.world.y);
  if (id.x >= n || id.y >= n) { return; }
  let i = i32(id.x); let j = i32(id.y);
  let cell = G.world.z;
  let h0 = terr[tIdx(i, j)].x;
  let gx = (terr[tIdx(i + 1, j)].x - terr[tIdx(i - 1, j)].x) / (2.0 * cell);
  let gz = (terr[tIdx(i, j + 1)].x - terr[tIdx(i, j - 1)].x) / (2.0 * cell);
  let p = (vec2f(f32(i), f32(j)) / (G.world.y - 1.0) - 0.5) * G.world.x;
  var occ = 0.0;
  for (var d = 0; d < 8; d++) {
    let a = f32(d) * 0.785398 + 0.2;
    let dir = vec2f(cos(a), sin(a));
    var mt = 0.0;
    var dist = 9.0;
    for (var s = 0; s < 6; s++) {
      let t = (terrainH(p + dir * dist) - h0) / dist;
      mt = max(mt, t);
      dist *= 2.4;
    }
    occ += mt / sqrt(1.0 + mt * mt);
  }
  aux[id.y * n + id.x] = vec4f(gx, gz, aux[id.y * n + id.x].z, clamp(1.0 - occ / 8.0, 0.0, 1.0));
}

@compute @workgroup_size(8, 8)
fn bakeShadow(@builtin(global_invocation_id) id: vec3u) {
  let n = u32(G.world.y);
  let row = job.x + id.y;
  if (id.x >= n || id.y >= job.y || row >= n) { return; }
  let p = (vec2f(f32(id.x), f32(row)) / (G.world.y - 1.0) - 0.5) * G.world.x;
  let h0 = terr[row * n + id.x].x;
  let sunD = G.sun.xyz;
  var res = 1.0;
  if (sunD.y < 0.0) {
    res = 0.0;
  } else {
    var t = 5.0;
    let o = vec3f(p.x, h0 + 1.5, p.y);
    for (var s = 0; s < 120; s++) {
      let q = o + sunD * t;
      if (q.y > 4900.0 || abs(q.x) > G.world.x * 0.5 || abs(q.z) > G.world.x * 0.5) { break; }
      let d = q.y - terrainH(q.xz);
      res = min(res, clamp(d / (t * 0.05 + 2.0), 0.0, 1.0));
      if (res < 0.002) { break; }
      t += max(4.0, t * 0.065);
    }
    res = res * res * (3.0 - 2.0 * res);
  }
  aux[row * n + id.x].z = res;
}
