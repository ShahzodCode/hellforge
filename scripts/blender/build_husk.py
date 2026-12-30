"""Rig + animate the supplied static humanoid GLB and export the game-ready husk.glb.

blender -b --factory-startup --python build_husk.py -- <source.glb> <output.glb>

Work space ("raw"): Blender Z-up metres at source scale, character facing -Y (glTF +Z),
character's left = +X. Everything is scaled to HEIGHT and dropped on the floor at the end.
"""
import bpy, sys, math, json, struct, tempfile, os
import numpy as np
from mathutils import Matrix, Vector

SRC, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
HEIGHT, FPS = 1.9, 30
rad = math.radians

# ------------------------------------------------------------------ import
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
scene = bpy.context.scene
scene.render.fps = FPS

R0 = Matrix.Rotation(-math.pi / 2, 4, 'Z') @ Matrix.Scale(.01, 4)
parts = []
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    if 'wounds' in o.material_slots[0].material.name:   # invisible overlay
        bpy.data.objects.remove(o)
        continue
    m = R0 @ o.matrix_world
    o.parent = None
    o.matrix_world = Matrix()
    o.data.transform(m)
    parts.append(o)
for o in list(bpy.data.objects):
    if o.type != 'MESH':
        bpy.data.objects.remove(o)

# ------------------------------------------------------------------ materials (spec/gloss -> metal/rough)
raw = open(SRC, 'rb').read()
jl = struct.unpack('<I', raw[12:16])[0]
J = json.loads(raw[20:20 + jl])
tmp = tempfile.mkdtemp()


def src_image(tex):
    """Decode a source texture to a float array of its stored (non-linearised) values."""
    im = J['images'][J['textures'][tex]['source']]
    bv = J['bufferViews'][im['bufferView']]
    s = 28 + jl + bv.get('byteOffset', 0)
    p = os.path.join(tmp, f'{tex}.png')
    open(p, 'wb').write(raw[s:s + bv['byteLength']])
    i = bpy.data.images.load(p)
    i.colorspace_settings.name = 'Non-Color'
    i.alpha_mode = 'CHANNEL_PACKED'
    w, h = i.size
    a = np.empty(w * h * 4, np.float32)
    i.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def new_image(name, a, srgb):
    h, w = a.shape[:2]
    a = a.copy()
    a[..., 3] = 1
    i = bpy.data.images.new(name, w, h, alpha=False)
    i.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    i.pixels.foreach_set(a.ravel())
    i.filepath_raw = os.path.join(tmp, name + '.png')
    i.file_format = 'PNG'
    i.save()
    return i


def lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def srgb(c): return np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)


