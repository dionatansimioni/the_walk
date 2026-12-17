# The Walk

🇬🇧 English · 🇧🇷 [Português](README.pt-BR.md)

A contemplative walking simulation along a real trail in the Swiss Alps (Zermatt, towards the Riffelsee, with the Matterhorn in the background).
A single self-contained `index.html` (≈ 25 MB, gzip ≈ 17 MB), **WebGPU** with an equivalent-looking **WebGL2 fallback**, no engines and no runtime dependencies. Terrain and aerial imagery are real swisstopo open data.

**▶ Play / run the benchmark in your browser: <https://dionatansimioni.github.io/the_walk/>** (no install; WebGPU recommended, WebGL2 fallback).

## How to play

Open `dist/index.html` in a modern browser (build it with `npm run build`) and click **Start walking**.

| Key | Action |
| --- | --- |
| `W A S D` / `Shift` | walk / faster pace |
| Mouse | look around |
| `[` `]` / `P` | time of day / pause |
| `C` | weather: clear, clouds, fog, snow |
| `V` | free camera (`Q`/`E` height, `Shift` turbo); leaving it lands you where you flew |
| `G` | jump to the Riffelsee viewpoint (distance is shown in the HUD) |
| `E` | sit on / stand up from a viewpoint bench (when close to one) |
| `M` / `F` / `H` | sound / performance / hide HUD |

**On phones and tablets** touch controls appear automatically (or force them with `?touch=1`): a floating joystick on the left half to walk, drag on the right half to look, plus **Run**, **Fly** (with ▲/▼ for height), **Lake**, **Weather** and **☰** (menu, which also has time-of-day and pause). The page goes fullscreen/landscape when the browser allows it.

The language (English/Português) follows the browser and can be changed on the start screen (or with `?lang=en|pt`). The start screen also lets you choose **Graphics**: Automatic, WebGPU or WebGL2. If your browser has no WebGPU, Automatic mode uses WebGL2 (see `docs/ARCHITECTURE.md` to enable WebGPU on Linux).

**3D.** The start screen also has a **3D** choice: Off (the default), Half side by side, or Anaglyph (red-cyan); also `?stereo=off|sbs|anaglyph`. It switches at once, without reloading. Half side by side is for 3D TVs, projectors and viewers set to side by side: each eye is the whole picture squeezed to half the width, the left eye on the left, and the HUD, menus and prompts appear once in each half, at the depth of the screen. Anaglyph is for red-cyan glasses (Eric Dubois's least-squares matrices, applied in linear light). Each eye has its own camera (parallel, off-axis), and the depth fits itself to what you see: the nearest pixel stands at most 4 pixels in front of the screen and the farthest (the sky, at infinity) at most 10 pixels behind it, on a screen 1920 pixels wide (in proportion on other screens; the window's size does not change it). Floating dust and pollen do not set the depth: a speck that comes out of the screen shrinks as it comes nearer and is gone before the nearest thing in view.

## Sunset at the lake

Arrival at the viewpoint coincides with **sunset**: the closer you get (from ~900 m), the more the clock is smoothly pulled towards it, even if you flew or jumped there (the clock is solar time, so the sun touches the horizon around 18:40 in this season and place). From there time flows on its own (`[` `]` change it, `P` pauses) into dusk and **night**: stars that twinkle and rotate with the hours, the Milky Way, occasional shooting stars and a waxing gibbous **Moon** with correct phase, maria and craters, whose cold light casts shadows and is mirrored in the lake. Press `E` next to one of the two benches at the viewpoint (or tap the prompt on a phone) to **sit down** and just watch; time then passes a little faster.

## Benchmark

**Benchmark** on the start screen runs a fixed cinematic tour (≈ 114 s, 6 scenes: spruce forest, flowering meadows, trail signs, valley flyover, viewpoint, and the Riffelsee with the Matterhorn) and shows a **score** at the end. Open it directly with `?bench=1` (and `?gfx=gpu|gl`). The internal resolution is chosen on the start screen (720p, 1080p default, 1440p or native).

- Fixed, deterministic conditions: camera, time of day (10:30 → 21:30: the last scene, at the lake, runs from late afternoon to night), weather and animations depend only on the tour time; dynamic resolution is off; the preload (a quick visit to every scene) is not scored. **Benchmark ×3** runs three times and uses the median.
- **Score = 100 × (0.7 × average FPS + 0.3 × FPS of the worst 1 % of frames)**. Tiers: Basic < 1500 ≤ Medium < 3000 ≤ Good < 4500 ≤ High < 6000 ≤ Excellent.
- Browsers cap the frame rate at the display refresh rate (60 Hz → about 6000 points at most; 120 Hz → about 12000). Only compare results with the same refresh rate, resolution and backend. Run-to-run variation is around 5 %.
- The result shows average/min/max FPS, 1 % lows, frame time, GPU time (when the browser can measure it), FPS per scene and a graph; you can **copy** the text or **download** the JSON. The best result is kept in the browser.
- The tour runs in the **3D mode** chosen on the start screen (or `?stereo=`), so 2D and 3D can be compared on the same tour. The result names its mode (on the card, in the copied text and in the JSON), the best result is kept per mode, and the card lists the best of each mode. A 3D frame draws the scene twice: at the refresh-rate cap 2D and 3D can score the same while the GPU works much harder in 3D, so compare the GPU time (in 3D it covers both eyes and the final pass).
- Test version: `BENCH_VERSION` in `src/benchmark.js` (it changes whenever the tour or the formula changes; only compare the same version).

