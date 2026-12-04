// Material do solo alpino (procedural). Compartilhado por terreno e grama.
struct GroundMat {
  alb: vec3f,     // albedo linear
  snow: f32,      // 0..1 cobertura de neve
  grass: f32,     // 0..1 quanto pode crescer grama aqui
  rock: f32,      // 0..1 rocha exposta
  wet: f32,       // 0..1 margem molhada
}

fn groundMat(wp: vec3f, n: vec3f, tf: vec4f, dist: f32) -> GroundMat {
  let h = wp.y;
  let fine = 1.0 - smoothstep(35.0, 380.0, dist);
  let n1 = fbm2(wp.xz * 0.04);
  let n2 = mix(0.5, vnoise(wp.xz * 0.33), 1.0 - smoothstep(200.0, 900.0, dist));
  let n3 = mix(0.5, vnoise(wp.xz * 2.4), fine);
  let slope = 1.0 - n.y;

  // ---- Rocha x grama ----
  let rockBias = slope * 1.7 + (h - 2150.0) / 850.0 + (n1 - 0.5) * 0.5;
  let rock = smoothstep(0.36, 0.7, rockBias);

  let lush = vec3f(0.055, 0.105, 0.028);
  let dry = vec3f(0.150, 0.140, 0.052);
  let tundra = vec3f(0.115, 0.105, 0.062);
  var grassC = mix(lush, dry, clamp(smoothstep(0.35, 0.85, n1) * 0.55 + smoothstep(1850.0, 2350.0, h) * 0.55, 0.0, 1.0));
  grassC = mix(grassC, tundra, smoothstep(2200.0, 2650.0, h));
  grassC *= 0.78 + 0.5 * n2 + (n3 - 0.5) * 0.25;
  grassC = mix(grassC, vec3f(0.032, 0.036, 0.016), tf.z * 0.85);   // chão de floresta

  let strata = 0.5 + 0.5 * sin(h * 0.42 + n1 * 7.0 + wp.x * 0.004);
  var rockC = mix(vec3f(0.150, 0.140, 0.130), vec3f(0.300, 0.275, 0.245), clamp(n2 * 0.55 + strata * 0.45, 0.0, 1.0));
  rockC = mix(rockC, vec3f(0.075, 0.07, 0.07), smoothstep(0.5, 0.95, slope) * 0.6);
  rockC *= 0.85 + 0.3 * n3;
  let scree = smoothstep(0.25, 0.5, slope) * (1.0 - smoothstep(0.5, 0.75, slope)) * smoothstep(1900.0, 2500.0, h);
  rockC = mix(rockC, vec3f(0.34, 0.325, 0.30) * (0.8 + 0.4 * n3), scree * 0.6);

  var alb = mix(grassC, rockC, rock);

  // ---- Neve e gelo ----
  let snowline = 2680.0 - 800.0 * G.horizon.w + (n1 - 0.5) * 300.0;
  let above = smoothstep(snowline, snowline + 260.0, h + (n2 - 0.5) * 40.0);
  let hold = 1.0 - smoothstep(0.32, 0.72, slope + (n2 - 0.5) * 0.18);
  let dust = above * (1.0 - hold) * 0.28 * smoothstep(0.55, 0.9, n3 + n2 * 0.5);   // poeira nas paredes
  let snow = clamp(above * hold + dust, 0.0, 1.0);
  let snowC = mix(vec3f(0.80, 0.85, 0.93), vec3f(0.95, 0.97, 1.0), n3);
  let glacier = smoothstep(2950.0, 3150.0, h) * (1.0 - smoothstep(0.12, 0.3, slope)) * smoothstep(0.35, 0.6, n1);
  let crev = smoothstep(0.78, 0.9, abs(sin(wp.x * 0.05 + n1 * 9.0) * sin(wp.z * 0.043 - n2 * 6.0)));
  let iceC = mix(vec3f(0.42, 0.62, 0.78), vec3f(0.14, 0.30, 0.46), crev * fine);
  alb = mix(alb, mix(snowC, iceC, glacier * 0.7), snow);

  // ---- Trilha (terra batida com cascalho) ----
  let tm = tf.y * (1.0 - snow * 0.7);
  var dirt = mix(vec3f(0.285, 0.215, 0.135), vec3f(0.19, 0.15, 0.10), n2);
  dirt = mix(dirt, vec3f(0.36, 0.33, 0.29), smoothstep(0.65, 0.9, n3) * 0.6);
  alb = mix(alb, dirt, smoothstep(0.05, 0.85, tm));

  // ---- Margem do lago ----
  let dh = h - G.world.w;
  let shore = 1.0 - smoothstep(0.0, 2.2, dh);
  let pebble = mix(vec3f(0.10, 0.095, 0.085), vec3f(0.30, 0.28, 0.25), n3);
  alb = mix(alb, pebble, shore * 0.9);

  var gm: GroundMat;
  gm.alb = alb;
  gm.snow = snow;
  gm.rock = rock;
  gm.wet = shore;
  gm.grass = (1.0 - rock) * (1.0 - snow) * (1.0 - smoothstep(2250.0, 2550.0, h + (n1 - 0.5) * 120.0)) *
             (1.0 - smoothstep(0.1, 0.8, tf.y)) * (1.0 - shore) * (1.0 - tf.z * 0.75);
  return gm;
}
