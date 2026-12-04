// Renderizador WebGPU: dispositivo, buffers, pipelines e o quadro completo.
// Regras: nenhum objeto novo por quadro além do que a API exige (view do swapchain, encoder).
import STRUCTS from './shaders/structs.wgsl';
import BIND_RENDER from './shaders/bind_render.wgsl';
import BIND_BAKE from './shaders/bind_bake.wgsl';
import FUNCS from './shaders/funcs.wgsl';
import MATERIAL from './shaders/material.wgsl';
import TERRAIN from './shaders/terrain.wgsl';
import SKY from './shaders/sky.wgsl';
import POST from './shaders/post.wgsl';
import BAKE from './shaders/bake.wgsl';
import { WORLD, N, CELL, WATER_LEVEL } from './terrain.js';
import { ChunkSet, makeChunkMesh, LOD_CELLS, CHUNKS } from './chunks.js';
import { perspectiveRevInf, viewFromEuler, mul, invert, frustumPlanes } from './mat4.js';

export const GLOBALS_FLOATS = 96;
const COLOR_FMT = 'rgba16float';
const DEPTH_FMT = 'depth32float';
const NEAR = 0.15;
const SHADOW_ROWS_PER_FRAME = 128;

const RENDER_PRELUDE = STRUCTS + BIND_RENDER + FUNCS;
const BAKE_PRELUDE = STRUCTS + BIND_BAKE + FUNCS;

