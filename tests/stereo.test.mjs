import test from 'node:test';
import assert from 'node:assert/strict';
import { perspectiveRevInf, viewFromEuler, mul, frustumPlanes, sphereVisible } from '../src/mat4.js';
import { limitsPx, pxPerUnit, fitPair, disparityPx, eyeProjView, selectionProj, widenPlanes, StereoFit, duboisPixel, SUNK_PX, POPPED_PX, particleFade, fadeParticles } from '../src/stereo.js';

const M = () => new Float64Array(16);   // em dupla precisão: compara com a forma fechada sem o erro do float32
const W = 1920, H = 1080, NEAR = 0.15, FOV = 1.15;

// Projeta um ponto do mundo por P·V e devolve [x px, y px, profundidade] no canvas W×H.
function project(P, V, p) {
  const vp = mul(M(), P, V), x = p[0], y = p[1], z = p[2];
  const c = [0, 1, 2, 3].map((i) => vp[i] * x + vp[4 + i] * y + vp[8 + i] * z + vp[12 + i]);
  return [(c[0] / c[3] * 0.5 + 0.5) * W, (0.5 - c[1] / c[3] * 0.5) * H, c[2] / c[3]];
}

// Uma câmera qualquer (olhando para baixo e para o lado, com rolagem) e os dois olhos dela.
function rig(e, invC) {
  const basis = new Float32Array(9);
  const P = perspectiveRevInf(M(), FOV, W / H, NEAR), V = viewFromEuler(M(), 10, 1700, -40, 0.6, -0.2, 0.05, basis);
  const PL = M(), VL = M(), PR = M(), VR = M();
  eyeProjView(PL, VL, P, V, e, invC, -1); eyeProjView(PR, VR, P, V, e, invC, +1);
  return { P, V, PL, VL, PR, VR, basis, cam: [10, 1700, -40] };
}
// Ponto a distância z ao longo do eixo da vista, deslocado na tela por (a, b) em unidades de z.
const along = (r, z, a = 0.1, b = -0.05) => [0, 1, 2].map((i) => r.cam[i] + r.basis[6 + i] * z + r.basis[i] * a * z + r.basis[3 + i] * b * z);

test('estéreo: disparidade medida = K·e·(1/C − 1/z) perto, no meio, longe e no infinito', () => {
  const e = 0.065, C = 4, r = rig(e, 1 / C), K = pxPerUnit(W, r.P[0]);
  for (const z of [0.5, 2, C, 30, 900, 1e7]) {
    const p = along(r, z), L = project(r.PL, r.VL, p), R = project(r.PR, r.VR, p);
    const pred = disparityPx(K, e, 1 / C, z >= 1e7 ? Infinity : z);
    assert.ok(Math.abs((R[0] - L[0]) - pred) < (z >= 1e7 ? 0.01 : 1e-3), `z=${z}: ${R[0] - L[0]} vs ${pred}`);
    assert.ok(Math.abs(R[1] - L[1]) < 1e-3, `disparidade vertical em z=${z}: ${R[1] - L[1]}`);
  }
});

test('estéreo: no plano C a disparidade é zero; mais perto é negativa (para fora), mais longe positiva', () => {
  const e = 0.04, C = 7, r = rig(e, 1 / C);
  const d = (z) => { const p = along(r, z, -0.3, 0.2); return project(r.PR, r.VR, p)[0] - project(r.PL, r.VL, p)[0]; };
  assert.ok(Math.abs(d(C)) < 1e-3, `C: ${d(C)}`);
  assert.ok(d(2) < 0 && d(50) > 0, `${d(2)} ${d(50)}`);
});

test('estéreo: Z reverso igual nos dois olhos (near/z) e igual ao do centro', () => {
  const r = rig(0.3, 1 / 5);
  for (const z of [0.2, 3, 400]) {
    const p = along(r, z), c = project(r.P, r.V, p)[2];
    assert.ok(Math.abs(project(r.PL, r.VL, p)[2] - NEAR / z) < 1e-6 && Math.abs(project(r.PR, r.VR, p)[2] - c) < 1e-6);
  }
});

