# Credits and data licences

[English](CREDITS.md) · [Português](CREDITS.pt-BR.md)

- **Terrain** — swissALTI3D, © swisstopo (Swiss Federal Office of Topography). Open Government Data (OGD), free use with attribution.
- **Aerial imagery** — swissIMAGE, © swisstopo. Open Government Data (OGD), free use with attribution.
- Region: Zermatt / Matterhorn (Switzerland). Processing: `tools/fetch_swiss.py` and `tools/build_world.py`.

Source: https://www.swisstopo.admin.ch (open-data terms of use: https://www.swisstopo.admin.ch/en/geodata-terms-of-use)

- **Detail textures** — ambientCG (Grass004, Gravel023, Rock030, Ground037, Wood049), CC0 1.0.
- **Photographic spruce branches** — Poly Haven, fir_sapling_medium (twig texture), CC0 1.0.
- **Fern** — Poly Haven, fern_02 (decimated mesh and texture), CC0 1.0.
- **Boulder and fallen trunk** — Poly Haven, boulder_01 and dead_tree_trunk (decimated geometry), CC0 1.0.
- **Shrub leaves** — Poly Haven, periwinkle_plant (texture cut-out), CC0 1.0.
- **Audio** (Wikimedia Commons, all CC0 1.0): "Howling wind" (Tvabutzku1234) — wind; "433589 jackthemurray stream-river-water-up-close" (jackthemurray) — water; "Walking-on-gravel-38827" — footsteps (re-timbred for grass, rock, snow and forest); "Fringilla coelebs singing in Norfolk, England" (Adam Clark) — chaffinch song. Preparation: `tools/fetch-commons-audio.mjs` and `tools/make-audio.sh`. Insects and breathing are still synthesised.
- **Photographic grass** (`assets/tex/grass_clumps.jpg`, `grass_blades.jpg`): cut-outs of the Poly Haven textures `grass_medium_01` and `grass_medium_02` (CC0).
- **Wooden bench** (`assets/models/bench.bin`): modelled by script in Blender (`tools/blender/make_bench.py`), with ambient occlusion baked by Cycles. The project's own work; the intermediate `.blend`/`.glb` is not versioned.
- **Trail sign** (`assets/models/sign.bin`): modelled by script in Blender (`tools/blender/make_signs.py`, helpers in `tools/blender/common.py`), AO baked in Cycles. The project's own work.
- **Loose rocks** (`assets/models/rock{0,1,2}.bin`): modelled in Blender (`tools/blender/make_rocks.py`), AO baked in Cycles. The project's own work.