export class Renderer {
  /** Cria e inicializa. Lança Error com mensagem legível se WebGPU/shaders falharem. */
  static async create(canvas, terrainData, opts = {}) {
    if (!navigator.gpu) throw new Error('WebGPU indisponível neste navegador.');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('Nenhum adaptador WebGPU encontrado (placa de vídeo/driver).');
    const features = [];
    if (adapter.features.has('timestamp-query')) features.push('timestamp-query');
    const device = await adapter.requestDevice({
      requiredFeatures: features,
      requiredLimits: {
        maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 1 << 28),
        maxBufferSize: Math.min(adapter.limits.maxBufferSize, 1 << 28),
      },
    });
    const r = new Renderer(canvas, device, adapter, terrainData, opts);
    await r.init();
    return r;
  }

  constructor(canvas, device, adapter, terrainData, opts) {
    this.canvas = canvas; this.device = device; this.adapter = adapter;
    this.terrainData = terrainData;
    this.msaa = opts.msaa ?? 4;
    this.scale = opts.scale ?? 1;
    this.errors = [];
    this.globals = new Float32Array(GLOBALS_FLOATS);
    this.view = new Float32Array(16); this.proj = new Float32Array(16);
    this.vp = new Float32Array(16); this.ivp = new Float32Array(16);
    this.planes = new Float32Array(24); this.basis = new Float32Array(9);
    this.fov = 1.15;                     // vertical, rad
    this.timeS = 0;
    this.sunBaked = new Float32Array(3); this.shadowRow = N; // N = ciclo concluído
    this.gpuMs = 0; this.gpuMsAvg = 0; this.gpuSamples = [];
    this.drawStats = { chunks: 0 };
    device.addEventListener('uncapturederror', (e) => { this.errors.push(e.error.message); console.error('WebGPU:', e.error.message); });
    device.lost.then((i) => { this.errors.push('device lost: ' + i.message); console.error('Dispositivo perdido:', i.message); });
  }

  async module(label, code) {
    const m = this.device.createShaderModule({ label, code });
    const info = await m.getCompilationInfo();
    const errs = info.messages.filter((x) => x.type === 'error');
    if (errs.length) {
      const lines = code.split('\n');
      const txt = errs.map((e) => `${label}:${e.lineNum}:${e.linePos} ${e.message}\n   > ${(lines[e.lineNum - 1] || '').trim()}`).join('\n');
      throw new Error('Erro de shader WGSL\n' + txt);
    }
    return m;
  }

  async init() {
    const d = this.device;
    this.context = this.canvas.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device: d, format: this.format, alphaMode: 'opaque' });

    // ---- Buffers globais ----
    const U = GPUBufferUsage, S = U.STORAGE;
    this.globalsBuf = d.createBuffer({ label: 'globals', size: GLOBALS_FLOATS * 4, usage: U.UNIFORM | U.COPY_DST });
    this.jobBuf = d.createBuffer({ label: 'job', size: 16, usage: U.UNIFORM | U.COPY_DST });
    this.terrBuf = d.createBuffer({ label: 'terrain', size: this.terrainData.byteLength, usage: S | U.COPY_DST });
    d.queue.writeBuffer(this.terrBuf, 0, this.terrainData);
    this.auxBuf = d.createBuffer({ label: 'aux', size: N * N * 16, usage: S | U.COPY_DST });

    // ---- Layouts ----
    const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT, C = GPUShaderStage.COMPUTE;
    this.bglRender = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: V | F | C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: V | F | C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: V | F, buffer: { type: 'read-only-storage' } },
    ] });
    this.bglBake = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: C, buffer: { type: 'storage' } },
    ] });
    this.bglJob = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: C, buffer: { type: 'uniform' } }] });
    this.bgRender = d.createBindGroup({ layout: this.bglRender, entries: [
      { binding: 0, resource: { buffer: this.globalsBuf } },
      { binding: 1, resource: { buffer: this.terrBuf } },
      { binding: 2, resource: { buffer: this.auxBuf } },
    ] });
    this.bgBake = d.createBindGroup({ layout: this.bglBake, entries: [
      { binding: 0, resource: { buffer: this.globalsBuf } },
      { binding: 1, resource: { buffer: this.terrBuf } },
      { binding: 2, resource: { buffer: this.auxBuf } },
    ] });
    this.bgJob = d.createBindGroup({ layout: this.bglJob, entries: [{ binding: 0, resource: { buffer: this.jobBuf } }] });
    const plRender = d.createPipelineLayout({ bindGroupLayouts: [this.bglRender] });
    const plBake = d.createPipelineLayout({ bindGroupLayouts: [this.bglBake, this.bglJob] });

    // ---- Compute: pré-cálculo ----
    const bakeMod = await this.module('bake', BAKE_PRELUDE + BAKE);
    this.bakeStaticPipe = d.createComputePipeline({ layout: plBake, compute: { module: bakeMod, entryPoint: 'bakeStatic' } });
    this.bakeShadowPipe = d.createComputePipeline({ layout: plBake, compute: { module: bakeMod, entryPoint: 'bakeShadow' } });

    // ---- Terreno ----
    this.chunks = new ChunkSet(this.terrainData);
    this.lodMesh = LOD_CELLS.map((n, i) => {
      const m = makeChunkMesh(n);
      const vb = d.createBuffer({ label: `chunk-v${i}`, size: m.verts.byteLength, usage: U.VERTEX | U.COPY_DST });
      const ib = d.createBuffer({ label: `chunk-i${i}`, size: Math.ceil(m.indices.byteLength / 4) * 4, usage: U.INDEX | U.COPY_DST });
      d.queue.writeBuffer(vb, 0, m.verts); d.queue.writeBuffer(ib, 0, m.indices);
      const inst = d.createBuffer({ label: `chunk-inst${i}`, size: CHUNKS * CHUNKS * 16, usage: U.VERTEX | U.COPY_DST });
      return { vb, ib, inst, count: m.indices.length };
    });
    const terrMod = await this.module('terrain', RENDER_PRELUDE + MATERIAL + TERRAIN);
    this.terrainPipe = d.createRenderPipeline({
      label: 'terrain', layout: plRender,
      vertex: { module: terrMod, entryPoint: 'vs', buffers: [
        { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
        { arrayStride: 16, stepMode: 'instance', attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x4' }] },
      ] },
      fragment: { module: terrMod, entryPoint: 'fs', targets: [{ format: COLOR_FMT }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: DEPTH_FMT, depthWriteEnabled: true, depthCompare: 'greater' },
      multisample: { count: this.msaa },
    });

    // ---- Céu ----
    const skyMod = await this.module('sky', RENDER_PRELUDE + SKY);
    this.skyPipe = d.createRenderPipeline({
      label: 'sky', layout: plRender,
      vertex: { module: skyMod, entryPoint: 'vs' },
      fragment: { module: skyMod, entryPoint: 'fs', targets: [{ format: COLOR_FMT }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: DEPTH_FMT, depthWriteEnabled: false, depthCompare: 'greater-equal' },
      multisample: { count: this.msaa },
    });

    // ---- Pós-processamento ----
    const postMod = await this.module('post', STRUCTS + POST);
    this.bglPost = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: F, buffer: { type: 'uniform' } },
      { binding: 1, visibility: F, texture: { sampleType: 'float' } },
      { binding: 2, visibility: F, sampler: { type: 'filtering' } },
    ] });
    this.postPipe = d.createRenderPipeline({
      label: 'post', layout: d.createPipelineLayout({ bindGroupLayouts: [this.bglPost] }),
      vertex: { module: postMod, entryPoint: 'vs' },
      fragment: { module: postMod, entryPoint: 'fs', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
    });
    this.sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });

    // ---- Descritores de passes reutilizáveis ----
    this.mainPass = {
      colorAttachments: [{ view: null, resolveTarget: null, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'discard' }],
      depthStencilAttachment: { view: null, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    };
    this.postPass = { colorAttachments: [{ view: null, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }] };
    this.computePassDesc = {};

    // ---- Timestamps de GPU (se disponíveis) ----
    if (d.features.has('timestamp-query')) {
      this.qs = d.createQuerySet({ type: 'timestamp', count: 2 });
      this.qResolve = d.createBuffer({ size: 16, usage: U.QUERY_RESOLVE | U.COPY_SRC });
      this.qRead = [0, 1].map(() => d.createBuffer({ size: 16, usage: U.COPY_DST | U.MAP_READ }));
      this.qBusy = [false, false]; this.qIdx = 0;
      this.mainPass.timestampWrites = { querySet: this.qs, beginningOfPassWriteIndex: 0 };
      this.postPass.timestampWrites = { querySet: this.qs, endOfPassWriteIndex: 1 };
    }

    this.resize();
    this.bakeAll();
  }

  /** (Re)cria alvos de renderização conforme o tamanho do canvas e a escala de resolução. */
  resize(scale = this.scale) {
    const d = this.device, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(2, Math.floor(this.canvas.clientWidth * dpr));
    const ch = Math.max(2, Math.floor(this.canvas.clientHeight * dpr));
    this.canvas.width = cw; this.canvas.height = ch;
    this.scale = scale;
    const w = Math.max(2, Math.floor(cw * scale)), h = Math.max(2, Math.floor(ch * scale));
    if (w === this.rw && h === this.rh && this.msaaTex) return;
    this.rw = w; this.rh = h;
    for (const t of [this.msaaTex, this.resolveTex, this.depthTex]) t?.destroy();
    const U = GPUTextureUsage;
    this.msaaTex = d.createTexture({ label: 'hdr-msaa', size: [w, h], sampleCount: this.msaa, format: COLOR_FMT, usage: U.RENDER_ATTACHMENT });
    this.resolveTex = d.createTexture({ label: 'hdr', size: [w, h], format: COLOR_FMT, usage: U.RENDER_ATTACHMENT | U.TEXTURE_BINDING });
    this.depthTex = d.createTexture({ label: 'depth', size: [w, h], sampleCount: this.msaa, format: DEPTH_FMT, usage: U.RENDER_ATTACHMENT });
    this.mainPass.colorAttachments[0].view = this.msaaTex.createView();
    this.mainPass.colorAttachments[0].resolveTarget = this.resolveTex.createView();
    this.mainPass.depthStencilAttachment.view = this.depthTex.createView();
    this.bgPost = d.createBindGroup({ layout: this.bglPost, entries: [
      { binding: 0, resource: { buffer: this.globalsBuf } },
      { binding: 1, resource: this.resolveTex.createView() },
      { binding: 2, resource: this.sampler },
    ] });
  }

  /** Bake inicial completo (gradiente/AO + sombras do sol atual). */
  bakeAll() {
    const d = this.device, g = this.globals;
    // Globais mínimos (mundo) para os kernels de bake.
    g[64] = WORLD; g[65] = N; g[66] = CELL; g[67] = WATER_LEVEL;
    g[36] = 0; g[37] = 1; g[38] = 0;
    d.queue.writeBuffer(this.globalsBuf, 0, g);
    d.queue.writeBuffer(this.jobBuf, 0, new Uint32Array([0, N, 0, 0]));
    const enc = d.createCommandEncoder({ label: 'bake-static' });
    const p = enc.beginComputePass();
    p.setPipeline(this.bakeStaticPipe); p.setBindGroup(0, this.bgBake); p.setBindGroup(1, this.bgJob);
    p.dispatchWorkgroups(N / 8, N / 8); p.end();
    d.queue.submit([enc.finish()]);
    this.shadowRow = N; this.sunBaked.fill(-9);
  }

  /**
   * Desenha um quadro.
   * @param s estado: { eye:[x,y,z], yaw, pitch, roll, fovKick, time, sky (de atmosphere.js), weather:{fog,snow,cloud,wind} }
   */
  frame(s) {
    const d = this.device, g = this.globals;
    const aspect = this.rw / this.rh;
    perspectiveRevInf(this.proj, this.fov + s.fovKick * 0.05, aspect, NEAR);
    viewFromEuler(this.view, s.ex, s.ey, s.ez, s.yaw, s.pitch + (s.pitchBob || 0), s.roll, this.basis);
    mul(this.vp, this.proj, this.view);
    invert(this.ivp, this.vp);
    frustumPlanes(this.planes, this.vp);
    this.timeS = s.time;

    const sky = s.sky, w = s.weather;
    g.set(this.vp, 0); g.set(this.ivp, 16);
    g[32] = s.ex; g[33] = s.ey; g[34] = s.ez; g[35] = s.time;
    g[36] = sky.sunDir[0]; g[37] = sky.sunDir[1]; g[38] = sky.sunDir[2]; g[39] = sky.elevation * Math.PI / 180;
    g[40] = sky.sunCol[0]; g[41] = sky.sunCol[1]; g[42] = sky.sunCol[2]; g[43] = w.cloud;
    g[44] = sky.zenith[0]; g[45] = sky.zenith[1]; g[46] = sky.zenith[2]; g[47] = w.fog;
    g[48] = sky.horizon[0]; g[49] = sky.horizon[1]; g[50] = sky.horizon[2]; g[51] = w.snow;
    g[52] = sky.ambient[0]; g[53] = sky.ambient[1]; g[54] = sky.ambient[2]; g[55] = sky.night;
    g[56] = sky.ground[0]; g[57] = sky.ground[1]; g[58] = sky.ground[2]; g[59] = w.wind;
    g[60] = this.rw; g[61] = this.rh; g[62] = 1 / this.rw; g[63] = 1 / this.rh;
    g[64] = WORLD; g[65] = N; g[66] = CELL; g[67] = WATER_LEVEL;
    g[68] = sky.exposure; g[69] = sky.alpenglow; g[70] = 1; g[71] = 1;
    g.set(this.planes, 72);
    d.queue.writeBuffer(this.globalsBuf, 0, g);

    // Terreno: seleção de chunks e upload das instâncias.
    const counts = this.chunks.select(s.ex, s.ey, s.ez, this.planes);
    let total = 0;
    for (let l = 0; l < counts.length; l++) {
      total += counts[l];
      if (counts[l]) d.queue.writeBuffer(this.lodMesh[l].inst, 0, this.chunks.instances[l].buffer, 0, counts[l] * 16);
    }
    this.drawStats.chunks = total;

    const enc = d.createCommandEncoder({ label: 'frame' });

    // Sombras do relevo: reinicia o ciclo se o sol andou; processa uma faixa de linhas por quadro.
    const sd = sky.sunDir, sb = this.sunBaked;
    if (this.shadowRow >= N && (Math.abs(sd[0] - sb[0]) + Math.abs(sd[1] - sb[1]) + Math.abs(sd[2] - sb[2])) > 0.004) {
      this.shadowRow = 0; sb[0] = sd[0]; sb[1] = sd[1]; sb[2] = sd[2];
    }
    if (this.shadowRow < N) {
      const rows = Math.min(SHADOW_ROWS_PER_FRAME, N - this.shadowRow);
      this.jobArr ??= new Uint32Array(4);
      this.jobArr[0] = this.shadowRow; this.jobArr[1] = rows;
      d.queue.writeBuffer(this.jobBuf, 0, this.jobArr);
      const cp = enc.beginComputePass();
      cp.setPipeline(this.bakeShadowPipe); cp.setBindGroup(0, this.bgBake); cp.setBindGroup(1, this.bgJob);
      cp.dispatchWorkgroups(N / 8, Math.ceil(rows / 8)); cp.end();
      this.shadowRow += rows;
    }

    // Passe principal (HDR, MSAA).
    const rp = enc.beginRenderPass(this.mainPass);
    rp.setBindGroup(0, this.bgRender);
    rp.setPipeline(this.terrainPipe);
    for (let l = 0; l < counts.length; l++) {
      if (!counts[l]) continue;
      const m = this.lodMesh[l];
      rp.setVertexBuffer(0, m.vb); rp.setVertexBuffer(1, m.inst);
      rp.setIndexBuffer(m.ib, 'uint16');
      rp.drawIndexed(m.count, counts[l]);
    }
    rp.setPipeline(this.skyPipe);
    rp.draw(3);
    rp.end();

    // Pós-processamento -> tela.
    this.postPass.colorAttachments[0].view = this.context.getCurrentTexture().createView();
    const pp = enc.beginRenderPass(this.postPass);
    pp.setPipeline(this.postPipe); pp.setBindGroup(0, this.bgPost); pp.draw(3); pp.end();

    // Leitura dos timestamps (sem travar: usa 2 buffers e só mapeia se livre).
    let qi = -1;
    if (this.qs && !this.qBusy[this.qIdx]) {
      qi = this.qIdx;
      enc.resolveQuerySet(this.qs, 0, 2, this.qResolve, 0);
      enc.copyBufferToBuffer(this.qResolve, 0, this.qRead[qi], 0, 16);
      this.qIdx ^= 1;
    }
    d.queue.submit([enc.finish()]);
    if (qi >= 0) {
      this.qBusy[qi] = true;
      const rb = this.qRead[qi];
      rb.mapAsync(GPUMapMode.READ).then(() => {
        const t = new BigUint64Array(rb.getMappedRange());
        const ms = Number(t[1] - t[0]) / 1e6;
        rb.unmap(); this.qBusy[qi] = false;
        if (ms > 0 && ms < 1000) { this.gpuMs = ms; this.gpuMsAvg += (ms - this.gpuMsAvg) * 0.05; if (this.recording) this.gpuSamples.push(ms); }
      }).catch(() => { this.qBusy[qi] = false; });
    }
  }
}
