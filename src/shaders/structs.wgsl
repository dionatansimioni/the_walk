// Uniformes globais compartilhados por todos os passes. Layout espelhado em gpu.js (GLOBALS_FLOATS).
struct Globals {
  viewProj: mat4x4f,
  invViewProj: mat4x4f,
  cam: vec4f,      // xyz posição da câmera, w tempo (s)
  sun: vec4f,      // xyz direção PARA o sol, w elevação (rad)
  sunCol: vec4f,   // rgb radiância do sol, w cobertura de nuvens
  zenith: vec4f,   // rgb zênite, w densidade de névoa (clima)
  horizon: vec4f,  // rgb horizonte, w neve (clima)
  ambient: vec4f,  // rgb luz ambiente do céu, w noite 0..1
  ground: vec4f,   // rgb luz refletida do chão, w vento 0..1
  screen: vec4f,   // largura, altura, 1/largura, 1/altura (px de render)
  world: vec4f,    // WORLD, N, CELL, nível da água
  misc: vec4f,     // exposição, alpenglow, escala de sombras, qualidade
  planes: array<vec4f, 6>,
  lake: vec4f,     // x, z do centro do lago, raio (m), 0
  shadowVP0: mat4x4f,   // sombras do sol: cascata próxima
  shadowVP1: mat4x4f,   // cascata distante
  shadowInfo: vec4f,    // meia-largura 0, meia-largura 1, ligado (0/1), 0
  moon: vec4f,          // xyz direção PARA a Lua, w 0
  astro: vec4f,         // cos H, sin H (rotação do céu estrelado), visibilidade do disco solar, 0
  sunTrue: vec4f,       // xyz posição real do Sol (G.sun é a direção da luz: Lua à noite)
}
