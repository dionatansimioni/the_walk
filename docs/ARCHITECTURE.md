# Architecture

[English](ARCHITECTURE.md) · [Português](ARCHITECTURE.pt-BR.md)

## Overview
- `src/main.js` — loading, frame loop, input, HUD, debug shortcuts (`?goto=`, `?pose=`).
- **Real world** — `src/terrain.js`/`world.js`: swissALTI3D terrain (9216 m, 3 m/texel), swissIMAGE aerial photo (`assets/world/`), the Riffelsee, and the trail and forest density derived from the data. `tools/build_world.py` generates the files.
- **Objects** — `props.js` (deterministic placement), `trees.js`/`mesh.js`/`forestfloor.js` (procedural meshes), `imported.js` (decimated CC0 and Blender meshes in `assets/models/*.bin`).
- **Textures** — `assets/tex/`: detail (ambientCG, 6 layers), normals, photographic twigs and leaves; `foliagetex.js` composes the foliage cards at load time.
- **Audio** — `audio.js`: CC0 Opus recordings (`assets/audio/`) with a synthetic fallback.
- **Touch controls** — `touch.js` (pure joystick/look maths + DOM controls); **i18n** — `i18n.js`.

## Two backends, one look
| | WebGPU (`gpu.js`, `shaders/*.wgsl`) | WebGL2 (`gl.js`, `glsl.js`) |
|---|---|---|
| Culling/instances | GPU compute | CPU |
| Grass | per-frame compute | `grassgen.js` on the CPU |
| Shadows | 2 cascades (4096², 3072²) | 2 cascades (2048²), hardware PCF |
| Foliage | alpha-to-coverage (MSAA) | same (`SAMPLE_ALPHA_TO_COVERAGE`) |
| Globals | 148-float UBO (same layout) | same |
| MSAA | 1 or 4 samples only | 1, 2 or 4 |
| 3D nearest/farthest | compute with atomics | 8×8 fragment reduction, PBO |

Every visual change must be made in **both** (WGSL shaders and the GLSL strings in `glsl.js`). In `automatic` mode the page reloads in WebGL2 if WebGPU reports validation errors in its first seconds.

### Vertex format (12 floats)
position(3), normal(3), colour(3), `sway`(1), uv(2). `sway = 10·class + sway`; classes: 0 none, 1 wood, 2 stone, 3 bark, 4 foliage (uv = 2·layer + u, v). Shaders sample the detail atlas by class (triplanar) and the foliage atlas for class 4.

### Lighting
Sun + sky/ground ambient (warm ground bounce in shadow), cascaded shadows (`shadow.js`), analytic fog with ray-marched **light shafts** in the near cascade (`shafts`), ACES + bloom + vignette + S-curve + grain in `post.wgsl`.
**Screen-space ambient occlusion** (`ssao` in post): uses only the resolved depth (WebGPU: multisampled depth texture; WebGL2: blit to a texture); 6 pairs of opposite samples measure local concavity `2z − z₁ − z₂`; the pixel radius comes from `G.lake.w` (pixels per unit at 1 m) and the near plane from `G.shadowInfo.w`.
**Sun, Moon and stars**: `sunDisc` (limb-darkened disc plus a three-scale aureole; no lens-flare pattern) and `nightSky` (twinkling star layers and Milky Way in the *celestial frame*, shooting stars, and a Moon sphere lit by the real Sun so its phase is correct) in `funcs.wgsl`/`glsl.js`; `atmosphere.js` computes the Moon position and the sky rotation (`toCelestial`). At night `sky.sunDir`/`sunCol` become the **moonlight** (cool, shadow-casting) while `trueSunDir` keeps the real Sun for the phase; `sunVis` fades the solar disc. The bloom in `post` is a 24-tap per-pixel-rotated spiral (the old 8-tap rings turned the Sun into a flower). SSAO fades out beyond ~110 m: farther away its pixel-radius concavity measure turns into grid noise.
**Cloud shadows**: `cloudShadow` in `shadow.wgsl`/`glsl.js` modulates `sunShadow` with noise drifting with the wind (strength from cloud cover). No TAA (4x MSAA covers aliasing).

