# Headless Blender kit builder for buildings.kit-gen:
#   blender -b --factory-startup --python tools/buildings/kit_gen.py -- <parts.json>
# parts.json (written by factory-core/buildings/capabilities.mjs): {grid, materials:{slot:{color,roughness,metallic}},
#   modules:[{module, file, nodes:[{name, parts:[box|prism]}]}]}. Each module becomes one GLB holding one object per node
# (LOD0..2 and a "-convcolonly" collision box). Geometry is in glTF space (metres, Y up, facade faces +Z); it is rotated into
# Blender's Z-up frame here and the glTF exporter rotates it back. UVs follow the same rule as glb.mjs: project on the
# dominant normal axis, 1 UV unit = grid metres. Prints one line "GF_JSON {...}".
import sys, os, json
import bpy, bmesh

ORDER = ['brick', 'stucco', 'stone', 'wood', 'glass', 'iron', 'slate']


def to_blender(p):  # glTF (x, y up, z) -> Blender (x, -z, y)
    return (p[0], -p[2], p[1])


def to_xyz(axis, a, b, t):
    return (t, a, b) if axis == 'x' else (b, t, a) if axis == 'y' else (a, b, t)


def part_faces(part):
    """Faces as lists of points (CCW seen from outside), glTF space. Mirrors partFaces() in glb.mjs."""
    if part['t'] == 'box':
        (x0, y0, z0), (x1, y1, z1) = part['a'], part['b']
        skip = set(filter(None, str(part.get('skip', '')).split(',')))
        F = {
            'x-': [(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], 'x+': [(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)],
            'y-': [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], 'y+': [(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)],
            'z-': [(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], 'z+': [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
        }
        return [F[k] for k in ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'] if k not in skip]
    poly = [tuple(p) for p in part['poly']]
    area = sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly)))
    if area < 0:
        poly.reverse()
    lo, hi, ax = min(part['from'], part['to']), max(part['from'], part['to']), part['axis']
    faces = [[to_xyz(ax, a, b, hi) for a, b in poly], [to_xyz(ax, a, b, lo) for a, b in reversed(poly)]]
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        faces.append([to_xyz(ax, a[0], a[1], lo), to_xyz(ax, b[0], b[1], lo), to_xyz(ax, b[0], b[1], hi), to_xyz(ax, a[0], a[1], hi)])
    return faces


def newell(pts):
    n = [0.0, 0.0, 0.0]
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1])
    l = (n[0] ** 2 + n[1] ** 2 + n[2] ** 2) ** 0.5
    return [c / l for c in n] if l > 1e-12 else None


def uv_for(p, n, g):  # same rule as uvFor() in glb.mjs; Blender's v axis is up, the exporter flips it
    ax, ay, az = abs(n[0]), abs(n[1]), abs(n[2])
    if ax >= ay and ax >= az:
        return ((-p[2] if n[0] > 0 else p[2]) / g, p[1] / g)
    if ay >= az:
        return (p[0] / g, (-p[2] if n[1] > 0 else p[2]) / g)
    return ((p[0] if n[2] > 0 else -p[0]) / g, p[1] / g)


def make_materials(spec):
    mats = {}
    for name in ORDER:
        m = spec['materials'][name]
        mat = bpy.data.materials.new(name)
        try:
            if mat.node_tree is None:
                mat.use_nodes = True
        except AttributeError:
            pass
        bsdf = mat.node_tree.nodes.get('Principled BSDF') if mat.node_tree else None
        if bsdf:
            bsdf.inputs['Base Color'].default_value = m['color']
            bsdf.inputs['Roughness'].default_value = m['roughness']
            bsdf.inputs['Metallic'].default_value = m['metallic']
        mat.diffuse_color = m['color']
        mats[name] = mat
    return mats


def build_object(node, mats, g):
    me = bpy.data.meshes.new(node['name'])
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    used = [s for s in ORDER if any(p['m'] == s for p in node['parts'])]
    for part in node['parts']:
        for pts in part_faces(part):
            n = newell(pts)
            if n is None:
                continue
            verts = [bm.verts.new(to_blender(p)) for p in pts]
            try:
                f = bm.faces.new(verts)
            except ValueError:
                continue
            f.material_index = used.index(part['m'])
            f.smooth = False
            for loop, p in zip(f.loops, pts):
                loop[uv].uv = uv_for(p, n, g)
    bm.to_mesh(me)
    bm.free()
    for s in used:
        me.materials.append(mats[s])
    ob = bpy.data.objects.new(node['name'], me)
    bpy.context.scene.collection.objects.link(ob)
    return ob, len(me.polygons)


def export(path, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(argv) != 1:
        print('usage: blender -b --python kit_gen.py -- <parts.json>', file=sys.stderr)
        sys.exit(2)
    spec = json.load(open(argv[0], encoding='utf8'))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = make_materials(spec)
    files, errors = {}, []
    for mod in spec['modules']:
        objs, faces = [], 0
        try:
            for node in mod['nodes']:
                ob, nf = build_object(node, mats, spec['grid'])
                objs.append(ob); faces += nf
            export(mod['file'], objs)
            files[mod['file']] = {'module': mod['module'], 'nodes': len(objs), 'faces': faces, 'bytes': os.path.getsize(mod['file'])}
        except Exception as e:  # report per module, keep going
            errors.append(f"{mod['module']}: {e}")
        for o in objs:
            me = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.meshes.remove(me)
    print('GF_JSON ' + json.dumps({'blender': bpy.app.version_string, 'files': files, 'errors': errors}))


main()
