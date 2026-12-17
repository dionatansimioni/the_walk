// Internationalisation (en / pt-BR). `t(key, vars)` looks the string up in the active language, falling back to English.
// Static HTML is translated by `applyLang()` through data-i18n (text), data-i18n-html (markup), data-i18n-title and data-i18n-aria.

export const LANGS = { en: 'English', pt: 'Português' };

export const STR = {
  en: {
    sub: 'A walk along a trail in the Swiss Alps',
    preparing: 'Preparing…',
    go: 'Start walking', resume: 'Resume',
    bench: 'Benchmark', bench3: 'Benchmark ×3', bench3Title: 'Three runs in a row; the median counts',
    keysDesktop: '<kbd>W A S D</kbd><span>walk</span><kbd>Shift</kbd><span>faster pace</span><kbd>Mouse</kbd><span>look around</span>' +
      '<kbd>[ &nbsp;]</kbd><span>time of day &nbsp;(<kbd>P</kbd> pause/resume)</span><kbd>C</kbd><span>weather: clear / clouds / fog / snow</span>' +
      '<kbd>V</kbd><span>free camera (flight): <kbd>Q</kbd>/<kbd>E</kbd> height, <kbd>Shift</kbd> turbo, mouse wheel = speed; leaving it (<kbd>V</kbd>) lands you where you flew</span>' +
      '<kbd>G</kbd><span>go straight to the lake viewpoint (the distance to it is shown in the corner)</span>' +
      '<kbd>B</kbd><span>toggle: leave flight by landing where you flew / returning to where you left</span><kbd>M</kbd><span>sound &nbsp;(<kbd>F</kbd> performance, <kbd>H</kbd> hide HUD)</span>',
    keysTouch: '<kbd>Joystick</kbd><span>touch and drag on the left half to walk</span><kbd>Drag</kbd><span>on the right half, to look around</span>' +
      '<kbd>Run</kbd><span>toggles the faster pace</span><kbd>Fly</kbd><span>free camera (▲/▼ height; leaving it lands you where you flew)</span>' +
      '<kbd>Lake</kbd><span>jump straight to the lake viewpoint</span><kbd>Weather</kbd><span>clear / clouds / fog / snow</span><kbd>☰</kbd><span>menu</span>',
    graphics: 'Graphics', gfxAuto: 'Automatic', gfxGpu: 'WebGPU (best quality)', gfxGl: 'WebGL2 (compatible)', language: 'Language',
    stereo: '3D', stereoOff: 'Off', stereoSbs: 'Half side by side', stereoAnaglyph: 'Anaglyph (red-cyan)',
    stereoUnknown: '3D mode "{v}" is unknown: 3D is off', stereoFailed: '3D could not start: {why}',
    benchRes: 'Benchmark', res720: '720p', res1080: '1080p (default)', res1440: '1440p', resNative: 'Native resolution',
    credits: 'Terrain and aerial imagery © swisstopo (Zermatt, Matterhorn) · textures from ambientCG, models and textures from Poly Haven and recordings from Wikimedia Commons, all CC0 · details in CREDITS.md',
    canvasLabel: '3D scene of the trail in the Alps',
    madeBy: 'Created by', source: 'Source code on GitHub',
    modeGl: 'Mode: WebGL2 (compatible)', modeGlWhy: ' — WebGPU unavailable: {why}', modeGpu: 'Mode: WebGPU',
    clickToEnter: 'Click to enter the trail.', tapToEnter: 'Tap to enter the trail.',
    failed: 'Could not start.',
    failedHint: '\n\nTry "WebGL2 (compatible)" in the "Graphics" selector below. To use WebGPU in Chrome (Linux), open chrome://gpu and check that "WebGPU" reads "Hardware accelerated".',
    noWebgpu: 'the browser does not expose WebGPU',
    // loading
    loadAerial: 'Reading the aerial photograph…', loadTerrain: 'Sculpting the mountains…', loadGpu: 'Preparing the GPU…', loadForest: 'Planting the forest…', ready: 'Ready.',
    // HUD / toasts
    wClear: 'Clear sky', wSparse: 'Scattered clouds', wOvercast: 'Overcast', wFog: 'Valley fog', wSnow: 'High snow', weather: 'Weather: {name}',
    soundOff: 'Sound off', soundOn: 'Sound on', timeFixed: 'Time frozen', timeRunning: 'Time running',
    landOn: 'When leaving flight: land where you flew', landBack: 'When leaving flight: return to the flight start point',
    atViewpoint: 'You are at the Riffelsee viewpoint', landed: 'Landed where you flew', noGround: 'No walkable ground nearby: back to the previous spot',
    freeCam: 'Free camera — {speed} m/s ({hint})', freeHintTouch: 'use ▲/▼ for height; Fly returns', freeHintDesk: 'mouse wheel changes speed, Shift = turbo, V returns',
    freeSpeed: 'Free camera — {speed} m/s', backOnTrail: 'Back on the trail',
    destArrived: 'Viewpoint: you have arrived', dest: 'Viewpoint {arrow} {dist}', km: '{v} km', m: '{v} m',
    compass: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
    msgLake: 'Riffelsee in sight — follow the path to the viewpoint', msgViewpoint: 'Riffelsee, 2757 m — sit down and take in the Matterhorn reflected',
    msgSunset: 'The sun sets over the Riffelsee…', sitKey: 'Press E to sit on the bench', sitTap: 'Tap to sit on the bench', standKey: 'Press E or walk to stand up · [ ] changes the time', standTap: 'Tap to stand up',
    // touch UI
    tRun: 'Run', tFly: 'Fly', tView: 'Lake', tWeather: 'Weather', tMenu: 'Menu', tUp: 'Up', tDown: 'Down',
    hourMinus: '− 1 h', hourPlus: '+ 1 h', pauseResume: 'Pause / resume',
    // benchmark
    bCancel: 'Cancel (Esc)', bPreload: 'Preparing the scene…', bRunOf: 'Run {i} of {n}', bSceneOf: 'Scene {i} of {n}', bResult: 'Result',
    bAgain: 'Run again', bCopy: 'Copy result', bJson: 'Download JSON', bBack: 'Back', bCopied: 'Result copied', bCopyFail: 'Could not copy',
    bGraphLabel: 'FPS over the tour', bUnofficial: ' · unofficial run (speed changed)',
    sAvg: 'average FPS', sMin: 'minimum FPS', sMax: 'maximum FPS', sLow: '1% low (FPS)', sFrame: 'average frame', sGpu: 'average GPU',
    bMedian: ' · median of {n} runs ({scores})', bBest: ' · local best: {v}', bNative: 'native',
    bMode: 'Mode: {mode}', bModes: 'Local best per mode', mode_off: '2D', mode_sbs: '3D half side by side', mode_anaglyph: '3D anaglyph (red-cyan)',
    shot1: 'Spruce forest', shot2: 'Flowering meadows', shot3: 'Trail signs', shot4: 'Valley flyover', shot5: 'Viewpoint', shot6: 'Riffelsee and the Matterhorn',
    tiers: ['Basic', 'Medium', 'Good', 'High', 'Excellent'],
    txtTitle: 'The Walk — Benchmark v{v}', txtScore: 'Score: {score} ({tier})', txtMedian: ' — median of {scores}',
    txtFps: 'Average FPS {avg} · min {min} · max {max} · 1% low {low}', txtMs: 'Average frame time {ms} ms', txtGpuMs: ' · GPU {ms} ms',
    txtGpu: 'GPU: {gpu}', txtShot: '  {name}: {fps} fps',
    txtMode: 'Mode: {mode}', txtModes: 'Local best per mode: {list}',
  },
  pt: {
    sub: 'Uma trilha nos Alpes suíços',
    preparing: 'Preparando…',
    go: 'Começar a caminhada', resume: 'Continuar',
    bench: 'Benchmark', bench3: 'Benchmark ×3', bench3Title: 'Três execuções seguidas; vale a mediana',
    keysDesktop: '<kbd>W A S D</kbd><span>caminhar</span><kbd>Shift</kbd><span>passo mais rápido</span><kbd>Mouse</kbd><span>olhar em volta</span>' +
      '<kbd>[ &nbsp;]</kbd><span>hora do dia &nbsp;(<kbd>P</kbd> pausa/retoma)</span><kbd>C</kbd><span>clima: limpo / nuvens / névoa / neve</span>' +
      '<kbd>V</kbd><span>câmera livre (voo): <kbd>Q</kbd>/<kbd>E</kbd> altura, <kbd>Shift</kbd> turbo, roda do mouse = velocidade; ao sair (<kbd>V</kbd>) você pousa onde voou</span>' +
      '<kbd>G</kbd><span>ir direto ao mirante do lago (a distância até ele aparece no canto da tela)</span>' +
      '<kbd>B</kbd><span>alterna: sair do voo pousando onde voou / voltando ao ponto de onde saiu</span><kbd>M</kbd><span>som &nbsp;(<kbd>F</kbd> desempenho, <kbd>H</kbd> esconder HUD)</span>',
    keysTouch: '<kbd>Joystick</kbd><span>toque e arraste na metade esquerda para caminhar</span><kbd>Arrastar</kbd><span>na metade direita, para olhar em volta</span>' +
      '<kbd>Correr</kbd><span>liga/desliga o passo rápido</span><kbd>Voo</kbd><span>câmera livre (▲/▼ altura; ao sair você pousa onde voou)</span>' +
      '<kbd>Mirante</kbd><span>vai direto ao lago</span><kbd>Clima</kbd><span>limpo / nuvens / névoa / neve</span><kbd>☰</kbd><span>menu</span>',
    graphics: 'Gráficos', gfxAuto: 'Automático', gfxGpu: 'WebGPU (melhor qualidade)', gfxGl: 'WebGL2 (compatível)', language: 'Idioma',
    stereo: '3D', stereoOff: 'Desligado', stereoSbs: 'Lado a lado (metade)', stereoAnaglyph: 'Anáglifo (vermelho-ciano)',
    stereoUnknown: 'Modo 3D "{v}" desconhecido: o 3D está desligado', stereoFailed: 'O 3D não pôde começar: {why}',
    benchRes: 'Benchmark', res720: '720p', res1080: '1080p (padrão)', res1440: '1440p', resNative: 'Resolução nativa',
    credits: 'Relevo e imagem aérea © swisstopo (Zermatt, Matterhorn) · texturas ambientCG, modelos e texturas Poly Haven e gravações da Wikimedia Commons, todos CC0 · detalhes em CREDITS.pt-BR.md',
    canvasLabel: 'Cena 3D da trilha nos Alpes',
    madeBy: 'Criado por', source: 'Código-fonte no GitHub',
    modeGl: 'Modo: WebGL2 (compatível)', modeGlWhy: ' — WebGPU indisponível: {why}', modeGpu: 'Modo: WebGPU',
    clickToEnter: 'Clique para entrar na trilha.', tapToEnter: 'Toque para entrar na trilha.',
    failed: 'Não foi possível iniciar.',
    failedHint: '\n\nTente o modo "WebGL2 (compatível)" no seletor "Gráficos" abaixo. Para usar WebGPU no Chrome (Linux), abra chrome://gpu e confira se "WebGPU" está como "Hardware accelerated".',
    noWebgpu: 'o navegador não expõe WebGPU',
    loadAerial: 'Lendo a fotografia aérea…', loadTerrain: 'Esculpindo as montanhas…', loadGpu: 'Preparando a GPU…', loadForest: 'Plantando a floresta…', ready: 'Pronto.',
    wClear: 'Céu limpo', wSparse: 'Nuvens esparsas', wOvercast: 'Encoberto', wFog: 'Névoa no vale', wSnow: 'Neve alta', weather: 'Clima: {name}',
    soundOff: 'Som desligado', soundOn: 'Som ligado', timeFixed: 'Hora fixa', timeRunning: 'Tempo correndo',
    landOn: 'Ao sair do voo: pousar onde você voou', landBack: 'Ao sair do voo: voltar ao ponto de partida do voo',
    atViewpoint: 'Você está no mirante do Riffelsee', landed: 'Pousou onde você voou', noGround: 'Sem terreno caminhável por perto: voltou ao ponto anterior',
    freeCam: 'Câmera livre — {speed} m/s ({hint})', freeHintTouch: 'use ▲/▼ para altura; Voo volta', freeHintDesk: 'roda do mouse muda a velocidade, Shift = turbo, V volta',
    freeSpeed: 'Câmera livre — {speed} m/s', backOnTrail: 'De volta à trilha',
    destArrived: 'Mirante: você chegou', dest: 'Mirante {arrow} {dist}', km: '{v} km', m: '{v} m',
    compass: ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'],
    msgLake: 'Riffelsee à vista — siga o caminho até o mirante', msgViewpoint: 'Riffelsee, 2757 m — sente-se e contemple o Matterhorn refletido',
    msgSunset: 'O sol se põe sobre o Riffelsee…', sitKey: 'Pressione E para sentar no banco', sitTap: 'Toque para sentar no banco', standKey: 'Pressione E ou ande para levantar · [ ] muda a hora', standTap: 'Toque para levantar',
    tRun: 'Correr', tFly: 'Voo', tView: 'Mirante', tWeather: 'Clima', tMenu: 'Menu', tUp: 'Subir', tDown: 'Descer',
    hourMinus: '− 1 h', hourPlus: '+ 1 h', pauseResume: 'Pausa / retomar',
    bCancel: 'Cancelar (Esc)', bPreload: 'Pré-carregando a cena…', bRunOf: 'Execução {i} de {n}', bSceneOf: 'Cena {i} de {n}', bResult: 'Resultado',
    bAgain: 'Executar de novo', bCopy: 'Copiar resultado', bJson: 'Baixar JSON', bBack: 'Voltar', bCopied: 'Resultado copiado', bCopyFail: 'Não foi possível copiar',
    bGraphLabel: 'FPS ao longo do passeio', bUnofficial: ' · execução não oficial (velocidade alterada)',
    sAvg: 'FPS médio', sMin: 'FPS mínimo', sMax: 'FPS máximo', sLow: '1% piores (FPS)', sFrame: 'quadro médio', sGpu: 'GPU média',
    bMedian: ' · mediana de {n} execuções ({scores})', bBest: ' · melhor local: {v}', bNative: 'nativa',
    bMode: 'Modo: {mode}', bModes: 'Melhor local por modo', mode_off: '2D', mode_sbs: '3D lado a lado (metade)', mode_anaglyph: '3D anáglifo (vermelho-ciano)',
    shot1: 'Floresta de abetos', shot2: 'Prados floridos', shot3: 'Sinalização', shot4: 'Sobrevoo do vale', shot5: 'Mirante', shot6: 'Riffelsee e o Matterhorn',
    tiers: ['Básico', 'Médio', 'Bom', 'Alto', 'Excelente'],
    txtTitle: 'The Walk — Benchmark v{v}', txtScore: 'Pontuação: {score} ({tier})', txtMedian: ' — mediana de {scores}',
    txtFps: 'FPS médio {avg} · mín {min} · máx {max} · 1% piores {low}', txtMs: 'Tempo de quadro médio {ms} ms', txtGpuMs: ' · GPU {ms} ms',
    txtGpu: 'GPU: {gpu}', txtShot: '  {name}: {fps} fps',
    txtMode: 'Modo: {mode}', txtModes: 'Melhor local por modo: {list}',
  },
};

/** Escolhe o idioma: ?lang=, depois a preferência salva, depois o idioma do navegador (pt* → português, resto → inglês). */
export function detectLang(search = '', stored = null, navLang = 'en') {
  // navLang pode ser uma lista (navigator.languages): vale o primeiro idioma suportado.
  const list = Array.isArray(navLang) ? navLang : [navLang];
  const q = new URLSearchParams(search).get('lang');
  if (q && STR[q]) return q;
  if (stored && STR[stored]) return stored;
  for (const l of list) { if (/^pt/i.test(l || '')) return 'pt'; if (/^en/i.test(l || '')) return 'en'; }
  return 'en';
}

let current = 'en';
export const getLang = () => current;
export function setLang(l) { current = STR[l] ? l : 'en'; if (typeof document !== 'undefined') document.documentElement.lang = current === 'pt' ? 'pt-BR' : 'en'; }

/** Texto traduzido; `{nome}` é substituído por `vars.nome`. Chave ausente → inglês → a própria chave. */
export function t(key, vars) {
  let s = STR[current][key] ?? STR.en[key] ?? key;
  if (vars && typeof s === 'string') s = s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
  return s;
}

/** Traduz o HTML estático (atributos data-i18n*). */
export function applyLang(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}
