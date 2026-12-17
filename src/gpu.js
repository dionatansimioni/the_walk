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
import GRASS from './shaders/grass.wgsl';
import MODEL from './shaders/model.wgsl';
import SHADOW from './shaders/shadow.wgsl';
import { cascade, CASCADES } from './shadow.js';
import WATER from './shaders/water.wgsl';
import { VERT_FLOATS } from './mesh.js';
import BAKE from './shaders/bake.wgsl';
import { WORLD, N, CELL, WATER_LEVEL, LAKE } from './terrain.js';
import { ChunkSet, makeChunkMesh, LOD_CELLS, CHUNKS } from './chunks.js';
import { perspectiveRevInf, viewFromEuler, mul, invert, frustumPlanes } from './mat4.js';
import STEREO_REDUCE from './shaders/stereo_reduce.wgsl';
import STEREO_COMBINE from './shaders/stereo_combine.wgsl';
import { STEREO_MODES, StereoFit, limitsPx, pxPerUnit, eyeProjView, selectionProj, widenPlanes, particleFade, fadeParticles } from './stereo.js';

export const GLOBALS_FLOATS = 148;
const COLOR_FMT = 'rgba16float';
const DEPTH_FMT = 'depth32float';
const NEAR = 0.15;
const SHADOW_ROWS_PER_FRAME = 128;

const RENDER_PRELUDE = STRUCTS + BIND_RENDER + FUNCS + SHADOW;
const BAKE_PRELUDE = STRUCTS + BIND_BAKE + FUNCS;

