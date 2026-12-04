@group(0) @binding(0) var<uniform> G: Globals;
@group(0) @binding(1) var<storage, read> terr: array<vec4f>;   // [altura, trilha, floresta, dist. trilha]
@group(0) @binding(2) var<storage, read> aux: array<vec4f>;    // [dh/dx, dh/dz, sombra, visib. do céu]
@group(0) @binding(3) var albedoTex: texture_2d<f32>;                // fotografia aérea (sRGB), com mipmaps
@group(0) @binding(4) var albedoSamp: sampler;
@group(0) @binding(5) var detTex: texture_2d_array<f32>;           // detalhe fotográfico: grama, cascalho, rocha, terra, madeira, casca
@group(0) @binding(6) var detSamp: sampler;
@group(0) @binding(7) var shadowTex0: texture_depth_2d;       // sombra do sol, cascata próxima
@group(0) @binding(8) var shadowTex1: texture_depth_2d;       // cascata distante
@group(0) @binding(9) var shadowSamp: sampler_comparison;
@group(0) @binding(10) var folTex: texture_2d_array<f32>;           // cartões de folhagem (alfa): abeto, lariço, arbusto, samambaia
@group(0) @binding(11) var folSamp: sampler;
@group(0) @binding(12) var detNTex: texture_2d_array<f32>;         // normal maps de detalhe (GL), mesmas camadas de detTex
