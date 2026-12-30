"""Build the spitter enemy (assets/models/enemies/spitter.glb) from the supplied imp.glb.

  blender -b --factory-startup --python build_spitter.py -- <imp.glb> <spitter.glb> [clip,clip...]

Keeps the supplied mesh, re-bases its skeleton to clean metre-scale bones, converts the
spec/gloss material to metal/rough and generates the gameplay clips with a small pose solver
(FK torso, two-bone IK limbs). Author space is Blender's: Z up, character facing -Y, own left
at +X; poses are written as (left, forward, up) through V(). The glTF comes out Y up, facing +Z.
"""
import bpy, json, math, os, struct, sys, tempfile
import numpy as np
from mathutils import Vector, Matrix, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = os.path.abspath(argv[0]), os.path.abspath(argv[1])
ONLY = set(argv[2].split(',')) if len(argv) > 2 else None
assert SRC != OUT
SCALE = 1.36          # source metres -> game metres (idle crouch lands at ~2.4 m)
FPS = 30
PI2 = math.tau


def V(l, f, u):
    return Vector((l, -f, u))


# ------------------------------------------------------------------ import and clean-up

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.fps = FPS
bpy.ops.import_scene.gltf(filepath=SRC)

old_arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
body = max((o for o in bpy.data.objects if o.type == 'MESH' and o.find_armature() == old_arm
            and 'wounds' not in o.data.materials[0].name), key=lambda o: len(o.data.vertices))

M = Matrix.Scale(SCALE, 4) @ old_arm.matrix_world
heads = {b.name.rsplit('_', 1)[0].lower(): M @ b.head_local for b in old_arm.data.bones}

# (new name, source joint, parent, joint the bone points at)
BONES = [('hips', 'hips', None, 'spine')]
_sp = ['spine', 'spine1', 'spine2', 'spine3', 'spine4', 'spine5']
for _i, _s in enumerate(_sp):
    BONES.append((f'spine_{_i + 1}', _s, f'spine_{_i}' if _i else 'hips',
                  _sp[_i + 1] if _i < 5 else 'neck_base'))
BONES += [('neck', 'neck_base', 'spine_6', 'head'), ('head', 'head', 'neck', None), ('jaw', 'jaw', 'head', None)]
MERGE = {'neck1': 'neck', 'neck2': 'neck', 'neck3': 'neck'}   # weightless links
for _side, _s in (('left', 'l'), ('right', 'r')):
    BONES += [
        (f'thigh_{_s}', f'{_side}upleg', 'hips', f'{_side}leg'),
        (f'shin_{_s}', f'{_side}leg', f'thigh_{_s}', f'{_side}foot'),
        (f'foot_{_s}', f'{_side}foot', f'shin_{_s}', f'{_side}football'),
        (f'ball_{_s}', f'{_side}football', f'foot_{_s}', f'{_side}toemiddle1'),
        (f'clavicle_{_s}', f'{_side}clav', 'spine_6', f'{_side}arm'),
        (f'upperarm_{_s}', f'{_side}arm', f'clavicle_{_s}', f'{_side}armroll'),
        (f'upperarm_twist_{_s}', f'{_side}armroll', f'upperarm_{_s}', f'{_side}forearm'),
        (f'forearm_{_s}', f'{_side}forearm', f'upperarm_twist_{_s}', f'{_side}forearmroll'),
        (f'forearm_twist_{_s}', f'{_side}forearmroll', f'forearm_{_s}', f'{_side}hand'),
        (f'hand_{_s}', f'{_side}hand', f'forearm_twist_{_s}', f'{_side}handroll'),
        (f'palm_{_s}', f'{_side}handroll', f'hand_{_s}', f'{_side}handmiddle1'),
    ]
    for _t in ('index', 'middle', 'pinky'):
        BONES += [(f'toe_{_t}1_{_s}', f'{_side}toe{_t}1', f'ball_{_s}', f'{_side}toe{_t}2'),
                  (f'toe_{_t}2_{_s}', f'{_side}toe{_t}2', f'toe_{_t}1_{_s}', None)]
    for _t, _p in (('index', 'hand'), ('middle', 'palm'), ('pinky', 'palm'), ('thumb', 'hand')):
        BONES += [(f'{_t}1_{_s}', f'{_side}hand{_t}1', f'{_p}_{_s}', f'{_side}hand{_t}2'),
                  (f'{_t}2_{_s}', f'{_side}hand{_t}2', f'{_t}1_{_s}', None)]
    MERGE[f'{_side}toethumb1'] = MERGE[f'{_side}toethumb2'] = f'foot_{_s}'

REST = {n: heads[s].copy() for n, s, _, _ in BONES}
PARENT = {n: p for n, _, p, _ in BONES}
TAIL = {n: (heads[t].copy() if t else None) for n, _, _, t in BONES}
for n in TAIL:   # leaves continue along their parent
    if TAIL[n] is None:
        TAIL[n] = REST[n] + (Vector((0, 0, .2)) if n == 'head' else Vector((0, -.15, -.05)) if n == 'jaw'
                             else (REST[n] - REST[PARENT[n]]).normalized() * .09)

# Bake the source transforms into the mesh, then drop everything except the body.
mw = Matrix.Scale(SCALE, 4) @ body.matrix_world
body.parent = None
body.matrix_world = mw
for o in list(bpy.data.objects):
    if o is not body:
        bpy.data.objects.remove(o)