/** Conjunto de instâncias de um modelo com até 3 LODs; culling e desenho indireto na GPU. */
class ModelSet {
  constructor(r, { name, lods, instances, dist = [1e9, 1e9, 1e9], radius = 5, dynamic = false, particles = false }) {
    const d = r.device, U = GPUBufferUsage;
    this.r = r; this.name = name; this.n = instances.length / 8; this.lods = lods.length;
    this.dist = dist; this.radius = radius; this.dynamic = dynamic;
    this.particles = particles;   // partículas (poeira): em 3D, desenhadas depois do céu sem escrever profundidade (Renderer.stereoParticles)
    this.vcount = lods[0].length / VERT_FLOATS;
    this.inst = d.createBuffer({ label: name + '-inst', size: Math.max(32, instances.byteLength), usage: U.STORAGE | U.COPY_DST });
    if (this.n) d.queue.writeBuffer(this.inst, 0, instances);
    this.vis = [0, 1, 2].map((i) => d.createBuffer({ label: `${name}-vis${i}`, size: Math.max(16, (i < this.lods ? this.n : 1) * 4), usage: U.STORAGE | U.COPY_DST }));
    this.args = d.createBuffer({ label: name + '-args', size: 48, usage: U.STORAGE | U.INDIRECT | U.COPY_DST });
    this.argsInit = new Uint32Array(12);
    this.vb = lods.map((m, i) => {
      const b = d.createBuffer({ label: `${name}-mesh${i}`, size: m.byteLength, usage: U.VERTEX | U.COPY_DST });
      d.queue.writeBuffer(b, 0, m); return b;
    });
    for (let i = 0; i < 3; i++) this.argsInit[i * 4] = i < lods.length ? lods[i].length / VERT_FLOATS : 0;
    this.ub = d.createBuffer({ label: name + '-u', size: 32, usage: U.UNIFORM | U.COPY_DST });
    const u = new ArrayBuffer(32), dv = new DataView(u);
    dv.setUint32(0, this.n, true);
    dv.setFloat32(4, dist[0], true); dv.setFloat32(8, dist[1], true); dv.setFloat32(12, dist[2], true); dv.setFloat32(16, radius, true);
    d.queue.writeBuffer(this.ub, 0, u);
    if (dynamic) {          // lista de visíveis = identidade (sem culling): são poucas instâncias
      const id = new Uint32Array(Math.max(1, this.n)); for (let i = 0; i < id.length; i++) id[i] = i;
      d.queue.writeBuffer(this.vis[0], 0, id);
    }
    this.bgCull = d.createBindGroup({ layout: r.bglCull, entries: [
      { binding: 0, resource: { buffer: this.ub } }, { binding: 1, resource: { buffer: this.inst } },
      { binding: 2, resource: { buffer: this.vis[0] } }, { binding: 3, resource: { buffer: this.vis[1] } },
      { binding: 4, resource: { buffer: this.vis[2] } }, { binding: 5, resource: { buffer: this.args } }] });
    this.bgDraw = [0, 1, 2].map((i) => d.createBindGroup({ layout: r.bglModelR, entries: [
      { binding: 0, resource: { buffer: this.inst } }, { binding: 1, resource: { buffer: this.vis[i] } }] }));
    // Sombras: lista de visíveis própria por cascata (culling contra a caixa da luz).
    this.cast = !!this.n && !/^(birds|butterflies|ferns|shrubs|flowers|moss|tufts)/.test(name);
    if (this.cast && !dynamic) {
      this.sh = CASCADES.map(() => {
        const vis = [0, 1, 2].map((i) => d.createBuffer({ label: `${name}-svis${i}`, size: Math.max(16, (i < this.lods ? this.n : 1) * 4), usage: U.STORAGE | U.COPY_DST }));
        const args = d.createBuffer({ label: name + '-sargs', size: 48, usage: U.STORAGE | U.INDIRECT | U.COPY_DST });
        return {
          vis, args,
          bgCull: d.createBindGroup({ layout: r.bglCull, entries: [
            { binding: 0, resource: { buffer: this.ub } }, { binding: 1, resource: { buffer: this.inst } },
            { binding: 2, resource: { buffer: vis[0] } }, { binding: 3, resource: { buffer: vis[1] } },
            { binding: 4, resource: { buffer: vis[2] } }, { binding: 5, resource: { buffer: args } }] }),
          bgDraw: [0, 1, 2].map((i) => d.createBindGroup({ layout: r.bglModelR, entries: [
            { binding: 0, resource: { buffer: this.inst } }, { binding: 1, resource: { buffer: vis[i] } }] })),
        };
      });
    }
  }
  cullShadow(enc, c) {
    if (!this.sh) return;
    this.r.device.queue.writeBuffer(this.sh[c].args, 0, this.argsInit);
    const p = enc.beginComputePass();
    p.setPipeline(this.r.cullPipeS); p.setBindGroup(0, this.r.bgShadowG[c]); p.setBindGroup(1, this.sh[c].bgCull);
    p.dispatchWorkgroups(Math.ceil(this.n / 64)); p.end();
  }
  drawShadow(pass, c) {
    if (!this.cast) return;
    if (this.dynamic) { pass.setBindGroup(1, this.bgDraw[0]); pass.setVertexBuffer(0, this.vb[0]); pass.draw(this.vcount, this.n); return; }
    for (let l = 0; l < this.lods; l++) {
      pass.setBindGroup(1, this.sh[c].bgDraw[l]); pass.setVertexBuffer(0, this.vb[l]);
      pass.drawIndirect(this.sh[c].args, l * 16);
    }
  }
  /** Atualiza as instâncias de um conjunto dinâmico (sem alocar: usa a região exata do array). */
  update(arr) { if (this.particles) this.src = arr; if (this.n) this.r.device.queue.writeBuffer(this.inst, 0, arr.buffer, arr.byteOffset, this.n * 32); }
  /** 3D: as instâncias deste quadro com o tamanho reduzido (src/stereo.js, fadeParticles), por cima das enviadas em update. */
  fade(view, fade) {
    if (!this.n || !this.src) return;
    this.drawn ??= new Float32Array(this.n * 8);
    fadeParticles(this.drawn, this.src, this.n, view, fade);
    this.r.device.queue.writeBuffer(this.inst, 0, this.drawn.buffer, 0, this.n * 32);
  }
  cull(enc) {
    if (!this.n || this.dynamic) return;
    this.r.device.queue.writeBuffer(this.args, 0, this.argsInit);
    const p = enc.beginComputePass();
    p.setPipeline(this.r.cullPipe); p.setBindGroup(0, this.r.bgRender); p.setBindGroup(1, this.bgCull);
    p.dispatchWorkgroups(Math.ceil(this.n / 64)); p.end();
  }
  draw(pass) {
    if (!this.n) return;
    if (this.dynamic) { pass.setBindGroup(1, this.bgDraw[0]); pass.setVertexBuffer(0, this.vb[0]); pass.draw(this.vcount, this.n); return; }
    for (let l = 0; l < this.lods; l++) {
      pass.setBindGroup(1, this.bgDraw[l]); pass.setVertexBuffer(0, this.vb[l]);
      pass.drawIndirect(this.args, l * 16);
    }
  }
}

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
    this.canvas = canvas; this.device = device; this.adapter = adapter; this.opts = opts;
    const ai = adapter.info || {};
    this.info = [ai.vendor, ai.architecture, ai.description, ai.device].filter(Boolean).join(' ') || 'WebGPU';
    this.off = new Set((opts.off || '').split(',').filter(Boolean));   // depuração: ?off=grass,trees,water,sky,terrain,post
    this.terrainData = terrainData;
    this.msaa = (opts.msaa ?? 4) > 1 ? 4 : 1;   // WebGPU só aceita 1 ou 4 amostras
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
    this.stereo = 'off'; this.st = null; this.fit = new StereoFit();   // modo 3D (src/stereo.js): recursos criados só ao ligar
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

    // Fotografia aérea (cor de base do solo) com mipmaps gerados na CPU.
    const levels = this.opts.albedo;
    this.albedoTex = d.createTexture({ label: 'albedo', size: [levels[0].width, levels[0].height], mipLevelCount: levels.length, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    levels.forEach((bm, i) => d.queue.copyExternalImageToTexture({ source: bm }, { texture: this.albedoTex, mipLevel: i }, [bm.width, bm.height]));
    this.albedoSampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });

    // Texturas de detalhe (array de 6 camadas, 11 mips) com amostrador de repetição.
    const det = this.opts.detail;
    this.detailTex = d.createTexture({ label: 'detalhe', size: [det[0][0].width, det[0][0].height, det.length], mipLevelCount: det[0].length, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    det.forEach((chain, l) => chain.forEach((bm, m) => d.queue.copyExternalImageToTexture({ source: bm }, { texture: this.detailTex, mipLevel: m, origin: [0, 0, l] }, [bm.width, bm.height])));
    this.detailSampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 });

    // Normal maps de detalhe (mesmas 6 camadas), amostrados com o mesmo sampler de repetição.
    const detN = this.opts.detailN;
    this.detailNTex = d.createTexture({ label: 'detalhe-normal', size: [detN[0][0].width, detN[0][0].height, detN.length], mipLevelCount: detN[0].length, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    detN.forEach((chain, l) => chain.forEach((bm, m) => d.queue.copyExternalImageToTexture({ source: bm }, { texture: this.detailNTex, mipLevel: m, origin: [0, 0, l] }, [bm.width, bm.height])));

    // Folhagem (cartões com alfa gerados proceduralmente): array de camadas com mips.
    const fol = this.opts.foliage;
    this.foliageTex = d.createTexture({ label: 'folhagem', size: [fol[0][0].width, fol[0][0].height, fol.length], mipLevelCount: fol[0].length, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    fol.forEach((chain, l) => chain.forEach((bm, m) => d.queue.copyExternalImageToTexture({ source: bm }, { texture: this.foliageTex, mipLevel: m, origin: [0, 0, l] }, [bm.width, bm.height])));
    this.foliageView = this.foliageTex.createView({ dimension: '2d-array' });
    this.foliageSampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', maxAnisotropy: 8 });

    // Mapas de sombra do sol (profundidade) e globais próprios de cada cascata (matriz da luz + planos de culling).
    this.shadowTex = CASCADES.map((k) => d.createTexture({ label: 'sombra-sol', size: [k.size, k.size], format: DEPTH_FMT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }));
    this.shadowViews = this.shadowTex.map((t) => t.createView());
    this.shadowSampler = d.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' });
    this.globalsBufS = CASCADES.map(() => d.createBuffer({ label: 'globais-sombra', size: GLOBALS_FLOATS * 4, usage: U.UNIFORM | U.COPY_DST }));
    this.globalsS = CASCADES.map(() => new Float32Array(GLOBALS_FLOATS));
    this.cas = null;

    // ---- Layouts ----
    const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT, C = GPUShaderStage.COMPUTE;
    this.bglRender = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: V | F | C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: V | F | C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: V | F | C, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: V | F | C, texture: { sampleType: 'float' } },
      { binding: 4, visibility: V | F | C, sampler: { type: 'filtering' } },
      { binding: 5, visibility: V | F | C, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 6, visibility: V | F | C, sampler: { type: 'filtering' } },
      { binding: 7, visibility: V | F | C, texture: { sampleType: 'depth' } },
      { binding: 8, visibility: V | F | C, texture: { sampleType: 'depth' } },
      { binding: 9, visibility: V | F | C, sampler: { type: 'comparison' } },
      { binding: 10, visibility: V | F | C, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 11, visibility: V | F | C, sampler: { type: 'filtering' } },
      { binding: 12, visibility: V | F | C, texture: { sampleType: 'float', viewDimension: '2d-array' } },
    ] });
    this.bglShadowG = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: V | F | C, buffer: { type: 'uniform' } },
      { binding: 10, visibility: F, texture: { sampleType: 'float', viewDimension: '2d-array' } },
      { binding: 11, visibility: F, sampler: { type: 'filtering' } },
    ] });
    this.bgShadowG = this.globalsBufS.map((b) => d.createBindGroup({ layout: this.bglShadowG, entries: [
      { binding: 0, resource: { buffer: b } }, { binding: 10, resource: this.foliageView }, { binding: 11, resource: this.foliageSampler }] }));
    this.bglBake = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: C, buffer: { type: 'storage' } },
    ] });
    this.bglJob = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: C, buffer: { type: 'uniform' } }] });
    this.renderEntries = [
      { binding: 0, resource: { buffer: this.globalsBuf } },
      { binding: 1, resource: { buffer: this.terrBuf } },
      { binding: 2, resource: { buffer: this.auxBuf } },
      { binding: 3, resource: this.albedoTex.createView() },
      { binding: 4, resource: this.albedoSampler },
      { binding: 5, resource: this.detailTex.createView({ dimension: '2d-array' }) },
      { binding: 6, resource: this.detailSampler },
      { binding: 7, resource: this.shadowViews[0] },
      { binding: 8, resource: this.shadowViews[1] },
      { binding: 9, resource: this.shadowSampler },
      { binding: 10, resource: this.foliageView },
      { binding: 11, resource: this.foliageSampler },
      { binding: 12, resource: this.detailNTex.createView({ dimension: '2d-array' }) },
    ];
    this.bgRender = d.createBindGroup({ layout: this.bglRender, entries: this.renderEntries });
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

    // ---- Grama ----
    const GRASS_MAX = 220000, GRASS_VERTS = 75;
    this.grassTufts = d.createBuffer({ label: 'tufts', size: GRASS_MAX * 32, usage: S });
    this.grassArgs = d.createBuffer({ label: 'grass-args', size: 16, usage: S | U.INDIRECT | U.COPY_DST });
    this.grassArgsInit = new Uint32Array([GRASS_VERTS, 0, 0, 0]);
    const grassMod = await this.module('grass', RENDER_PRELUDE + MATERIAL + GRASS);
    this.bglGrassW = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: C, buffer: { type: 'storage' } },
      { binding: 1, visibility: C, buffer: { type: 'storage' } },
    ] });
    this.bglGrassR = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: V, buffer: { type: 'read-only-storage' } }] });
    this.bgGrassW = d.createBindGroup({ layout: this.bglGrassW, entries: [
      { binding: 0, resource: { buffer: this.grassTufts } }, { binding: 1, resource: { buffer: this.grassArgs } }] });
    this.bgGrassR = d.createBindGroup({ layout: this.bglGrassR, entries: [{ binding: 0, resource: { buffer: this.grassTufts } }] });
    this.grassGenPipe = d.createComputePipeline({ label: 'grass-gen',
      layout: d.createPipelineLayout({ bindGroupLayouts: [this.bglRender, this.bglGrassW] }),
      compute: { module: grassMod, entryPoint: 'gen' } });
    this.grassPipe = d.createRenderPipeline({
      label: 'grass', layout: d.createPipelineLayout({ bindGroupLayouts: [this.bglRender, this.bglGrassR] }),
      vertex: { module: grassMod, entryPoint: 'vs' },
      fragment: { module: grassMod, entryPoint: 'fs', targets: [{ format: COLOR_FMT }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: DEPTH_FMT, depthWriteEnabled: true, depthCompare: 'greater' },
      multisample: { count: this.msaa },
    });

    // ---- Modelos instanciados ----
    this.bglCull = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: C, buffer: { type: 'storage' } }, { binding: 3, visibility: C, buffer: { type: 'storage' } },
      { binding: 4, visibility: C, buffer: { type: 'storage' } }, { binding: 5, visibility: C, buffer: { type: 'storage' } },
    ] });
    this.bglModelR = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: V, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: V, buffer: { type: 'read-only-storage' } },
    ] });
    const modelMod = await this.module('model', RENDER_PRELUDE + MATERIAL + MODEL);
    this.cullPipe = d.createComputePipeline({ label: 'cull', layout: d.createPipelineLayout({ bindGroupLayouts: [this.bglRender, this.bglCull] }),
      compute: { module: modelMod, entryPoint: 'cull' } });
    this.cullPipeS = d.createComputePipeline({ label: 'cull-sombra', layout: d.createPipelineLayout({ bindGroupLayouts: [this.bglShadowG, this.bglCull] }),
      compute: { module: modelMod, entryPoint: 'cull' } });
    this.shadowPipe = d.createRenderPipeline({
      label: 'sombra', layout: d.createPipelineLayout({ bindGroupLayouts: [this.bglShadowG, this.bglModelR] }),
      vertex: { module: modelMod, entryPoint: 'vs', buffers: [{ arrayStride: VERT_FLOATS * 4, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x3' }, { shaderLocation: 3, offset: 36, format: 'float32' }, { shaderLocation: 4, offset: 40, format: 'float32x2' }] }] },
      fragment: { module: modelMod, entryPoint: 'fs_shadow', targets: [] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: DEPTH_FMT, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 },
    });
    this.modelPipeDesc = {
      label: 'model', layout: d.createPipelineLayout({ bindGroupLayouts: [this.bglRender, this.bglModelR] }),
      vertex: { module: modelMod, entryPoint: 'vs', buffers: [{ arrayStride: VERT_FLOATS * 4, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x3' }, { shaderLocation: 3, offset: 36, format: 'float32' }, { shaderLocation: 4, offset: 40, format: 'float32x2' }] }] },
      fragment: { module: modelMod, entryPoint: 'fs', targets: [{ format: COLOR_FMT }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: DEPTH_FMT, depthWriteEnabled: true, depthCompare: 'greater' },
      multisample: { count: this.msaa, alphaToCoverageEnabled: true },
    };
    this.modelPipe = d.createRenderPipeline(this.modelPipeDesc);
    this.sets = []; this.setByName = {};
    for (const def of this.opts.models || []) { const m = new ModelSet(this, def); this.sets.push(m); this.setByName[def.name] = m; }

    // ---- Água ----
    const waterMod = await this.module('water', RENDER_PRELUDE + MATERIAL + WATER);
    this.waterPipe = d.createRenderPipeline({
      label: 'water', layout: plRender,
      vertex: { module: waterMod, entryPoint: 'vs' },
      fragment: { module: waterMod, entryPoint: 'fs', targets: [{ format: COLOR_FMT, blend: {
        color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } } }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: DEPTH_FMT, depthWriteEnabled: false, depthCompare: 'greater' },
      multisample: { count: this.msaa },
    });

    // ---- Pós-processamento ----
    const postMod = await this.module('post', STRUCTS + POST.replace('DEPTH_TYPE', this.msaa > 1 ? 'texture_depth_multisampled_2d' : 'texture_depth_2d'));
    this.bglPost = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: F, buffer: { type: 'uniform' } },
      { binding: 1, visibility: F, texture: { sampleType: 'float' } },
      { binding: 2, visibility: F, sampler: { type: 'filtering' } },
      { binding: 3, visibility: F, texture: { sampleType: 'depth', multisampled: this.msaa > 1 } },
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
      depthStencilAttachment: { view: null, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },   // a profundidade é lida no pós (oclusão ambiente em tela)
    };
    this.postPass = { colorAttachments: [{ view: null, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }] };
    this.computePassDesc = {};

    // ---- Timestamps de GPU (se disponíveis) ----
    if (d.features.has('timestamp-query')) {
      this.qs = d.createQuerySet({ type: 'timestamp', count: 2 });
      this.qResolve = d.createBuffer({ size: 16, usage: U.QUERY_RESOLVE | U.COPY_SRC });
      this.qRead = Array.from({ length: 32 }, () => d.createBuffer({ size: 16, usage: U.COPY_DST | U.MAP_READ }));
      this.qBusy = new Array(32).fill(false); this.qIdx = 0;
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
    this.depthTex = d.createTexture({ label: 'depth', size: [w, h], sampleCount: this.msaa, format: DEPTH_FMT, usage: U.RENDER_ATTACHMENT | U.TEXTURE_BINDING });
    this.mainPass.colorAttachments[0].view = this.msaaTex.createView();
    this.mainPass.colorAttachments[0].resolveTarget = this.resolveTex.createView();
    this.mainPass.depthStencilAttachment.view = this.depthTex.createView();
    this.bgPost = d.createBindGroup({ layout: this.bglPost, entries: [
      { binding: 0, resource: { buffer: this.globalsBuf } },
      { binding: 1, resource: this.resolveTex.createView() },
      { binding: 2, resource: this.sampler },
      { binding: 3, resource: this.depthTex.createView({ aspect: 'depth-only' }) },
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
    // 3D: os dois olhos e o frustum de seleção (this.planes passa a conter os dois olhos; grama, modelos e chunks são
    // escolhidos uma vez só, no ponto entre os olhos, e os dois olhos desenham as mesmas listas).
    const st = this.stereo !== 'off' && this.st ? this.stereoPrepare() : null;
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
    g[96] = LAKE.x; g[97] = LAKE.z; g[98] = LAKE.r; g[99] = this.proj[5] * this.rh * 0.5;   // px por unidade a 1 m (raio do AO em tela)
    // Sombras do sol: cascatas centradas à frente da câmera (só com o sol acima do horizonte).
    const sunUp = sky.sunDir[1] > 0.03 && !this.off.has('shadows');
    g[132] = CASCADES[0].half; g[133] = CASCADES[1].half; g[134] = sunUp ? 1 : 0; g[135] = NEAR;
    g[136] = sky.moonDir[0]; g[137] = sky.moonDir[1]; g[138] = sky.moonDir[2]; g[139] = 0;
    g[140] = sky.skyCos; g[141] = sky.skySin; g[142] = sky.sunVis; g[143] = s.breeze || 0;
    g[144] = sky.trueSunDir[0]; g[145] = sky.trueSunDir[1]; g[146] = sky.trueSunDir[2]; g[147] = 0;
    this.cas = null;
    if (sunUp) {
      const fx = this.basis[6], fz = this.basis[8];
      this.cas = CASCADES.map((k, i) => {
        const reach = k.half * 0.55, c = cascade([s.ex + fx * reach, s.ey, s.ez + fz * reach], sky.sunDir, k);
        g.set(c.m, 100 + 16 * i); return c;
      });
    }
    d.queue.writeBuffer(this.globalsBuf, 0, g);
    if (this.cas) this.cas.forEach((c, i) => {
      const gc = this.globalsS[i]; gc.set(g); gc.set(c.m, 0); gc.set(c.planes, 72);
      d.queue.writeBuffer(this.globalsBufS[i], 0, gc);
    });
    if (st) this.stereoGlobals(s);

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

    // Grama: gera a lista compacta de tufos visíveis (compute) antes do desenho indireto.
    d.queue.writeBuffer(this.grassArgs, 0, this.grassArgsInit);
    {
      const gp = enc.beginComputePass();
      gp.setPipeline(this.grassGenPipe); gp.setBindGroup(0, this.bgRender); gp.setBindGroup(1, this.bgGrassW);
      gp.dispatchWorkgroups(Math.ceil(560 * 560 / 64)); gp.end();
    }

    for (const m of this.sets) m.cull(enc);
    if (this.cas && !this.off.has('trees')) {
      this.cas.forEach((c, i) => {
        for (const m of this.sets) m.cullShadow(enc, i);
        const sp = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: this.shadowViews[i], depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
        sp.setPipeline(this.shadowPipe); sp.setBindGroup(0, this.bgShadowG[i]);
        for (const m of this.sets) m.drawShadow(sp, i);
        sp.end();
      });
    } else if (this.cas) {      // sem objetos: limpa os mapas (tudo iluminado)
      this.cas.forEach((c, i) => enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: this.shadowViews[i], depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } }).end());
    }

    // Passe principal (HDR, MSAA).
    const drawMain = (rp) => {
      rp.setPipeline(this.terrainPipe);
      for (let l = 0; l < counts.length; l++) {
        if (!counts[l] || this.off.has('terrain')) continue;
        const m = this.lodMesh[l];
        rp.setVertexBuffer(0, m.vb); rp.setVertexBuffer(1, m.inst);
        rp.setIndexBuffer(m.ib, 'uint16');
        rp.drawIndexed(m.count, counts[l]);
      }
      rp.setPipeline(this.modelPipe);
      if (!this.off.has('trees')) for (const m of this.sets) if (!st || !m.particles) m.draw(rp);
      if (!this.off.has('grass')) { rp.setPipeline(this.grassPipe); rp.setBindGroup(1, this.bgGrassR); rp.drawIndirect(this.grassArgs, 0); }
      if (!this.off.has('water')) { rp.setPipeline(this.waterPipe); rp.draw(6); }
      if (!this.off.has('sky')) { rp.setPipeline(this.skyPipe); rp.draw(3); }
      // 3D: poeira e pólen depois do céu, testados contra a profundidade sem escrevê-la; a profundidade guarda o que está atrás
      // deles e o ajuste do par lê só a cena. Em 2D a ordem e o pipeline são os de sempre (acima).
      if (st && !this.off.has('trees')) { rp.setPipeline(st.particlePipe); for (const m of this.sets) if (m.particles) m.draw(rp); }
    };
    if (!st) {
      const rp = enc.beginRenderPass(this.mainPass);
      rp.setBindGroup(0, this.bgRender);
      drawMain(rp);
      rp.end();

      // Pós-processamento -> tela.
      this.postPass.colorAttachments[0].view = this.context.getCurrentTexture().createView();
      const pp = enc.beginRenderPass(this.postPass);
      pp.setPipeline(this.postPipe); pp.setBindGroup(0, this.bgPost); pp.draw(3); pp.end();
    } else this.stereoPasses(enc, drawMain);

    // Leitura dos timestamps (sem travar: usa 2 buffers e só mapeia se livre).
    let qi = -1;
    if (this.qs && !this.qBusy[this.qIdx]) {
      qi = this.qIdx;
      enc.resolveQuerySet(this.qs, 0, 2, this.qResolve, 0);
      enc.copyBufferToBuffer(this.qResolve, 0, this.qRead[qi], 0, 16);
      this.qIdx = (this.qIdx + 1) & 31;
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
    if (st) this.stereoAfterSubmit();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Modo 3D (lado a lado em metade, anáglifo). Em 2D nada disto roda e o quadro é o de sempre.

  /** Liga/desliga o 3D ('off' | 'sbs' | 'anaglyph'). Os recursos são criados na primeira vez; falha = exceção legível. */
  async setStereo(mode) {
    if (!STEREO_MODES.includes(mode)) throw new Error('Modo 3D desconhecido: ' + mode);
    if (mode !== 'off' && !this.st) await this.initStereo();
    this.stereo = mode; this.fit.reset();
  }

  async initStereo() {
    const d = this.device, U = GPUBufferUsage, M16 = () => new Float32Array(16);
    const red = await this.module('stereo-reduce', STRUCTS + STEREO_REDUCE
      .replaceAll('DEPTH_TYPE', this.msaa > 1 ? 'texture_depth_multisampled_2d' : 'texture_depth_2d').replaceAll('SAMPLES', String(this.msaa)));
    const comb = await this.module('stereo-combine', STEREO_COMBINE);
    const st = {
      P: [M16(), M16()], V: [M16(), M16()], vp: [M16(), M16()], ivp: [M16(), M16()], planes: [new Float32Array(24), new Float32Array(24)],
      dx: [0, 0], Psel: M16(), vpSel: M16(), g: [new Float32Array(GLOBALS_FLOATS), new Float32Array(GLOBALS_FLOATS)],
      globals: [0, 1].map((k) => d.createBuffer({ label: 'globals-eye' + k, size: GLOBALS_FLOATS * 4, usage: U.UNIFORM | U.COPY_DST })),
      red: d.createBuffer({ label: 'stereo-reduce', size: 8, usage: U.STORAGE | U.COPY_SRC | U.COPY_DST }),
      redRead: Array.from({ length: 4 }, () => d.createBuffer({ size: 8, usage: U.COPY_DST | U.MAP_READ })),
      redBusy: [false, false, false, false], pendingSlot: -1, measure: null, last: 0, info: null, capture: null,
      reducePipe: d.createComputePipeline({ label: 'stereo-reduce', layout: 'auto', compute: { module: red, entryPoint: 'reduce' } }),
      copyDepthPipe: d.createComputePipeline({ label: 'stereo-depth', layout: 'auto', compute: { module: red, entryPoint: 'copyDepth' } }),
      combinePipe: {},
      // O pipeline dos modelos com a profundidade só testada (partículas em 3D: Renderer.stereoParticles).
      particlePipe: d.createRenderPipeline({ ...this.modelPipeDesc, label: 'model-particulas-3d',
        depthStencil: { ...this.modelPipeDesc.depthStencil, depthWriteEnabled: false } }),
    };
    for (const m of ['sbs', 'anaglyph']) {
      st.combinePipe[m] = d.createRenderPipeline({
        label: 'stereo-' + m, layout: 'auto', vertex: { module: comb, entryPoint: 'vs' },
        fragment: { module: comb, entryPoint: m, targets: [{ format: this.format }] }, primitive: { topology: 'triangle-list' },
      });
    }
    st.bgRender = st.globals.map((b) => d.createBindGroup({ layout: this.bglRender,
      entries: this.renderEntries.map((e) => (e.binding === 0 ? { binding: 0, resource: { buffer: b } } : e)) }));
    // Os dois olhos usam os mesmos alvos (HDR, MSAA, profundidade) em sequência; o cronômetro de GPU começa no olho esquerdo
    // e termina no passe final, então em 3D ele cobre os dois olhos (em 2D: passe principal + pós).
    const ts = this.mainPass.timestampWrites, tsEnd = this.postPass.timestampWrites;
    st.mainPass = [0, 1].map((k) => ({ colorAttachments: this.mainPass.colorAttachments, depthStencilAttachment: this.mainPass.depthStencilAttachment,
      ...(k === 0 && ts ? { timestampWrites: ts } : {}) }));
    st.combinePass = { colorAttachments: [{ view: null, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }], ...(tsEnd ? { timestampWrites: tsEnd } : {}) };
    this.st = st;
  }

  /** Olhos e frustum de seleção deste quadro, a partir da última medida de profundidade (um ou dois quadros atrás). */
  stereoPrepare() {
    const st = this.st, P = this.proj, cw = this.canvas.width;
    this.ensureStereoTargets();
    const now = performance.now(), dt = st.last ? Math.min(0.25, (now - st.last) / 1000) : 0; st.last = now;
    const K = pxPerUnit(cw, P[0]), lim = limitsPx(screen.width, cw, this.canvas.clientWidth || cw);
    const m = st.measure; st.measure = null;
    this.fit.update(m ? m.n : null, m ? m.f : 0, K, lim.s, lim.q, dt);
    const e = this.fit.ready ? this.fit.e : 0, invC = this.fit.ready ? this.fit.invC : 0;   // antes da 1ª medida: par plano
    st.info = { mode: this.stereo, e, invC, K, s: lim.s, q: lim.q, n: this.fit.n, f: this.fit.f, P0: P[0], screenWidth: screen.width, measured: m };   // measured: a medida usada neste quadro (ou null)
    for (let k = 0; k < 2; k++) {
      st.dx[k] = eyeProjView(st.P[k], st.V[k], P, this.view, e, invC, k ? 1 : -1);
      mul(st.vp[k], st.P[k], st.V[k]); invert(st.ivp[k], st.vp[k]); frustumPlanes(st.planes[k], st.vp[k]);
    }
    mul(st.vpSel, selectionProj(st.Psel, P, e, invC), this.view);
    widenPlanes(frustumPlanes(this.planes, st.vpSel), e);
    this.stereoParticles(st);
    return st;
  }

  /**
   * Partículas em 3D: nenhuma à frente do ponto mais perto que o ajuste deste quadro usa (src/stereo.js, particleFade); o
   * tamanho vai a zero ao chegar lá. As do quadro já foram enviadas por update; estas, reduzidas, as substituem antes do submit.
   */
  stereoParticles(st) {
    const fade = this.fit.ready ? particleFade(this.fit.n, this.fit.f) : null;
    st.info.specks = fade;
    for (const m of this.sets) if (m.particles) m.fade(this.view, fade);
  }

  /** Globais de cada olho: as do quadro com a câmera, as matrizes e os planos do olho. */
  stereoGlobals(s) {
    const st = this.st, g = this.globals, b = this.basis;
    for (let k = 0; k < 2; k++) {
      const ge = st.g[k]; ge.set(g);
      ge.set(st.vp[k], 0); ge.set(st.ivp[k], 16);
      ge[32] = s.ex + b[0] * st.dx[k]; ge[33] = s.ey + b[1] * st.dx[k]; ge[34] = s.ez + b[2] * st.dx[k];
      ge.set(st.planes[k], 72);
      this.device.queue.writeBuffer(st.globals[k], 0, ge);   // um buffer por olho: writeBuffer vale para o submit inteiro
    }
  }

  ensureStereoTargets() {
    const st = this.st, d = this.device, cw = this.canvas.width, ch = this.canvas.height;
    if (st.depthTex === this.depthTex && st.cw === cw && st.ch === ch) return;
    st.depthTex = this.depthTex; st.cw = cw; st.ch = ch;
    const T = GPUTextureUsage;
    for (const t of st.eyeTex || []) t.destroy();
    st.eyeTex = [0, 1].map((k) => d.createTexture({ label: 'eye' + k, size: [cw, ch], format: this.format, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING | T.COPY_SRC }));
    st.eyeView = st.eyeTex.map((t) => t.createView());
    st.postPass = st.eyeView.map((v) => ({ colorAttachments: [{ view: v, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }] }));
    st.depthView = this.depthTex.createView({ aspect: 'depth-only' });
    const hdr = this.resolveTex.createView();
    st.bgPost = st.globals.map((b) => d.createBindGroup({ layout: this.bglPost, entries: [
      { binding: 0, resource: { buffer: b } }, { binding: 1, resource: hdr }, { binding: 2, resource: this.sampler }, { binding: 3, resource: st.depthView }] }));
    st.bgReduce = st.globals.map((b) => d.createBindGroup({ layout: st.reducePipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: b } }, { binding: 1, resource: st.depthView }, { binding: 2, resource: { buffer: st.red } }] }));
    st.bgCombine = {
      sbs: d.createBindGroup({ layout: st.combinePipe.sbs.getBindGroupLayout(0), entries: [
        { binding: 0, resource: st.eyeView[0] }, { binding: 1, resource: st.eyeView[1] }, { binding: 2, resource: this.sampler }] }),
      anaglyph: d.createBindGroup({ layout: st.combinePipe.anaglyph.getBindGroupLayout(0), entries: [
        { binding: 0, resource: st.eyeView[0] }, { binding: 1, resource: st.eyeView[1] }] }),
    };
  }

  stereoPasses(enc, drawMain) {
    const st = this.st, cap = st.capture && !st.capJob ? this.stereoCaptureJob() : null;
    enc.clearBuffer(st.red);
    const wx = Math.ceil(this.rw / 8), wy = Math.ceil(this.rh / 8);
    for (let k = 0; k < 2; k++) {
      const rp = enc.beginRenderPass(st.mainPass[k]);
      rp.setBindGroup(0, st.bgRender[k]);
      drawMain(rp);
      rp.end();
      const cp = enc.beginComputePass();
      cp.setPipeline(st.reducePipe); cp.setBindGroup(0, st.bgReduce[k]); cp.dispatchWorkgroups(wx, wy);
      if (cap) { cp.setPipeline(st.copyDepthPipe); cp.setBindGroup(0, cap.bgDepth[k]); cp.dispatchWorkgroups(wx, wy); }
      cp.end();
      const pp = enc.beginRenderPass(st.postPass[k]);
      pp.setPipeline(this.postPipe); pp.setBindGroup(0, st.bgPost[k]); pp.draw(3); pp.end();
      if (cap) enc.copyTextureToBuffer({ texture: st.eyeTex[k] }, { buffer: cap.eye[k], bytesPerRow: cap.bpr }, [st.cw, st.ch]);
    }
    const mode = this.stereo;
    st.combinePass.colorAttachments[0].view = this.context.getCurrentTexture().createView();
    const fp = enc.beginRenderPass(st.combinePass);
    fp.setPipeline(st.combinePipe[mode]); fp.setBindGroup(0, st.bgCombine[mode]); fp.draw(3); fp.end();
    if (cap) {   // captura (testes): o mesmo passe final num alvo que se pode copiar, e a profundidade do olho esquerdo
      const op = enc.beginRenderPass({ colorAttachments: [{ view: cap.outTex.createView(), clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' }] });
      op.setPipeline(st.combinePipe[mode]); op.setBindGroup(0, st.bgCombine[mode]); op.draw(3); op.end();
      enc.copyTextureToBuffer({ texture: cap.outTex }, { buffer: cap.out, bytesPerRow: cap.bpr }, [st.cw, st.ch]);
      for (let k = 0; k < 2; k++) enc.copyBufferToBuffer(cap.depth[k], 0, cap.depthRead[k], 0, this.rw * this.rh * 4);
    }
    st.pendingSlot = st.redBusy.indexOf(false);
    if (st.pendingSlot >= 0) enc.copyBufferToBuffer(st.red, 0, st.redRead[st.pendingSlot], 0, 8);
  }

  stereoAfterSubmit() {
    const st = this.st, slot = st.pendingSlot;
    if (slot >= 0) {
      st.redBusy[slot] = true;
      const b = st.redRead[slot];
      b.mapAsync(GPUMapMode.READ).then(() => {
        const u = new Uint32Array(b.getMappedRange().slice(0)); b.unmap(); st.redBusy[slot] = false;
        if (!u[0]) return;
        const f = new Float32Array(new Uint32Array([u[0], 0x7F800000 - u[1]]).buffer);
        st.measure = { n: NEAR / f[0], f: f[1] > 0 ? NEAR / f[1] : Infinity };
      }).catch(() => { st.redBusy[slot] = false; });
    }
    if (st.capJob && !st.capJob.sent) { st.capJob.sent = true; this.stereoCaptureRead(st.capJob); }
  }

  /** Testes: captura os dois olhos (tamanho do canvas, RGBA), o resultado final e a profundidade d de cada olho (amostra 0; −d na água). */
  captureStereo() {
    if (!this.st || this.stereo === 'off') return Promise.reject(new Error('3D desligado'));
    return new Promise((resolve, reject) => { this.st.capture = { resolve, reject }; });
  }

  stereoCaptureJob() {
    const st = this.st, d = this.device, U = GPUBufferUsage, bpr = Math.ceil(st.cw * 4 / 256) * 256, n = this.rw * this.rh * 4;
    const job = { bpr, cw: st.cw, ch: st.ch, rw: this.rw, rh: this.rh, info: { ...st.info },
      eye: [0, 1].map(() => d.createBuffer({ size: bpr * st.ch, usage: U.COPY_DST | U.MAP_READ })),
      out: d.createBuffer({ size: bpr * st.ch, usage: U.COPY_DST | U.MAP_READ }),
      outTex: d.createTexture({ size: [st.cw, st.ch], format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }),
      depth: [0, 1].map(() => d.createBuffer({ size: n, usage: U.STORAGE | U.COPY_SRC })), depthRead: [0, 1].map(() => d.createBuffer({ size: n, usage: U.COPY_DST | U.MAP_READ })) };
    job.bgDepth = [0, 1].map((k) => d.createBindGroup({ layout: st.copyDepthPipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: st.globals[k] } }, { binding: 1, resource: st.depthView }, { binding: 3, resource: { buffer: job.depth[k] } }] }));
    st.capJob = job;
    return job;
  }

  async stereoCaptureRead(job) {
    const st = this.st, { resolve, reject } = st.capture;
    try {
      const bgra = this.format.startsWith('bgra');
      const rgba = async (b) => {
        await b.mapAsync(GPUMapMode.READ);
        const src = new Uint8Array(b.getMappedRange()), o = new Uint8Array(job.cw * job.ch * 4);
        for (let y = 0; y < job.ch; y++) for (let x = 0; x < job.cw; x++) {
          const i = y * job.bpr + x * 4, j = (y * job.cw + x) * 4;
          o[j] = src[i + (bgra ? 2 : 0)]; o[j + 1] = src[i + 1]; o[j + 2] = src[i + (bgra ? 0 : 2)]; o[j + 3] = src[i + 3];
        }
        b.unmap(); b.destroy(); return o;
      };
      const [left, right, out] = [await rgba(job.eye[0]), await rgba(job.eye[1]), await rgba(job.out)];
      const depth = [];
      for (const b of job.depthRead) { await b.mapAsync(GPUMapMode.READ); depth.push(new Float32Array(b.getMappedRange().slice(0))); b.unmap(); }
      for (const b of [...job.depth, ...job.depthRead]) b.destroy(); job.outTex.destroy();
      resolve({ w: job.cw, h: job.ch, rw: job.rw, rh: job.rh, left, right, out, depth, near: NEAR, info: job.info, backend: 'webgpu' });
    } catch (e) { reject(e); }
    st.capture = null; st.capJob = null;
  }

  /** Parâmetros do par do último quadro (testes e HUD de desempenho). */
  get stereoInfo() { return this.st && this.stereo !== 'off' ? this.st.info : null; }
}
