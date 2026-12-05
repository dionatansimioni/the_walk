"""Banco de madeira rústico para The Walk (Blender 5.x, headless).
Uso: blender -b -P tools/blender/make_bench.py -- <saida.glb>
Gera tábuas bisotadas, levemente irregulares, com cor desgastada por tábua e oclusão ambiente (Cycles) assada nas cores de vértice.
Eixos: Blender Z-up; o glTF exportado fica Y-up com a frente do banco em +Z (encosto em -Z), como o banco procedural do jogo."""
import bpy, bmesh, sys, random, math
from mathutils import Vector

out = sys.argv[sys.argv.index('--') + 1]
random.seed(11)
bpy.ops.wm.read_factory_settings(use_empty=True)

def plank(name, c, size, color, jitter=0.012, bevel=0.012, cuts=(10, 3, 3)):
    """Tábua = caixa subdividida, deformada de leve (empenamento), bisotada. c = centro, size = (x, y, z) em Blender."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for axis, n in zip(range(3), cuts):
        edges = [e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co)[axis]) > 0.5]
        bmesh.ops.subdivide_edges(bm, edges=edges, cuts=n, use_grid_fill=True)
    bmesh.ops.bevel(bm, geom=[e for e in bm.edges], offset=bevel / max(size) * 1.0, segments=2, affect='EDGES')
    warp = random.uniform(-0.006, 0.006)
    for v in bm.verts:
        v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
        v.co.z += math.sin(v.co.x * 2.2 + warp * 90) * warp + random.uniform(-jitter, jitter) * 0.12
        v.co.y += random.uniform(-jitter, jitter) * 0.1
    bm.normal_update()
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.location = c
    ob.rotation_euler = (random.uniform(-0.004, 0.004), random.uniform(-0.004, 0.004), random.uniform(-0.006, 0.006))
    me.shade_smooth()
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i in range(len(me.vertices)):
        ca.data[i].color = (*color, 1.0)
    return ob

W = 1.8
objs = []
def wood():
    t = random.uniform(0.0, 1.0)          # cinza-acastanhado desgastado, levemente variado
    return (0.22 + 0.10 * t, 0.15 + 0.07 * t, 0.095 + 0.045 * t)

# Assento: 4 tábuas, com vãos; encosto: 3 tábuas; pernas e travessas.
for i in range(4):
    objs.append(plank(f'seat{i}', (0, -0.15 + i * 0.1, 0.48), (W, 0.092, 0.04), wood()))
for i in range(3):
    objs.append(plank(f'back{i}', (0, 0.23, 0.72 + i * 0.13), (W, 0.035, 0.115), wood(), cuts=(10, 2, 3)))
for sx in (-0.74, 0.74):
    objs.append(plank(f'legF{sx}', (sx, -0.12, 0.23), (0.07, 0.07, 0.46), wood(), cuts=(2, 2, 6)))
    objs.append(plank(f'legB{sx}', (sx, 0.2, 0.55), (0.07, 0.07, 1.08), wood(), cuts=(2, 2, 10)))
    objs.append(plank(f'arm{sx}', (sx, 0.03, 0.46), (0.06, 0.40, 0.05), wood(), cuts=(2, 8, 2)))
objs.append(plank('rail', (0, 0.02, 0.25), (W - 0.1, 0.05, 0.05), wood(), cuts=(10, 2, 2)))

# Junta tudo numa malha só.
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
bench = bpy.context.active_object; bench.name = 'bench'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# Oclusão ambiente assada (Cycles) nas cores de vértice: sombra nas frestas, sob o assento e junto às pernas.
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
for t in ('OPTIX', 'CUDA'):
    try: prefs.compute_device_type = t; prefs.get_devices(); break
    except Exception: pass
for d in prefs.devices: d.use = d.type != 'CPU'
sc.cycles.device = 'GPU'; sc.cycles.samples = 256
sc.world = bpy.data.worlds.new('w')
ao = bench.data.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
bench.data.color_attributes.active_color = ao
sc.render.bake.target = 'VERTEX_COLORS'
bpy.ops.object.bake(type='AO')
col, aoa = bench.data.color_attributes['Col'], bench.data.color_attributes['AO']
for i in range(len(bench.data.vertices)):
    a = aoa.data[i].color[0]; c = col.data[i].color
    col.data[i].color = (c[0] * (0.25 + 0.75 * a), c[1] * (0.25 + 0.75 * a), c[2] * (0.25 + 0.75 * a), 1.0)
bench.data.color_attributes.remove(aoa)
bench.data.color_attributes.active_color = col

bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_vertex_color='ACTIVE', export_yup=True,
                          export_normals=True, export_texcoords=False, export_materials='NONE', export_cameras=False, export_lights=False)
print('TRIS', len(bench.data.polygons))
