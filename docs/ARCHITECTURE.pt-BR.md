# Arquitetura

[English](ARCHITECTURE.md) · Português

## Visão geral
- `src/main.js` — carregamento, laço de quadro, entrada, HUD, atalhos de depuração (`?goto=`, `?pose=`).
- **Mundo real** — `src/terrain.js`/`world.js`: relevo swissALTI3D (9216 m, 3 m/texel), imagem aérea swissIMAGE (`assets/world/`), lago Riffelsee, trilha e floresta derivadas dos dados. `tools/build_world.py` gera os arquivos.
- **Objetos** — `props.js` (posicionamento determinístico), `trees.js`/`mesh.js`/`forestfloor.js` (malhas procedurais), `imported.js` (malhas CC0 reduzidas em `assets/models/*.bin`).
- **Texturas** — `assets/tex/`: detalhe (ambientCG, 6 camadas), normais, ramilhetes e folhas fotográficas; `foliagetex.js` compõe os cartões de folhagem no carregamento.
- **Áudio** — `audio.js`: gravações CC0 em Opus (`assets/audio/`) com fallback sintético.

## Dois backends, uma aparência
| | WebGPU (`gpu.js`, `shaders/*.wgsl`) | WebGL2 (`gl.js`, `glsl.js`) |
|---|---|---|
| Culling/instâncias | compute na GPU | CPU |
| Grama | compute por quadro | `grassgen.js` na CPU |
| Sombras | 2 cascatas (4096², 3072²) | 2 cascatas (2048²), PCF por hardware |
| Folhagem | alpha-to-coverage (MSAA) | idem (`SAMPLE_ALPHA_TO_COVERAGE`) |
| Globals | UBO de 148 floats (mesmo layout) | idem |
| 3D mais perto/mais longe | compute com atômicos | redução 8×8 em fragmentos, PBO |

Qualquer mudança visual deve ser feita **nos dois** (shaders WGSL e strings GLSL em `glsl.js`).

### Formato de vértice (12 floats)
posição(3), normal(3), cor(3), `sway`(1), uv(2). `sway = 10·classe + balanço`; classes: 0 nenhuma, 1 madeira, 2 pedra, 3 casca, 4 folhagem (uv = 2·camada + u, v). Os shaders amostram o atlas de detalhe conforme a classe (triplanar) e o atlas de folhagem para a classe 4.

### Iluminação
Sol + ambiente de céu/solo (reflexo quente do solo na sombra), sombras em cascata (`shadow.js`), névoa analítica com **feixes de luz** marchados na cascata próxima (`shafts`), ACES + bloom + vinheta + curva em S + grão em `post.wgsl`. **Oclusão ambiente em tela** (`ssao` no pós): usa só a profundidade resolvida (WebGPU: textura de profundidade MSAA; WebGL2: blit para textura), 6 pares de amostras opostas medem a concavidade local `2z − z₁ − z₂`; o raio em pixels vem de `G.lake.w` (px por unidade a 1 m) e o near de `G.shadowInfo.w`. **Sol, Lua e estrelas**: `sunDisc` (disco com limbo escurecido e aréola em três escalas, sem padrão de "flare") e `nightSky` (camadas de estrelas que cintilam e a Via Láctea no *referencial celeste*, estrelas cadentes e uma esfera lunar iluminada pelo Sol real, com a fase correta) em `funcs.wgsl`/`glsl.js`; `atmosphere.js` calcula a posição da Lua e a rotação do céu (`toCelestial`). À noite `sky.sunDir`/`sunCol` viram o **luar** (frio, projeta sombras) e `trueSunDir` guarda o Sol real para a fase; `sunVis` apaga o disco solar. O bloom do `post` é uma espiral de 24 amostras com rotação por pixel (os anéis de 8 amostras transformavam o Sol numa flor). O SSAO some além de ~110 m: mais longe a medida de concavidade em pixels vira ruído em grade.
**Sombras de nuvens**: `cloudShadow` em `shadow.wgsl`/`glsl.js` modula `sunShadow` com ruído que deriva com o vento (força pela cobertura de nuvens). Sem TAA (o MSAA 4x cobre o serrilhado).