## 3D (half side by side, anaglyph)
`src/stereo.js` (pure maths, tested in `tests/stereo.test.mjs`) makes two parallel off-axis eyes from the one camera: `eyeProjView` moves the view ±e/2 along the camera's right axis and shifts the projection's third column so the plane at distance C has zero parallax; the reversed-Z infinite projection is kept and depth is the same in both eyes, so the vertical disparity is zero and the sky sits at the parallax of infinity. The fit (`fitPair`, `StereoFit`) is the one of the Sparky Stereo OS viewer: e = (s + q) / (K (1/n − 1/f)) and 1/C = 1/f + s / (K e), with K the pixels per unit at distance 1, n and f the nearest and farthest distance over every pixel of both eyes, and s, q the sunk and popped limits (10 and 4 px for a screen 1920 px wide, scaled by `screen.width / 1920` and by the canvas pixels per CSS pixel; never by the window's size). Steadiness: e drops at once when something comes nearer and rises only to the smallest fit of the last second, with a 1 s time constant; C follows with the same constant inside the limits. Before the first measurement the pair is flat.
- **Once per frame for both eyes:** terrain bake, shadows (centred on the camera, the point between the eyes), simulation, clock, and the *selection*: chunk/LOD selection, model culling and grass run once with a frustum from the mid-eye point that contains both eyes (`selectionProj`, `widenPlanes`), so both eyes draw the same lists (no tuft or LOD switch in one eye only).
- **Per eye:** globals (WebGPU: one uniform buffer per eye, because `queue.writeBuffer` takes effect before the whole submit; WebGL2: the UBO is rewritten before each eye), the main pass, the post pass into an eye texture of the canvas size. Dither and grain use pixel coordinates and time, the same in both eyes, so they stay at the screen.
- **Nearest and farthest:** after each eye's main pass every depth sample is reduced (WebGPU: `stereo_reduce.wgsl`, compute with atomics into 8 bytes; WebGL2: 8×8 reduction passes on a 16-bit logarithmic code in RGBA8, both eyes folded into one texel) and read a few frames later without waiting for the GPU (a ring of mapped buffers / a PBO with a fence). The lake writes no depth: where its plane is in front, the nearest is the water and the farthest is infinity (the reflection is a virtual image behind the surface, up to the sky).
- **Dust and pollen (`motes`):** in 3D they are drawn after the sky, tested against depth without writing it (WebGPU: a copy of the model pipeline with `depthWriteEnabled: false`; WebGL2: `depthMask(false)`), so the depth the fit reads holds the scene alone. A speck nearer than the nearest point the frame's fit uses is not drawn: `particleFade` and `fadeParticles` (`src/stereo.js`) take its size smoothly to zero across the popped range (4 px on a view 1920 wide, from the settled pair's screen plane to that distance), so none stands past the popped limit and none pops in or out by its own motion (only when the measured nearest itself jumps): behind the screen a speck keeps its size, in front of it it shrinks. One pixel was too narrow: walking in the wind a speck moved up to 13 cm in depth from one frame to the next and changed more than half its size at once. In 2D they are drawn as before.
- **Final pass** (`stereo_combine.wgsl`, `STEREO_COMBINE_FS`): half side by side (each half the eye squeezed, each pair of pixels averaged) or Dubois red-cyan in linear light. The GPU time, where the browser measures it, runs from the left eye's main pass to the end of the final pass.
- **HTML over the pair:** in half side by side every overlay lives in `#ui`, squeezed into the left half, and `src/sbsui.js` keeps a live mirror of it (`#ui2`) in the right half; clicks, choices and touches on the mirror go to the originals. In 2D and anaglyph `#ui` has `display: contents`, so the page is as before.
- **Choice:** `?stereo=` > `walk.stereo` (localStorage) > off. `renderer.setStereo(mode)` creates the 3D resources the first time; a failure is shown and 3D stays off. The benchmark keeps `stereo` in its result and its best per mode (`walk.bench.best` for 2D as before, `walk.bench.best.sbs`, `walk.bench.best.anaglyph`). `tools/stereo-test.mjs` captures both eyes through `renderer.captureStereo()` and measures them.

