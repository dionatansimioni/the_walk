# Créditos e licenças dos dados

- **Relevo** — swissALTI3D, © swisstopo (Escritório Federal de Topografia da Suíça). Dados abertos (OGD), uso livre com indicação da fonte.
- **Imagem aérea** — swissIMAGE, © swisstopo. Dados abertos (OGD), uso livre com indicação da fonte.
- Região: Zermatt / Matterhorn (Suíça). Processamento: `tools/fetch_swiss.py` e `tools/build_world.py`.

Fonte: https://www.swisstopo.admin.ch (termos de uso dos dados abertos: https://www.swisstopo.admin.ch/en/geodata-terms-of-use)
- **Texturas de detalhe** — ambientCG (Grass004, Gravel023, Rock030, Ground037, Wood049), CC0 1.0.
- **Ramos de abeto fotográficos** — Poly Haven, fir_sapling_medium (textura de ramilhetes), CC0 1.0.
- **Samambaia** — Poly Haven, fern_02 (malha reduzida e textura), CC0 1.0.
- **Rochedo e tronco caído** — Poly Haven, boulder_01 e dead_tree_trunk (geometria reduzida), CC0 1.0.
- **Folhas de arbusto** — Poly Haven, periwinkle_plant (recorte de textura), CC0 1.0.
- **Áudio** (Wikimedia Commons, todos CC0 1.0): "Howling wind" (Tvabutzku1234) — vento; "433589 jackthemurray stream-river-water-up-close" (jackthemurray) — água; "Walking-on-gravel-38827" — passos (retimbrados para grama, rocha, neve e mata); "Fringilla coelebs singing in Norfolk, England" (Adam Clark) — canto de tentilhão. Preparo: `tools/fetch-commons-audio.mjs` e `tools/make-audio.sh`. Insetos e respiração continuam sintetizados.

- **Grama fotográfica** (`assets/tex/grass_clumps.jpg`, `grass_blades.jpg`): recortes das texturas de Poly Haven `grass_medium_01` e `grass_medium_02` (CC0).

- **Banco de madeira** (`assets/models/bench.bin`): modelado por script no Blender (`tools/blender/make_bench.py`), com oclusão ambiente assada pelo Cycles. Obra própria do projeto; o `.blend`/`.glb` intermediário não é versionado.
- **Placa de trilha, cruzeiro e pedras de base** (`assets/models/{sign,cross,cairn}.bin`): modelados por script no Blender (`tools/blender/make_signs.py`, utilitários em `tools/blender/common.py`), com AO assada no Cycles. Obra própria do projeto.
- **Pedras soltas** (`assets/models/rock{0,1,2}.bin`): modeladas no Blender (`tools/blender/make_rocks.py`), AO assada no Cycles. Obra própria do projeto.
