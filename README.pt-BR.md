# The Walk

🇬🇧 [English](README.md) · 🇧🇷 Português

Simulação de caminhada contemplativa por uma trilha real nos Alpes suíços (Zermatt, rumo ao Riffelsee, com o Matterhorn ao fundo).
Um único `index.html` autocontido (≈ 23 MB, gzip ≈ 17 MB), **WebGPU** com **fallback WebGL2** de aparência equivalente, sem engines nem dependências em tempo de execução.

## Como jogar

Abra `dist/index.html` em um navegador moderno (gere com `npm run build`) e clique em **Começar a caminhada**.

| Tecla | Ação |
| --- | --- |
| `W A S D` / `Shift` | caminhar / passo mais rápido |
| Mouse | olhar em volta |
| `[` `]` / `P` | hora do dia / pausa |
| `C` | clima: limpo, nuvens, névoa, neve |
| `V` | câmera livre (`Q`/`E` altura, `Shift` turbo) |
| `M` / `F` / `H` | som / desempenho / esconder HUD |

**No celular/tablet** os controles de toque aparecem sozinhos (ou force com `?touch=1`): joystick flutuante na metade esquerda para caminhar, arrastar na metade direita para olhar, e botões **Correr**, **Voo** (com ▲/▼ para altura), **Mirante**, **Clima** e **☰** (menu). A tela entra em tela cheia e paisagem quando possível.

O idioma (English/Português) segue o do navegador e pode ser trocado na tela inicial (ou `?lang=en|pt`). Na tela inicial há a escolha **Gráficos**: Automático, WebGPU ou WebGL2.
Se o seu Chrome/Firefox/Vivaldi não tiver WebGPU, o modo Automático usa WebGL2 (veja `docs/ARCHITECTURE.pt-BR.md` para ativar WebGPU no Linux).

## Benchmark

Na tela inicial, **Benchmark** executa um passeio cinematográfico fixo (≈ 96 s, 6 cenas: floresta, prados floridos, sinalização, sobrevoo do vale, mirante e o Riffelsee com o Matterhorn) e mostra uma **pontuação** no final.
Abra direto com `?bench=1` (e `?gfx=gpu|gl`). A resolução interna é escolhida na tela inicial (720p, 1080p padrão, 1440p ou nativa).

- Condições fixas e determinísticas: câmera, hora do dia (10:30 → 17:30), clima e animações dependem só do tempo do passeio; resolução dinâmica desligada; a pré-carga (visita rápida a todas as cenas) não conta; o botão **Benchmark ×3** usa a mediana de três execuções.
- **Pontuação = 100 × (0,7 × FPS médio + 0,3 × FPS dos 1% piores quadros)**. Notas: Básico < 1500 ≤ Médio < 3000 ≤ Bom < 4500 ≤ Alto < 6000 ≤ Excelente.
- O navegador limita a taxa à da tela (60 Hz → ≈ 6000 pontos no máximo; 120 Hz → ≈ 12000). Compare resultados com a mesma taxa de atualização, resolução e backend.
- O resultado mostra FPS médio/mín./máx., 1% piores, tempo de quadro, GPU (quando o navegador mede), FPS por cena e um gráfico; dá para **copiar** o texto ou **baixar o JSON**. O melhor resultado fica salvo no navegador.
- Versão do teste: `BENCH_VERSION` em `src/benchmark.js` (muda se o passeio ou a fórmula mudarem; só compare a mesma versão).

## Desenvolvimento

```bash
npm install
npm test            # testes unitários (Node)
npm run build       # gera dist/index.html
npm run test:gpu    # fumaça nos dois backends (Chromium headless)
npm run test:bench  # executa o benchmark acelerado nos dois backends
npm run test:touch  # controles de toque (joystick, olhar, botões)
npm run test:audio  # decodificação e reprodução das gravações
node tools/shot.mjs nome "?gfx=gpu&nostart=1&fixed=1&trail=300,0,3&t=11" 1600 900   # captura (usa dist/)
npm run serve       # serve dist/ por HTTPS na rede local (:9443)
```

Parâmetros de URL úteis: `gfx=gpu|gl`, `pose=x,z,yaw,pitch`, `trail=i,yaw,pitch`, `t=hora`, `goto=logs|stumps|boulders0|ferns0|…,n,distância`, `nostart=1`, `fixed=1`.

## Dados e licenças

- Relevo e imagem aérea reais © **swisstopo** (swissALTI3D e swissIMAGE, dados abertos).
- Texturas **ambientCG**, modelos e texturas **Poly Haven**, gravações da **Wikimedia Commons**: todos **CC0**.
- Lista completa e origem de cada arquivo em [`CREDITS.pt-BR.md`](CREDITS.pt-BR.md). Só entram assets CC0/domínio público.

## Estrutura

Veja [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
