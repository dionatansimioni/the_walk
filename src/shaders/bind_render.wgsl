@group(0) @binding(0) var<uniform> G: Globals;
@group(0) @binding(1) var<storage, read> terr: array<vec4f>;   // [altura, trilha, floresta, dist. trilha]
@group(0) @binding(2) var<storage, read> aux: array<vec4f>;    // [dh/dx, dh/dz, sombra, visib. do céu]
@group(0) @binding(3) var albedoTex: texture_2d<f32>;                // fotografia aérea (sRGB), com mipmaps
@group(0) @binding(4) var albedoSamp: sampler;
@group(0) @binding(5) var detTex: texture_2d_array<f32>;           // detalhe fotográfico: grama, cascalho, rocha, terra, madeira, casca
@group(0) @binding(6) var detSamp: sampler;