## 3D (lado a lado em metade, anáglifo)
`src/stereo.js` (matemática pura, testada em `tests/stereo.test.mjs`) faz dois olhos paralelos e fora do eixo a partir da câmera única: `eyeProjView` desloca a vista ±e/2 no eixo direito da câmera e desloca a terceira coluna da projeção para que o plano à distância C tenha paralaxe zero; a projeção de Z reverso com plano distante no infinito é mantida e a profundidade é a mesma nos dois olhos, então a disparidade vertical é zero e o céu fica na paralaxe do infinito. O ajuste (`fitPair`, `StereoFit`) é o do visualizador do Sparky Stereo OS: e = (s + q) / (K (1/n − 1/f)) e 1/C = 1/f + s / (K e), com K os pixels por unidade à distância 1, n e f a distância mais perto e mais longe sobre todo pixel dos dois olhos, e s, q os limites para trás e para frente (10 e 4 px numa tela de 1920 px de largura, escalados por `screen.width / 1920` e pelos pixels do canvas por pixel CSS; nunca pelo tamanho da janela). Estabilidade: e cai na hora quando algo chega mais perto e só sobe até o menor ajuste do último segundo, com constante de tempo de 1 s; C acompanha com a mesma constante, dentro dos limites. Antes da primeira medida o par é plano.
- **Uma vez por quadro para os dois olhos:** terreno, sombras (centradas na câmera, o ponto entre os olhos), simulação, relógio e a *seleção*: chunks/LOD, culling de modelos e grama rodam uma vez com um frustum a partir do ponto entre os olhos que contém os dois (`selectionProj`, `widenPlanes`), e os dois olhos desenham as mesmas listas (nenhum tufo ou troca de LOD num olho só).
- **Por olho:** globais (WebGPU: um buffer uniforme por olho, porque `queue.writeBuffer` vale antes do submit inteiro; WebGL2: o UBO é reescrito antes de cada olho), o passe principal, o pós-processamento numa textura do olho do tamanho do canvas. O dither e o grão usam a coordenada do pixel e o tempo, iguais nos dois olhos, e ficam na tela.
- **Mais perto e mais longe:** depois do passe principal de cada olho toda amostra de profundidade é reduzida (WebGPU: `stereo_reduce.wgsl`, compute com atômicos em 8 bytes; WebGL2: passes de redução 8×8 sobre um código logarítmico de 16 bits em RGBA8, os dois olhos juntos num texel) e lida alguns quadros depois, sem esperar a GPU (um anel de buffers mapeados / um PBO com fence). O lago não escreve profundidade: onde o seu plano está na frente, o mais perto é a água e o mais longe é o infinito (o reflexo é uma imagem virtual atrás da superfície, até o céu).
- **Poeira e pólen (`motes`):** em 3D são desenhados depois do céu, testados contra a profundidade sem escrevê-la (WebGPU: uma cópia do pipeline dos modelos com `depthWriteEnabled: false`; WebGL2: `depthMask(false)`), e a profundidade que o ajuste lê guarda só a cena. Uma partícula mais perto que o ponto mais perto que o ajuste do quadro usa não é desenhada: `particleFade` e `fadeParticles` (`src/stereo.js`) levam o seu tamanho suavemente a zero ao longo do lado para fora (4 px numa vista de 1920 de largura, do plano da tela do par assentado até essa distância); nenhuma fica além do limite para fora e nenhuma surge ou some de repente pelo seu próprio movimento (só quando o próprio perto medido pula): atrás da tela a partícula guarda o seu tamanho, à frente dela encolhe. Um pixel era estreito demais: caminhando no vento, uma partícula andava até 13 cm em profundidade de um quadro ao outro e mudava mais da metade do tamanho de uma vez. Em 2D são desenhados como antes.
- **Passe final** (`stereo_combine.wgsl`, `STEREO_COMBINE_FS`): lado a lado em metade (cada metade é o olho comprimido, média de cada par de pixels) ou anáglifo vermelho-ciano de Dubois em luz linear. O tempo de GPU, onde o navegador o mede, vai do passe principal do olho esquerdo ao fim do passe final.
- **HTML sobre o par:** no lado a lado toda sobreposição fica em `#ui`, comprimida na metade esquerda, e `src/sbsui.js` mantém um espelho vivo dela (`#ui2`) na metade direita; cliques, escolhas e toques no espelho vão aos originais. Em 2D e no anáglifo `#ui` tem `display: contents` e a página é a de antes.
- **Escolha:** `?stereo=` > `walk.stereo` (localStorage) > desligado. `renderer.setStereo(mode)` cria os recursos do 3D na primeira vez; uma falha é dita na tela e o 3D fica desligado. O benchmark guarda `stereo` no resultado e o melhor por modo (`walk.bench.best` para o 2D, como antes, `walk.bench.best.sbs`, `walk.bench.best.anaglyph`). `tools/stereo-test.mjs` captura os dois olhos com `renderer.captureStereo()` e os mede.

