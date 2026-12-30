"""Sergeant Dane Halloran, callsign Anvil: the game's own player character. Rough shape, built from an empty scene.

blender -b --factory-startup --python build_marine.py -- <output dir> [mask]

mask: a preset from marine_masks.py (recluse if left out). Or one of these jobs:
  all    one picture of the six presets        mix    one picture of mixed pieces and colours
  parts  checks that all pieces fit together and writes them to marine_mask_parts.glb / .json
  rig_check, rig_pics, rig_export    the marine on the game's skeleton, see marine_rig.py
Writes marine_blockout.blend, marine_blockout.glb and review pictures. Nothing is imported: every part is made
here. Joint positions match BONES in build_slayer.py so the game's clips can be tried on it later.
Work space: Blender Z-up metres, character faces -Y, character's left = +X.
"""
import bpy, bmesh, sys, math, os
import numpy as np
from mathutils import Vector as V, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
OUT, MASK = os.path.abspath(argv[0]), (argv[1:] or ['recluse'])[0]
HERE = os.path.dirname(os.path.abspath(__file__))
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rad = math.radians

SHO, ELB, WRI = V((.235, .025, 1.585)), V((.425, .02, 1.335)), V((.575, -.165, 1.178))
HIP, KNEE, ANK = V((.115, 0, .96)), V((.125, -.03, .6)), V((.125, .035, .13))
FINGERS = {
    'index': [(.597, -.285, 1.116), (.598, -.304, 1.092), (.584, -.318, 1.066), (.577, -.329, 1.039)],
    'middle': [(.606, -.258, 1.094), (.607, -.277, 1.066), (.594, -.291, 1.042), (.581, -.306, 1.016)],
    'ring': [(.608, -.226, 1.080), (.608, -.241, 1.050), (.590, -.253, 1.025), (.577, -.264, 1.000)],
    'pinky': [(.602, -.196, 1.072), (.600, -.206, 1.046), (.589, -.216, 1.026), (.579, -.227, 1.003)],
    'thumb': [(.556, -.222, 1.176), (.526, -.262, 1.163), (.521, -.290, 1.149), (.519, -.315, 1.124)],
}