body.hide_set(False)
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
body.modifiers.clear()
body.name = body.data.name = 'spitter'

# Rename and merge vertex groups, at most 4 normalised influences.
src2new = {s: n for n, s, _, _ in BONES} | MERGE
old_groups = {g.index: g.name.rsplit('_', 1)[0].lower() for g in body.vertex_groups}
weights = []
for v in body.data.vertices:
    w = {}
    for g in v.groups:
        if g.weight > 0:
            n = src2new[old_groups[g.group]]
            w[n] = w.get(n, 0) + g.weight
    top = sorted(w.items(), key=lambda t: -t[1])[:4]
    total = sum(x for _, x in top)
    weights.append([(n, x / total) for n, x in top])
body.vertex_groups.clear()
vg = {n: body.vertex_groups.new(name=n) for n, *_ in BONES}
for i, w in enumerate(weights):
    for n, x in w:
        vg[n].add([i], x, 'REPLACE')

arm_data = bpy.data.armatures.new('spitter_rig')
arm = bpy.data.objects.new('spitter_rig', arm_data)
sc.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for n, _, p, _ in BONES:
    b = arm_data.edit_bones.new(n)
    b.head, b.tail = REST[n], TAIL[n]
    b.parent = arm_data.edit_bones[p] if p else None
bpy.ops.object.mode_set(mode='OBJECT')
body.parent = arm
mod = body.modifiers.new('Armature', 'ARMATURE')
mod.object = arm

# ------------------------------------------------------------------ material