test('estéreo: os olhos ficam a ±e/2 ao longo do eixo "direita" (eixos paralelos, sem convergir)', () => {
  const e = 0.5, r = rig(e, 1 / 9);
  // A origem da vista do olho esquerdo é o ponto do mundo que vai para (0,0,0): câmera − direita·e/2.
  const eyeL = [0, 1, 2].map((i) => r.cam[i] - r.basis[i] * e / 2);
  const v = r.VL, o = [0, 1, 2].map((i) => v[i] * eyeL[0] + v[4 + i] * eyeL[1] + v[8 + i] * eyeL[2] + v[12 + i]);
  assert.ok(Math.hypot(...o) < 1e-3, JSON.stringify(o));
  for (let i = 0; i < 12; i++) assert.equal(r.VL[i], r.VR[i]);   // mesma rotação nos dois olhos
});

test('ajuste: o mais perto em −q e o mais longe em +s, com e sem céu', () => {
  const K = 833, s = 10, q = 4;
  for (const [n, f] of [[1.8, Infinity], [0.6, 40], [250, Infinity], [3, 3.5]]) {
    const fit = fitPair(n, f, K, s, q);
    assert.ok(Math.abs(disparityPx(K, fit.e, fit.invC, n) + q) < 1e-9, `perto ${n},${f}`);
    assert.ok(Math.abs(disparityPx(K, fit.e, fit.invC, f) - s) < 1e-9, `longe ${n},${f}`);
  }
  assert.equal(fitPair(2, 2, K, s, q), null);   // sem profundidade: nada a ajustar
});

test('limites: seguem a tela, não a janela; 10 e 4 px numa tela de 1920', () => {
  assert.deepEqual(limitsPx(1920, 1920, 1920), { s: SUNK_PX, q: POPPED_PX });
  // Janela de 960 px CSS na mesma tela: o orçamento em px do canvas não muda (é a mesma tela).
  assert.deepEqual(limitsPx(1920, 960, 960), { s: 10, q: 4 });
  // Tela 4K com escala 2 (3840 px físicos, 1920 CSS): o canvas tem 2 px por px CSS.
  assert.deepEqual(limitsPx(1920, 3840, 1920), { s: 20, q: 8 });
  // Tela de 1280 px: limites proporcionais à largura da tela.
  const l = limitsPx(1280, 1280, 1280);
  assert.ok(Math.abs(l.s - 10 * 1280 / 1920) < 1e-12 && Math.abs(l.q - 4 * 1280 / 1920) < 1e-12);
});

test('estável: cai na hora, sobe devagar, nunca passa dos limites e não pulsa com o pé da imagem oscilando', () => {
  const K = 833, s = 10, q = 4, dt = 1 / 60, st = new StereoFit();
  let worstNear = 0, worstFar = 0, steps = [];
  let prev = null;
  for (let i = 0; i < 1200; i++) {
    // Caminhando na grama: o ponto mais perto oscila entre 1,9 e 2,3 m quadro a quadro; o céu sempre visível.
    const n = 1.9 + 0.4 * ((i * 7919) % 13) / 12;
    st.update(n, Infinity, K, s, q, dt);
    worstNear = Math.min(worstNear, disparityPx(K, st.e, st.invC, n) + q);
    worstFar = Math.max(worstFar, disparityPx(K, st.e, st.invC, Infinity) - s);
    if (prev !== null && i > 600) steps.push(Math.abs(st.e - prev) / prev);
    prev = st.e;
  }
  assert.ok(worstNear > -1e-9 && worstFar < 1e-9, `${worstNear} ${worstFar}`);
  assert.ok(Math.max(...steps) < 1e-4, `variação máxima por quadro ${Math.max(...steps)}`);
  // Um tronco entra a 0,5 m: cai no mesmo quadro.
  st.update(0.5, Infinity, K, s, q, dt);
  assert.ok(disparityPx(K, st.e, st.invC, 0.5) >= -q - 1e-9);
  const low = st.e;
  // Saiu: fica baixa enquanto o tronco está na janela (RISE_S) e depois sobe com a constante de tempo (63 % em RISE_S).
  for (let i = 0; i < 55; i++) st.update(2, Infinity, K, s, q, dt);
  assert.equal(st.e, low);
  for (let i = 0; i < 65; i++) st.update(2, Infinity, K, s, q, dt);
  const target = fitPair(2, Infinity, K, s, q).e;
  assert.ok(st.e > low && st.e < target && Math.abs((st.e - low) / (target - low) - (1 - Math.exp(-1))) < 0.06, `${st.e} ${low} ${target}`);
});