# ------------------------------------------------------------------ materials
def material(name, color, metal, rough, glow=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = metal, rough
    if glow:
        b.inputs['Emission Color'].default_value = (*color, 1)
        b.inputs['Emission Strength'].default_value = glow
    m.diffuse_color = (*color, 1)
    return m


def grimy(name, color, metal, rough, worn=False, dirt=1.0):
    """Soot in patches, streaks and corners, dust from the ground up. `worn`: the chipped version for edges."""
    m = material(name, color, metal, rough)
    T = m.node_tree; N, L = T.nodes, T.links
    b = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    pos = N.new('ShaderNodeNewGeometry').outputs['Position']

    def noise(scale, lo, hi, stretch=(1, 1, 1), detail=6):
        mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch
        L.new(pos, mp.inputs['Vector'])
        n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value, n.inputs['Detail'].default_value, n.inputs['Roughness'].default_value = scale, detail, .68
        L.new(mp.outputs[0], n.inputs['Vector'])
        return span(n.outputs[0], lo, hi)

    def span(x, lo, hi, a=0, z=1):
        n = N.new('ShaderNodeMapRange'); L.new(x, n.inputs[0])
        for i, q in enumerate((lo, hi, a, z)): n.inputs[i + 1].default_value = q
        return n.outputs[0]

    def calc(op, x, y):
        n = N.new('ShaderNodeMath'); n.operation = op
        for i, q in enumerate((x, y)):
            if isinstance(q, (int, float)): n.inputs[i].default_value = q
            else: L.new(q, n.inputs[i])
        return n.outputs[0]

    def mix(f, x, y):
        n = N.new('ShaderNodeMix'); n.data_type = 'RGBA'
        c = [i for i in n.inputs if i.type == 'RGBA']
        L.new(f, next(i for i in n.inputs if i.type == 'VALUE'))
        for i, q in zip(c, (x, y)):
            if isinstance(q, tuple): i.default_value = (*q, 1)
            else: L.new(q, i)
        return next(o for o in n.outputs if o.type == 'RGBA')

    ao = N.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = .045
    corner = calc('MULTIPLY', span(ao.outputs['AO'], .35, .9, 1, 0), .9)
    patch = calc('MULTIPLY', noise(7, .4, .66), .9 * dirt)
    streak = calc('MULTIPLY', noise(26, .48, .64, (1, 1, .1)), .8 * dirt)
    speck = calc('MULTIPLY', noise(70, .57, .64, detail=3), .7 * dirt)
    soot = calc('MAXIMUM', calc('MAXIMUM', corner, patch), calc('MAXIMUM', streak, speck))
    xyz = N.new('ShaderNodeSeparateXYZ'); L.new(pos, xyz.inputs[0])
    dust = calc('MULTIPLY', span(xyz.outputs[2], .02, .6, .85, 0), noise(12, .3, .62))
    base = color
    if worn:
        chip = noise(38, .44, .5)
        base = mix(chip, color, (.2, .19, .18))
        L.new(calc('MAXIMUM', calc('MULTIPLY', chip, .85), metal), b.inputs['Metallic'])
    out = mix(dust, mix(soot, base, (.014, .011, .008)), (.13, .085, .048))
    L.new(out, b.inputs['Base Color'])
    L.new(span(soot, 0, 1, rough, .92), b.inputs['Roughness'])
    # how much of the paint still shows, for the game to put any colour there (see bake() in marine_rig.py)
    left = calc('MULTIPLY', calc('SUBTRACT', 1, dust), calc('SUBTRACT', 1, soot))
    if worn: left = calc('MULTIPLY', left, calc('SUBTRACT', 1, chip))
    left.node.name = 'paint left'
    return m


SUIT = grimy('suit', (.022, .024, .028), 0, .85, dirt=.6)       # padded undersuit
TAN = grimy('plate', (.24, .17, .095), .1, .58)                 # painted armour
STEEL = grimy('steel', (.075, .08, .088), .75, .45)             # bare gunmetal
WEB = grimy('webbing', (.085, .062, .038), 0, .9)               # pouches, straps, soles
PAINT = grimy('team', (.012, .1, .36), .1, .55)                 # the player's colour


def lens(name, color):   # dirty glass: the glow is uneven
    m = material(name, color, 0, .35, 1.3)
    T = m.node_tree
    b = next(n for n in T.nodes if n.type == 'BSDF_PRINCIPLED')
    pos, n, r = (T.nodes.new(k) for k in ('ShaderNodeNewGeometry', 'ShaderNodeTexNoise', 'ShaderNodeMapRange'))
    n.inputs['Scale'].default_value, n.inputs['Detail'].default_value = 34, 6
    for i, q in enumerate((.36, .62, .45, 1.7)): r.inputs[i + 1].default_value = q
    T.links.new(pos.outputs['Position'], n.inputs['Vector']); T.links.new(n.outputs[0], r.inputs[0])
    T.links.new(r.outputs[0], b.inputs['Emission Strength'])
    return m


LENS = lens('lens', (1, .2, .006))
CHIPPED = {TAN: grimy('plate_edge', (.24, .17, .095), .1, .5, worn=True, dirt=.5), PAINT: grimy('team_edge', (.012, .1, .36), .1, .5, worn=True, dirt=.5),
           STEEL: grimy('steel_edge', (.12, .125, .13), .8, .38, worn=True, dirt=.4)}


# ------------------------------------------------------------------ building blocks
def add(name, verts, faces, mat, mirror=False, bevel=.006, seg=2, smooth=40):
    for sfx, sx in ((('_l', 1), ('_r', -1)) if mirror else (('', 1),)):
        bm = bmesh.new()
        vs = [bm.verts.new((v[0] * sx, v[1], v[2])) for v in verts]
        for f in faces:
            try: bm.faces.new([vs[i] for i in f])
            except ValueError: pass
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name + sfx)
        bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(name + sfx, me)
        scene.collection.objects.link(o)
        me.materials.append(mat)
        if bevel:
            b = o.modifiers.new('bevel', 'BEVEL')
            b.width, b.segments, b.limit_method, b.angle_limit = bevel, seg, 'ANGLE', rad(28)
            if mat in CHIPPED:          # paint wears off along the edges
                me.materials.append(CHIPPED[mat]); b.material = 1
        for p in me.polygons: p.use_smooth = True
        w = o.modifiers.new('normals', 'WEIGHTED_NORMAL'); w.keep_sharp = True
        e = o.modifiers.new('split', 'EDGE_SPLIT'); e.split_angle = rad(smooth)


def hull(name, pts, mat, mirror=False, sym=False, **k):
    """Solid block round a set of points; `sym` adds each point's twin across the midline."""
    if sym: pts = list(pts) + [(-p[0], p[1], p[2]) for p in pts]
    bm = bmesh.new()
    for p in {tuple(round(c, 5) for c in p) for p in pts}: bm.verts.new(p)
    r = bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[g for g in set(r['geom_interior'] + r['geom_unused']) if isinstance(g, bmesh.types.BMVert)], context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=rad(3), verts=bm.verts, edges=bm.edges)
    bm.verts.index_update()
    vs, fs = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    add(name, vs, fs, mat, mirror, **k)