## Enabling WebGPU on Linux
Chrome/Chromium: `chrome://flags/#enable-unsafe-webgpu` and `#enable-vulkan` (or `--enable-unsafe-webgpu --enable-features=Vulkan`), then restart. Without WebGPU the game uses WebGL2 automatically.

## External asset pipeline
1. `node tools/fetch-polyhaven.mjs <id>` / `tools/fetch-commons-audio.mjs` → `data/` (git-ignored; CC0 only).
2. `node tools/import-ph.mjs <id> <name> <tris per LOD>` decimates the mesh (meshoptimizer) into `assets/models/`.
3. `tools/make-audio.sh` trims, makes seamless loops and encodes to Opus.
4. Record the origin in `CREDITS.md` and `assets/tex/LICENSE.txt`.

## Blender objects
`tools/blender/*.py` (headless, Cycles/OptiX) → `data/blender/*.glb` (not versioned; git-ignored) → `node tools/import-glb.mjs <glb> <name> <tris-LOD0,LOD1>` → `assets/models/<name>.bin` (vertex-colour format, baked AO) → `parseModel`/`toGameMesh` in `src/main.js` (`blenderModel`). Today: bench, trail sign and loose rocks (3 variants). For a new object reuse `tools/blender/common.py` (`plank`, `rock`, `join`, `bake_ao`, `export`).

## Benchmark
`src/benchmark.js` (pure logic, tested in `tests/benchmark.test.mjs`): `buildShots(ctx)` defines 6 shots as `pose(u)` functions over the real trail and landmarks (camera always above ground); `sampleTour(shots, t)` returns pose, time of day and fade; `computeStats` computes average/min/max FPS (max = mean of the fastest 1 %), 1 % lows and the score. `src/benchui.js` draws the result and graph. In `main.js`, `startBench/benchTick/endBench` take over the camera, fix weather and time, disable dynamic resolution and record each frame time (rAF) after a preload that visits every scene. Debug parameters: `benchspeed=N` (speeds up; result flagged "unofficial"), `benchat=s` (start at second s). `tools/bench-test.mjs` runs on both backends.

## Breeze and living air
`breeze.js` gives one global gust value (`breezeStrength`, deterministic in time) and the wind direction. It reaches the shaders in `G.astro.w`; `gustAt()` (funcs.wgsl / glsl.js) turns it into patches of wind travelling across the land that lean tree crowns (model VS), flutter foliage and bend grass (grass VS). `ambient.js` simulates dust/pollen (`Motes`) and wind-blown `Leaves` as dynamic instanced models (like the fauna), and `audio.js` raises the (now very soft, low-passed) wind only in gusts.

## Viewpoint experience
`main.js`: arrival coincides with sunset — `approachHour(d)` rises from 16:18 at 900 m to 18:42 at the viewpoint and `approachPull` accelerates the clock smoothly (≤ 0.12 h/s, never backwards, off with `?t=`), so it works for walkers and for flights alike; `toggleSit()` (key `E`, or tapping `#sit`) slides the camera to the seat of one of the two lake benches (`seats`, from `placeLandmarks`) and back; walking stands you up. `tools/sit-test.mjs` covers it.

## Languages
`src/i18n.js`: `en`/`pt` dictionaries, `t(key, vars)`, `applyLang()` for static HTML (`data-i18n*`). Language: `?lang=` > `walk.lang` (localStorage) > browser language. `tests/i18n.test.mjs` guarantees identical keys and `{var}` placeholders in both languages. To add a language, add an object to `STR` with the same keys. Shot names and score tiers are keys (`shotN`, `tiers`), so `benchmark.js` stays language-free.

## Tests
`npm test` (Node, 90+ tests: meshes, terrain, props, shadows, audio, imported models, touch, benchmark, i18n), `npm run test:gpu`, `npm run test:bench`, `npm run test:touch`, `npm run test:audio` and `npm run test:stereo` (Chromium).
