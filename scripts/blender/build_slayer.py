"""Rig + animate the supplied static character GLB (doom_slayer.glb) for the player.

blender -b --factory-startup --python build_slayer.py -- <source.glb> <output.glb> arms|body|player [--draft <dir> <shot,...>]

arms: first-person arms, clips baked around a fixed gun. body: whole character, gun carried in the hands.
player: the same character as other players see it: lighter, one texture set, and every move of the game.
Both skeletons have a `gun` bone (gun's bounds centre, barrel along the game's -Z) and a `part` bone
(the pumped forend / the magazine, as an offset from its seated place), so the game moves the
real gun parts with exactly the motion the hands were animated to.
--draft skips textures and export and renders clip@seconds@view stills instead.

Work space: Blender Z-up metres, character faces -Y, character's left = +X.
"""
import bpy, bmesh, sys, math, json, struct, tempfile, os
import numpy as np
from mathutils import Matrix, Vector, Quaternion
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT, KIND = argv[:3]
DRAFT = argv[4:6] if len(argv) > 3 else None
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
FPS, rad = 30, math.radians
V3 = Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS

# ------------------------------------------------------------------ guns (needed for grips; never exported)
GUNS = {
    'shotgun': dict(file='combat_shotgun', hide=('poprocket', 'tripleburst'), length=1.0, part=('combatshotgun_barrel', 13, 31)),
    'plasma': dict(file='plasma_rifle', hide=('mod_01', 'mod_02'), length=.95, part=('plasma_base', 2, 25, -16, -3.3)),
}