def box(name, c, size, mat, rot=(0, 0, 0), taper=1, **k):
    R = Matrix.Rotation(rad(rot[2]), 3, 'Z') @ Matrix.Rotation(rad(rot[1]), 3, 'Y') @ Matrix.Rotation(rad(rot[0]), 3, 'X')
    pts = [V(c) + R @ V((x * size[0] / 2 * (taper if z > 0 else 1), y * size[1] / 2, z * size[2] / 2))
           for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    hull(name, pts, mat, **k)


def frames(path):
    out = []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        u = (V((1, 0, 0)) - t * t.x).normalized()
        v = t.cross(u)
        out.append((p, u, v if v.y > 0 else -v))
    return out


def arc(a, p):
    c, s = math.cos(a), math.sin(a)
    return math.copysign(abs(c) ** (2 / p), c), math.copysign(abs(s) ** (2 / p), s)


def loft(name, secs, mat, p=2.4, n=20, **k):
    """Closed tube through (centre, half width, half depth) sections."""
    fr = frames([V(s[0]) for s in secs])
    vs = []
    for (c, u, v), s in zip(fr, secs):
        for j in range(n):
            x, y = arc(2 * math.pi * j / n, p)
            vs.append(c + u * x * s[1] + v * y * s[2])
    fs = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(secs) - 1) for j in range(n)]
    fs += [tuple(range(n)), tuple(range((len(secs) - 1) * n, len(secs) * n))]
    add(name, vs, fs, mat, **{'bevel': 0, **k})


def shell(name, secs, a0, a1, thick, mat, p=3, n=8, **k):
    """Plate wrapped part of the way round a limb. Degrees: 0 outward, -90 front, 90 back, 180 inward."""
    fr = frames([V(s[0]) for s in secs])
    vs, m = [], n + 1
    for grow in (0, thick):
        for (c, u, v), s in zip(fr, secs):
            for j in range(m):
                x, y = arc(rad(a0 + (a1 - a0) * j / n), p)
                vs.append(c + u * x * (s[1] + grow) + v * y * (s[2] + grow))
    N, L = len(secs) * m, len(secs)
    q = lambda b, i, j: b * N + i * m + j
    fs = [(q(b, i, j), q(b, i, j + 1), q(b, i + 1, j + 1), q(b, i + 1, j)) for b in (0, 1) for i in range(L - 1) for j in range(n)]
    fs += [(q(0, i, j), q(0, i, j + 1), q(1, i, j + 1), q(1, i, j)) for i in (0, L - 1) for j in range(n)]
    fs += [(q(0, i, j), q(0, i + 1, j), q(1, i + 1, j), q(1, i, j)) for j in (0, n) for i in range(L - 1)]
    add(name, vs, fs, mat, **{'bevel': .005, **k})


def disc(name, c, axis, r, depth, mat, n=20, r2=None, **k):
    a = V(axis).normalized()
    u = a.orthogonal().normalized(); v = a.cross(u)
    vs = [V(c) + a * d + (u * math.cos(t) + v * math.sin(t)) * q for d, q in ((0, r), (depth, r2 or r)) for t in (2 * math.pi * j / n for j in range(n))]
    fs = [(j, (j + 1) % n, n + (j + 1) % n, n + j) for j in range(n)] + [tuple(range(n)), tuple(range(n, 2 * n))]
    add(name, vs, fs, mat, **{'bevel': .003, **k})


def decal(name, target, rays, mat, lift=.0035):
    """Thin strip laid on a part: `rays` is a grid (rows of (from, direction)) cast onto it."""
    from mathutils.bvhtree import BVHTree
    bpy.context.view_layer.update()
    o = bpy.data.objects[target]
    tree = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    top, low = [], []
    for row in rays:
        for a, d in row:
            d = V(d).normalized(); hit = tree.ray_cast(V(a), d)[0]
            assert hit, f'{name}: ray misses {target}'
            top.append(hit - d * lift); low.append(hit + d * .006)
    m, L = len(rays[0]), len(rays)
    N = m * L
    q = lambda b, i, j: b * N + i * m + j
    fs = [(q(b, i, j), q(b, i, j + 1), q(b, i + 1, j + 1), q(b, i + 1, j)) for b in (0, 1) for i in range(L - 1) for j in range(m - 1)]
    fs += [(q(0, i, j), q(0, i, j + 1), q(1, i, j + 1), q(1, i, j)) for i in (0, L - 1) for j in range(m - 1)]
    fs += [(q(0, i, j), q(0, i + 1, j), q(1, i + 1, j), q(1, i, j)) for j in (0, m - 1) for i in range(L - 1)]
    add(name, top + low, fs, mat, bevel=0)