def convert(md):
    n = md['name'].replace('zombie_tier1_', 'husk_')
    sg = md['extensions']['KHR_materials_pbrSpecularGlossiness']
    m = bpy.data.materials.new(n)
    m.use_nodes = True
    m.use_backface_culling = not md.get('doubleSided', False)
    nt = m.node_tree
    bsdf = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Metallic'].default_value = 0

    def tex(img):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        return t
    d = src_image(sg['diffuseTexture']['index'])
    d[..., :3] = srgb(lin(d[..., :3]) * np.array(sg['diffuseFactor'][:3], np.float32))
    nt.links.new(tex(new_image(n + '_color', d, True)).outputs['Color'], bsdf.inputs['Base Color'])
    gf = sg.get('glossinessFactor', 1)
    gloss = src_image(sg['specularGlossinessTexture']['index'])[..., 3] if 'specularGlossinessTexture' in sg else None
    if gloss is not None and gloss.min() < .99:
        h, w = gloss.shape
        if w > 512:                                     # roughness does not need 1K
            k = w // 512
            gloss = gloss.reshape(h // k, k, w // k, k).mean((1, 3))
        r = np.zeros(gloss.shape + (4,), np.float32)
        r[..., 0] = 1
        r[..., 1] = 1 - gloss * gf
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(tex(new_image(n + '_rough', r, False)).outputs['Color'], sep.inputs[0])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        print(n, 'mean roughness', float(r[..., 1].mean()))
    else:
        bsdf.inputs['Roughness'].default_value = 1 - gf
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tex(new_image(n + '_normal', src_image(md['normalTexture']['index']), False)).outputs['Color'],
                 nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if 'emissiveTexture' in md:
        nt.links.new(tex(new_image(n + '_emissive', src_image(md['emissiveTexture']['index']), True)).outputs['Color'],
                     bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = \
            md['extensions'].get('KHR_materials_emissive_strength', {}).get('emissiveStrength', 1)
    return m


conv = {md['name']: convert(md) for md in J['materials'] if 'wounds' not in md['name']}
for o in parts:
    o.material_slots[0].material = conv[o.material_slots[0].material.name.split('.')[0]]

# ------------------------------------------------------------------ join
bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = body.data.name = 'husk_body'
V = np.array([v.co[:] for v in body.data.vertices])

# ------------------------------------------------------------------ skeleton (raw space, left side; right is mirrored)
BONES = [  # name, parent, head, tail
    ('hips', None, (0, .005, 1.02), (0, .005, 1.12)),
    ('spine1', 'hips', (0, .005, 1.12), (0, .015, 1.27)),
    ('spine2', 'spine1', (0, .015, 1.27), (0, .025, 1.42)),
    ('chest', 'spine2', (0, .025, 1.42), (0, .03, 1.65)),
    ('neck', 'chest', (0, .03, 1.65), (0, .01, 1.76)),
    ('head', 'neck', (0, .01, 1.76), (0, .01, 1.99)),
    ('jaw', 'head', (0, -.03, 1.81), (0, -.135, 1.74)),
    ('clavicle', 'chest', (.03, .0, 1.62), (.195, .034, 1.59)),
    ('upperarm', 'clavicle', (.195, .034, 1.59), (.485, .034, 1.585)),
    ('forearm', 'upperarm', (.485, .034, 1.585), (.765, .012, 1.575)),
    ('hand', 'forearm', (.765, .012, 1.575), (.895, .015, 1.565)),
    ('fingers', 'hand', (.895, .015, 1.565), (.955, .015, 1.555)),
    ('fingertips', 'fingers', (.955, .015, 1.555), (1.025, .015, 1.545)),
    ('thumb', 'hand', (.825, -.055, 1.55), (.905, -.11, 1.535)),
    ('thigh', 'hips', (.095, 0, 1.0), (.1, -.012, .571)),
    ('shin', 'thigh', (.1, -.012, .571), (.1, .025, .122)),
    ('foot', 'shin', (.1, .025, .122), (.105, -.14, .01)),
    ('toe', 'foot', (.105, -.14, .01), (.105, -.225, .005)),
]
CENTRAL = {'hips', 'spine1', 'spine2', 'chest', 'neck', 'head', 'jaw'}


# ------------------------------------------------------------------ weights: a smooth function of position only,
# so coincident vertices of different parts can never separate.
def ss(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def weights(P):
    X, y, z = P.T
    x = np.abs(X)
    W = {}
    # --- arm chain
    d = (x - .2) * .95 + (z - 1.575) * .31
    arm = ss(d, -.085, .075) * (1 - ss(z, 1.70, 1.76))
    elbow, wrist = ss(x, .485 - .055, .485 + .055), ss(x, .765 - .045, .765 + .035)
    knuck, tip = ss(x, .88, .915), ss(x, .94, .97)
    thumb = ss((-(y + .055) - .42 * (x - .857)) * .92, -.008, .014) * ss(x, .80, .845)
    # --- leg chain
    hipline = .95 + .75 * x
    leg = ss(hipline - z, -.075, .075)
    hw = .004 + .03 * ss(z, .88, .95)
    left = ss(X, -hw, hw)
    knee = ss(.571 - z, -.07, .07)
    ankle = ss(.115 - z + .25 * (.025 - y), -.045, .045)
    toe = ss(-y, .115, .165)
    # --- trunk
    s1, s2, s3 = ss(z, 1.05, 1.19), ss(z, 1.19, 1.35), ss(z, 1.34, 1.50)
    nk = ss(z, 1.60, 1.71) * (1 - ss(x, .065, .125) * (1 - ss(z, 1.69, 1.75)))
    hd = ss(z - (1.755 + .6 * y), -.035, .035)
    hd = np.maximum(hd, ss(z, 1.80, 1.83))
    jw = ss((1.8075 + .21 * (y + .03)) - z, 0, .014) * ss(-y, .035, .075) * hd
    cl = ss(x, .035, .15) * ss(z, 1.44, 1.60)

    trunk = (1 - arm)
    low = trunk * (1 - s1)
    W['hips'] = low * (1 - leg)
    W['spine1'] = trunk * s1 * (1 - s2)
    W['spine2'] = trunk * s1 * s2 * (1 - s3)
    top = trunk * s1 * s2 * s3
    W['neck'] = top * nk * (1 - hd)
    W['head'] = top * nk * hd * (1 - jw)
    W['jaw'] = top * nk * hd * jw
    W['chest'] = top * (1 - nk) * (1 - cl)
    side = {
        'clavicle': top * (1 - nk) * cl,
        'upperarm': arm * (1 - elbow),
        'forearm': arm * elbow * (1 - wrist),
        'hand': arm * wrist * (1 - thumb) * (1 - knuck),
        'fingers': arm * wrist * (1 - thumb) * knuck * (1 - tip),
        'fingertips': arm * wrist * (1 - thumb) * knuck * tip,
        'thumb': arm * wrist * thumb,
    }
    for k, w in side.items():
        W[k + '_l'], W[k + '_r'] = w * (X >= 0), w * (X < 0)
    lg = low * leg
    legs = {'thigh': lg * (1 - knee), 'shin': lg * knee * (1 - ankle),
            'foot': lg * knee * ankle * (1 - toe), 'toe': lg * knee * ankle * toe}
    for k, w in legs.items():
        W[k + '_l'], W[k + '_r'] = w * left, w * (1 - left)
    return W


W = weights(V)
# the eyeballs are rigid to the head
eye_slot = next(i for i, s in enumerate(body.material_slots) if 'eyes' in s.material.name)
eyev = {v for p in body.data.polygons if p.material_index == eye_slot for v in p.vertices}
names = list(W)
M = np.stack([W[n] for n in names], 1)
M[list(eyev)] = np.eye(len(names))[names.index('head')]
# teeth and tongue are loose islands: upper set rigid to the head, lower set and tongue to the jaw
head_slot = next(i for i, sl in enumerate(body.material_slots) if 'head' in sl.material.name)
key = [tuple(np.round(v, 5)) for v in V]          # weld UV-split vertices by position
root = {k: k for k in key}


def find(k):
    while root[k] != k:
        root[k] = root[root[k]]
        k = root[k]
    return k


headv = set()
for p in body.data.polygons:
    if p.material_index == head_slot:
        headv.update(p.vertices)
        for v in p.vertices[1:]:
            root[find(key[v])] = find(key[p.vertices[0]])
isl = {}
for v in headv:
    isl.setdefault(find(key[v]), []).append(v)
for vs in sorted(isl.values(), key=len)[:-1]:
    M[vs] = np.eye(len(names))[names.index('head' if V[vs, 2].mean() > 1.79 else 'jaw')]
print('loose mouth islands', len(isl) - 1)
order = np.argsort(-M, 1)
for i in range(len(M)):
    M[i, order[i, 4:]] = 0
M[M < .004] = 0
M /= M.sum(1, keepdims=True)
assert np.isfinite(M).all() and np.allclose(M.sum(1), 1)

# ------------------------------------------------------------------ to final space
zmin, zmax = V[:, 2].min(), V[:, 2].max()
S = HEIGHT / (zmax - zmin)
body.data.transform(Matrix.Scale(S, 4) @ Matrix.Translation((0, 0, -zmin)))
def fin(p): return Vector((p[0] * S, p[1] * S, (p[2] - zmin) * S))


arm_d = bpy.data.armatures.new('husk_rig')
rig = bpy.data.objects.new('husk', arm_d)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
PARENT, H, T, ORDER = {}, {}, {}, []
for n, par, h, t in BONES:
    for sfx, sx in ([('', 1)] if n in CENTRAL else [('_l', 1), ('_r', -1)]):
        b = arm_d.edit_bones.new(n + sfx)
        b.head, b.tail = fin((h[0] * sx, *h[1:])), fin((t[0] * sx, *t[1:]))
        if par:
            pn = par if par in CENTRAL else par + sfx
            b.parent = arm_d.edit_bones[pn]
        PARENT[b.name] = b.parent.name if par else None
        H[b.name], T[b.name] = b.head.copy(), b.tail.copy()
        ORDER.append(b.name)
bpy.ops.object.mode_set(mode='OBJECT')
REST = {b.name: b.matrix_local.to_3x3() for b in arm_d.bones}

for j, n in enumerate(names):
    g = body.vertex_groups.new(name=n)
    for i in np.nonzero(M[:, j])[0]:
        g.add([int(i)], float(M[i, j]), 'REPLACE')
body.parent = rig
body.modifiers.new('rig', 'ARMATURE').object = rig

# ------------------------------------------------------------------ posing
# Rotations are written in the character's own rest axes: +X pitch = bow forward,
# +Y roll = lean to its left, +Z yaw = turn to its left.
def RX(a): return Matrix.Rotation(rad(a), 3, 'X')
def RY(a): return Matrix.Rotation(rad(a), 3, 'Y')
def RZ(a): return Matrix.Rotation(rad(a), 3, 'Z')
def E(p, r=0, y=0): return RZ(y) @ RY(r) @ RX(p)


def frame(d, n):
    d = d.normalized()
    n = (n - d * n.dot(d)).normalized()
    return Matrix((n, d, n.cross(d))).transposed()


def solve(p):
    """params -> (local rest-axis rotations, hips offset)"""
    L, Wr, pos = {}, {}, {}

    def put(n, r):
        q = PARENT[n]
        L[n] = r
        Wr[n] = Wr[q] @ r
        pos[n] = pos[q] + Wr[q] @ (H[n] - H[q])

    def put_world(n, w):
        put(n, Wr[PARENT[n]].transposed() @ w)

    off = Vector(p['hip'])
    L['hips'] = Wr['hips'] = E(*p['hipR'])
    pos['hips'] = H['hips'] + off
    for n in ('spine1', 'spine2', 'chest', 'neck', 'head'):
        put(n, E(*p[n]))
    put('jaw', RX(p['jaw']))
    for sfx, s in (('_l', 1), ('_r', -1)):
        A = p['arm' + sfx]
        up, fwd = A['clav']
        put('clavicle' + sfx, RZ(-s * fwd) @ RY(-s * up))
        put('upperarm' + sfx, RZ(-s * A['cross']) @ RX(-A['swing']) @ RY(s * A['lower']) @ RX(A['twist']))
        put('forearm' + sfx, RZ(-s * A['elbow']) @ RX(A['pron']))
        put('hand' + sfx, RZ(-s * A['dev']) @ RY(s * A['flex']))
        c = A['curl']
        put('fingers' + sfx, RY(s * c * .55))
        put('fingertips' + sfx, RY(s * c))
        put('thumb' + sfx, RY(s * c * .35) @ RZ(s * c * .3))
        # --- leg: foot placed by the ball of the foot, two-bone IK up to the hip
        F = p['foot' + sfx]
        ball0, ank0 = H['toe' + sfx], H['foot' + sfx]
        fw = RZ(s * F['yaw']) @ RY(s * F['roll']) @ RX(F['pitch'])
        ank = ball0 + Vector((s * F['x'], F['y'], F['z'])) + fw @ (ank0 - ball0)
        put('thigh' + sfx, Matrix.Identity(3))
        hip = pos['thigh' + sfx]
        a = (H['shin' + sfx] - H['thigh' + sfx]).length
        b = (ank0 - H['shin' + sfx]).length
        v = ank - hip
        dist = min(max(v.length, .28), (a + b) * .992)
        u = v.normalized()
        pole = Wr['hips'] @ (RZ(s * F['knee']) @ Vector((0, -1, 0)))
        if F.get('polew') is not None:
            pole = pole.lerp(Vector(F['polew']), F['pw'])
        pole = (pole - u * pole.dot(u)).normalized()
        ca = (a * a + dist * dist - b * b) / (2 * a * dist)
        knee = hip + u * (a * ca) + pole * (a * math.sqrt(max(0, 1 - ca * ca)))
        end = hip + u * dist
        n = pole.cross(u)
        for bn, dv, rest in (('thigh', knee - hip, H['shin' + sfx] - H['thigh' + sfx]),
                             ('shin', end - knee, ank0 - H['shin' + sfx])):
            put_world(bn + sfx, frame(dv, n) @ frame(rest, Vector((1, 0, 0))).transposed())
        put_world('foot' + sfx, fw)
        put('toe' + sfx, RX(-F['toe']))
    return L, off


def ARM(lower=78, swing=0, cross=0, twist=0, elbow=20, pron=0, flex=0, dev=0, curl=25, clav=(0, 0)):
    return dict(lower=lower, swing=swing, cross=cross, twist=twist, elbow=elbow, pron=pron,
                flex=flex, dev=dev, curl=curl, clav=clav)


def FOOT(x=0, y=0, z=0, pitch=0, yaw=8, roll=0, toe=None, knee=6, **k):
    return dict(x=x, y=y, z=z, pitch=pitch, yaw=yaw, roll=roll, toe=max(0, pitch) * .8 if toe is None else toe,
                knee=knee, **k)


def K(t, *keys, loop=None):
    """Monotone cubic through (time, value) keys: eased, no overshoot. Scalar or tuple values."""
    if isinstance(keys[0][1], tuple):
        return tuple(K(t, *[(k, v[i]) for k, v in keys], loop=loop) for i in range(len(keys[0][1])))
    ts, vs = [k[0] for k in keys], [float(k[1]) for k in keys]
    if loop:
        t = t % loop
        ts = [ts[-1] - loop] + ts + [ts[0] + loop]
        vs = [vs[-1]] + vs + [vs[0]]
        if t < ts[1] and ts[0] > t:
            t += loop
    if t <= ts[0]: return vs[0]
    if t >= ts[-1]: return vs[-1]
    n = len(ts)
    h = [ts[i + 1] - ts[i] for i in range(n - 1)]
    s = [(vs[i + 1] - vs[i]) / h[i] for i in range(n - 1)]
    m = [0.] * n
    for i in range(1, n - 1):
        if s[i - 1] * s[i] > 0:
            m[i] = 3 * (h[i - 1] + h[i]) / ((2 * h[i] + h[i - 1]) / s[i - 1] + (h[i] + 2 * h[i - 1]) / s[i])
    if loop:
        for a, b, c, d in ((0, 0, n - 3, n - 3), (n - 1, n - 1, 2, 2)):
            m[a] = m[c]
    i = max(j for j in range(n - 1) if ts[j] <= t)
    x = (t - ts[i]) / h[i]
    return ((1 + 2 * x) * (1 - x) ** 2 * vs[i] + x * (1 - x) ** 2 * h[i] * m[i]
            + x * x * (3 - 2 * x) * vs[i + 1] + x * x * (x - 1) * h[i] * m[i + 1])


def mix(a, b, w):
    if isinstance(a, dict): return {k: mix(a[k], b[k], w) if k in b else a[k] for k in a}
    if isinstance(a, tuple): return tuple(mix(x, y, w) for x, y in zip(a, b))
    return a if a is None else a + (b - a) * w


# --- idle: hunched sway, laboured breath, irregular twitches
def idle(t, T=2.5):
    s = lambda k, ph=0: math.sin(2 * math.pi * (k * t / T + ph))
    br = s(2, .0)
    tw = lambda c, w=.07: math.exp(-(((t - c + T / 2) % T - T / 2) / w) ** 2)
    j1, j2 = tw(.92) - .6 * tw(1.05), tw(1.86, .06) - .5 * tw(1.98, .07)
    sw = s(1)
    return dict(
        hip=(.022 * sw, .01 + .006 * s(1, .2), -.055 - .006 * s(2, .1)),
        hipR=(9 + 1 * s(1, .3), 1.8 * sw, -7 + 1.5 * s(1, .1)),
        spine1=(9 + 1.2 * br, -1.5 * s(1, -.04), 2), spine2=(11 + 1.8 * s(2, -.05), -1.5 * s(1, -.08), 3),
        chest=(13 - 2.6 * s(2, -.1), -1.2 * s(1, -.12) + 3 * j2, 3 + 3 * j2),
        neck=(2 + 1.5 * s(2, -.16), 5 + 2 * s(1, -.15) + 5 * j1, 2 + 5 * j1),
        head=(-26 + 2 * s(2, -.2) - 5 * j1, 7 + 3 * s(1, -.2) + 9 * j1, -2 + 5 * s(1, .35) + 9 * j1),
        jaw=3 + 3 * s(2, -.12) + 6 * j1,
        arm_l=ARM(lower=73 + 1.5 * s(1, -.1), swing=34 + 3 * s(1, -.12) + 2 * br, cross=-4, twist=2,
                  elbow=38 + 4 * s(1, -.2) + 7 * j2, pron=34, flex=20 + 4 * s(1, -.26) + 10 * j2,
                  curl=34 + 5 * s(2, -.2) + 22 * j2, clav=(3 - 3 * s(2, -.1), 9)),
        arm_r=ARM(lower=77 - 1.5 * s(1, -.1), swing=24 - 3 * s(1, -.14) + 2 * br, cross=-6, twist=-2,
                  elbow=26 + 4 * s(1, .3), pron=28, flex=14 + 5 * s(1, .22),
                  curl=28 + 5 * s(2, -.25) + 16 * j1, clav=(-4 - 3 * s(2, -.1), 12)),
        foot_l=FOOT(x=.045, y=-.07, yaw=12), foot_r=FOOT(x=.05, y=.085, yaw=22))


# --- run: 0.8 s cycle, feet planted at exactly 5.4 m/s, left arm clawing out, right arm flailing
def run(t, T=.8, V_=5.4):
    s = lambda k, ph=0: math.sin(2 * math.pi * (k * t / T + ph))
    by = -H['toe_l'].y
    y0, y1 = -.51, .41                       # ball of the foot at contact / toe-off
    st = (y1 - y0) / V_                      # stance time

    def foot(t0, lift, drag, x):
        u = (t - t0) % T
        if u < st:
            q = u / st
            y, z = y0 + V_ * u, 0
            pitch = K(q, (0, -6), (.25, 0), (.5, 8), (1, 56))
            tb = max(0, pitch)
        else:
            q = (u - st) / (T - st)
            y = K(q, (0, y1), (.10, y1 + .13), (.36, .36), (.62, -.16), (.86, -.545), (.93, -.575), (1, y0))
            z = K(q, (0, 0), (.14, .17), (.36, lift), (.6, lift * .72), (.84, .12), (1, 0))
            pitch = K(q, (0, 56), (.14, 78 + drag), (.38, 72), (.64, 26), (.88, -10), (1, -6))
            tb = K(q, (0, 56), (.2, 20), (.5, 6), (1, 0))
        return FOOT(x=x, y=y + by, z=z, pitch=pitch, yaw=5, toe=tb, knee=4)
    c = .085 / T                              # mid-stance phase of the left foot
    bob = lambda ph=0: math.cos(2 * math.pi * 2 * (t / T - c - .03 - ph))   # +1 = lowest
    sw = lambda ph=0: math.cos(2 * math.pi * (t / T - ph))                  # +1 = left foot contact
    return dict(
        hip=(.024 * sw(c), -.03, -.098 - .036 * bob() - .010 * sw(c)),
        hipR=(17 + 2.5 * bob(.05), -3.5 * sw(c), -11 * sw(.0)),
        spine1=(8 + 2 * bob(.08), 3 * sw(c + .03), 5 * sw(.03)),
        spine2=(9 + 2.5 * bob(.11), 3 * sw(c + .05), 7 * sw(.05)),
        chest=(9 + 3 * bob(.14), 3 * sw(c + .08) + 3, 8 * sw(.07) - 6),
        neck=(-8 - 2 * bob(.12), 2 * sw(c + .1), -5 * sw(.09) + 3),
        head=(-27 - 5 * bob(.2), 6 + 5 * sw(c + .16), -4 * sw(.12) + 3),
        jaw=9 + 5 * bob(.2),
        arm_l=ARM(lower=74, swing=104 - 11 * sw(.08) + 5 * bob(.16), cross=-3, twist=14,
                  elbow=34 + 13 * sw(.16), pron=52, flex=-14 + 11 * sw(.24), curl=36 + 12 * sw(.3),
                  clav=(6 - 3 * bob(.1), 16 - 4 * sw(.05))),
        arm_r=ARM(lower=68, swing=72 + 19 * sw(.08) + 7 * bob(.18), cross=-13, twist=8,
                  elbow=60 - 17 * sw(.17), pron=46, flex=4 - 17 * sw(.26), curl=42 - 12 * sw(.3),
                  clav=(3 - 4 * bob(.12), 8 + 6 * sw(.05))),
        foot_l=foot(0, .40, 0, -.03), foot_r=foot(T * .5, .31, 8, -.015))


HIT = .38


# --- attack: right claw goes up and back, whips diagonally down across the front
def attack(t, T=.9):
    a = idle(0)
    w = K(t, (0, 0), (.12, 1), (.68, 1), (T, 0))
    p = dict(
        hip=K(t, (0, a['hip']), (.20, (-.035, .075, -.10)), (HIT, (.03, -.15, -.145)), (.50, (.045, -.165, -.165)),
              (.66, (.02, -.07, -.10)), (T, a['hip'])),
        hipR=K(t, (0, a['hipR']), (.19, (0, -3, -24)), (.35, (17, 3, 17)), (.48, (20, 4, 24)), (.68, (13, 2, 4)),
               (T, a['hipR'])),
        spine1=K(t, (0, a['spine1']), (.20, (0, -2, -9)), (.36, (10, 2, 9)), (.50, (14, 3, 12)), (.70, (11, 1, 4)),
                 (T, a['spine1'])),
        spine2=K(t, (0, a['spine2']), (.21, (-3, -4, -12)), (.37, (11, 3, 12)), (.52, (16, 4, 15)), (.72, (13, 1, 5)),
                 (T, a['spine2'])),
        chest=K(t, (0, a['chest']), (.22, (-5, -6, -15)), (HIT, (12, 4, 15)), (.54, (17, 6, 18)), (.74, (15, 1, 6)),
                (T, a['chest'])),
        neck=K(t, (0, a['neck']), (.22, (4, 0, 14)), (HIT, (-6, 0, -12)), (.55, (0, 2, -10)), (.76, (3, 5, 0)),
               (T, a['neck'])),
        head=K(t, (0, a['head']), (.22, (-9, 4, 26)), (HIT, (-32, -5, -20)), (.56, (-26, -6, -16)),
               (.78, (-30, 6, -4)), (T, a['head'])),
        jaw=K(t, (0, a['jaw']), (.22, 6), (.36, 24), (.5, 18), (T, a['jaw'])),
        arm_r=ARM(
            lower=K(t, (0, a['arm_r']['lower']), (.21, 42), (.31, 58), (HIT, 80), (.5, 86), (T, a['arm_r']['lower'])),
            swing=K(t, (0, a['arm_r']['swing']), (.10, 60), (.23, 150), (.29, 152), (HIT, 126), (.45, 82), (.54, 48), (.62, 40),
                    (T, a['arm_r']['swing'])),
            cross=K(t, (0, a['arm_r']['cross']), (.23, -26), (.31, -44), (HIT, -42), (.50, 30), (.62, 28),
                    (T, a['arm_r']['cross'])),
            twist=K(t, (0, a['arm_r']['twist']), (.22, 0), (HIT, 20), (.6, 20), (T, a['arm_r']['twist'])),
            elbow=K(t, (0, a['arm_r']['elbow']), (.22, 100), (.29, 92), (HIT, 14), (.50, 24), (.64, 50),
                    (T, a['arm_r']['elbow'])),
            pron=K(t, (0, a['arm_r']['pron']), (.22, 20), (HIT, 52), (T, a['arm_r']['pron'])),
            flex=K(t, (0, a['arm_r']['flex']), (.24, -42), (.32, -36), (.42, 16), (.52, 40), (T, a['arm_r']['flex'])),
            curl=K(t, (0, a['arm_r']['curl']), (.20, 18), (.34, 30), (.44, 52), (.56, 58), (T, a['arm_r']['curl'])),
            clav=K(t, (0, a['arm_r']['clav']), (.22, (22, -10)), (HIT, (6, 26)), (.52, (-4, 24)),
                   (T, a['arm_r']['clav']))),
        arm_l=ARM(
            lower=K(t, (0, a['arm_l']['lower']), (.24, 66), (.42, 58), (T, a['arm_l']['lower'])),
            swing=K(t, (0, a['arm_l']['swing']), (.21, 82), (.42, 6), (.56, 2), (T, a['arm_l']['swing'])),
            cross=K(t, (0, a['arm_l']['cross']), (.21, 12), (.42, -10), (T, a['arm_l']['cross'])),
            twist=a['arm_l']['twist'],
            elbow=K(t, (0, a['arm_l']['elbow']), (.22, 48), (.45, 66), (T, a['arm_l']['elbow'])),
            pron=a['arm_l']['pron'],
            flex=K(t, (0, a['arm_l']['flex']), (.24, -10), (.5, 30), (T, a['arm_l']['flex'])),
            curl=K(t, (0, a['arm_l']['curl']), (.24, 22), (.5, 55), (T, a['arm_l']['curl'])),
            clav=K(t, (0, a['arm_l']['clav']), (.22, (4, 18)), (.44, (4, -8)), (T, a['arm_l']['clav']))),
        # right leg drives, left leg lunges and slams down just before the hit
        foot_l=FOOT(x=.045, yaw=12,
                    y=K(t, (0, -.07), (.13, -.06), (.33, -.33), (.62, -.33), (.80, -.07)),
                    z=K(t, (0, 0), (.13, .015), (.24, .11), (.335, 0), (.62, 0), (.71, .05), (.80, 0)),
                    pitch=K(t, (0, 0), (.13, 12), (.25, -8), (.335, 0), (.62, 0), (.70, 16), (.80, 0))),
        foot_r=FOOT(x=.05, y=.085, yaw=22, pitch=K(t, (0, 0), (.22, 0), (.38, 30), (.55, 32), (.75, 0))))
    del w
    return p


# --- hit: sharp snap back, damped return
def hit(t, T=11 / 30):
    a = idle(0)
    f = lambda pk, v, d=0: K(t, (0, 0), (pk + d, v), (pk + .13 + d, -.14 * v), (T, 0))
    add = lambda n, v, d=0: tuple(x + f(.07, y, d) for x, y in zip(a[n], v))
    p = dict(a)
    p['hip'] = tuple(x + f(.08, y) for x, y in zip(a['hip'], (-.02, .07, -.035)))
    p['hipR'] = add('hipR', (-8, -3, -7))
    p['spine1'], p['spine2'] = add('spine1', (-9, -2, -6)), add('spine2', (-12, -3, -9), .005)
    p['chest'], p['neck'] = add('chest', (-15, -5, -12), .01), add('neck', (9, -5, 5), .0)
    p['head'] = tuple(x + K(t, (0, 0), (.05, y * -.5), (.13, y), (.25, y * -.1), (T, 0))
                      for x, y in zip(a['head'], (-17, -9, 13)))
    p['jaw'] = a['jaw'] + f(.09, 15)
    for k, d in (('arm_l', dict(lower=-22, swing=26, elbow=30, flex=-34, curl=-16)),
                 ('arm_r', dict(lower=-30, swing=-22, elbow=36, flex=-30, curl=-14))):
        p[k] = dict(a[k], **{c: a[k][c] + f(.095, v) for c, v in d.items()})
    return p


# --- stagger: dead weight on wide feet, body orbits, head lolls late
def stagger(t, T=1.6):
    s = lambda k, ph=0: math.sin(2 * math.pi * (k * t / T + ph))
    o = lambda ph, k2=.0: s(1, -ph) + k2 * s(2, -ph)
    return dict(
        hip=(.058 * s(1), .015 + .035 * s(1, .25), -.125 - .018 * s(2, .1)),
        hipR=(13 + 3 * s(1, .2), 4 * s(1), 6 * s(1, .12)),
        spine1=(10 + 3 * s(1, .14), 4.5 * o(.05), 4 * o(-.05)),
        spine2=(12 + 3.5 * s(1, .08), 5.5 * o(.10), 5 * o(.0)),
        chest=(14 + 4 * s(1, .02), 6 * o(.15), 6 * o(.05)),
        neck=(13 + 5 * s(1, -.06), 8 * o(.23), 5 * o(.14)),
        head=(13 + 8 * s(1, -.14), 14 * o(.30, .15), 9 * o(.22)),
        jaw=11 + 4 * s(1, -.2),
        arm_l=ARM(lower=80 - 6 * o(.18), swing=50 + 11 * s(1, -.02), cross=-10, twist=0, elbow=13 + 6 * o(.26), pron=22,
                  flex=10 + 13 * o(.34), curl=20 + 6 * o(.4), clav=(-9, 14 + 3 * o(.1))),
        arm_r=ARM(lower=80 + 6 * o(.18), swing=48 + 12 * s(1, -.08), cross=-12, twist=0, elbow=15 - 6 * o(.28), pron=22,
                  flex=10 - 13 * o(.36), curl=20 - 6 * o(.4), clav=(-10, 14 - 3 * o(.1))),
        foot_l=FOOT(x=.10, y=-.05, yaw=16, knee=2), foot_r=FOOT(x=.105, y=.06, yaw=26, knee=-4))


# --- death: jolt, knees give way, drops onto them, topples onto chest and settles
def death(t, T=1.2):
    a = idle(0)
    A = lambda k, c: a[k][c]
    G = (0, -1, 0)
    pw = K(t, (0, 0), (.3, 1), (.62, 1), (.85, 0))
    leg = lambda x, y0, y1, yk, yaw, kn: FOOT(
        x=x, yaw=K(t, (0, yaw), (.9, yaw * .8)),
        y=K(t, (0, y0), (.18, y0), (.48, yk), (.62, yk), (.90, y1)),
        z=K(t, (0, 0), (.18, 0), (.48, .05), (.62, .05), (.90, .075)),
        pitch=K(t, (0, 0), (.18, 12), (.48, 82), (.62, 96), (.90, 156)),
        toe=K(t, (0, 0), (.2, 10), (.45, 34), (.62, 24), (.82, 0)), knee=K(t, (0, 6), (.5, 8), (.88, kn)), polew=G, pw=pw)
    return dict(
        hip=K(t, (0, a['hip']), (.10, (-.01, .07, -.08)), (.28, (.0, .06, -.24)), (.48, (.01, .02, -.535)),
              (.58, (.015, -.03, -.54)), (.84, (.03, -.16, -.845)), (.94, (.03, -.17, -.830)), (T, (.03, -.17, -.845))),
        hipR=K(t, (0, a['hipR']), (.10, (-4, -3, -8)), (.30, (6, 0, -4)), (.50, (14, 2, 2)), (.60, (28, 3, 4)),
               (.84, (86, 5, 9)), (.94, (83, 5, 9)), (T, (86, 5, 9))),
        spine1=K(t, (0, a['spine1']), (.10, (-4, -2, -4)), (.34, (10, 2, 0)), (.55, (22, 3, 0)), (.86, (4, 2, 2)),
                 (T, (3, 2, 2))),
        spine2=K(t, (0, a['spine2']), (.10, (-6, -3, -6)), (.36, (13, 3, 0)), (.57, (24, 4, 0)), (.86, (2, 3, 3)),
                 (T, (1, 3, 3))),
        chest=K(t, (0, a['chest']), (.11, (-8, -5, -8)), (.38, (15, 4, 0)), (.58, (24, 5, 2)), (.86, (-4, 3, 3)),
                (.95, (0, 3, 3)), (T, (-1, 3, 3))),
        neck=K(t, (0, a['neck']), (.09, (12, -4, 4)), (.22, (-8, 4, 0)), (.42, (6, 6, 0)), (.60, (24, 8, 4)),
               (.84, (-14, 6, 16)), (.95, (-6, 6, 18)), (T, (-8, 6, 18))),
        head=K(t, (0, a['head']), (.07, (-14, 2, -2)), (.15, (-38, -8, 8)), (.40, (-4, 8, 0)), (.60, (22, 12, 6)),
               (.84, (-22, 10, 34)), (.96, (-8, 10, 42)), (T, (-12, 10, 42))),
        jaw=K(t, (0, a['jaw']), (.12, 22), (.5, 12), (T, 14)),
        arm_l=ARM(
            lower=K(t, (0, A('arm_l', 'lower')), (.13, 48), (.45, 76), (.62, 62), (.86, -18), (T, -22)),
            swing=K(t, (0, A('arm_l', 'swing')), (.13, 50), (.42, 30), (.62, 62), (.86, 6), (T, 4)),
            cross=K(t, (0, 3), (.6, 0), (.86, 0)), twist=K(t, (0, A('arm_l', 'twist')), (.6, 8), (.86, 0)),
            elbow=K(t, (0, A('arm_l', 'elbow')), (.14, 66), (.46, 20), (.62, 40), (.88, 22), (T, 18)),
            pron=K(t, (0, A('arm_l', 'pron')), (.86, 0)),
            flex=K(t, (0, A('arm_l', 'flex')), (.16, -28), (.5, 24), (.88, -6), (.98, 4), (T, 2)),
            curl=K(t, (0, A('arm_l', 'curl')), (.15, 12), (.6, 30), (T, 22)),
            clav=K(t, (0, A('arm_l', 'clav')), (.6, (0, 8)), (.86, (20, 0)))),
        arm_r=ARM(
            lower=K(t, (0, A('arm_r', 'lower')), (.13, 42), (.45, 78), (.62, 70), (.86, 58), (T, 60)),
            swing=K(t, (0, A('arm_r', 'swing')), (.13, 4), (.42, 22), (.62, 34), (.86, 2), (T, 0)),
            cross=K(t, (0, 0), (.86, 0)), twist=K(t, (0, A('arm_r', 'twist')), (.6, 8), (.86, 0)),
            elbow=K(t, (0, A('arm_r', 'elbow')), (.14, 62), (.46, 18), (.62, 34), (.88, 16), (T, 14)),
            pron=K(t, (0, A('arm_r', 'pron')), (.86, 0)),
            flex=K(t, (0, A('arm_r', 'flex')), (.16, -26), (.5, 22), (.88, -4), (T, 2)),
            curl=K(t, (0, A('arm_r', 'curl')), (.15, 12), (.6, 30), (T, 26)),
            clav=K(t, (0, A('arm_r', 'clav')), (.6, (0, 8)), (.86, (0, 0)))),
        foot_l=leg(.05, -.07, .965, .30, 12, 25), foot_r=leg(.10, .085, .97, .36, 20, 60))


CLIPS = [('idle', idle, 75), ('run', run, 24), ('attack', attack, 27), ('hit', hit, 11),
         ('stagger', stagger, 48), ('death', death, 36)]

# ------------------------------------------------------------------ bake
for pb in rig.pose.bones:
    pb.rotation_mode = 'QUATERNION'
rig.animation_data_create()


def apply(L, off):
    for n in ORDER:
        B = REST[n]
        rig.pose.bones[n].rotation_quaternion = (B.transposed() @ L[n] @ B).to_quaternion()
    rig.pose.bones['hips'].location = REST['hips'].transposed() @ off


def skinned():
    dg = bpy.context.evaluated_depsgraph_get()
    me = body.evaluated_get(dg).data
    a = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


for name, fn, N in CLIPS:
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data.action = act
    poses = [solve(fn(f / FPS)) for f in range(N + 1)]
    lows = []
    for f, (L, off) in enumerate(poses):
        apply(L, off)
        bpy.context.view_layer.update()
        lows.append(skinned()[:, 2].min())
    if name == 'death':     # rest the body on the floor: smoothed per-frame lift where anything sinks
        lift = np.maximum(0, -np.array(lows) - .004)
        pad = np.pad(lift, 2, 'edge')
        lift = np.maximum(lift, np.convolve(pad, [.1, .2, .4, .2, .1], 'valid'))
        poses = [(L, off + Vector((0, 0, float(l)))) for (L, off), l in zip(poses, lift)]
        print('death lift', np.round(lift, 3))
    print(f'{name:8s} lowest point per frame min {min(lows):+.3f} max {max(lows):+.3f}')
    prev = {}
    for f, (L, off) in enumerate(poses):
        apply(L, off)
        rig.pose.bones['hips'].keyframe_insert('location', frame=f)
        for pb in rig.pose.bones:
            q = pb.rotation_quaternion.copy()
            if pb.name in prev and q.dot(prev[pb.name]) < 0:
                q.negate()
                pb.rotation_quaternion = q
            prev[pb.name] = q
            pb.keyframe_insert('rotation_quaternion', frame=f)
rig.animation_data.action = None
for pb in rig.pose.bones:
    pb.matrix_basis = Matrix()

# ------------------------------------------------------------------ export
for im in list(bpy.data.images):
    if im.users == 0:
        bpy.data.images.remove(im)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_yup=True, export_apply=False,
    export_image_format='JPEG', export_image_quality=88, export_tangents=False,
    export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
    export_frame_step=1, export_optimize_animation_size=True, export_def_bones=False,
    export_influence_nb=4, export_morph=False, export_cameras=False, export_lights=False)
body.data.calc_loop_triangles()
print('DONE tris', len(body.data.loop_triangles), 'bones', len(ORDER), 'bytes', os.path.getsize(OUT))
