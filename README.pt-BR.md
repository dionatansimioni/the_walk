# The Walk

🇬🇧 [English](README.md) · 🇧🇷 Português

Simulação de caminhada contemplativa por uma trilha real nos Alpes suíços (Zermatt, rumo ao Riffelsee, com o Matterhorn ao fundo).
Um único `index.html` autocontido (≈ 23 MB, gzip ≈ 17 MB), **WebGPU** com **fallback WebGL2** de aparência equivalente, sem engines nem dependências em tempo de execução.

**▶ Jogue / rode o benchmark no navegador: <https://dionatansimioni.github.io/the_walk/>** (sem instalar; WebGPU recomendado, com fallback WebGL2).

## Como jogar

Abra `dist/index.html` em um navegador moderno (gere com `npm run build`) e clique em **Começar a caminhada**.

| Tecla | Ação |
| --- | --- |
| `W A S D` / `Shift` | caminhar / passo mais rápido |
| Mouse | olhar em volta |
| `[` `]` / `P` | hora do dia / pausa |
| `C` | clima: limpo, nuvens, névoa, neve |
| `V` | câmera livre (`Q`/`E` altura, `Shift` turbo) |
| `E` | sentar / levantar do banco do mirante (quando estiver perto) |
| `M` / `F` / `H` | som / desempenho / esconder HUD |

**No celular/tablet** os controles de toque aparecem sozinhos (ou force com `?touch=1`): joystick flutuante na metade esquerda para caminhar, arrastar na metade direita para olhar, e botões **Correr**, **Voo** (com ▲/▼ para altura), **Mirante**, **Clima** e **☰** (menu). A tela entra em tela cheia e paisagem quando possível.

O idioma (English/Português) segue o do navegador e pode ser trocado na tela inicial (ou `?lang=en|pt`). Na tela inicial há a escolha **Gráficos**: Automático, WebGPU ou WebGL2.
Se o seu Chrome/Firefox/Vivaldi não tiver WebGPU, o modo Automático usa WebGL2 (veja `docs/ARCHITECTURE.pt-BR.md` para ativar WebGPU no Linux).

**3D.** A tela inicial também tem a escolha **3D**: Desligado (o padrão), Lado a lado (metade) ou Anáglifo (vermelho-ciano); também `?stereo=off|sbs|anaglyph`. Ela vale na hora, sem recarregar. Lado a lado (metade) é para TVs 3D, projetores e visores no modo lado a lado: cada olho é a imagem inteira comprimida à metade da largura, o olho esquerdo à esquerda, e o HUD, os menus e os convites aparecem uma vez em cada metade, na profundidade da tela. Anáglifo é para óculos vermelho-ciano (as matrizes de mínimos quadrados de Eric Dubois, aplicadas em luz linear). Cada olho tem a sua câmera (paralelas, fora do eixo), e a profundidade se ajusta ao que se vê: o pixel mais perto fica no máximo 4 pixels à frente da tela e o mais longe (o céu, no infinito) no máximo 10 pixels atrás dela, numa tela de 1920 pixels de largura (em proporção nas outras telas; o tamanho da janela não muda isso). A poeira e o pólen no ar não decidem a profundidade: uma partícula que sai da tela encolhe ao chegar mais perto e some antes do que está mais perto na vista.

## Pôr do sol no lago

A chegada ao mirante coincide com o **pôr do sol**: quanto mais perto (a partir de ~900 m), mais o relógio é puxado suavemente até ele, mesmo que você tenha voado ou saltado até lá (o relógio é hora solar: nesta época e lugar o sol toca o horizonte por volta de 18:40). Dali o tempo segue sozinho (`[` `]` mudam, `P` pausa) até o crepúsculo e a **noite**: estrelas que cintilam e giram com as horas, a Via Láctea, estrelas cadentes ocasionais e uma **Lua** crescente gibosa com fase correta, mares e crateras, cuja luz fria projeta sombras e se reflete no lago. Pressione `E` ao lado de um dos dois bancos do mirante (ou toque no aviso, no celular) para **sentar** e só contemplar; sentado, o tempo passa um pouco mais rápido.

## Benchmark

Na tela inicial, **Benchmark** executa um passeio cinematográfico fixo (≈ 114 s, 6 cenas: floresta, prados floridos, sinalização, sobrevoo do vale, mirante e o Riffelsee com o Matterhorn) e mostra uma **pontuação** no final.
Abra direto com `?bench=1` (e `?gfx=gpu|gl`). A resolução interna é escolhida na tela inicial (720p, 1080p padrão, 1440p ou nativa).

- Condições fixas e determinísticas: câmera, hora do dia (10:30 → 21:30, terminando à noite no lago), clima e animações dependem só do tempo do passeio; resolução dinâmica desligada; a pré-carga (visita rápida a todas as cenas) não conta; o botão **Benchmark ×3** usa a mediana de três execuções.
- **Pontuação = 100 × (0,7 × FPS médio + 0,3 × FPS dos 1% piores quadros)**. Notas: Básico < 1500 ≤ Médio < 3000 ≤ Bom < 4500 ≤ Alto < 6000 ≤ Excelente.
- O navegador limita a taxa à da tela (60 Hz → ≈ 6000 pontos no máximo; 120 Hz → ≈ 12000). Compare resultados com a mesma taxa de atualização, resolução e backend.
- O resultado mostra FPS médio/mín./máx., 1% piores, tempo de quadro, GPU (quando o navegador mede), FPS por cena e um gráfico; dá para **copiar** o texto ou **baixar o JSON**. O melhor resultado fica salvo no navegador.
- O passeio roda no **modo 3D** escolhido na tela inicial (ou `?stereo=`), para comparar 2D e 3D no mesmo passeio. O resultado diz o seu modo (no cartão, no texto copiado e no JSON), o melhor resultado fica salvo por modo e o cartão mostra o melhor de cada modo. Um quadro em 3D desenha a cena duas vezes: no limite da taxa da tela, 2D e 3D podem dar a mesma pontuação com a GPU trabalhando muito mais em 3D; compare então o tempo de GPU (em 3D ele cobre os dois olhos e o passe final).
- Versão do teste: `BENCH_VERSION` em `src/benchmark.js` (muda se o passeio ou a fórmula mudarem; só compare a mesma versão).