def on(a, b, t): return a + (b - a) * t


# ------------------------------------------------------------------ undersuit
loft('suit_torso', [((0, .01, .88), .15, .11), ((0, .01, .97), .185, .13), ((0, .015, 1.1), .178, .128), ((0, .02, 1.25), .188, .13),
                    ((0, .03, 1.42), .215, .14), ((0, .03, 1.55), .2, .13), ((0, .03, 1.63), .12, .095)], SUIT, n=28)
loft('suit_neck', [((0, .035, 1.58), .085, .085), ((0, .02, 1.68), .07, .075), ((0, .01, 1.78), .068, .072)], SUIT)
for i in range(4): loft(f'suit_neckring{i}', [((0, .03 - i * .005, 1.635 + i * .024), .079, .083), ((0, .03 - i * .005, 1.648 + i * .024), .079, .083)], SUIT, bevel=.004)
loft('suit_arm', [(SHO + V((-.05, 0, .01)), .075, .085), (SHO, .083, .088), (on(SHO, ELB, .45), .072, .078), (on(SHO, ELB, .85), .057, .062),
                  (ELB, .056, .06), (on(ELB, WRI, .3), .06, .062), (on(ELB, WRI, .75), .046, .046), (WRI, .036, .038)], SUIT, mirror=True)
loft('suit_leg', [(HIP + V((-.01, .01, .03)), .1, .128), (on(HIP, KNEE, .25), .1, .122), (on(HIP, KNEE, .7), .083, .096), (KNEE, .07, .08),
                  (on(KNEE, ANK, .3), .077, .092), (on(KNEE, ANK, .75), .06, .068), (ANK, .054, .064)], SUIT, mirror=True)
for i in range(3):   # ribbed padding where the waist bends
    loft(f'suit_rib{i}', [((0, .016, 1.105 + i * .042), .188, .137), ((0, .016, 1.13 + i * .042), .191, .139)], SUIT, n=28, bevel=.008)

# ------------------------------------------------------------------ gloves
kn = {k: [V(q) for q in J] for k, J in FINGERS.items()}
hull('glove_palm', [WRI + V((dx, dy, dz)) for dx in (-.024, .024) for dy in (-.026, .03) for dz in (-.012, .012)]
     + [kn[f][0] + V((d, 0, 0)) for f in ('index', 'middle', 'ring', 'pinky') for d in (-.017, .014)] + [on(kn['thumb'][0], WRI, .3)], SUIT, mirror=True, bevel=.01)
for f, J in kn.items():
    r = {'thumb': .0155, 'pinky': .0115}.get(f, .0135)
    loft(f'glove_{f}', [(J[0], r * 1.1, r * 1.1), (J[1], r, r), (J[2], r * .95, r * .95), (J[3], r * .7, r * .7)], SUIT, n=10, mirror=True)
hull('glove_plate', [on(WRI, kn[f][0], t) + V((o, 0, .004)) for f in ('index', 'pinky') for t in (.45, .98) for o in (.014, .03)], STEEL, mirror=True, bevel=.004)

# ------------------------------------------------------------------ torso armour: one prow-shaped breach plate
hull('chest_plate', [(0, -.225, 1.44), (0, -.205, 1.29), (0, -.165, 1.225), (0, -.15, 1.585), (.095, -.135, 1.6), (.168, -.115, 1.55), (.186, -.09, 1.45),
                     (.158, -.098, 1.29), (.095, -.13, 1.225), (.18, -.02, 1.53), (.192, -.02, 1.43), (.162, -.02, 1.27), (.09, -.05, 1.6)], TAN, sym=True, bevel=.012)
hull('chest_brow', [(0, -.232, 1.462), (0, -.222, 1.492), (.17, -.142, 1.487), (.17, -.14, 1.457), (0, -.18, 1.48), (.17, -.1, 1.475)], STEEL, sym=True, bevel=.004)
decal('chest_stripe', 'chest_plate', [[((x, -1, 1.575 - i * .012), (0, 1, 0)) for x in (.055, .068, .082, .095)] for i in range(27)], PAINT)
hull('belly_plate', [(0, -.172, 1.2), (.125, -.145, 1.2), (.1, -.145, 1.1), (0, -.172, 1.085), (0, -.1, 1.2), (.125, -.09, 1.2), (.1, -.1, 1.09)], STEEL, sym=True, bevel=.007)
hull('back_plate', [(.13, .185, 1.57), (.19, .13, 1.54), (.196, .06, 1.44), (.162, .13, 1.27), (.08, .17, 1.25), (.15, .19, 1.42), (.18, .03, 1.54), (.17, .04, 1.28)], TAN, sym=True, bevel=.012)
shell('side_plate', [((0, .02, 1.25), .186, .14), ((0, .025, 1.4), .198, .15)], -38, 38, .008, STEEL, n=6, mirror=True)
for z in (1.29, 1.36): shell('side_strap', [((0, .022, z), .196, .15), ((0, .022, z + .025), .2, .15)], -48, 48, .008, WEB, n=6, mirror=True, bevel=.003)
# collar: open at the front so the head can look down
shell('collar', [((0, .035, 1.575), .15, .125), ((0, .04, 1.65), .135, .12), ((0, .045, 1.695), .13, .118)], -35, 215, .02, STEEL, n=20, p=2.4, bevel=.007)

