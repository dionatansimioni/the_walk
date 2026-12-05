"""Placa de trilha suíça, cruzeiro de madeira e pedras de base para The Walk.
Uso: blender -b -P tools/blender/make_signs.py -- <dir-saida>   (gera sign.glb, cross.glb, cairn.glb)
Blender Z-up → glTF Y-up (y_blender = -z_gltf). Placas apontam para +x antes da rotação por instância."""
import bpy, sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

out = sys.argv[sys.argv.index('--') + 1]
rnd = random.Random(5)


def grey_wood(t=None):
    t = rnd.random() if t is None else t
    return (0.20 + 0.08 * t, 0.145 + 0.06 * t, 0.10 + 0.04 * t)


# ---------------- Placa ----------------
C.reset(); random.seed(21)
objs = [C.plank('post', (0, 0, 1.3), (0.13, 0.13, 2.6), grey_wood(), cuts=(2, 2, 14), bevel=0.01, warp=0.004)]
objs[0].rotation_euler = (0.006, -0.004, 0.0)
for z, yaw, ln in [(2.35, 0.2, 1.05), (2.0, -0.35, 0.9), (1.65, 0.05, 0.8)]:
    yellow = 0.9 + 0.2 * rnd.random()
    blocks = []; x = 0.08
    while x < ln - 0.25:                                  # "texto": blocos escuros em posições aleatórias
        w = rnd.uniform(0.04, 0.14); blocks.append((x, x + w)); x += w + rnd.uniform(0.04, 0.09)
    def paint(co, ln=ln, yellow=yellow, blocks=blocks):
        x = co.x + ln / 2
        if x > ln - 0.14: return (0.45, 0.04, 0.03) if int((x - (ln - 0.14)) / 0.035) % 2 == 0 else (0.62, 0.6, 0.55)   # ponta vermelha e branca
        if co.y < -0.012 and abs(co.z) < 0.045 and any(a <= x <= b for a, b in blocks): return (0.035, 0.03, 0.028)       # texto
        return (0.50 * yellow, 0.36 * yellow, 0.03)
    p = C.plank('sign', (math.cos(yaw) * ln / 2, -math.sin(yaw) * ln / 2, z), (ln, 0.035, 0.2), paint, cuts=(max(14, int(ln * 40)), 1, 3),
                bevel=0.006, taper=0.12, rot=(0, 0, yaw), warp=0.002)
    objs.append(p)
s = C.join(objs, 'sign'); C.bake_ao(s, 0.35, 128); C.export(os.path.join(out, 'sign.glb'))

# ---------------- Cruzeiro ----------------
C.reset(); random.seed(31)
wood = lambda co: grey_wood(0.5 + 0.4 * math.sin(co.z * 7.0))
objs = [C.plank('stem', (0, 0, 2.2), (0.22, 0.22, 4.4), wood, cuts=(3, 3, 22), bevel=0.02, warp=0.006),
        C.plank('arm', (0, 0, 3.4), (1.6, 0.2, 0.2), wood, cuts=(14, 3, 3), bevel=0.02, warp=0.004)]
c = C.join(objs, 'cross'); C.bake_ao(c, 0.4, 128); C.export(os.path.join(out, 'cross.glb'))

# ---------------- Pedras de base ----------------
C.reset()
objs = []
for i in range(9):
    a = i / 9 * math.tau + rnd.uniform(-0.2, 0.2)
    sz = rnd.uniform(0.55, 0.95)
    g = rnd.uniform(0.0, 1.0)
    col = (0.25 + 0.10 * g, 0.235 + 0.09 * g, 0.215 + 0.08 * g)
    objs.append(C.rock(f'r{i}', (math.cos(a) * 1.3, math.sin(a) * 1.3, 0.28), (sz, sz * rnd.uniform(0.8, 1.1), sz * 0.55), col, 100 + i))
for i in range(4):
    objs.append(C.rock(f'in{i}', (rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5), 0.45 + 0.2 * i % 2), (0.7, 0.7, 0.5), (0.3, 0.28, 0.26), 200 + i))
k = C.join(objs, 'cairn'); C.bake_ao(k, 0.3, 128); C.export(os.path.join(out, 'cairn.glb'))
print('OK')
