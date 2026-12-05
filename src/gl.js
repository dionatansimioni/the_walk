// Renderizador de compatibilidade (WebGL2): mesma interface do Renderer WebGPU (src/gpu.js).
// Diferenças: sem compute — culling, grama e sombras do relevo são feitos na CPU (cpubake/grassgen);
// material do terreno simplificado; reflexo da água com menos passos.
import * as S from './glsl.js';
import { VERT_FLOATS } from './mesh.js';
import { WORLD, N, CELL, WATER_LEVEL, LAKE } from './terrain.js';
import { ChunkSet, makeChunkMesh, LOD_CELLS } from './chunks.js';
import { perspectiveRevInf, viewFromEuler, mul, invert, frustumPlanes, sphereVisible } from './mat4.js';
import { bakeGradients, LowBake, LOW } from './cpubake.js';
import { GrassGen, TUFT_FLOATS } from './grassgen.js';
import { cascade, CASCADES } from './shadow.js';

// O modo de compatibilidade usa mapas de sombra menores (memória e preenchimento).
const GL_SHADOW_SIZE = [2048, 2048];

const GLOBALS_FLOATS = 148;
const NEAR = 0.15;
const SHADOW_ROWS_PER_FRAME = 2;

function compile(gl, type, src, label) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src); gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || '';
    const lines = src.split('\n');
    const m = /ERROR: \d+:(\d+)/.exec(log);
    const ctx = m ? `\n   > ${(lines[+m[1] - 1] || '').trim()}` : '';
    throw new Error(`Erro de shader GLSL (${label})\n${log.trim()}${ctx}`);
  }
  return sh;
}
function program(gl, label, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs, label + '.vs'));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs, label + '.fs'));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Falha ao ligar o programa ${label}: ${gl.getProgramInfoLog(p)}`);
  const bi = gl.getUniformBlockIndex(p, 'Globals');
  if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, 0);
  gl.useProgram(p);
  for (const [n, u] of [['uTerr', 0], ['uAux', 1], ['uLow', 2], ['uHdr', 3], ['uAlb', 4], ['uDet', 5], ['uSh0', 6], ['uSh1', 7], ['uFol', 8], ['uDetN', 9], ['uDepth', 10]]) { const loc = gl.getUniformLocation(p, n); if (loc) gl.uniform1i(loc, u); }
  return p;
}

/** Conjunto de instâncias de um modelo (até 3 LODs). Estático: culling na CPU; dinâmico: tudo, sem culling. */
class GLModelSet {
  constructor(gl, { name, lods, instances, dist = [1e9, 1e9, 1e9], radius = 5, dynamic = false }) {
    this.gl = gl; this.name = name; this.n = instances.length / 8; this.lods = lods.length;
    this.dist = dist; this.radius = radius; this.dynamic = dynamic; this.src = instances;
    this.vcount = lods.map((m) => m.length / VERT_FLOATS);
    this.counts = new Int32Array(3);
    this.vao = []; this.ibo = []; this.buf = [];
    for (let l = 0; l < this.lods; l++) {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, lods[l], gl.STATIC_DRAW);
      const st = VERT_FLOATS * 4;
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, st, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, st, 24);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, st, 36);
      gl.enableVertexAttribArray(6); gl.vertexAttribPointer(6, 2, gl.FLOAT, false, st, 40);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib);
      gl.bufferData(gl.ARRAY_BUFFER, Math.max(32, this.n * 32), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(4, 1);
      gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(5, 1);
      this.vao.push(vao); this.ibo.push(ib);
      this.buf.push(dynamic ? null : new Float32Array(Math.max(8, this.n * 8)));
    }
    gl.bindVertexArray(null);
    if (dynamic) this.counts[0] = this.n;
    this.cast = !!this.n && !/^(birds|butterflies|ferns|shrubs|flowers|moss|tufts)/.test(name);
  }
  update(arr) {
    if (!this.n) return;
    const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.ibo[0]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr, 0, this.n * 8);
  }
  cull(cx, cy, cz, planes) {
    if (this.dynamic || !this.n) return;
    const src = this.src, c = this.counts, d0 = this.dist[0], d1 = this.dist[1], dmax = this.dist[2], rad0 = this.radius;
    c[0] = c[1] = c[2] = 0;
    for (let i = 0, o = 0; i < this.n; i++, o += 8) {
      const s = src[o + 3], r = rad0 * s, x = src[o], y = src[o + 1] + r * 0.5, z = src[o + 2];
      const dx = x - cx, dy = y - cy, dz = z - cz, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d - r > dmax) continue;
      if (!sphereVisible(planes, x, y, z, r)) continue;
      let lod = d > d1 ? 2 : d > d0 ? 1 : 0;
      if (lod >= this.lods) lod = this.lods - 1;
      const b = this.buf[lod], k = c[lod]++ * 8;
      b[k] = src[o]; b[k + 1] = src[o + 1]; b[k + 2] = src[o + 2]; b[k + 3] = s;
      b[k + 4] = src[o + 4]; b[k + 5] = src[o + 5]; b[k + 6] = src[o + 6]; b[k + 7] = src[o + 7];
    }
    const gl = this.gl;
    for (let l = 0; l < this.lods; l++) if (c[l]) { gl.bindBuffer(gl.ARRAY_BUFFER, this.ibo[l]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.buf[l], 0, c[l] * 8); }
  }
  draw() {
    const gl = this.gl;
    for (let l = 0; l < this.lods; l++) {
      const n = this.counts[l]; if (!n) continue;
      gl.bindVertexArray(this.vao[l]); gl.drawArraysInstanced(gl.TRIANGLES, 0, this.vcount[l], n);
    }
  }
}

export class GLRenderer {
  static async create(canvas, terrainData, opts = {}) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 indisponível neste navegador/dispositivo.');
    const r = new GLRenderer(canvas, gl, terrainData, opts);
    r.init();
    return r;
  }

  constructor(canvas, gl, terrainData, opts) {
    this.backend = 'webgl2';
    this.canvas = canvas; this.gl = gl; this.opts = opts; this.terrainData = terrainData;
    this.off = new Set((opts.off || '').split(',').filter(Boolean));
    this.scale = opts.scale ?? 1; this.errors = [];
    this.globals = new Float32Array(GLOBALS_FLOATS);
    this.view = new Float32Array(16); this.proj = new Float32Array(16); this.projGL = new Float32Array(16);
    this.vp = new Float32Array(16); this.vpGL = new Float32Array(16); this.ivp = new Float32Array(16);
    this.planes = new Float32Array(24); this.basis = new Float32Array(9);
    this.fov = 1.15; this.gpuMs = 0; this.gpuMsAvg = 0; this.gpuSamples = []; this.recording = false;
    this.drawStats = { chunks: 0 };
    this.sunBaked = new Float32Array(3); this.shadowOut = { row: 0, rows: 0 };
    this.frameN = 0;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.errors.push('contexto WebGL perdido'); console.error('Contexto WebGL perdido'); });
  }

  init() {
    const gl = this.gl;
    this.hasFloatRT = !!gl.getExtension('EXT_color_buffer_float');
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.msaa = Math.min(this.opts.msaa ?? 4, gl.getParameter(gl.MAX_SAMPLES), 4);
    this.info = (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })();

    this.pTerrain = program(gl, 'terrain', S.TERRAIN_VS, S.TERRAIN_FS);
    this.pSky = program(gl, 'sky', S.FULLSCREEN_VS('-1.0'), S.SKY_FS);
    this.pWater = program(gl, 'water', S.WATER_VS, S.WATER_FS);
    this.pModel = program(gl, 'model', S.MODEL_VS, S.MODEL_FS);
    this.pShadow = program(gl, 'sombra', S.MODEL_VS, S.SHADOW_FS);
    this.pGrass = program(gl, 'grass', S.GRASS_VS, S.GRASS_FS);
    this.pPost = program(gl, 'post', S.FULLSCREEN_VS('0.0'), S.POST_FS);

    // Uniformes globais.
    this.ubo = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, GLOBALS_FLOATS * 4, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);

    // Normal maps de detalhe.
    const detN = this.opts.detailN;
    gl.activeTexture(gl.TEXTURE9); this.detNTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.detNTex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, detN[0].length, gl.RGBA8, detN[0][0].width, detN[0][0].height, detN.length);
    detN.forEach((chain, l) => chain.forEach((bm, m) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, m, 0, 0, l, bm.width, bm.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, bm)));
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);

    // Folhagem: cartões com alfa gerados proceduralmente (array de camadas com mips).
    const fol = this.opts.foliage;
    gl.activeTexture(gl.TEXTURE8); this.folTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.folTex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, fol[0].length, gl.RGBA8, fol[0][0].width, fol[0][0].height, fol.length);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    fol.forEach((chain, l) => chain.forEach((bm, m) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, m, 0, 0, l, bm.width, bm.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, bm)));
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // Sombras do sol: depth com comparação por hardware (PCF bilinear) + UBO próprio por cascata.
    this.shTex = []; this.shFbo = []; this.shUbo = []; this.shG = []; this.cas = null;
    CASCADES.forEach((k, i) => {
      const size = GL_SHADOW_SIZE[i];
      gl.activeTexture(gl.TEXTURE6 + i); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, size, size);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
      gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer de sombra incompleto');
      const u = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, u); gl.bufferData(gl.UNIFORM_BUFFER, GLOBALS_FLOATS * 4, gl.DYNAMIC_DRAW);
      this.shTex.push(t); this.shFbo.push(f); this.shUbo.push(u); this.shG.push(new Float32Array(GLOBALS_FLOATS));
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Texturas do relevo.
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const tex = (unit, w, h, ifmt, fmt, type, data, filter) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.terrTex = tex(0, N, N, gl.RGBA32F, gl.RGBA, gl.FLOAT, this.terrainData, gl.NEAREST);
    this.auxTex = tex(1, N, N, gl.RG16F, gl.RG, gl.FLOAT, bakeGradients(this.terrainData), gl.LINEAR);
    this.low = new LowBake(this.terrainData, LOW);
    this.low.bakeVisibility();
    this.lowTex = tex(2, LOW, LOW, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, this.low.rg, gl.LINEAR);

    // Fotografia aérea (cor de base do solo) com mipmaps gerados na CPU.
    const lv = this.opts.albedo;
    gl.activeTexture(gl.TEXTURE4); this.albTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.albTex);
    gl.texStorage2D(gl.TEXTURE_2D, lv.length, gl.RGBA8, lv[0].width, lv[0].height);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    lv.forEach((bm, i) => gl.texSubImage2D(gl.TEXTURE_2D, i, 0, 0, bm.width, bm.height, gl.RGBA, gl.UNSIGNED_BYTE, bm));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // Texturas de detalhe fotográficas (array de camadas, mips gerados na CPU).
    const det = this.opts.detail;
    gl.activeTexture(gl.TEXTURE5); this.detTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.detTex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, det[0].length, gl.RGBA8, det[0][0].width, det[0][0].height, det.length);
    det.forEach((chain, l) => chain.forEach((bm, m) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, m, 0, 0, l, bm.width, bm.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, bm)));
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);

    // Terreno em chunks: um VAO por LOD.
    this.chunks = new ChunkSet(this.terrainData);
    this.lodVao = LOD_CELLS.map((n) => {
      const m = makeChunkMesh(n), vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, m.verts, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
      const inst = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, this.chunks.instances[0].byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(1, 1);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.indices, gl.STATIC_DRAW);
      return { vao, inst, count: m.indices.length };
    });
    gl.bindVertexArray(null);

    // Grama: lista de tufos gerada na CPU.
    this.grass = new GrassGen(this.terrainData, 120000, this.opts.rgb);
    this.grassVao = gl.createVertexArray(); gl.bindVertexArray(this.grassVao);
    this.grassBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.grassBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.grass.max * TUFT_FLOATS * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);

    // Modelos.
    this.sets = []; this.setByName = {};
    for (const def of this.opts.models || []) { const m = new GLModelSet(gl, def); this.sets.push(m); this.setByName[def.name] = m; }

    this.emptyVao = gl.createVertexArray();
    // Timer queries (se o navegador permitir).
    if (this.timer) { this.queries = []; this.qActive = null; }
    this.resize();
  }

  resize(scale = this.scale) {
    const gl = this.gl, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(2, Math.floor(this.canvas.clientWidth * dpr)), ch = Math.max(2, Math.floor(this.canvas.clientHeight * dpr));
    this.canvas.width = cw; this.canvas.height = ch; this.scale = scale;
    const w = Math.max(2, Math.floor(cw * scale)), h = Math.max(2, Math.floor(ch * scale));
    if (w === this.rw && h === this.rh && this.hdrTex) return;
    this.rw = w; this.rh = h;
    for (const o of [this.hdrTex, this.depthTex]) if (o) gl.deleteTexture(o);
    for (const o of [this.msaaRb, this.depthRb]) if (o) gl.deleteRenderbuffer(o);
    for (const o of [this.fboMsaa, this.fboHdr, this.fboDepth]) if (o) gl.deleteFramebuffer(o);
    const fmt = this.hasFloatRT ? gl.RGBA16F : gl.RGBA8;
    gl.activeTexture(gl.TEXTURE3);
    this.hdrTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.hdrTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE10);
    this.depthTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fboDepth = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboDepth);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depthTex, 0);
    gl.activeTexture(gl.TEXTURE3);
    this.depthRb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
    const samples = this.msaa > 1 ? this.msaa : 0;
    if (samples) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT32F, w, h);
    else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, w, h);
    this.fboHdr = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboHdr);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.hdrTex, 0);
    if (samples) {
      this.msaaRb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.msaaRb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt, w, h);
      this.fboMsaa = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboMsaa);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.msaaRb);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);
      this.fboMain = this.fboMsaa;
    } else {
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);
      this.fboMain = this.fboHdr;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboMain);
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer WebGL incompleto (0x' + st.toString(16) + '). Tente ?msaa=1.');
  }

  frame(s) {
    const gl = this.gl, g = this.globals;
    const aspect = this.rw / this.rh;
    perspectiveRevInf(this.proj, this.fov + s.fovKick * 0.05, aspect, NEAR);
    viewFromEuler(this.view, s.ex, s.ey, s.ez, s.yaw, s.pitch + (s.pitchBob || 0), s.roll, this.basis);
    mul(this.vp, this.proj, this.view); invert(this.ivp, this.vp); frustumPlanes(this.planes, this.vp);
    // Clip-space do OpenGL tem z em [-1,1]: z' = 2z - w (mantém o Z reverso, depth 1 perto → 0 longe).
    this.projGL.set(this.proj);
    for (let c = 0; c < 4; c++) this.projGL[c * 4 + 2] = 2 * this.proj[c * 4 + 2] - this.proj[c * 4 + 3];
    mul(this.vpGL, this.projGL, this.view);

    const sky = s.sky, w = s.weather;
    g.set(this.vpGL, 0); g.set(this.ivp, 16);
    g[32] = s.ex; g[33] = s.ey; g[34] = s.ez; g[35] = s.time;
    g[36] = sky.sunDir[0]; g[37] = sky.sunDir[1]; g[38] = sky.sunDir[2]; g[39] = sky.elevation * Math.PI / 180;
    g[40] = sky.sunCol[0]; g[41] = sky.sunCol[1]; g[42] = sky.sunCol[2]; g[43] = w.cloud;
    g[44] = sky.zenith[0]; g[45] = sky.zenith[1]; g[46] = sky.zenith[2]; g[47] = w.fog;
    g[48] = sky.horizon[0]; g[49] = sky.horizon[1]; g[50] = sky.horizon[2]; g[51] = w.snow;
    g[52] = sky.ambient[0]; g[53] = sky.ambient[1]; g[54] = sky.ambient[2]; g[55] = sky.night;
    g[56] = sky.ground[0]; g[57] = sky.ground[1]; g[58] = sky.ground[2]; g[59] = w.wind;
    g[60] = this.rw; g[61] = this.rh; g[62] = 1 / this.rw; g[63] = 1 / this.rh;
    g[64] = WORLD; g[65] = N; g[66] = CELL; g[67] = WATER_LEVEL;
    g[68] = sky.exposure; g[69] = sky.alpenglow; g[70] = LOW; g[71] = 1;
    g.set(this.planes, 72);
    g[96] = LAKE.x; g[97] = LAKE.z; g[98] = LAKE.r; g[99] = this.proj[5] * this.rh * 0.5;
    const sunUp = sky.sunDir[1] > 0.03 && !this.off.has('shadows');
    g[132] = CASCADES[0].half; g[133] = CASCADES[1].half; g[134] = sunUp ? 1 : 0; g[135] = NEAR;
    g[136] = sky.moonDir[0]; g[137] = sky.moonDir[1]; g[138] = sky.moonDir[2]; g[139] = 0;
    g[140] = sky.skyCos; g[141] = sky.skySin; g[142] = sky.sunVis; g[143] = s.breeze || 0;
    g[144] = sky.trueSunDir[0]; g[145] = sky.trueSunDir[1]; g[146] = sky.trueSunDir[2]; g[147] = 0;
    this.cas = null;
    if (sunUp) {
      const fx = this.basis[6], fz = this.basis[8];
      this.cas = CASCADES.map((k, i) => {
        const reach = k.half * 0.55, c = cascade([s.ex + fx * reach, s.ey, s.ez + fz * reach], sky.sunDir, { ...k, size: GL_SHADOW_SIZE[i] });
        g.set(c.m, 100 + 16 * i); return c;
      });
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, g);
    if (this.cas) this.cas.forEach((c, i) => {
      const gc = this.shG[i]; gc.set(g); gc.set(c.m, 0); gc.set(c.planes, 72);
      for (let k = 0; k < 4; k++) gc[k * 4 + 2] = 2 * c.m[k * 4 + 2] - c.m[k * 4 + 3];     // z de [0,1] para o clip do GL [-1,1]
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.shUbo[i]); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, gc);
    });

    // Sombra do relevo (CPU, em faixas): o 1º ciclo é feito inteiro de uma vez.
    const sd = sky.sunDir, sb = this.sunBaked, lb = this.low;
    if (this.frameN === 0) { lb.start(sd[0], sd[1], sd[2]); sb[0] = sd[0]; sb[1] = sd[1]; sb[2] = sd[2]; lb.step(LOW, this.shadowOut); this.uploadLow(); }
    else {
      if (lb.done && (Math.abs(sd[0] - sb[0]) + Math.abs(sd[1] - sb[1]) + Math.abs(sd[2] - sb[2])) > 0.012) { lb.start(sd[0], sd[1], sd[2]); sb[0] = sd[0]; sb[1] = sd[1]; sb[2] = sd[2]; }
      if (!lb.done) { lb.step(SHADOW_ROWS_PER_FRAME, this.shadowOut); this.uploadLow(); }
    }

    // Terreno: seleção de chunks e upload das instâncias.
    const counts = this.chunks.select(s.ex, s.ey, s.ez, this.planes);
    let total = 0;
    for (let l = 0; l < counts.length; l++) {
      total += counts[l];
      if (counts[l]) { gl.bindBuffer(gl.ARRAY_BUFFER, this.lodVao[l].inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.chunks.instances[l], 0, counts[l] * 4); }
    }
    this.drawStats.chunks = total;

    // Passes de sombra (culling na CPU contra a caixa da luz, uma vez por cascata).
    if (this.cas && !this.off.has('trees')) {
      gl.useProgram(this.pShadow); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2.0, 2.0);
      this.cas.forEach((c, i) => {
        gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.shUbo[i]);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFbo[i]); gl.viewport(0, 0, GL_SHADOW_SIZE[i], GL_SHADOW_SIZE[i]);
        gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
        for (const m of this.sets) if (m.cast) { m.cull(s.ex, s.ey, s.ez, c.planes); m.draw(); }
      });
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
    } else if (this.cas) {
      this.cas.forEach((c, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFbo[i]); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); });
    }

    // Modelos (culling na CPU) e grama.
    if (!this.off.has('trees')) for (const m of this.sets) m.cull(s.ex, s.ey, s.ez, this.planes);
    if (!this.off.has('grass') && this.grass.update(s.ex, s.ez)) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.grassBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.grass.front, 0, this.grass.frontCount * TUFT_FLOATS);
    }

    if (this.timer && !this.qActive) { this.qActive = this.getQuery(); gl.beginQuery(this.timer.TIME_ELAPSED_EXT, this.qActive); }

    // Passe principal.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboMain);
    gl.viewport(0, 0, this.rw, this.rh);
    gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1); gl.clearDepth(0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.off.has('terrain')) {
      gl.useProgram(this.pTerrain);
      for (let l = 0; l < counts.length; l++) if (counts[l]) { const m = this.lodVao[l]; gl.bindVertexArray(m.vao); gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0, counts[l]); }
    }
    if (!this.off.has('trees')) { gl.useProgram(this.pModel); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); for (const m of this.sets) m.draw(); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); }
    if (!this.off.has('grass') && this.grass.frontCount) {
      gl.useProgram(this.pGrass); gl.bindVertexArray(this.grassVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 75, this.grass.frontCount);
    }
    gl.bindVertexArray(this.emptyVao);
    if (!this.off.has('water')) {
      gl.useProgram(this.pWater); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disable(gl.BLEND);
    }
    if (!this.off.has('sky')) { gl.useProgram(this.pSky); gl.depthFunc(gl.GEQUAL); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    // Resolve do MSAA e pós-processamento -> tela.
    if (this.fboMsaa) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fboMsaa); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fboHdr);
      gl.blitFramebuffer(0, 0, this.rw, this.rh, 0, 0, this.rw, this.rh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fboDepth);   // profundidade resolvida (amostra 0) para a oclusão ambiente em tela
      gl.blitFramebuffer(0, 0, this.rw, this.rh, 0, 0, this.rw, this.rh, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    } else {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fboHdr); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fboDepth);
      gl.blitFramebuffer(0, 0, this.rw, this.rh, 0, 0, this.rw, this.rh, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(true);
    gl.useProgram(this.pPost); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    if (this.timer) this.pollTimer();
    if (this.frameN < 3) { const e = gl.getError(); if (e) { this.errors.push('GL error 0x' + e.toString(16)); console.error('GL error 0x' + e.toString(16)); } }
    this.frameN++;
  }

  uploadLow() {
    const gl = this.gl, { row, rows } = this.shadowOut;
    if (!rows) return;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.lowTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, LOW, rows, gl.RG, gl.UNSIGNED_BYTE, this.low.rg, row * LOW * 2);
  }

  // Medição de GPU (se EXT_disjoint_timer_query_webgl2 estiver disponível).
  getQuery() { return this.queries.find((q) => !q.busy)?.q ?? this.newQuery(); }
  newQuery() { const q = this.gl.createQuery(); this.queries.push({ q, busy: false }); return q; }
  pollTimer() {
    const gl = this.gl;
    if (this.qActive) {
      gl.endQuery(this.timer.TIME_ELAPSED_EXT);
      this.queries.find((x) => x.q === this.qActive).busy = true; this.qActive = null;
    }
    for (const x of this.queries) {
      if (!x.busy || !gl.getQueryParameter(x.q, gl.QUERY_RESULT_AVAILABLE)) continue;
      x.busy = false;
      if (gl.getParameter(this.timer.GPU_DISJOINT_EXT)) continue;
      const ms = gl.getQueryParameter(x.q, gl.QUERY_RESULT) / 1e6;
      if (ms > 0 && ms < 1000) { this.gpuMs = ms; this.gpuMsAvg += (ms - this.gpuMsAvg) * 0.05; if (this.recording) this.gpuSamples.push(ms); }
    }
  }
}