def build_material():
    with open(SRC, 'rb') as f:
        f.read(12)
        n, _ = struct.unpack('<II', f.read(8))
        g = json.loads(f.read(n))
        f.read(8)
        blob = f.read()
    m = next(m for m in g['materials'] if 'wounds' not in m['name'])
    sg = m['extensions']['KHR_materials_pbrSpecularGlossiness']
    tmp = tempfile.mkdtemp()

    def load(tex, name, data):
        bv = g['bufferViews'][g['images'][g['textures'][tex['index']]['source']]['bufferView']]
        o = bv.get('byteOffset', 0)
        p = os.path.join(tmp, name + '.png')
        with open(p, 'wb') as fh:
            fh.write(blob[o:o + bv['byteLength']])
        im = bpy.data.images.load(p)
        im.name = name
        im.alpha_mode = 'CHANNEL_PACKED'
        if data:
            im.colorspace_settings.name = 'Non-Color'
        assert max(im.size) <= 2048
        return im

    base = load(sg['diffuseTexture'], 'spitter_base', False)
    gloss = load(sg['specularGlossinessTexture'], 'spitter_sg', True)
    emit = load(m['emissiveTexture'], 'spitter_emissive', False)
    norm = load(m['normalTexture'], 'spitter_normal', True)

    px = np.empty(len(gloss.pixels), np.float32)
    gloss.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    orm = np.ones_like(px)
    # Inverted gloss, lifted off mirror-wet so arena lights don't turn the skin to plastic.
    orm[:, 1] = .24 + .76 * (1 - px[:, 3] * sg['glossinessFactor'])
    orm[:, 2] = 0
    rough = bpy.data.images.new('spitter_rough', *gloss.size, alpha=False, is_data=True)
    rough.pixels.foreach_set(orm.ravel())
    rough.filepath_raw = os.path.join(tmp, 'spitter_rough.png')
    rough.file_format = 'PNG'
    rough.save()

    mat = bpy.data.materials.new('spitter')
    mat.use_nodes = True
    mat.use_backface_culling = False
    nt = mat.node_tree
    bsdf = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')

    def tex(im):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = im
        return t
    nt.links.new(tex(base).outputs['Color'], bsdf.inputs['Base Color'])
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tex(rough).outputs['Color'], sep.inputs[0])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tex(norm).outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    nt.links.new(tex(emit).outputs['Color'], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 3.5
    return mat


body.data.materials.clear()
body.data.materials.append(build_material())

# ------------------------------------------------------------------ pose solver

I = Quaternion()
SIDES = (('l', 1), ('r', -1))


def axis(a, deg):
    return Quaternion(a, math.radians(deg))


def rot(p=0, y=0, r=0):
    """Pitch forward, yaw to own left, roll (lean) to own left, in degrees."""
    return axis((0, 0, 1), y) @ axis((1, 0, 0), p) @ axis((0, 1, 0), r)


def frame(d, n):
    d = d.normalized()
    n = (n - d * n.dot(d)).normalized()
    return Matrix((d, n, d.cross(n))).transposed()


def remap(d0, n0, d1, n1):
    return (frame(d1, n1) @ frame(d0, n0).transposed()).to_quaternion()


def two_bone(root, target, a, b, pole):
    """Returns (upper dir, lower dir, bend normal, how far the target was out of reach)."""
    d = target - root
    dist = d.length
    d.normalize()
    lim = (a + b) * .998
    r = min(dist, lim)
    pole = (pole - d * pole.dot(d)).normalized()
    x = (a * a - b * b + r * r) / (2 * r)
    h = math.sqrt(max(0, a * a - x * x))
    k = root + d * x + pole * h
    e = root + d * r
    return (k - root).normalized(), (e - k).normalized(), pole.cross(d), max(0, dist - lim)


ARM, LEG = {}, {}
for s, sg in SIDES:
    a, b, c = REST[f'upperarm_{s}'], REST[f'forearm_{s}'], REST[f'hand_{s}']
    ARM[s] = dict(u=b - a, f=c - b, n=(b - a).cross(c - b), len=(b - a).length + (c - b).length)
    h, k, an, ba = (REST[f'{x}_{s}'] for x in ('thigh', 'shin', 'foot', 'ball'))
    across = (REST[f'toe_pinky1_{s}'] - REST[f'toe_index1_{s}']) * sg
    LEG[s] = dict(u=k - h, f=an - k, n=(k - h).cross(an - k), foot=ba - an, across=across,
                  toe=REST[f'toe_middle2_{s}'] - REST[f'toe_middle1_{s}'])

SPINE_W = [.14, .34, .58, .80, .93, 1.0]

# Neutral pose. Arms are per side: hand position from the shoulder in arm lengths
# (out, forward, up) in chest space, plus a vertical nudge `dz` in metres.
BASE = dict(hx=0, hf=0, hz=1.20, hp=8, hy=0, hr=0,
            sp=27, sy=0, sr=0, np=6, ny=0, nr=0, jaw=0, breath=0)
for s in 'lr':
    BASE |= {f'{k}_{s}': v for k, v in dict(
        o=.24, f=.62, u=-.36, po=1, pf=-.45, pu=-.15, clr=4, clf=6,
        tw=35, fl=-4, dv=0, cu=22, spr=0,
        bx=.33, bf=.02, bz=.0, fp=48, fy=16, toe=0, kx=.55, dz=0).items()}
BASE |= dict(bf_l=.33, bf_r=-.03)

HOME = -.18      # shifts the whole pose back so the leaning head stays near the origin
TOE_Z = .045     # ball joint height above the floor with the toes flat (tuned to the mesh)


def solve(c):
    """Channel dict -> {bone: (delta rotation in armature space, head position)}."""
    Q, P = {}, {}
    miss = 0.0

    def put(b, q):
        p = PARENT[b]
        Q[b] = q
        P[b] = P[p] + Q[p] @ (REST[b] - REST[p]) if p else V(c['hx'], c['hf'] + HOME, c['hz'])

    put('hips', rot(c['hp'], c['hy'], c['hr']))
    for i, w in enumerate(SPINE_W):
        put(f'spine_{i + 1}', Q['hips'] @ rot(c['sp'] * w - c['breath'] * (1 if i > 1 else 0), c['sy'] * w, c['sr'] * w))
    chest = Q['spine_6']
    look = rot(c['np'], c['ny'], c['nr'])           # head orientation is absolute
    put('neck', chest.slerp(look, .45))
    put('head', look)
    put('jaw', look @ rot(c['jaw']))

    for s, sg in SIDES:
        g = lambda k: c[f'{k}_{s}']
        # ---- leg: place the ball of the foot, derive the ankle, solve hip and knee
        L = LEG[s]
        fwd = axis((0, 0, 1), sg * g('fy'))
        lat = fwd @ Vector((1, 0, 0))

        def aim(deg):
            r = math.radians(deg)
            return fwd @ V(0, math.cos(r), -math.sin(r))
        qf = remap(L['foot'], L['across'], aim(g('fp')), lat)
        qt = remap(L['toe'], L['across'], aim(g('toe')), lat)
        put(f'thigh_{s}', I)
        ball = V(sg * g('bx'), g('bf') + HOME, g('bz') + TOE_Z)
        ankle = ball - qf @ L['foot']
        u, f, n, m = two_bone(P[f'thigh_{s}'], ankle, L['u'].length, L['f'].length,
                              Q['hips'].slerp(I, .5) @ V(sg * g('kx'), 1, .15))
        miss = max(miss, m)
        put(f'thigh_{s}', remap(L['u'], L['n'], u, n))
        put(f'shin_{s}', remap(L['f'], L['n'], f, n))
        put(f'foot_{s}', qf)
        put(f'ball_{s}', qf.slerp(qt, .6))
        for t in ('index', 'middle', 'pinky'):
            put(f'toe_{t}1_{s}', qt)
            put(f'toe_{t}2_{s}', qt)

        # ---- arm
        A = ARM[s]
        q = chest @ axis((0, 1, 0), -sg * g('clr')) @ axis((0, 0, 1), -sg * g('clf'))
        put(f'clavicle_{s}', q)
        put(f'upperarm_{s}', q)
        S = P[f'upperarm_{s}']
        tl = S + chest @ V(sg * g('o'), g('f'), g('u')) * A['len'] + V(0, 0, g('dz'))
        pole = chest @ V(sg * g('po'), g('pf'), g('pu'))
        u, f, n, _ = two_bone(S, tl, A['u'].length, A['f'].length, pole)
        qu = remap(A['u'], A['n'], u, n)
        rel = q.inverted() @ qu          # share the upper arm's axial twist with the shoulder
        ax = A['u'].normalized()
        tw = Quaternion((rel.w, *(ax * Vector((rel.x, rel.y, rel.z)).dot(ax)))).normalized()
        if tw.w < 0:
            tw = -tw
        put(f'upperarm_{s}', qu @ tw.slerp(I, .5).inverted())
        put(f'upperarm_twist_{s}', qu)
        qe = remap(A['f'], A['n'], f, n)
        put(f'forearm_{s}', qe)
        fa = A['f'].normalized()
        put(f'forearm_twist_{s}', qe @ axis(fa, -sg * g('tw') * .55))
        palm = Vector((0, 0, -1))
        palm = (palm - fa * palm.dot(fa)).normalized()
        flex = fa.cross(palm)
        qh = qe @ axis(fa, -sg * g('tw')) @ axis(flex, g('fl')) @ axis(palm, sg * g('dv'))
        put(f'hand_{s}', qh)
        put(f'palm_{s}', qh)
        cu = g('cu')
        for i, t in enumerate(('index', 'middle', 'pinky', 'thumb')):
            d = (REST[f'{t}2_{s}'] - REST[f'{t}1_{s}']).normalized()
            ca = d.cross(palm).normalized()
            k = .45 if t == 'thumb' else 1 + .12 * (i - 1)
            sp = axis(palm, sg * g('spr') * (-1, 0, 1, -1.2)[i])
            put(f'{t}1_{s}', qh @ sp @ axis(ca, cu * k * .8))
            put(f'{t}2_{s}', qh @ sp @ axis(ca, cu * k * 1.9))
    return Q, P, miss


# ------------------------------------------------------------------ curves

def spline(keys, t, period=None):
    """Hermite curve through (time, value) keys: eased at extremes, never overshooting."""
    if len(keys) == 1:
        return keys[0][1]
    if period:
        t %= period
        keys = [(a - period, v) for a, v in keys[-2:]] + keys + [(a + period, v) for a, v in keys[:2]]
    if t <= keys[0][0]:
        return keys[0][1]
    if t >= keys[-1][0]:
        return keys[-1][1]
    i = max(j for j in range(len(keys) - 1) if keys[j][0] <= t)

    def slope(j):
        return (keys[j + 1][1] - keys[j][1]) / (keys[j + 1][0] - keys[j][0])

    def tan(j):
        if j == 0 or j == len(keys) - 1:
            return 0
        a, b = slope(j - 1), slope(j)
        return 0 if a * b <= 0 else 2 * a * b / (a + b)
    (t0, v0), (t1, v1) = keys[i], keys[i + 1]
    h = t1 - t0
    x = (t - t0) / h
    return ((1 + 2 * x) * (1 - x) ** 2 * v0 + x * (1 - x) ** 2 * h * tan(i)
            + x * x * (3 - 2 * x) * v1 + x * x * (x - 1) * h * tan(i + 1))


# Seconds each part trails the hips, which gives successive breaking of joints.
LAG = dict(sp=.015, sy=.015, sr=.015, np=.03, ny=.03, nr=.03, jaw=.0)


def one_shot(keys, dur, start, back=True, lag=1.0):
    """keys: [(t, {channel: value})]. Channels leave from `start` and (if back) return to it."""
    ch = {}
    for t, d in keys:
        for k, v in d.items():
            assert k in start, k
            ch.setdefault(k, []).append((t, v))
    for k, ks in ch.items():
        if ks[0][0] > 0:
            ks.insert(0, (0, start[k]))
        if back and ks[-1][0] < dur:
            ks.append((dur, start[k]))

    def f(t):
        c = dict(start)
        for k, ks in ch.items():
            c[k] = spline(ks, t if t >= dur else t - LAG.get(k, 0) * lag)
        return c
    return f


def arm_keys(s, **kw):
    return {f'{k}_{s}': v for k, v in kw.items()}


# ------------------------------------------------------------------ clips

def idle(t, T=2.5):
    p = t / T
    c = dict(BASE)
    b = math.sin(PI2 * 2 * p)              # two breaths per loop
    b2 = math.sin(PI2 * (2 * p - .12))
    s = math.sin(PI2 * p)
    c['hz'] += -.012 * b
    c['hx'] += .028 * s
    c['hf'] += .010 * math.sin(PI2 * (p + .2))
    c['hr'] += 1.6 * s
    c['hy'] += 2.5 * math.sin(PI2 * (p - .1))
    c['breath'] = 2.6 * b2
    c['sp'] += 1.4 * b
    c['sy'] += 3.5 * math.sin(PI2 * (p - .16))
    c['sr'] -= 2.2 * math.sin(PI2 * (p - .05))
    c['ny'] = spline([(0, 0), (.45, 17), (.85, 19), (1.35, -14), (1.55, -17), (2.0, -15)], t, T)
    c['nr'] = spline([(0, 0), (.5, -5), (1.0, -3), (1.45, 7), (2.05, 4)], t, T)
    c['np'] += 1.5 * math.sin(PI2 * (2 * p - .25))
    c['jaw'] = 3 + 3 * math.sin(PI2 * (2 * p - .1))
    for s_, sg, ph in (('l', 1, .0), ('r', -1, .37)):
        c[f'clr_{s_}'] += 2.5 * b2
        c[f'u_{s_}'] += .018 * math.sin(PI2 * (2 * p - .2))
        c[f'f_{s_}'] += .03 * math.sin(PI2 * (p + ph))
        c[f'o_{s_}'] += .02 * math.sin(PI2 * (p + ph + .2))
        c[f'cu_{s_}'] = spline([(0, 22), (.35, 48), (.7, 8), (1.3, 26), (1.8, 14)], t + ph * T, T)
        c[f'spr_{s_}'] = spline([(0, 0), (.35, -3), (.7, 10), (1.3, 2)], t + ph * T, T)
        c[f'fl_{s_}'] += 9 * math.sin(PI2 * (p + ph + .3))
        c[f'tw_{s_}'] += 6 * math.sin(PI2 * (p + ph))
    return c


def swing(x, a, b, va, vb):
    """Hermite from a to b over x in 0..1 with end velocities (per unit x)."""
    return ((1 + 2 * x) * (1 - x) ** 2 * a + x * (1 - x) ** 2 * va
            + x * x * (3 - 2 * x) * b + x * x * (x - 1) * vb)


RUN_SPEED = 3.8


def run(t, T=22 / 30):
    p = t / T
    c = dict(BASE)
    st = .36                                # stance share of the cycle
    travel = RUN_SPEED * T * st
    front = .55
    w = PI2 * p
    c['hz'] = 1.235 - .05 * math.cos(2 * PI2 * (p - .15))
    c['hf'] = .02 * math.sin(2 * PI2 * (p - .05))
    c['hp'] = 17 + 3 * math.cos(2 * PI2 * (p - .1))
    c['hy'] = -12 * math.cos(w - .3)
    c['hr'] = 5 * math.sin(w)
    c['hx'] = .025 * math.sin(w)
    c['sp'] = 27 + 4 * math.cos(2 * PI2 * (p - .17))
    c['sy'] = 27 * math.cos(w - .45)
    c['sr'] = -7 * math.sin(w - .2)
    c['np'] = 4 + 2.5 * math.cos(2 * PI2 * (p - .25))
    c['ny'] = 3 * math.cos(w - .8)
    c['nr'] = 2.5 * math.sin(w - .6)
    c['jaw'] = 10 + 4 * math.cos(2 * PI2 * (p - .3))
    for s, sg, off in (('l', 1, 0), ('r', -1, .5)):
        q = (p + off) % 1
        c[f'bx_{s}'] = .17
        c[f'fy_{s}'] = 7
        c[f'kx_{s}'] = .16
        if q < st:
            x = q / st
            c[f'bf_{s}'] = front - travel * x
            c[f'bz_{s}'] = 0
            c[f'fp_{s}'] = spline([(0, 34), (.3, 40), (.65, 52), (1, 78)], x)
            c[f'toe_{s}'] = spline([(0, 0), (.75, 0), (1, 12)], x)
        else:
            x = (q - st) / (1 - st)
            v = -RUN_SPEED * T * (1 - st)
            c[f'bf_{s}'] = swing(x, front - travel, front, v * .9, v)
            c[f'bz_{s}'] = spline([(0, 0), (.16, .20), (.38, .44), (.62, .36), (.85, .13), (1, 0)], x)
            c[f'fp_{s}'] = spline([(0, 78), (.22, 112), (.5, 84), (.8, 32), (1, 34)], x)
            c[f'toe_{s}'] = spline([(0, 12), (.25, 80), (.55, 55), (.85, -12), (1, 0)], x)
        # arms counter the legs; hand trails the elbow a touch
        a = math.cos(w + PI2 * off - .25)             # +1: this side's leg is forward
        a2 = math.cos(w + PI2 * off - .6)
        c[f'f_{s}'] = .44 - .34 * a
        c[f'u_{s}'] = -.52 - .10 * a
        c[f'o_{s}'] = .27 + .10 * a
        c[f'po_{s}'], c[f'pf_{s}'], c[f'pu_{s}'] = .9, -.6, -.35
        c[f'clf_{s}'] = 6 - 14 * a
        c[f'clr_{s}'] = 6
        c[f'tw_{s}'] = 40
        c[f'fl_{s}'] = 6 + 16 * a2
        c[f'cu_{s}'] = 34 - 10 * a2
    return c


def strafe(t, T=.8):
    """Gallop shuffle: the left foot leads, the right closes, push off, float."""
    p = t / T
    c = dict(BASE)
    w = PI2 * p
    c['hz'] = 1.20 - .055 * math.cos(w - PI2 * .33)
    c['hx'] = .03 * math.sin(w - 1.0)
    c['hp'] = 12
    c['hr'] = 5 + 5 * math.cos(w - PI2 * .75)
    c['hy'] = 5 * math.sin(w - .6)
    c['sp'] = 30 + 3.5 * math.cos(w - PI2 * .38)
    c['sr'] = 2 - 6 * math.cos(w - PI2 * .80)
    c['sy'] = -7 * math.sin(w - .8)
    c['np'] = 5 + 2.5 * math.cos(w - PI2 * .45)
    c['nr'] = 2.5 * math.cos(w - PI2 * .9)
    c['jaw'] = 7
    for s, sg, at, st, x0 in (('l', 1, 0, .28, .70), ('r', -1, .43, .25, -.24)):
        q = (p - at) % 1
        tr = RUN_SPEED * T
        if q < st:
            x, y = q / st, 0
            bx = x0 - tr * q
            c[f'fp_{s}'] = spline([(0, 46), (.4, 46), (1, 66)], x)
            c[f'toe_{s}'] = spline([(0, 0), (.8, 0), (1, 6)], x)
        else:
            x = (q - st) / (1 - st)
            v = -tr * (1 - st)
            bx = swing(x, x0 - tr * st, x0, v * .5, v * .8)
            y = spline([(0, 0), (.3, .15), (.55, .19), (.8, .10), (1, 0)], x)
            c[f'fp_{s}'] = spline([(0, 66), (.3, 84), (.75, 52), (1, 46)], x)
            c[f'toe_{s}'] = spline([(0, 6), (.3, 38), (.8, 0), (1, 0)], x)
        c[f'bx_{s}'] = bx * sg
        c[f'bz_{s}'] = y
        c[f'bf_{s}'] = .22 if s == 'l' else -.02
        c[f'fy_{s}'] = 20 if s == 'l' else 8
        c[f'kx_{s}'] = .5 if s == 'l' else .3
        d = math.cos(w - PI2 * (.95 if s == 'l' else .02))
        c[f'o_{s}'] = .36 + .07 * d
        c[f'u_{s}'] = -.52 + .06 * math.cos(w - PI2 * .95)
        c[f'f_{s}'] = .40 + .05 * sg * math.sin(w - .8)
        c[f'clr_{s}'] = 5 + 4 * math.cos(w - PI2 * .9)
        c[f'cu_{s}'] = 24 + 10 * d
        c[f'fl_{s}'] = 8 + 9 * math.cos(w - PI2 * .1)
    return c


START = idle(0)

attack = one_shot([
    # gather: sink, coil right, left claw comes up to aim
    (.14, dict(hz=1.13, hf=-.03, sp=34, sy=-10, hy=-6)
     | arm_keys('r', o=.42, f=.12, u=-.42, cu=40, po=.9, pf=-.6, pu=-.1)
     | arm_keys('l', o=.10, f=.62, u=-.25)),
    # windup: weight on the back leg, chest opens, hand cocked behind the head
    (.36, dict(hz=1.19, hx=-.07, hf=-.13, hp=-2, hy=-20, hr=-3, sp=2, sy=-36, sr=-8, np=2, ny=-2, nr=-6, jaw=8)
     | arm_keys('r', o=.36, f=-.20, u=.50, po=1, pf=-.15, pu=-.1, clr=24, clf=-14, tw=10, fl=-35, cu=46, spr=4)
     | arm_keys('l', o=.05, f=.80, u=.08, clf=14, tw=10, cu=4, spr=8, fl=-18)
     | dict(bz_l=.17, bf_l=.30, fp_l=40, toe_l=12)),
    (.45, dict(hz=1.17, hx=-.05, hf=-.08, hy=-15, hp=1, sp=0, sy=-34, sr=-8, jaw=16)
     | arm_keys('r', o=.38, f=-.30, u=.52, po=1, pf=.25, pu=-.1, clr=26, clf=-14, fl=-48, cu=46)
     | arm_keys('l', o=.08, f=.76, u=.10)
     | dict(bz_l=.08, bf_l=.50, fp_l=38, toe_l=0)),
    # plant, hips lead, arm whips over the top; release at 0.60
    (.50, dict(bz_l=0, bf_l=.55, fp_l=42)),
    (.53, arm_keys('r', o=.30, f=.10, u=.72, po=1, pf=.45, pu=.0, clr=28, clf=0, fl=-42)),
    (.60, dict(hz=1.19, hx=.03, hf=.12, hy=8, hp=8, hr=2, sp=12, sy=14, sr=6, np=6, ny=0, nr=3, jaw=26)
     | arm_keys('r', o=.10, f=.66, u=.66, po=1, pf=.2, pu=-.1, clr=26, clf=14, tw=0, fl=0, cu=2, spr=12)
     | arm_keys('l', o=.32, f=.28, u=-.42, clf=0, cu=36, tw=30, spr=0, fl=8)),
    # follow-through, down and across the body
    (.72, dict(hz=1.11, hf=.20, hy=17, hp=18, sp=40, sy=30, sr=8, np=12, jaw=22, fp_r=62)
     | arm_keys('r', o=-.22, f=.66, u=-.24, po=1, pf=.0, pu=.35, clr=8, clf=20, fl=34, cu=30, spr=2)
     | arm_keys('l', o=.44, f=.06, u=-.62, clf=-8, pf=-.4, pu=-.6)),
    (.82, dict(hz=1.10, hf=.18, hy=15, sp=43, sy=27, sr=6, bf_l=.55, bz_l=0, fp_l=42)
     | arm_keys('r', o=-.18, f=.42, u=-.62, fl=30, cu=34, po=1, pf=-.3, pu=.3)
     | arm_keys('l', o=.42, f=.10, u=-.62)),
    (.96, dict(bf_l=.42, bz_l=.07, hz=1.16, fp_r=50) | arm_keys('r', o=.06, f=.40, u=-.64)),
], 1.1, START)

melee = one_shot([
    # snap back, then rake across from the outside; contact at 0.20
    (.085, dict(hz=1.15, hf=-.04, hy=-14, hp=6, sp=20, sy=-34, sr=-8, np=4, ny=-4, jaw=14)
     | arm_keys('r', o=.62, f=.02, u=.26, po=.7, pf=-.7, pu=-.2, clr=18, clf=-14, tw=30, fl=-32, cu=10, spr=12)
     | arm_keys('l', o=.30, f=.30, u=-.50)),
    (.145, arm_keys('r', o=.60, f=.50, u=.36, fl=-28)),
    (.20, dict(hz=1.13, hf=.14, hx=.03, hy=12, hp=14, sp=32, sy=16, sr=4, np=6, ny=2, jaw=28)
     | arm_keys('r', o=.12, f=.80, u=.40, po=.9, pf=-.2, pu=.1, clr=12, clf=20, tw=48, fl=4, cu=22, spr=12)),
    (.29, dict(hz=1.11, hf=.17, hy=22, sp=38, sy=38, sr=8, np=9, ny=4, jaw=22, fp_r=60)
     | arm_keys('r', o=-.44, f=.52, u=-.28, po=1, pf=.1, pu=.4, clr=6, clf=22, tw=42, fl=30, cu=44, spr=2)
     | arm_keys('l', o=.46, f=.10, u=-.58, clf=-10, pf=-.4, pu=-.6)),
    (.38, dict(hz=1.12, hf=.15, hy=19, sp=38, sy=34)
     | arm_keys('r', o=-.40, f=.40, u=-.46, fl=26, cu=40)
     | arm_keys('l', o=.44, f=.14, u=-.58)),
    (.55, dict(hz=1.18, hf=.05, fp_r=50) | arm_keys('r', o=.04, f=.44, u=-.62, cu=26)),
], 21 / 30, START, lag=.6)

hit = one_shot([
    (.07, dict(hz=1.15, hf=-.09, hx=-.02, hp=-6, hy=8, hr=-3, sp=6, sy=14, sr=-7, np=-16, ny=10, nr=-10, jaw=22)
     | arm_keys('l', o=.42, f=.30, u=-.30, cu=2, spr=14, fl=-14, clr=16, clf=-4)
     | arm_keys('r', o=.46, f=.34, u=-.26, cu=2, spr=14, fl=-18, clr=18, clf=-6)),
    (.15, dict(hz=1.13, hf=-.07, hp=4, sp=26, sy=10, np=2, nr=-7, jaw=12)
     | arm_keys('l', o=.38, f=.38, u=-.42, cu=26) | arm_keys('r', o=.40, f=.42, u=-.40, cu=26)),
], 11 / 30, START, lag=.7)


def stagger(t, T=1.6):
    p = t / T
    w = PI2 * p
    c = dict(BASE)
    s = math.sin
    c['hx'] = .075 * s(w)
    c['hf'] = .035 * s(2 * w + .6)
    c['hz'] = 1.075 - .030 * math.cos(2 * w - .5)
    c['hr'] = 5 * s(w - .1)
    c['hp'] = 14 + 3 * s(2 * w)
    c['hy'] = 5 * s(w + .8)
    c['sp'] = 48 + 5 * s(2 * w - .5)
    c['sr'] = 9 * s(w - .7)
    c['sy'] = 7 * s(w + .2)
    c['np'] = 52 + 9 * s(2 * w - 1.3)
    c['nr'] = 20 * s(w - 1.35)
    c['ny'] = 12 * s(w - .7)
    c['jaw'] = 16 + 5 * s(2 * w - 1.6)
    for k, sg, ph in (('l', 1, 0), ('r', -1, .5)):
        sway = s(w - 1.1)
        c[f'o_{k}'] = .16 + .11 * sway * -sg
        c[f'f_{k}'] = .80 + .05 * s(2 * w - 1.4 + ph)
        c[f'u_{k}'] = -.34 + .02 * s(2 * w)
        c[f'clr_{k}'] = -4
        c[f'clf_{k}'] = 16
        c[f'po_{k}'], c[f'pf_{k}'], c[f'pu_{k}'] = 1, -.5, .2
        c[f'fl_{k}'] = 16 + 11 * s(2 * w - 2.0 + ph)
        c[f'dv_{k}'] = 9 * s(w - 1.7) * sg
        c[f'cu_{k}'] = 26 + 6 * s(w - 2 + ph)
        c[f'tw_{k}'] = 45
        c[f'fp_{k}'] = 50 + 5 * s(w + (0 if k == 'r' else math.pi))
        c[f'kx_{k}'] = .15
    return c


# Knees go first, the torso folds over them, then it topples onto chest and right side.
death = one_shot([
    (.09, dict(hz=1.17, hf=-.06, hp=-6, sp=0, sy=16, sr=-8, np=-24, ny=8, nr=-10, jaw=30)
     | arm_keys('l', o=.50, f=.24, u=-.20, cu=0, spr=14, fl=-16, clr=18)
     | arm_keys('r', o=.54, f=.28, u=-.12, cu=0, spr=14, fl=-20, clr=20)),
    (.32, dict(hz=.92, hf=.02, hp=0, sp=18, sy=8, np=8, jaw=18, hr=-3,
               bf_l=.12, fp_l=62, bf_r=-.18, fp_r=66)
     | arm_keys('l', o=.44, f=.36, u=-.40, fl=6) | arm_keys('r', o=.42, f=.34, u=-.48, fl=6)),
    (.52, dict(hz=.55, hf=.10, hp=8, hr=-5, hy=-3, sp=44, sy=2, np=44, nr=8, ny=4,
               bf_l=-.40, fp_l=104, toe_l=70, bf_r=-.52, fp_r=108, toe_r=75, kx_l=.35, kx_r=.35)
     | arm_keys('l', o=.30, f=.62, u=-.46, clr=2) | arm_keys('r', o=.28, f=.60, u=-.50, clr=2)),
    (.78, dict(hz=.35, hf=.34, hp=54, hr=-10, hy=-8, sp=30, np=74, nr=16, ny=12, jaw=12,
               bf_l=-.62, bf_r=-.78, fp_l=140, fp_r=150, toe_l=130, toe_r=140, kx_l=.7, kx_r=.5)
     | arm_keys('l', o=.42, f=.55, u=.10, cu=10) | arm_keys('r', o=.42, f=.50, u=.05, cu=10)),
    (.95, dict(hz=.235, hf=.46, hp=84, hr=-9, hy=-12, sp=8, sy=0, sr=0, np=86, nr=28, ny=26, jaw=20,
               bf_l=-.72, bf_r=-1.02, fp_l=158, fp_r=164, kx_l=3, kx_r=1.6, toe_l=160, toe_r=168)
     | arm_keys('l', o=.60, f=.12, u=.42, po=1, pf=.4, pu=-.2, tw=0, fl=0)
     | arm_keys('r', o=.62, f=.10, u=.30, po=1, pf=.4, pu=-.2, tw=0, fl=0)),
    (1.05, dict(hz=.265, sp=4, np=80, jaw=14)),
    (1.2, dict(hz=.235, hf=.46, hp=86, hr=-8, hy=-13, sp=8, np=88, nr=34, ny=30, jaw=17,
               bf_l=-.74, bf_r=-1.05, fp_l=160, fp_r=166, kx_l=3, kx_r=1.6, toe_l=162, toe_r=170)
     | arm_keys('l', o=.60, f=.10, u=.46, fl=8, cu=30, spr=4)
     | arm_keys('r', o=.62, f=.08, u=.34, fl=8, cu=30, spr=4)),
], 1.3, START, back=False, lag=.8)

CLIPS = [('idle', idle, 75, True), ('run', run, 22, True), ('strafe', strafe, 24, True),
         ('attack', attack, 33, False), ('melee', melee, 21, False), ('hit', hit, 11, False),
         ('stagger', stagger, 48, True), ('death', death, 39, False)]

# ------------------------------------------------------------------ bake

REST_Q = {b.name: b.matrix_local.to_quaternion() for b in arm_data.bones}
arm.animation_data_create()
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'


def local(Q, P):
    out = {}
    for n in REST:
        p = PARENT[n]
        r = REST_Q[n]
        d = (Q[p].inverted() if p else I) @ Q[n]
        out[n] = (r.inverted() @ d @ r).normalized()
    return out, REST_Q['hips'].inverted() @ (P['hips'] - REST['hips'])


def floor_z():
    dg = bpy.context.evaluated_depsgraph_get()
    e = body.evaluated_get(dg)
    co = np.empty(len(e.data.vertices) * 3, np.float32)
    e.data.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def pose(L, loc):
    for n, q in L.items():
        arm.pose.bones[n].rotation_quaternion = q
    arm.pose.bones['hips'].location = loc
    bpy.context.view_layer.update()


PARTS = {k: [] for k in ('body', 'foot_l', 'foot_r', 'arm_l', 'arm_r')}
for i, w in enumerate(weights):
    n = w[0][0]
    part = ('foot' if n.startswith(('foot', 'ball', 'toe')) else
            'arm' if n.startswith(('forearm', 'hand', 'palm', 'index', 'middle', 'pinky', 'thumb')) else 'body')
    PARTS[part if part == 'body' else f'{part}_{n[-1]}'].append(i)

for name, fn, frames, loops in CLIPS:
    if ONLY and name not in ONLY:
        continue
    poses, worst, lows = [], 0, []
    for i in range(frames + 1):
        # the closing frame of a loop is the opening one, exactly
        c = fn((0 if loops and i == frames else i) / FPS)
        Q, P, miss = solve(c)
        worst = max(worst, miss)
        arm.animation_data.action = None
        L, loc = local(Q, P)
        pose(L, loc)
        co = floor_z()
        low = float(co[:, 2].min())
        for _ in range(4 if name == 'death' else 0):    # keep every part of the falling body on the floor
            sink = {k: max(0, .004 - float(co[idx, 2].min())) for k, idx in PARTS.items()}
            if max(sink.values()) < .005:
                break
            c['hz'] += sink['body']
            for s in 'lr':
                c[f'bz_{s}'] += sink[f'foot_{s}']
                c[f'dz_{s}'] += max(0, sink[f'arm_{s}'] - sink['body'])
            Q, P, miss = solve(c)
            L, loc = local(Q, P)
            pose(L, loc)
            co = floor_z()
            low = float(co[:, 2].min())
        lows.append(low)
        poses.append((L, loc))
        if i == 0 or (name == 'attack' and i == 18) or i == frames:
            hd = P['head']
            hr = P['hand_r']
            print(f'  {name} f{i}: top {co[:, 2].max():.2f} head joint {hd.z:.2f} fwd {-hd.y:.2f}'
                  f' hand_r glTF ({hr.x:.2f},{hr.z:.2f},{-hr.y:.2f})')
    print(f'CLIP {name}: {frames / FPS:.3f}s reach miss {worst:.3f} m, mesh low {min(lows):.3f}..{max(lows):.3f}')

    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    prev = {}
    for i, (L, loc) in enumerate(poses):
        for n, q in L.items():
            if n in prev and q.dot(prev[n]) < 0:
                q = -q
            prev[n] = q
            pb = arm.pose.bones[n]
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=i)
        arm.pose.bones['hips'].location = loc
        arm.pose.bones['hips'].keyframe_insert('location', frame=i)

arm.animation_data.action = bpy.data.actions.get('idle') or bpy.data.actions[0]
sc.frame_set(0)
for o in bpy.data.objects:
    o.select_set(o in (arm, body))
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
    export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
    export_optimize_animation_size=True, export_skins=True, export_influence_nb=4,
    export_image_format='JPEG', export_image_quality=92, export_tangents=False)
print('WROTE', OUT, round(os.path.getsize(OUT) / 1e6, 2), 'MB,', len(body.data.polygons), 'triangles')
