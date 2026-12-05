"""Utilidades compartilhadas pelos scripts do Blender (headless, 5.x): tábuas bisotadas, pedras, AO assada, exportação glTF."""
import bpy, bmesh, math, random


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _finish(bm, name, c, color, rot=(0, 0, 0)):
    bm.normal_update()
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.location = c; ob.rotation_euler = rot
    me.shade_smooth()
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i, v in enumerate(me.vertices):
        ca.data[i].color = (*(color(v.co) if callable(color) else color), 1.0)
    return ob


def plank(name, c, size, color, jitter=0.012, bevel=0.012, cuts=(10, 3, 3), taper=0.0, rot=None, warp=0.006):
    """Tábua = caixa subdividida, levemente empenada e bisotada. `taper` > 0 afila a ponta (+x) em seta. `color` pode ser função da posição local."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for axis, n in zip(range(3), cuts):
        edges = [e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co)[axis]) > 0.5]
        bmesh.ops.subdivide_edges(bm, edges=edges, cuts=n, use_grid_fill=True)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel / max(size), segments=2, affect='EDGES')
    w = random.uniform(-warp, warp)
    for v in bm.verts:
        if taper and v.co.x > 0.5 - taper / size[0]:
            k = (v.co.x - (0.5 - taper / size[0])) / (taper / size[0])      # 0..1 ao longo da ponta
            v.co.z *= 1.0 - 0.9 * k                                          # estreita em z (altura da tábua em Blender)
        v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
        v.co.z += math.sin(v.co.x * 2.2 + w * 90) * w + random.uniform(-jitter, jitter) * 0.12
        v.co.y += random.uniform(-jitter, jitter) * 0.1
    r = rot or (random.uniform(-0.004, 0.004), random.uniform(-0.004, 0.004), random.uniform(-0.006, 0.006))
    return _finish(bm, name, c, color, r)


def rock(name, c, size, color, seed, detail=3, rough=0.28):
    """Pedra: icosfera deformada por ruído em duas escalas, achatada e com faces planas irregulares."""
    random.seed(seed)
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1.0)
    ph = [random.uniform(0, 6.28) for _ in range(6)]
    for v in bm.verts:
        p = v.co.copy()
        n = (math.sin(p.x * 2.3 + ph[0]) * math.sin(p.y * 2.1 + ph[1]) * math.sin(p.z * 2.7 + ph[2])
             + 0.5 * math.sin(p.x * 5.1 + ph[3]) * math.sin(p.y * 4.7 + ph[4]) * math.sin(p.z * 5.3 + ph[5]))
        k = 1.0 + rough * n
        v.co = p * k
        # faces planas: "corta" a esfera por alguns planos
        for a in range(3):
            d = (ph[a] % 1.0) * 2 - 1
            nrm = (math.cos(ph[a + 3]), math.sin(ph[a + 3]) * 0.6, math.sin(ph[a]))
            dist = v.co.x * nrm[0] + v.co.y * nrm[1] + v.co.z * nrm[2]
            lim = 0.78 + 0.2 * abs(d)
            if dist > lim: v.co -= type(v.co)(nrm) * (dist - lim) * 0.85
        v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
    return _finish(bm, name, c, color, (0, 0, random.uniform(0, 6.28)))


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.active_object; ob.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def bake_ao(ob, lo=0.25, samples=256):
    """Assa oclusão ambiente (Cycles, GPU se houver) e multiplica nas cores de vértice."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try: prefs.compute_device_type = t; prefs.get_devices(); break
        except Exception: pass
    for d in prefs.devices: d.use = d.type != 'CPU'
    sc.cycles.device = 'GPU'; sc.cycles.samples = samples
    sc.world = bpy.data.worlds.new('w')
    ao = ob.data.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
    ob.data.color_attributes.active_color = ao
    sc.render.bake.target = 'VERTEX_COLORS'
    bpy.ops.object.bake(type='AO')
    col, aoa = ob.data.color_attributes['Col'], ob.data.color_attributes['AO']
    for i in range(len(ob.data.vertices)):
        a = aoa.data[i].color[0]; c = col.data[i].color; k = lo + (1 - lo) * a
        col.data[i].color = (c[0] * k, c[1] * k, c[2] * k, 1.0)
    ob.data.color_attributes.remove(aoa)
    ob.data.color_attributes.active_color = col


def export(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_vertex_color='ACTIVE', export_yup=True,
                              export_normals=True, export_texcoords=False, export_materials='NONE', export_cameras=False, export_lights=False)