def load_gun(name):
    g = GUNS[name]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f'{ROOT}/assets/models/weapons/{g["file"]}.glb')
    new = [o for o in bpy.data.objects if o not in before]
    P, F, tag = [], [], []
    for o in new:
        if o.type != 'MESH' or any(h in o.data.materials[0].name for h in g['hide']): continue
        n = len(P)
        P += [o.matrix_world @ v.co for v in o.data.vertices]
        F += [tuple(n + i for i in p.vertices) for p in o.data.polygons]
        tag += [o.data.materials[0].name.split('.')[0]] * len(o.data.polygons)
    for o in new: bpy.data.objects.remove(o)
    A = np.array(P)
    c, k = (A.min(0) + A.max(0)) / 2, g['length'] / float(np.ptp(A[:, 0]))
    # file +X (barrel) -> -Y, file +Y -> +X
    Q = np.stack([(A[:, 1] - c[1]) * k, -(A[:, 0] - c[0]) * k, (A[:, 2] - c[2]) * k], 1)
    g['at'] = lambda x, y, z: V3(((y - c[1]) * k, -(x - c[0]) * k, (z - c[2]) * k))
    # split off the moving part: connected pieces inside the range
    ids = {}
    w = np.array([ids.setdefault(tuple(r), len(ids)) for r in A.round(3)])
    par = list(range(len(ids)))

    def find(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    for f in F:
        for v in f[1:]: par[find(w[v])] = find(w[f[0]])
    r = np.array([find(i) for i in w])
    lo, hi = {}, {}
    for i, q in zip(r, A):
        lo[i] = np.minimum(lo.get(i, q), q); hi[i] = np.maximum(hi.get(i, q), q)
    mt, *R = g['part']
    ok = lambda i: lo[i][0] >= R[0] and hi[i][0] <= R[1] and (len(R) < 3 or (lo[i][2] >= R[2] and hi[i][2] <= R[3]))
    moving = [t == mt and ok(r[f[0]]) for f, t in zip(F, tag)]
    if name == 'plasma':  # only the magazine body itself and what is fixed to it
        moving = [m and lo[r[f[0]]][2] < -3.5 for m, f in zip(moving, F)]
    vs = [V3(q) for q in Q]
    g['bvh'] = BVHTree.FromPolygons(vs, F)
    g['mesh'] = (vs, F, moving)


for n in GUNS: load_gun(n)

# ------------------------------------------------------------------ character import
bpy.ops.import_scene.gltf(filepath=SRC)
SKIP = ('teeth', 'hair', 'eye_occ') + (('_head', '_eyes') if KIND == 'player' else ())     # the visor hides the face
parts = []
for o in list(bpy.data.objects):
    if o.type != 'MESH': continue
    mn = o.data.materials[0].name.split('.')[0]
    keep = ('arm_left' in mn or 'arm_right' in mn) if KIND == 'arms' else not any(s in mn for s in SKIP)
    if not keep: continue
    m = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = Matrix()
    o.data.transform(m)
    o['mn'] = mn
    parts.append(o)
for o in list(bpy.data.objects):
    if o not in parts: bpy.data.objects.remove(o)

if KIND != 'arms':   # seen from a distance and as a shadow: half the triangles are plenty
    for o in parts:
        if len(o.data.polygons) < 3000: continue
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.mesh.customdata_custom_splitnormals_clear()   # imported normals don't survive decimation
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        if 'legs' in o['mn']:      # studs of the two boots touch at the midline: never weld them together
            bpy.ops.object.mode_set(mode='OBJECT')
            for v in o.data.vertices: v.select = not (abs(v.co.x) < .02 and v.co.z < .8)
            bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.remove_doubles(threshold=1e-5)
        bpy.ops.object.mode_set(mode='OBJECT')
        md = o.modifiers.new('d', 'DECIMATE'); md.ratio = .45 if KIND == 'body' else .24
        bpy.ops.object.modifier_apply(modifier='d')
        bpy.ops.object.shade_smooth_by_angle(angle=rad(55))
        o.select_set(False)

# ------------------------------------------------------------------ skeleton
FINGERS = {  # joints from the geodesic centrelines of the mesh: knuckle, middle, end, tip
    'index': [(.597, -.285, 1.116), (.598, -.304, 1.092), (.584, -.318, 1.066), (.577, -.329, 1.039)],
    'middle': [(.606, -.258, 1.094), (.607, -.277, 1.066), (.594, -.291, 1.042), (.581, -.306, 1.016)],
    'ring': [(.608, -.226, 1.080), (.608, -.241, 1.050), (.590, -.253, 1.025), (.577, -.264, 1.000)],
    'pinky': [(.602, -.196, 1.072), (.600, -.206, 1.046), (.589, -.216, 1.026), (.579, -.227, 1.003)],
    'thumb': [(.556, -.222, 1.176), (.526, -.262, 1.163), (.521, -.290, 1.149), (.519, -.315, 1.124)],
}
SHO, ELB, WRI = (.235, .025, 1.585), (.425, .02, 1.335), (.575, -.165, 1.178)
MID = tuple((a + b) / 2 for a, b in zip(ELB, WRI))
BONES = [
    ('hips', None, (0, .01, 1.0), (0, .01, 1.1)), ('spine1', 'hips', (0, .01, 1.1), (0, .02, 1.25)),
    ('spine2', 'spine1', (0, .02, 1.25), (0, .03, 1.4)), ('chest', 'spine2', (0, .03, 1.4), (0, .04, 1.62)),
    ('neck', 'chest', (0, .03, 1.64), (0, .0, 1.74)), ('head', 'neck', (0, .0, 1.74), (0, .0, 1.94)),
    ('clavicle', 'chest', (.04, .02, 1.6), SHO), ('upperarm', 'clavicle', SHO, ELB),
    ('forearm', 'upperarm', ELB, MID), ('foretwist', 'forearm', MID, WRI),
    ('hand', 'foretwist', WRI, (.604, -.244, 1.09)),
] + [(f'{f}{i + 1}', f'{f}{i}' if i else 'hand', J[i], J[i + 1]) for f, J in FINGERS.items() for i in range(3)] + [
    ('thigh', 'hips', (.115, .0, .96), (.125, -.03, .6)), ('shin', 'thigh', (.125, -.03, .6), (.125, .035, .13)),
    ('foot', 'shin', (.125, .035, .13), (.13, -.12, .03)), ('toe', 'foot', (.13, -.12, .03), (.13, -.2, .02)),
    ('gun', 'chest' if KIND == 'player' else None, (0, -.6, 1.4), (0, -.6, 1.5)), ('part', 'gun', (0, -.6, 1.4), (0, -.6, 1.45)),
]
CENTRAL = {'hips', 'spine1', 'spine2', 'chest', 'neck', 'head', 'gun', 'part'}
if KIND == 'arms':
    LEGS = {'thigh', 'shin', 'foot', 'toe'}
    BONES = [b for b in BONES if b[0] not in LEGS]

PARENT, H, T, ORDER = {}, {}, {}, []
for n, par, h, t in BONES:
    for sfx, sx in ([('', 1)] if n in CENTRAL else [('_l', 1), ('_r', -1)]):
        PARENT[n + sfx] = par if par is None or par in CENTRAL else par + sfx
        H[n + sfx], T[n + sfx] = V3((h[0] * sx, h[1], h[2])), V3((t[0] * sx, t[1], t[2]))
        ORDER.append(n + sfx)


# ------------------------------------------------------------------ weights
def ss(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def seg(P, a, b):
    a, b = np.array(a), np.array(b)
    t = np.clip(((P - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(P - a - t[:, None] * (b - a), axis=1)


def bend(P, a, b, c, w):
    """0 before joint b, 1 after it, across the plane bisecting a-b-c."""
    a, b, c = map(np.array, (a, b, c))
    u, v = (b - a) / np.linalg.norm(b - a), (c - b) / np.linalg.norm(c - b)
    n = (u + v) / np.linalg.norm(u + v)
    return ss((P - b) @ n, -w, w)


def arm_weights(P):  # left-side coordinates
    W = {}
    s, e, w = map(np.array, (SHO, ELB, WRI))
    k = np.mean([J[0] for f, J in FINGERS.items() if f != 'thumb'], 0)
    sh = ss((P - s) @ ((e - s) / np.linalg.norm(e - s)), -.05, .03)
    el, wr = bend(P, s, e, w, .045), bend(P, e, w, k, .022)
    ax = (w - e) / np.linalg.norm(w - e)
    tw = ss((P - e) @ ax / np.linalg.norm(w - e), .3, .75)
    if KIND == 'arms': sh = np.ones_like(sh)     # no collar bone in first person: the arm is rigid up to its cut end
    W['clavicle'], W['upperarm'] = 1 - sh, sh * (1 - el)
    W['forearm'], W['foretwist'] = sh * el * (1 - wr) * (1 - tw), sh * el * (1 - wr) * tw
    hand = sh * el * wr
    # nearest finger owns the vertex; a palm segment per finger keeps neighbours apart at the knuckles
    fs = list(FINGERS)
    D = np.stack([np.min([seg(P, J[i], J[i + 1]) for i in range(3)], 0) for J in FINGERS.values()], 1)
    own = D.argmin(1)
    left = hand.copy()
    for i, f in enumerate(fs):
        J = FINGERS[f]
        base = np.array(WRI) if f != 'thumb' else np.array((.585, -.19, 1.178))
        thick = ss(-D[:, i], -.034, -.024)
        a = bend(P, base, J[0], J[1], .010) * (own == i) * thick
        b, c = bend(P, J[0], J[1], J[2], .007), bend(P, J[1], J[2], J[3], .006)
        W[f + '1'], W[f + '2'], W[f + '3'] = hand * a * (1 - b), hand * a * b * (1 - c), hand * a * b * c
        left = left - hand * a
    W['hand'] = np.clip(left, 0, 1)
    return W


def body_weights(P, mn, isl_c):
    X, y, z = P.T
    x = np.abs(X)
    L = X >= 0
    W = {}
    one = np.ones(len(P))
    if any(s in mn for s in ('helmet', 'head', 'eyes')):
        hd = ss(z, 1.66, 1.71) if mn.endswith('head') else one
        return {'head': hd, 'neck': (1 - hd) * ss(z, 1.6, 1.64), 'chest': (1 - hd) * (1 - ss(z, 1.6, 1.64))}
    if 'launcher' in mn: return {'chest': one}
    if 'knife' in mn: return {'forearm_l': one * .5, 'foretwist_l': one * .5}
    s1, s2, s3 = ss(z, 1.03, 1.17), ss(z, 1.17, 1.33), ss(z, 1.32, 1.48)
    if 'legs' in mn:
        s1 = s1 * ss(z, 1.12, 1.22)
        leg = ss(.93 + .5 * x - z, -.06, .07)
        kn, an, to = ss(.6 - z, -.06, .06), ss(.14 - z + .2 * (.03 - y), -.035, .035), ss(-y, .09, .15)
        W['hips'], W['spine1'] = (1 - leg) * (1 - s1), (1 - leg) * s1
        lr = np.where(z < .8, np.where(isl_c[:, 3] > .15, X > 0, isl_c[:, 0] > 0), ss(X, -.008, .008))   # a stud belongs whole to one boot
        for sfx, q in (('_l', lr), ('_r', 1 - lr)):
            g = leg * q
            W['thigh' + sfx], W['shin' + sfx] = g * (1 - kn), g * kn * (1 - an)
            W['foot' + sfx], W['toe' + sfx] = g * kn * an * (1 - to), g * kn * an * to
        return W
    # torso; whole shoulder plates ride between the clavicle and the upper arm
    plate = (np.abs(isl_c[:, 0]) > .24) & (isl_c[:, 2] > 1.42)
    cl = ss(x, .10, .24) * ss(z, 1.42, 1.56)
    W['hips'], W['spine1'] = (1 - s1), s1 * (1 - s2)
    W['spine2'], top = s1 * s2 * (1 - s3), s1 * s2 * s3
    nk = ss(z, 1.68, 1.76) * (1 - ss(x, .08, .14)) * .5
    W['chest'], W['neck'] = top * (1 - cl) * (1 - nk), top * (1 - cl) * nk
    for k in W: W[k] = np.where(plate, 0, W[k])
    up = np.where(plate, .55, top * cl * .35 * ss(x, .2, .3))
    cv = np.where(plate, .45, top * cl) - np.where(plate, 0, up)
    for sfx, q in (('_l', L), ('_r', ~L)):
        W['upperarm' + sfx], W['clavicle' + sfx] = up * q, cv * q
    return W


def island_centres(me, P):
    ids = {}
    w = np.array([ids.setdefault((i,) if abs(r[0]) < .02 and r[2] < .8 else tuple(r), len(ids)) for i, r in enumerate(P.round(4))])
    par = list(range(len(ids)))

    def find(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    for e in me.edges: par[find(w[e.vertices[0]])] = find(w[e.vertices[1]])
    r = np.array([find(i) for i in w])
    C = np.zeros((len(P), 4))        # centre xyz, width in x
    for i in np.unique(r): C[r == i] = (*P[r == i].mean(0), np.ptp(P[r == i][:, 0]))
    return C


for o in parts:
    me, mn = o.data, o['mn']
    P = np.array([v.co[:] for v in me.vertices])
    if 'arm_' in mn and 'arm_l' in mn or 'arm_r' in mn:
        sfx = '_l' if 'left' in mn else '_r'
        W = {k + sfx: v for k, v in arm_weights(P * ((1, 1, 1) if sfx == '_l' else (-1, 1, 1))).items()}
    else: W = body_weights(P, mn, island_centres(me, P))
    if mn.endswith('legs'):       # any face still tied to both boots would stretch between them
        sd = np.sign(W['shin_l'] + W['foot_l'] + W['toe_l'] - W['shin_r'] - W['foot_r'] - W['toe_r']) * (P[:, 2] < .7)
        bad = [p for p in me.polygons if min(sd[v] for v in p.vertices) * max(sd[v] for v in p.vertices) < 0]
        print('BRIDGES', len(bad), 'largest', round(max([p.area for p in bad], default=0) * 1e4, 2), 'cm2')
        bridges = (me, {p.index for p in bad})
    names = list(W)
    M = np.stack([W[n].astype(float) for n in names], 1)
    idx = np.argsort(-M, 1)
    for i in range(4, M.shape[1]): M[np.arange(len(M)), idx[:, i]] = 0
    M[M < .01] = 0
    tot = M.sum(1, keepdims=True)
    assert np.isfinite(M).all() and tot.min() > .2, (mn, tot.min())
    M /= tot
    for j, n in enumerate(names):
        g = o.vertex_groups.new(name=n)
        for i in np.nonzero(M[:, j])[0]: g.add([int(i)], float(M[i, j]), 'REPLACE')

# ------------------------------------------------------------------ materials
if not DRAFT:
    raw = open(SRC, 'rb').read()
    jl = struct.unpack('<I', raw[12:16])[0]
    J_ = json.loads(raw[20:20 + jl])
    tmp = tempfile.mkdtemp()
    MAXS = 2048 if KIND == 'arms' else 1024

    def src_image(tex):
        im = J_['images'][J_['textures'][tex]['source']]
        bv = J_['bufferViews'][im['bufferView']]
        s = 28 + jl + bv.get('byteOffset', 0)
        p = os.path.join(tmp, f'{tex}.png')
        open(p, 'wb').write(raw[s:s + bv['byteLength']])
        i = bpy.data.images.load(p)
        i.colorspace_settings.name, i.alpha_mode = 'Non-Color', 'CHANNEL_PACKED'
        w, h = i.size
        a = np.empty(w * h * 4, np.float32)
        i.pixels.foreach_get(a)
        a = a.reshape(h, w, 4)
        k = max(1, max(w, h) // MAXS)
        return a.reshape(h // k, k, w // k, k, 4).mean((1, 3)) if k > 1 else a

    def fit(a, hw):
        if a.shape[:2] == hw: return a
        r, c = (np.arange(hw[i]) * a.shape[i] // hw[i] for i in (0, 1))
        return a[r][:, c]

    def new_image(name, a, srgb_):
        a = np.clip(a, 0, 1).astype(np.float32); a[..., 3] = 1
        i = bpy.data.images.new(name, a.shape[1], a.shape[0], alpha=False)
        i.colorspace_settings.name = 'sRGB' if srgb_ else 'Non-Color'
        i.pixels.foreach_set(a.ravel())
        i.filepath_raw, i.file_format = os.path.join(tmp, name + '.png'), 'PNG'
        i.save()
        return i

    def lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    def srgb(c): return np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)
    def luma(c): return np.sqrt(np.maximum(c * c @ np.array([.299, .587, .114]), 0))

    def maps(md):  # Khronos spec/gloss -> metal/rough, same maths as src/core/assets.js
        n = md['name'].replace('doomslayer_', 'player_')
        sg = md['extensions']['KHR_materials_pbrSpecularGlossiness']
        d = src_image(sg['diffuseTexture']['index']) if 'diffuseTexture' in sg else np.ones((4, 4, 4), np.float32)
        dl = lin(d[..., :3]) * np.array(sg.get('diffuseFactor', [1] * 4)[:3])
        s = src_image(sg['specularGlossinessTexture']['index']) if 'specularGlossinessTexture' in sg else np.ones((4, 4, 4), np.float32)
        s = fit(s, d.shape[:2]) if s.shape[0] <= d.shape[0] else s
        dl = fit(dl, s.shape[:2])
        sp = lin(s[..., :3]) * np.array(sg.get('specularFactor', [1] * 3))
        gl = s[..., 3] * sg.get('glossinessFactor', 1)
        om = 1 - sp.max(-1)
        ld, ls = luma(dl), luma(sp)
        b = ld * om / .96 + ls - .08
        mt = np.where(ls < .04, 0, np.clip((-b + np.sqrt(np.maximum(b * b - .16 * (.04 - ls), 0))) / .08, 0, 1))[..., None]
        fd = dl * om[..., None] / .96 / np.maximum(1 - mt, 1e-4)
        fs = np.maximum(sp - .04 * (1 - mt), 0) / np.maximum(mt, 1e-4)
        base = np.clip(fd + (fs - fd) * mt * mt, 0, 1)
        print('MAT', n, d.shape, 'gloss', round(float(gl.mean()), 2), 'metal', round(float(mt.mean()), 2),
              'alpha', md.get('alphaMode'), sg.get('diffuseFactor'), 'emis', md.get('emissiveFactor'))
        ones = np.ones(base.shape[:2] + (1,), np.float32)
        return dict(color=np.concatenate([srgb(base), ones], -1), rm=np.concatenate([ones, np.clip(1 - gl, .08, 1)[..., None], mt, ones], -1),
                    normal=src_image(md['normalTexture']['index']) if 'normalTexture' in md else None,
                    emissive=src_image(md['emissiveTexture']['index']) if 'emissiveTexture' in md else None,
                    glow=min(4, md.get('extensions', {}).get('KHR_materials_emissive_strength', {}).get('emissiveStrength', 1)),
                    single=not md.get('doubleSided', False))

    def material(n, q):
        m = bpy.data.materials.new(n)
        m.use_nodes = True
        m.use_backface_culling = q['single']
        nt = m.node_tree
        bsdf = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')

        def tex(img):
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = img
            return t
        nt.links.new(tex(new_image(n + '_color', q['color'], True)).outputs['Color'], bsdf.inputs['Base Color'])
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(tex(new_image(n + '_rm', q['rm'], False)).outputs['Color'], sep.inputs[0])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
        if q['normal'] is not None:
            nm = nt.nodes.new('ShaderNodeNormalMap')
            nt.links.new(tex(new_image(n + '_normal', q['normal'], False)).outputs['Color'], nm.inputs['Color'])
            nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
        if q['emissive'] is not None:
            nt.links.new(tex(new_image(n + '_emissive', q['emissive'], True)).outputs['Color'], bsdf.inputs['Emission Color'])
            bsdf.inputs['Emission Strength'].default_value = q['glow']
        return m
    byname = {md['name']: md for md in J_['materials']}
    if KIND == 'player':     # everything but the visor shares one set of pictures: two draws per player
        ATLAS = 2048
        TILES = {'torso': (0, 1024, 1024), 'legs': (1024, 1024, 1024), 'helmet': (0, 0, 1024), 'arm_left': (1024, 512, 512), 'arm_right': (1536, 512, 512),
                 'launcher': (1024, 0, 512), 'lmods': (1536, 256, 256), 'lbase': (1792, 256, 256), 'knife': (1536, 0, 256)}
        NAMES = {'doomslayer_1p_knife': 'knife', 'equipmentlauncher_mods': 'lmods', 'equipmentlauncher_mods_base': 'lbase'}
        blank = dict(color=(0, 0, 0, 1), rm=(1, 1, 0, 1), normal=(.5, .5, 1, 1), emissive=(0, 0, 0, 1))
        sheet = {k: np.tile(np.array(v, np.float32), (ATLAS, ATLAS, 1)) for k, v in blank.items()}
        for o in parts:
            if 'visor' in o['mn']: continue
            x, y, s = TILES[NAMES.get(o['mn'], o['mn'].replace('doomslayer_', ''))]
            uv = o.data.uv_layers.active.data
            A = np.empty(len(uv) * 2); uv.foreach_get('uv', A); A = A.reshape(-1, 2)
            lo = np.minimum(A.min(0), 0); span = np.maximum(A.max(0), 1) - lo     # some parts repeat their picture
            q = maps(byname[o['mn']])
            for k in sheet:
                a = q[k]
                if a is None: continue
                n = min(4, max(1, max(a.shape[:2]) // s))        # average down, then pick
                a = a[:a.shape[0] // n * n, :a.shape[1] // n * n].reshape(a.shape[0] // n, n, a.shape[1] // n, n, 4).mean((1, 3))
                v, u = (((np.arange(s) + .5) / s * span[i] + lo[i]) % 1 for i in (1, 0))
                a = a[(v * a.shape[0]).astype(int)][:, (u * a.shape[1]).astype(int)]
                sheet[k][y:y + s, x:x + s] = a * (q['glow'] / 4 if k == 'emissive' else 1)
            A = ((A - lo) / span * (s - 3) + 1.5 + (x, y)) / ATLAS
            uv.foreach_set('uv', A.ravel())
        suit = material('player_suit', dict(sheet, glow=4, single=False))
        glass = bpy.data.materials.new('player_visor'); glass.use_nodes = True
        b = next(x for x in glass.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
        for k, v in (('Base Color', (.02, .05, .04, 1)), ('Roughness', .12), ('Metallic', .6), ('Emission Color', (.3, 1, .55, 1)), ('Emission Strength', .5)): b.inputs[k].default_value = v
        for o in parts: o.material_slots[0].material = glass if 'visor' in o['mn'] else suit
    else:
        for o in parts: o.material_slots[0].material = material(o['mn'].replace('doomslayer_', 'player_'), maps(byname[o['mn']]))

if KIND != 'arms':
    me, bad = bridges
    bm = bmesh.new()
    bm.from_mesh(me)
    before = len(bm.faces)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in bad], context='FACES_ONLY')
    assert before - len(bm.faces) == len(bad)
    bm.to_mesh(me)
    bm.free()
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = body.data.name = 'player_' + KIND

arm_d = bpy.data.armatures.new('player_rig')
rig = bpy.data.objects.new('player', arm_d)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for n in ORDER:
    b = arm_d.edit_bones.new(n)
    b.head, b.tail = H[n], T[n]
    if PARENT[n]: b.parent = arm_d.edit_bones[PARENT[n]]
bpy.ops.object.mode_set(mode='OBJECT')
REST = {b.name: b.matrix_local.to_3x3() for b in arm_d.bones}
body.parent = rig
body.modifiers.new('rig', 'ARMATURE').object = rig


# ------------------------------------------------------------------ posing helpers
def RX(a): return Matrix.Rotation(rad(a), 3, 'X')
def RY(a): return Matrix.Rotation(rad(a), 3, 'Y')
def RZ(a): return Matrix.Rotation(rad(a), 3, 'Z')
def E(p, r=0, y=0): return RZ(y) @ RY(r) @ RX(p)
def I3(): return Matrix.Identity(3)


def frame(d, n):
    d = d.normalized()
    n = (n - d * n.dot(d)).normalized()
    return Matrix((n, d, n.cross(d))).transposed()


def K(t, *keys):
    """Monotone cubic through (time, value) keys. Values: number or tuple."""
    if isinstance(keys[0][1], (tuple, Vector)):
        return tuple(K(t, *[(k, v[i]) for k, v in keys]) for i in range(len(keys[0][1])))
    ts, vs = [k[0] for k in keys], [float(k[1]) for k in keys]
    if t <= ts[0]: return vs[0]
    if t >= ts[-1]: return vs[-1]
    n = len(ts)
    h = [ts[i + 1] - ts[i] for i in range(n - 1)]
    s = [(vs[i + 1] - vs[i]) / h[i] for i in range(n - 1)]
    m = [0.] * n
    for i in range(1, n - 1):
        if s[i - 1] * s[i] > 0:
            m[i] = 3 * (h[i - 1] + h[i]) / ((2 * h[i] + h[i - 1]) / s[i - 1] + (h[i] + 2 * h[i - 1]) / s[i])
    i = max(j for j in range(n - 1) if ts[j] <= t)
    x = (t - ts[i]) / h[i]
    return ((1 + 2 * x) * (1 - x) ** 2 * vs[i] + x * (1 - x) ** 2 * h[i] * m[i]
            + x * x * (3 - 2 * x) * vs[i + 1] + x * x * (x - 1) * h[i] * m[i + 1])


# Per hand: rest axes (fingers' direction, palm-facing normal) and each finger's curl axis
HAND = {}
for sfx, sx in (('_l', 1), ('_r', -1)):
    w = H['hand' + sfx]
    f = (T['hand' + sfx] - w).normalized()
    a = H['pinky1' + sfx] - H['index1' + sfx]
    p = f.cross(a).normalized()
    if p.x * sx > 0: p = -p
    ax = {}
    for g in FINGERS:
        d = (T[g + '3' + sfx] - H[g + '1' + sfx]).normalized()
        q = p if g != 'thumb' else (H['middle1' + sfx] - T['thumb3' + sfx] + p * .02).normalized()
        ax[g] = d.cross(q).normalized()      # +angle curls d toward q
    HAND[sfx] = dict(f=f, p=p, ax=ax, palm=w + f * .075 + p * .026)


class Grip:
    """Hand pose in gun space: `at` = where the palm centre sits, `f` = finger direction, `n` = way the palm faces."""
    def __init__(self, at, f, n, curl, fixed=()):
        self.at, self.f, self.n = V3(at), V3(f).normalized(), V3(n)
        self.n = (self.n - self.f * self.n.dot(self.f)).normalized()
        self.curl = curl                      # finger -> (a1, a2, a3) degrees


def hand_rot(sfx, f, n):
    h = HAND[sfx]
    return frame(f, n) @ frame(h['f'], h['p']).transposed()


def finger_chain(sfx, g, curl, R, wrist):
    """World joints of one finger for hand rotation R and wrist position."""
    ax = HAND[sfx]['ax'][g]
    W, pts = R, [wrist + R @ (H[g + '1' + sfx] - H['hand' + sfx])]
    for i, a in enumerate(curl):
        W = W @ Matrix.Rotation(rad(a), 3, ax)
        pts.append(pts[-1] + W @ (T[f'{g}{i + 1}{sfx}'] - H[f'{g}{i + 1}{sfx}']))
    return pts


def close(gun, sfx, grip, skip=(), limit=((-12, 75), (0, 95), (0, 60)), r=.0125):
    """Curls every finger joint by joint until that phalanx touches the gun."""
    bvh = GUNS[gun]['bvh']
    R = hand_rot(sfx, grip.f, grip.n)
    wrist = grip.at - R @ (HAND[sfx]['palm'] - H['hand' + sfx])
    for g in FINGERS:
        if g in skip: continue
        c = [limit[0][0] if g != 'thumb' else -8, 0, 0]
        for j in range(3):
            hi = limit[j][1] if g != 'thumb' else (38, 40, 45)[j]
            while c[j] < hi:
                c[j] += 2
                p = finger_chain(sfx, g, c, R, wrist)
                a, b = p[j], p[j + 1]
                if min((bvh.find_nearest(a.lerp(b, q))[3] or 9) for q in (.45, .7, 1)) < r:
                    c[j] -= 2
                    break
        grip.curl[g] = tuple(c)
    print('GRIP', gun, sfx, {k: tuple(round(x) for x in v) for k, v in grip.curl.items()})
    return grip


exec(open(os.path.join(os.path.dirname(__file__), 'slayer_clips.py')).read())