test('estável: a subida segue o tempo, não o número de medidas (uma medida a cada quadro ou a cada 10)', () => {
  const K = 833, s = 10, q = 4, dt = 1 / 60, target = fitPair(2, Infinity, K, s, q).e;
  const run = (every) => {
    const st = new StereoFit();
    st.update(0.5, Infinity, K, s, q, dt);                       // um tronco perto: a separação cai
    for (let i = 1; i <= 150; i++) st.update(i % every === 0 ? 2 : null, Infinity, K, s, q, dt);   // 2,5 s depois que saiu
    return st.e;
  };
  const e1 = run(1), e10 = run(10), low = fitPair(0.5, Infinity, K, s, q).e;
  // 1 s preso no mínimo da janela, depois 1,5 s de subida: 1 − e^(−1,5) ≈ 78 % do caminho, nos dois ritmos de medida.
  for (const e of [e1, e10]) assert.ok(Math.abs((e - low) / (target - low) - (1 - Math.exp(-1.5))) < 0.05, `${e} ${low} ${target}`);
  assert.ok(Math.abs(e10 - e1) / e1 < 0.03, `a cada quadro ${e1}, a cada 10 ${e10}`);
});

test('estável: sem céu (só floresta), o plano da tela anda dentro do intervalo permitido', () => {
  const K = 833, s = 10, q = 4, st = new StereoFit();
  for (let i = 0; i < 600; i++) {
    const n = 1 + (i % 50) / 25, f = 30 + 20 * Math.sin(i / 17);
    st.update(n, f, K, s, q, 1 / 60);
    assert.ok(disparityPx(K, st.e, st.invC, n) >= -q - 1e-9 && disparityPx(K, st.e, st.invC, f) <= s + 1e-9, `quadro ${i}`);
  }
});

test('seleção: o frustum alargado do centro contém os dois frustums dos olhos', () => {
  const e = 0.9, C = 12, r = rig(e, 1 / C);
  const vpS = mul(M(), selectionProj(M(), r.P, e, 1 / C), r.V), pS = widenPlanes(frustumPlanes(new Float32Array(24), vpS), e);
  const pL = frustumPlanes(new Float32Array(24), mul(M(), r.PL, r.VL)), pR = frustumPlanes(new Float32Array(24), mul(M(), r.PR, r.VR));
  let seen = 0;
  for (let i = 0; i < 20000; i++) {
    const z = 0.15 + Math.pow((i * 0.618034) % 1, 3) * 5000, a = ((i * 0.7548776) % 1 - 0.5) * 2, b = ((i * 0.5698403) % 1 - 0.5) * 1.3;
    const p = along(r, z, a, b);
    if (sphereVisible(pL, ...p, 0) || sphereVisible(pR, ...p, 0)) { seen++; assert.ok(sphereVisible(pS, ...p, 1e-4 * z), `ponto ${i} fora da seleção`); }
  }
  assert.ok(seen > 5000, `pontos testados ${seen}`);
});

test('anáglifo: Dubois em luz linear (branco, preto, só olho esquerdo vermelho)', () => {
  assert.deepEqual(duboisPixel([0, 0, 0], [0, 0, 0]), [0, 0, 0]);
  const w = duboisPixel([1, 1, 1], [1, 1, 1]);
  assert.ok(w[0] > 0.95 && w[1] > 0.95 && w[2] > 0.95, JSON.stringify(w));
  const red = duboisPixel([1, 0, 0], [0, 0, 0]);
  assert.ok(red[0] > 0.6 && red[1] === 0 && red[2] === 0, JSON.stringify(red));
});