## Why it is heavy (and why that makes it a handy benchmark)

The Walk is not a toy scene: it is a real 9.2 km × 9.2 km piece of the Alps drawn in full detail, with no engine or pre-baked tricks hiding the cost. A typical view in the forest involves:

- **Real terrain** — a 3072² height map (≈ 9.4 million texels at 3 m) rendered with a heavy fragment shader: aerial photo, six photographic detail layers blended triplanar, slope/rock/snow/trail masks, and baked + screen-space occlusion.
- **Massive instancing** — about 300,000 trees (spruce, larch, arolla pine, each in six shape variants and three levels of detail), plus ferns, shrubs, flowers, rocks, moss and logs; up to 220,000 photographic grass tufts around the camera. On WebGPU the culling and LOD selection run on the GPU (compute + indirect draws); on WebGL2 they run on the CPU, so the same tour also stresses JavaScript.
- **Overdraw-heavy foliage** — alpha-tested foliage cards with alpha-to-coverage under 4x MSAA, back-lit translucency and sun shadows.
- **Two cascaded shadow maps** (4096² and 3072² on WebGPU) re-rendered as the sun moves, plus moving cloud shadows and ray-marched light shafts.
- **A lake that ray-marches the terrain** for its reflection, so the Matterhorn really is mirrored in it.
- **Post-processing** — screen-space ambient occlusion, bloom, tone mapping, film grain.
- **Large memory footprint** — everything (terrain, textures, audio, meshes) ships in one ≈ 25 MB file and is decoded in memory.

That mix makes it a useful **cross-device, zero-install stress test**: open one link and the same deterministic tour runs on a phone, a laptop iGPU or a desktop GPU, on WebGPU or WebGL2, and you get a comparable number plus a per-scene breakdown and frame-time graph. It exercises fill-rate, vertex/instance throughput, memory bandwidth and (on WebGL2) single-thread CPU speed at once, so it is good at exposing thermal throttling, weak drivers and the real-world gap between WebGPU and WebGL2 on your browser.

**What it is not.** It is not a standardised or calibrated benchmark and its scores are not comparable with 3DMark, Unigine or other suites. Scores only compare across the **same benchmark version, browser, refresh rate and resolution**; browsers cap the frame rate at the display refresh rate, so on a 60 Hz screen the score tops out around 6000. Run-to-run variation is around 5 %, so use **Benchmark ×3** (median) and ignore differences smaller than that.

## Development

```bash
npm install
npm test            # unit tests (Node)
npm run build       # builds dist/index.html
npm run test:gpu    # smoke test on both backends (headless Chromium)
npm run test:bench  # runs the benchmark (sped up) on both backends
npm run test:touch  # touch controls (joystick, look, buttons)
npm run test:sit    # sitting on the viewpoint bench, standing up, sunset glide
npm run test:audio  # decoding and playback of the recordings
npm run test:stereo # 3D: both eyes measured against the predicted depth, final passes (both backends)
node tools/shot.mjs name "?gfx=gpu&nostart=1&fixed=1&t=11" 1600 900   # screenshot (uses dist/)
npm run serve       # serves dist/ over HTTPS on the local network (:9443)
```

Useful URL parameters: `gfx=gpu|gl`, `lang=en|pt`, `touch=1`, `pose=x,z,yaw,pitch`, `trail=i,yaw,pitch`, `t=hour`, `goto=logs|stumps|boulders0|ferns0|…,n,distance`, `nostart=1`, `fixed=1`, `bench=1|3`, `stereo=off|sbs|anaglyph`.

Architecture notes: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Source code comments are mostly in Portuguese; UI text is fully translated (`src/i18n.js`).

## Data and licences

- **Code and the project's own Blender models: MIT** (see [`LICENSE`](LICENSE)). Third-party data keeps its own licences, listed below.

- Real terrain and aerial imagery © **swisstopo** (swissALTI3D and swissIMAGE, open data).
- Textures from **ambientCG**, models and textures from **Poly Haven**, recordings from **Wikimedia Commons**: all **CC0**. Models made in Blender are the project's own work.
- Full list and the origin of every file in [`CREDITS.md`](CREDITS.md). Only CC0 / public-domain assets are used.
