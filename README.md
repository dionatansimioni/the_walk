# The Walk

🇬🇧 English · 🇧🇷 [Português](README.pt-BR.md)

A contemplative walking simulation along a real trail in the Swiss Alps (Zermatt, towards the Riffelsee, with the Matterhorn in the background).
A single self-contained `index.html` (≈ 25 MB, gzip ≈ 17 MB), **WebGPU** with an equivalent-looking **WebGL2 fallback**, no engines and no runtime dependencies. Terrain and aerial imagery are real swisstopo open data.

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
| `M` / `F` / `H` | sound / performance / hide HUD |

**On phones and tablets** touch controls appear automatically (or force them with `?touch=1`): a floating joystick on the left half to walk, drag on the right half to look, plus **Run**, **Fly** (with ▲/▼ for height), **Lake**, **Weather** and **☰** (menu, which also has time-of-day and pause). The page goes fullscreen/landscape when the browser allows it.

The language (English/Português) follows the browser and can be changed on the start screen (or with `?lang=en|pt`). The start screen also lets you choose **Graphics**: Automatic, WebGPU or WebGL2. If your browser has no WebGPU, Automatic mode uses WebGL2 (see `docs/ARCHITECTURE.md` to enable WebGPU on Linux).

## Benchmark

**Benchmark** on the start screen runs a fixed cinematic tour (≈ 96 s, 6 scenes: spruce forest, flowering meadows, trail signs, valley flyover, viewpoint, and the Riffelsee with the Matterhorn) and shows a **score** at the end. Open it directly with `?bench=1` (and `?gfx=gpu|gl`). The internal resolution is chosen on the start screen (720p, 1080p default, 1440p or native).

- Fixed, deterministic conditions: camera, time of day (10:30 → 17:30), weather and animations depend only on the tour time; dynamic resolution is off; the preload (a quick visit to every scene) is not scored. **Benchmark ×3** runs three times and uses the median.
- **Score = 100 × (0.7 × average FPS + 0.3 × FPS of the worst 1 % of frames)**. Tiers: Basic < 1500 ≤ Medium < 3000 ≤ Good < 4500 ≤ High < 6000 ≤ Excellent.
- Browsers cap the frame rate at the display refresh rate (60 Hz → about 6000 points at most; 120 Hz → about 12000). Only compare results with the same refresh rate, resolution and backend. Run-to-run variation is around 5 %.
- The result shows average/min/max FPS, 1 % lows, frame time, GPU time (when the browser can measure it), FPS per scene and a graph; you can **copy** the text or **download** the JSON. The best result is kept in the browser.
- Test version: `BENCH_VERSION` in `src/benchmark.js` (it changes whenever the tour or the formula changes; only compare the same version).

## Development

```bash
npm install
npm test            # unit tests (Node)
npm run build       # builds dist/index.html
npm run test:gpu    # smoke test on both backends (headless Chromium)
npm run test:bench  # runs the benchmark (sped up) on both backends
npm run test:touch  # touch controls (joystick, look, buttons)
npm run test:audio  # decoding and playback of the recordings
node tools/shot.mjs name "?gfx=gpu&nostart=1&fixed=1&t=11" 1600 900   # screenshot (uses dist/)
npm run serve       # serves dist/ over HTTPS on the local network (:9443)
```

Useful URL parameters: `gfx=gpu|gl`, `lang=en|pt`, `touch=1`, `pose=x,z,yaw,pitch`, `trail=i,yaw,pitch`, `t=hour`, `goto=logs|stumps|boulders0|ferns0|…,n,distance`, `nostart=1`, `fixed=1`, `bench=1|3`.

Architecture notes: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Source code comments are mostly in Portuguese; UI text is fully translated (`src/i18n.js`).

## Data and licences

- Real terrain and aerial imagery © **swisstopo** (swissALTI3D and swissIMAGE, open data).
- Textures from **ambientCG**, models and textures from **Poly Haven**, recordings from **Wikimedia Commons**: all **CC0**. Models made in Blender are the project's own work.
- Full list and the origin of every file in [`CREDITS.md`](CREDITS.md). Only CC0 / public-domain assets are used.
