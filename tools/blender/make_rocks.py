"""Três pedras soltas (variantes de forma) para The Walk: icosfera deformada, faces planas, AO assada no Cycles.
Uso: blender -b -P tools/blender/make_rocks.py -- <dir-saida>   (gera rock0.glb, rock1.glb, rock2.glb)"""
import bpy, sys, os, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

out = sys.argv[sys.argv.index('--') + 1]
rnd = random.Random(77)
SHAPES = [((1.0, 0.85, 0.62), 0.30), ((1.15, 0.8, 0.5), 0.24), ((0.9, 0.9, 0.75), 0.34)]   # (escala xyz, rugosidade)
for i, (sz, rough) in enumerate(SHAPES):
    C.reset()
    g = rnd.uniform(0, 1)
    col = (0.27 + 0.08 * g, 0.255 + 0.075 * g, 0.235 + 0.07 * g)
    r = C.rock(f'rock{i}', (0, 0, 0.35), sz, col, 300 + i * 17, detail=4, rough=rough)
    ob = C.join([r], f'rock{i}'); C.bake_ao(ob, 0.3, 128); C.export(os.path.join(out, f'rock{i}.glb'))
print('OK')