// Partículas (poeira) em 3D: instâncias de 8 floats (x, y, z, tamanho, ...) a uma distância z ao longo do eixo da vista.
function specks(r, zs, size) {
  const a = new Float32Array(zs.length * 8);
  zs.forEach((z, i) => { const p = along(r, z, ((i * 0.618) % 1 - 0.5) * 0.6, ((i * 0.754) % 1 - 0.5) * 0.4); a.set([p[0], p[1], p[2], size, i * 0.3, 0.2, 0, 0], i * 8); });
  return a;
}

test('partículas: nenhuma desenhada à frente do perto do ajuste; tamanho inteiro atrás do plano da tela; encolhe sem saltos', () => {
  const r = rig(0, 0), n = 1.4, size = 0.016, fade = particleFade(n, Infinity);
  const zs = Array.from({ length: 4000 }, (_, i) => 0.2 + i * 0.001);             // de 0,2 m a 4,2 m, a cada milímetro
  const src = specks(r, zs, size), out = new Float32Array(src.length);
  const k = fadeParticles(out, src, zs.length, r.V, fade);
  assert.ok(k > 0);
  let prev = null, maxStep = 0;
  zs.forEach((_, i) => {
    // a distância das coordenadas guardadas (float32, perto de y = 1700 m), como a função a calcula
    const o = i * 8, z = -(r.V[2] * src[o] + r.V[6] * src[o + 1] + r.V[10] * src[o + 2] + r.V[14]), s = out[o + 3];
    for (const j of [0, 1, 2, 4, 5, 6, 7]) assert.equal(out[i * 8 + j], src[i * 8 + j]);   // só o tamanho muda
    if (s > 0) assert.ok(z - s >= n, `desenhada à frente de n: z ${z}, tamanho ${s}`);
    if (z - size <= n) assert.equal(s, 0, `z ${z}`);
    if (z - size >= fade.full + 1e-4) assert.equal(s, src[i * 8 + 3], `z ${z}`);
    if (prev !== null) { assert.ok(s >= prev - 1e-7, 'cresce com a distância'); maxStep = Math.max(maxStep, s - prev); }
    prev = s;
  });
  assert.ok(maxStep < size * 0.02, `passo máximo ${maxStep} m a cada mm`);   // suave: sem saltos ao andar 1 mm
});

test('partículas: a transição é o lado "para fora" inteiro: começa no plano da tela do par assentado e acaba no limite', () => {
  for (const [n, f] of [[1.4, Infinity], [0.6, 80], [117, Infinity], [2.5, 9]]) {
    const W2 = 1920, P0 = 1.6, K = pxPerUnit(W2, P0), lim = limitsPx(1920, W2, W2), fit = fitPair(n, f, K, lim.s, lim.q), fade = particleFade(n, f);
    assert.ok(fade.full > n);
    assert.ok(Math.abs(disparityPx(K, fit.e, fit.invC, n) + lim.q) < 1e-9, 'no perto: o limite para fora');
    assert.ok(Math.abs(disparityPx(K, fit.e, fit.invC, fade.full)) < 1e-9, `n ${n}, f ${f}: no plano da tela`);
    assert.ok(Math.abs(1 / fade.full - fit.invC) < 1e-12, 'full = C do par assentado');
  }
  assert.equal(particleFade(NaN, Infinity), null);                                 // antes da primeira medida
});

test('partículas: sem medida (par plano) nada muda; uma partícula inteira atrás do plano dos olhos fica como está', () => {
  const r = rig(0, 0), src = specks(r, [0.5, 3, -0.5, -0.01], 0.016), out = new Float32Array(src.length);
  assert.equal(fadeParticles(out, src, 4, r.V, null), 0);
  assert.deepEqual(Array.from(out), Array.from(src));
  fadeParticles(out, src, 4, r.V, particleFade(1.4, Infinity));
  assert.equal(out[3], 0); assert.equal(out[11], src[11]); assert.equal(out[19], src[19]);
  assert.equal(out[27], 0);                                                       // cruza o plano dos olhos: parte dela está na frente
});