## Por que é pesado (e por que isso o torna um bom benchmark)

The Walk não é uma cena de brinquedo: é um pedaço real de 9,2 km × 9,2 km dos Alpes desenhado em detalhe, sem engine nem truques pré-calculados escondendo o custo. Uma vista típica na floresta envolve:

- **Relevo real** — mapa de alturas de 3072² (≈ 9,4 milhões de texels a 3 m) com um shader de fragmento pesado: foto aérea, seis camadas fotográficas de detalhe em triplanar, máscaras de inclinação/rocha/neve/trilha e oclusão assada + em tela.
- **Instanciamento massivo** — cerca de 300 mil árvores (abeto, lariço e pinheiro-cembro, cada um em seis variantes de forma e três níveis de detalhe), além de samambaias, arbustos, flores, rochas, musgo e troncos; até 220 mil tufos fotográficos de grama ao redor da câmera. No WebGPU o culling e a escolha de LOD rodam na GPU (compute + desenho indireto); no WebGL2 rodam na CPU, então o mesmo passeio também estressa o JavaScript.
- **Folhagem com muito overdraw** — cartões com recorte alfa e alpha-to-coverage sob MSAA 4x, translucência à contraluz e sombras do sol.
- **Duas cascatas de sombra** (4096² e 3072² no WebGPU) refeitas conforme o sol se move, mais sombras de nuvens e feixes de luz por ray marching.
- **Um lago que faz ray marching no relevo** para o reflexo: o Matterhorn está realmente espelhado nele.
- **Pós-processamento** — oclusão ambiente em tela, bloom, tone mapping e grão de filme.
- **Grande uso de memória** — tudo (relevo, texturas, áudio, malhas) vem em um único arquivo de ≈ 25 MB decodificado na memória.

Essa combinação o torna um **teste de estresse entre dispositivos, sem instalação**: abra um link e o mesmo passeio determinístico roda em um celular, na GPU integrada de um notebook ou em uma placa de desktop, em WebGPU ou WebGL2, e você recebe um número comparável, o detalhamento por cena e o gráfico de tempo de quadro. Ele exercita taxa de preenchimento, vazão de vértices/instâncias, banda de memória e (no WebGL2) a velocidade de um núcleo da CPU ao mesmo tempo, então é bom para expor throttling térmico, drivers fracos e a diferença real entre WebGPU e WebGL2 no seu navegador.

**O que ele não é.** Não é um benchmark padronizado nem calibrado, e suas pontuações não são comparáveis com 3DMark, Unigine ou outras suítes. As pontuações só comparam com a **mesma versão do benchmark, navegador, taxa de atualização e resolução**; os navegadores limitam a taxa de quadros à da tela, então numa tela de 60 Hz a nota fica em torno de 6000 no máximo. A variação entre execuções é de cerca de 5 %: use o **Benchmark ×3** (mediana) e ignore diferenças menores que isso.

## Desenvolvimento

```bash
npm install
npm test            # testes unitários (Node)
npm run build       # gera dist/index.html
npm run test:gpu    # fumaça nos dois backends (Chromium headless)
npm run test:bench  # executa o benchmark acelerado nos dois backends
npm run test:sit    # sentar no banco do mirante, levantar, deslize do pôr do sol
npm run test:touch  # controles de toque (joystick, olhar, botões)
npm run test:audio  # decodificação e reprodução das gravações
npm run test:stereo # 3D: os dois olhos medidos contra a profundidade prevista, passes finais (nos dois backends)
node tools/shot.mjs nome "?gfx=gpu&nostart=1&fixed=1&trail=300,0,3&t=11" 1600 900   # captura (usa dist/)
npm run serve       # serve dist/ por HTTPS na rede local (:9443)
```

Parâmetros de URL úteis: `gfx=gpu|gl`, `pose=x,z,yaw,pitch`, `trail=i,yaw,pitch`, `t=hora`, `goto=logs|stumps|boulders0|ferns0|…,n,distância`, `nostart=1`, `fixed=1`, `stereo=off|sbs|anaglyph`.

## Dados e licenças

- **Código e modelos próprios do Blender: MIT** (veja [`LICENSE`](LICENSE)). Os dados de terceiros mantêm suas próprias licenças, listadas abaixo.

- Relevo e imagem aérea reais © **swisstopo** (swissALTI3D e swissIMAGE, dados abertos).
- Texturas **ambientCG**, modelos e texturas **Poly Haven**, gravações da **Wikimedia Commons**: todos **CC0**.
- Lista completa e origem de cada arquivo em [`CREDITS.pt-BR.md`](CREDITS.pt-BR.md). Só entram assets CC0/domínio público.

## Estrutura

Veja [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