## Ativar WebGPU no Linux
Chrome/Chromium: `chrome://flags/#enable-unsafe-webgpu` e `#enable-vulkan` (ou `--enable-unsafe-webgpu --enable-features=Vulkan`), reinicie. Sem WebGPU, o jogo usa WebGL2 automaticamente.

## Pipeline de assets externos
1. `node tools/fetch-polyhaven.mjs <id>` / `tools/fetch-commons-audio.mjs` → `data/` (ignorado pelo git; só baixa CC0).
2. `node tools/import-ph.mjs <id> <nome> <tris por LOD>` reduz a malha (meshoptimizer) para `assets/models/`.
3. `tools/make-audio.sh` recorta, faz loops sem emenda e codifica em Opus.
4. Registrar a origem em `CREDITS.md` e `assets/tex/LICENSE.txt`.

## Testes
`npm test` (Node, mais de 90 testes: malhas, terreno, props, sombras, áudio, modelos importados), `npm run test:gpu`, `npm run test:audio` e `npm run test:stereo` (Chromium).

## Fluxo de objetos modelados no Blender

`tools/blender/*.py` (headless, Cycles/OptiX) → `data/blender/*.glb` (não versionado) → `node tools/import-glb.mjs <glb> <nome> <tris-LOD0,LOD1>` → `assets/models/<nome>.bin` (formato com cor de vértice, AO assada) → `parseModel`/`toGameMesh` em `src/main.js` (`blenderModel`). Hoje: banco, placa de trilha e pedras soltas (3 variantes). Para um objeto novo: reutilize `tools/blender/common.py` (`plank`, `rock`, `join`, `bake_ao`, `export`).

## Benchmark

`src/benchmark.js` (lógica pura, testada em `tests/benchmark.test.mjs`): `buildShots(ctx)` define 6 planos como funções `pose(u)` da trilha/marcos reais (câmera sempre acima do chão); `sampleTour(shots, t)` devolve pose, hora do dia e fade; `computeStats` calcula FPS médio/mín./máx. (média do 1% mais rápido)/1% piores e a pontuação. `src/benchui.js` desenha resultado e gráfico. Em `main.js`, `startBench/benchTick/endBench` assumem a câmera, fixam clima e hora, desligam a resolução dinâmica e gravam o tempo de cada quadro (rAF) após pré-carga que visita todas as cenas. Parâmetros de depuração: `benchspeed=N` (acelera; resultado marcado "não oficial"), `benchat=s` (começa no instante s). `tools/bench-test.mjs` roda nos dois backends.

## Brisa e ar vivo
`breeze.js` dá uma rajada global (`breezeStrength`, determinística no tempo) e a direção do vento. Chega aos shaders em `G.astro.w`; `gustAt()` (funcs.wgsl / glsl.js) a transforma em manchas de vento que viajam pelo terreno e inclinam as copas (VS dos modelos), fazem a folhagem vibrar e dobram a grama (VS da grama). `ambient.js` simula poeira/pólen (`Motes`) e `Leaves` levadas pelo vento como modelos instanciados dinâmicos (como a fauna), e `audio.js` só eleva o vento (agora bem suave e filtrado) nas rajadas.

## Experiência do mirante
`main.js`: a chegada coincide com o pôr do sol — `approachHour(d)` sobe de 16h18 a 900 m até 18h42 no mirante e `approachPull` acelera o relógio com suavidade (≤ 0,12 h/s, nunca para trás, desligado com `?t=`), então vale para quem anda e para quem voa; `toggleSit()` (tecla `E` ou toque em `#sit`) leva a câmera ao assento de um dos dois bancos do lago (`seats`, de `placeLandmarks`) e de volta; andar levanta. Coberto por `tools/sit-test.mjs`.

## Idiomas
`src/i18n.js`: dicionários `en`/`pt`, `t(chave, vars)`, `applyLang()` para o HTML estático (`data-i18n*`). Idioma: `?lang=` > `walk.lang` (localStorage) > idioma do navegador. `tests/i18n.test.mjs` garante chaves e marcadores `{var}` idênticos nos dois idiomas. Para um novo idioma, adicione um objeto em `STR` com as mesmas chaves.