hull('gorget', [(0, -.135, 1.6), (0, -.1, 1.705), (.075, -.085, 1.7), (.12, -.06, 1.6), (.115, -.02, 1.69), (.13, .03, 1.6), (0, -.06, 1.6), (.1, .0, 1.6)], STEEL, sym=True, bevel=.008)
hull('trap', [(.06, .1, 1.7), (.06, -.05, 1.67), (.2, .1, 1.63), (.2, -.06, 1.62), (.07, .14, 1.58), (.2, .13, 1.55), (.07, -.09, 1.58), (.2, -.09, 1.55)], WEB, mirror=True, bevel=.012)

# back unit: flat power pack, two vents, a stub aerial
hull('pack', [(.11, .17, 1.54), (.125, .17, 1.3), (.095, .275, 1.52), (.11, .285, 1.33), (.085, .235, 1.57), (.09, .23, 1.26)], STEEL, sym=True, bevel=.012)
for i in range(4): box(f'pack_vent{i}', (0, .285, 1.36 + i * .036), (.13, .02, .014), WEB, rot=(25, 0, 0), bevel=.003)
box('pack_light', (0, .285, 1.515), (.09, .012, .012), LENS, bevel=.002)
loft('aerial', [((.1, .2, 1.52), .008, .008), ((.104, .215, 1.72), .006, .006), ((.108, .225, 1.95), .003, .003)], SUIT, n=8)
box('radio', (-.135, -.165, 1.515), (.055, .04, .085), WEB, rot=(8, 0, -24), bevel=.005)
loft('radio_wire', [((-.135, -.17, 1.55), .005, .005), ((-.14, -.15, 1.6), .005, .005), ((-.115, -.085, 1.655), .005, .005), ((-.1, -.03, 1.7), .005, .005)], SUIT, n=6)

# ------------------------------------------------------------------ belt
shell('belt', [((0, .01, 1.03), .194, .142), ((0, .012, 1.08), .19, .14)], 0, 360, .013, WEB, n=36, p=2.4, bevel=.003)
box('buckle', (0, -.152, 1.055), (.07, .022, .05), STEEL, bevel=.005)
for i, a in enumerate((-128, -106, -60, -20, 25, 60, 120, 155, 200)):
    x, y = arc(rad(a), 2.4)
    w = .058 if i < 6 else .07
    box(f'pouch{i}', (x * .215, .01 + y * .165, 1.035), (w, .042, .078), WEB, rot=(0, 0, a + 90), bevel=.008)
    box(f'flap{i}', (x * .218, .01 + y * .168, 1.054), (w + .006, .05, .032), SUIT, rot=(0, 0, a + 90), bevel=.005)
hull('groin', [(0, -.16, 1.02), (.046, -.14, 1.02), (.028, -.13, .88), (0, -.14, .865), (.046, -.1, 1.02), (.024, -.08, .88)], TAN, sym=True, bevel=.007)

# ------------------------------------------------------------------ shoulders: squared, the left one bigger
def shoulder(name, s, grow, mat, trim):
    pts = [(.17, -.07, 1.675), (.17, .1, 1.675), (.285, -.085, 1.69), (.285, .115, 1.69), (.375, -.08, 1.6), (.375, .11, 1.6),
           (.385, -.07, 1.47), (.385, .1, 1.47), (.3, -.095, 1.48), (.3, .125, 1.48), (.2, -.09, 1.6), (.2, .12, 1.6)]
    c = V((.27, .02, 1.58))
    P = [c + (V(p) - c) * grow for p in pts]
    hull(name, [(p.x * s, p.y, p.z) for p in P], mat, bevel=.014)
    e = [c + (V(p) - c) * grow for p in ((.392, -.08, 1.455), (.392, .11, 1.455), (.392, -.08, 1.49), (.392, .11, 1.49), (.295, -.103, 1.462), (.295, .133, 1.462), (.295, -.103, 1.497), (.295, .133, 1.497))]
    hull(name + '_rim', [(p.x * s, p.y, p.z) for p in e], trim, bevel=.005)


shoulder('shoulder_l', 1, 1.12, TAN, STEEL)
shoulder('shoulder_r', -1, .97, PAINT, STEEL)
# unit number 07, painted on the big shoulder
def bar(n, y0, y1, z0, z1):
    decal('num_' + n, 'shoulder_l', [[((1, y, z), (-1, 0, 0)) for y in np.linspace(y0, y1, 5)] for z in np.linspace(z0 + .05, z1 + .05, 6)], STEEL, lift=.002)
for n, *q in (('a', -.05, -.038, 1.49, 1.59), ('b', -.002, .01, 1.49, 1.59), ('c', -.038, -.002, 1.578, 1.59), ('d', -.038, -.002, 1.49, 1.502),
              ('e', .035, .09, 1.578, 1.59), ('f', .078, .09, 1.49, 1.578)): bar(n, *q)

# ------------------------------------------------------------------ arms: covered, heavy forearm guards
shell('bicep', [(on(SHO, ELB, .4), .077, .084), (on(SHO, ELB, .78), .066, .073)], -120, 120, .013, STEEL, mirror=True)
disc('elbow', ELB + V((.045, .035, 0)), (.7, .7, 0), .042, .028, TAN, n=8, r2=.028, mirror=True, bevel=.005)
FA = [(on(ELB, WRI, .27), .061, .064), (on(ELB, WRI, .5), .063, .065), (on(ELB, WRI, .9), .049, .052)]
shell('forearm', FA, 0, 360, .017, TAN, n=28, p=2.6, mirror=True, bevel=.008)
shell('forearm_cuff', [(on(ELB, WRI, .84), .069, .072), (on(ELB, WRI, .95), .064, .067)], 0, 360, .008, STEEL, n=28, p=2.6, mirror=True)
shell('forearm_band', [(on(ELB, WRI, .36), .0782, .081), (on(ELB, WRI, .46), .079, .082)], 0, 360, .004, PAINT, n=28, p=2.6, mirror=True, bevel=.002)

# ------------------------------------------------------------------ legs
shell('thigh', [(on(HIP, KNEE, .17), .1, .12), (on(HIP, KNEE, .45), .095, .112), (on(HIP, KNEE, .74), .083, .096)], -104, 52, .02, TAN, n=14, p=2.4, mirror=True, bevel=.009)
shell('thigh_low', [(on(HIP, KNEE, .6), .092, .106), (on(HIP, KNEE, .83), .08, .094)], -102, 20, .028, STEEL, n=12, p=2.4, mirror=True, bevel=.007)
shell('thigh_mark', [(on(HIP, KNEE, .23), .1185, .1385), (on(HIP, KNEE, .29), .1175, .1372)], -60, 40, .004, PAINT, n=10, p=2.4, mirror=True, bevel=0)
shell('thigh_strap', [(on(HIP, KNEE, .5), .094, .112), (on(HIP, KNEE, .57), .092, .108)], 0, 360, .005, WEB, n=24, mirror=True, bevel=.002)
hull('knee', [KNEE + V((p[0] * 1.04, p[1] * 1.2, p[2] * 1.15)) for p in ((-.055, -.075, .07), (.055, -.075, .07), (-.07, -.07, -.01), (.07, -.07, -.01), (-.035, -.115, .04), (.035, -.115, .04), (-.04, -.112, -.03),
                                    (.04, -.112, -.03), (-.045, -.07, -.085), (.045, -.07, -.085), (-.07, -.02, .01), (.07, -.02, .01))], STEEL, mirror=True, bevel=.009)
shell('shin', [(on(KNEE, ANK, .19), .077, .092), (on(KNEE, ANK, .42), .076, .093), (on(KNEE, ANK, .9), .068, .078)], -170, -10, .024, TAN, n=12, p=2.5, mirror=True, bevel=.01)
hull('shin_ridge', [(x, y, z) for x, y, z in ((.1, -.135, .5), (.15, -.135, .5), (.108, -.158, .42), (.142, -.158, .42), (.112, -.09, .2), (.138, -.09, .2), (.1, -.09, .5), (.15, -.09, .5), (.112, -.05, .2), (.138, -.05, .2))], STEEL, mirror=True, bevel=.006)
shell('calf', [(on(KNEE, ANK, .32), .079, .094), (on(KNEE, ANK, .48), .078, .096), (on(KNEE, ANK, .85), .064, .074)], 0, 180, .016, STEEL, n=12, p=2.5, mirror=True, bevel=.008)
box('sidearm', (-.232, .0, .83), (.045, .095, .17), WEB, rot=(4, 0, 0), bevel=.01)
box('sidearm_grip', (-.235, .035, .925), (.03, .042, .075), SUIT, rot=(-20, 0, 0), bevel=.007)
# boots
hull('boot', [(.127 + (x - .127) * 1.17, y * 1.08, z * 1.08) for x, y, z in ((.07, .1, .03), (.18, .1, .03), (.068, -.1, .03), (.192, -.1, .03), (.085, -.2, .03), (.172, -.2, .03), (.088, -.2, .065), (.17, -.2, .065),
              (.075, -.1, .105), (.183, -.1, .105), (.075, -.01, .18), (.178, -.01, .18), (.08, .1, .18), (.172, .1, .18))], SUIT, mirror=True, bevel=.012)
hull('boot_sole', [(.127 + (x - .127) * 1.17, y * 1.08, z) for z in (0, .034) for x, y in ((.064, .112), (.186, .112), (.06, -.1), (.2, -.1), (.082, -.215), (.176, -.215))], WEB, mirror=True, bevel=.006)
hull('boot_toe', [(.127 + (x - .127) * 1.2, y * 1.09, z * 1.1) for x, y, z in ((.078, -.13, .035), (.186, -.13, .035), (.084, -.212, .035), (.174, -.212, .035), (.09, -.208, .068), (.168, -.208, .068), (.08, -.125, .108), (.181, -.125, .108))], STEEL, mirror=True, bevel=.008)
shell('boot_cuff', [((.125, .035, .165), .07, .08), ((.125, .035, .2), .07, .08)], 0, 360, .014, WEB, n=20, mirror=True, bevel=.004)

before_helmet = set(scene.objects)
# ------------------------------------------------------------------ sealed helmet
exec(open(os.path.join(HERE, 'marine_masks.py')).read())
if MASK == 'rig_export': build_all()
else: build_helmet(MASK if MASK in PRESETS else DEFAULT)

# ------------------------------------------------------------------ numbers, files
if MASK.startswith('rig_'): exec(open(os.path.join(HERE, 'marine_rig.py')).read())
if MASK == 'rig_check': sys.exit()
if MASK == 'rig_export':
    bpy.ops.export_scene.gltf(filepath=f'{GAME}/marine_player.glb', export_animation_mode='ACTIONS', export_yup=True, export_force_sampling=True,
                              export_optimize_animation_size=True, export_attributes=True, export_extras=True, export_influence_nb=4, export_morph=False, export_image_format='WEBP', export_image_quality=88)
    print('MARINE EXPORTED', len(CLIPS), 'moves')
    sys.exit()
if MASK == 'parts':
    export_parts()
    sys.exit()
dg = bpy.context.evaluated_depsgraph_get()
tris, lo, hi = 0, V((9, 9, 9)), V((-9, -9, -9))
for o in scene.objects:
    if o.type != 'MESH': continue
    me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); tris += len(me.loop_triangles)
    for v in me.vertices:
        for a in range(3): lo[a], hi[a] = min(lo[a], v.co[a]), max(hi[a], v.co[a])
print('MARINE objects', len(scene.objects), 'tris', tris, 'size', [round(hi[a] - lo[a], 3) for a in range(3)])
if MASK in PRESETS: bpy.ops.export_scene.gltf(filepath=f'{OUT}/marine_blockout.glb', export_apply=True)

# ------------------------------------------------------------------ pictures
def light(name, at, size, power, color, to=(0, 0, 1.2)):
    d = bpy.data.lights.new(name, 'AREA'); d.size, d.energy, d.color = size, power, color
    o = bpy.data.objects.new(name, d); scene.collection.objects.link(o)
    o.location = at; o.rotation_euler = (V(to) - V(at)).to_track_quat('-Z', 'Y').to_euler()
    return o


lamps = bpy.data.objects.new('light_rig', None); scene.collection.objects.link(lamps)
for l in (light('key', (-2.2, -3, 3.4), 1.5, 260, (1, .95, .88)), light('fill', (3, -2.4, 1.6), 2.5, 90, (.75, .85, 1)), light('rim', (1.6, 2.8, 3), 1.2, 260, (1, .75, .55))): l.parent = lamps
w = scene.world = bpy.data.worlds.new('w'); w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs[0].default_value, bg.inputs[1].default_value = (.16, .17, .19, 1), 1
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
if MASK in PRESETS: bpy.ops.wm.save_as_mainfile(filepath=f'{OUT}/marine_blockout.blend')
scene.render.engine = 'BLENDER_EEVEE'      # seconds instead of minutes, good enough to judge a shape
scene.eevee.taa_render_samples = 24
scene.view_settings.view_transform = 'Standard'     # keeps the eye colour; the default washes it out


def shot(yaw, target, dist, lens, size):
    """yaw 0 = from the front, 90 = from the character's left"""
    a = rad(yaw); t = V(target)
    cam.location = t + V((math.sin(a) * dist, -math.cos(a) * dist, dist * .06))
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens; lamps.rotation_euler.z = a
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.filepath = f'{OUT}/_tmp_{MASK}.png'
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(scene.render.filepath, check_existing=False)
    A = np.array(im.pixels[:], dtype=np.float32).reshape(size[1], size[0], 4)
    bpy.data.images.remove(im); os.remove(scene.render.filepath)
    return A


def sheet(name, shots):
    A = np.concatenate(shots, 1)
    im = bpy.data.images.new(name, A.shape[1], A.shape[0]); im.pixels = A.ravel()
    im.filepath_raw = f'{OUT}/{name}.png'; im.file_format = 'PNG'; im.save()


def caption(text):
    c = bpy.data.curves.new('caption', 'FONT'); c.body, c.size, c.align_x = text, .024, 'CENTER'
    o = bpy.data.objects.new('caption', c); scene.collection.objects.link(o)
    c.materials.append(material('caption', (1, 1, 1), 0, 1, 1))
    o.parent = cam; o.location = (0, -.155, -2)
    return o


if MASK in ('rig_pics', 'rig_worst'):
    # a plain block stands in for the gun
    box('gun_block', (0, -.6, 1.4), (.05, .9, .09), WEB, bevel=.006)
    g = bpy.data.objects['gun_block']
    g.vertex_groups.new(name='gun').add(range(len(g.data.vertices)), 1, 'REPLACE')
    g.parent = rig; g.modifiers.new('rig', 'ARMATURE').object = rig
    rows = [[], []]
    WORST = [('saw', .0, 30, 0), ('saw', .2, 20, 0), ('saw', .6, 0, 0), ('saw', 1, -30, 0), ('plasma_refill', .8, 40, 0), ('plasma_draw', 0, 60, 0),
             ('run_l', .51, 0, 0), ('run_f', 0, 0, 0), ('run_r', .77, 0, 0), ('climb', .4, 60, 0), ('climb', .8, 40, 0), ('plasma_snipe', .5, -30, 0)]
    for i, (c, t, yaw, up) in enumerate(WORST if MASK == 'rig_worst' else [('shotgun_hold', 0, -30, 0), ('plasma_aim', 0, -30, 0), ('run_f', .1, -50, 0), ('run_f', .55, 60, 0), ('punch', .33, -20, 0), ('saw', .3, 30, 0),
                                         ('dash', 0, 70, 0), ('land', 0, -40, 0), ('air_up', 0, 60, 0), ('hang', 0, 150, 0), ('climb', .6, 100, 0), ('shotgun_hold', 0, 60, -1)]):
        play(c, t)
        if up: look(up)
        rig.animation_data.action = None       # keeps the pose while rendering
        h = rig.matrix_world @ rig.pose.bones['spine2'].matrix.translation
        g.hide_render = c in ('hang', 'climb')
        cap = caption('looking down' if up else c.replace('_', ' ')); cap.location = (0, -.4, -2); cap.scale = (2.4,) * 3
        rows[i // 6].append(shot(yaw, (h.x, h.y, h.z - .25), 6, 88, (400, 560)))
        bpy.data.objects.remove(cap)
    sheet('review_moves' if MASK == 'rig_pics' else 'review_moves_worst', [np.concatenate([np.concatenate(r, 1) for r in rows[::-1]], 0)])
elif MASK in ('all', 'mix'):
    rows = []
    for i, m in enumerate([dict(mouth=p) for p in PRESETS] if MASK == 'all' else MIXES):
        build_helmet(**m)
        t = caption(f'{i + 1}  {m["mouth"].upper()}' if MASK == 'all' else f'MIX {i + 1}')
        a = shot(0, (0, 0, 1.8), 2.4, 165, (480, 480)); t.hide_render = True
        rows.append(np.concatenate([a, shot(-42, (0, 0, 1.8), 2.4, 165, (480, 480))], 1))
        bpy.data.objects.remove(t)
    grid = [np.concatenate(rows[k:k + 2], 1) for k in range(0, len(rows), 2)]
    sheet('review_masks' if MASK == 'all' else 'review_mixes', [np.concatenate(grid[::-1], 0)])      # Blender's pictures start at the bottom row
else:
    sheet('review_body', [shot(y, (0, 0, 1.0), 6, 88, (480, 860)) for y in (0, -38, 90, 180)])
    sheet('review_helmet', [shot(y, (0, 0, 1.8), 2.4, 125, (600, 600)) for y in (0, -40, 40)])
