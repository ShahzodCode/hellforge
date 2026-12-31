"""Kit for this project's own monsters: sculpting with blended shapes, a light mesh with baked textures, a skeleton, moves.

Used by build_husk.py, build_spitter.py and build_bellows.py. Metres, Z up, the monster looks along -Y and its left is +X.
"""
import bpy, math, os, sys, time
import numpy as np
from mathutils import Matrix, Vector, Quaternion

T0 = time.time()
def step(what): print(f'MONSTER {time.time() - T0:5.1f} s  {what}', flush=True)
rad = math.radians
A = lambda *v: np.array(v, np.float32)
def ss(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- sculpting: distances on a grid
class Sculpt:
    """Every shape is blended into the ones before it over `k` metres, or cut out of them."""
    def __init__(s, lo, hi, h):
        s.lo, s.h = np.array(lo, np.float32), h
        n = np.ceil((np.array(hi) - lo) / h).astype(int)
        s.d, s.m, s.names = np.full(n, 1, np.float32), np.zeros(n, np.uint8), []

    def id(s, mat):
        if mat not in s.names: s.names.append(mat)
        return s.names.index(mat)

    def op(s, f, lo, hi, k, mat, cut=False):
        pad = k + .02
        i0 = np.maximum(0, np.floor((np.minimum(lo, hi) - pad - s.lo) / s.h).astype(int))
        i1 = np.minimum(s.d.shape, np.ceil((np.maximum(lo, hi) + pad - s.lo) / s.h).astype(int) + 1)
        if (i1 <= i0).any(): return
        box = tuple(slice(a, b) for a, b in zip(i0, i1))
        X, Y, Z = (s.lo[i] + s.h * np.arange(i0[i], i1[i], dtype=np.float32) for i in range(3))
        q = f(X[:, None, None], Y[None, :, None], Z[None, None, :]); D = s.d[box]
        if cut: q = -q
        soft = np.maximum(k - np.abs(D - q), 0) ** 2 / (4 * k) if k > 0 else 0
        if mat is not None:
            M = s.m[box]; M[(q > D - .002) if cut else (q < D)] = s.id(mat)
        s.d[box] = np.maximum(D, q) + soft if cut else np.minimum(D, q) - soft

    def each(s, both):      # the shape, and the same on the other side
        return (1, -1) if both else (1,)

    def cone(s, a, b, ra, rb, k=.02, mat='skin', both=False, flat=None, cut=False):
        """From a to b, round at the ends. `flat` = (direction, how thick along it, 1 is round)"""
        for sg in s.each(both):
            p, q = A(*a) * A(sg, 1, 1), A(*b) * A(sg, 1, 1); u = q - p; L = float(u @ u) + 1e-9
            if flat: n = A(*flat[0]) * A(sg, 1, 1); n /= np.linalg.norm(n); w = 1 / flat[1] - 1
            def f(X, Y, Z):
                x, y, z = X - p[0], Y - p[1], Z - p[2]
                t = np.clip((x * u[0] + y * u[1] + z * u[2]) / L, 0, 1)
                x, y, z = x - t * u[0], y - t * u[1], z - t * u[2]
                if flat: e = (x * n[0] + y * n[1] + z * n[2]) * w; x, y, z = x + e * n[0], y + e * n[1], z + e * n[2]
                r = np.sqrt(x * x + y * y + z * z) - (ra + (rb - ra) * t)
                return r * min(1, flat[1] * 1.3) if flat else r
            r = max(ra, rb); s.op(f, np.minimum(p, q) - r, np.maximum(p, q) + r, k, mat, cut)

    def path(s, pts, radii, k=.02, mat='skin', both=False, flat=None, n=5):
        """A smooth tube through points"""
        P, R = np.array(pts, float), np.array(radii, float); out = []
        for i in range(len(P) - 1):
            a, b, c, d = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
            for t in np.linspace(0, 1, n, endpoint=False):
                out.append((.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3), R[i] + (R[i + 1] - R[i]) * t))
        out.append((P[-1], R[-1]))
        for (p, r), (q, w) in zip(out, out[1:]): s.cone(p, q, r, w, k, mat, both, flat)

    def ell(s, c, r, rot=(0, 0, 0), k=.03, mat='skin', both=False, cut=False):
        for sg in s.each(both):
            C = A(*c) * A(sg, 1, 1); R = np.array(E(rot[0], rot[1] * sg, rot[2] * sg), np.float32); e = np.abs(R) @ A(*r)
            def f(X, Y, Z):
                x, y, z = X - C[0], Y - C[1], Z - C[2]
                l = [x * R[0, i] + y * R[1, i] + z * R[2, i] for i in range(3)]
                a = np.sqrt(sum((l[i] / r[i]) ** 2 for i in range(3))); b = np.sqrt(sum((l[i] / r[i] ** 2) ** 2 for i in range(3))) + 1e-9
                return a * (a - 1) / b
            s.op(f, C - e, C + e, k, mat, cut)

    def ring(s, c, axis, R, r, k=.004, mat='iron', both=False, high=1):
        """A ring; `high` stretches its cross-section along the axis, for a band"""
        for sg in s.each(both):
            C, n = A(*c) * A(sg, 1, 1), A(*axis) * A(sg, 1, 1); n = n / np.linalg.norm(n)
            def f(X, Y, Z):
                x, y, z = X - C[0], Y - C[1], Z - C[2]; h = x * n[0] + y * n[1] + z * n[2]
                rho = np.sqrt(np.maximum(x * x + y * y + z * z - h * h, 0)) - R
                return np.sqrt(rho * rho + np.maximum(np.abs(h) - r * (high - 1), 0) ** 2) - r
            s.op(f, C - R - r * high, C + R + r * high, k, mat)

    def back(s, z):     # how far back the body reaches at height z, in the middle
        i = np.rint((A(0, 0, z) - s.lo) / s.h).astype(int); return s.lo[1] + s.h * np.flatnonzero(s.d[i[0], :, i[2]] < 0).max()

    def mats(s, P):
        i = np.clip(np.rint((P - s.lo) / s.h).astype(int), 0, np.array(s.m.shape) - 1)
        return s.m[i[:, 0], i[:, 1], i[:, 2]]

    def mesh(s):
        import openvdb
        g = openvdb.FloatGrid(.05); g.copyFromArray(np.clip(s.d, -.05, .05))
        P, Q = g.convertToQuads(0); P = P * s.h + s.lo
        v = P[Q].astype(np.float64); n = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0]); vol = (n * v[:, 0]).sum()
        return P.astype(np.float32), (Q[:, ::-1] if vol < 0 else Q).astype(np.int32)


# ---------------------------------------------------------------- noise at points
TABLE = np.random.default_rng(7).random((64, 64, 64), np.float32).ravel()     # random numbers in space, repeating every 64 steps
def _at(x, y, z, seed): return TABLE[((x + seed * 17) & 63) * 4096 + ((y + seed * 29) & 63) * 64 + ((z + seed * 41) & 63)]

def spreadout(f):       # in pieces, on several threads
    from concurrent.futures import ThreadPoolExecutor
    def g(P, *a, **k):
        P = np.asarray(P, np.float32); parts = [P[i:i + 40000] for i in range(0, len(P), 40000)]
        with ThreadPoolExecutor(6) as pool: out = list(pool.map(lambda q: f(q, *a, **k), parts))
        return tuple(np.concatenate(o) for o in zip(*out)) if isinstance(out[0], tuple) else np.concatenate(out)
    return g

@spreadout
def noise(P, f, seed=0, oct=1):
    out, amp, tot = np.zeros(len(P), np.float32), 1, 0
    for o in range(oct):
        p = P * np.float32(f); i = np.floor(p); t = p - i; t = t * t * (3 - 2 * t); x, y, z = i.astype(np.int32).T; u, v, w = t.T; q = seed + o
        a, b, c, d = (_at(x, y + j, z + k, q) * (1 - u) + _at(x + 1, y + j, z + k, q) * u for j, k in ((0, 0), (1, 0), (0, 1), (1, 1)))
        out += ((a * (1 - v) + b * v) * (1 - w) + (c * (1 - v) + d * v) * w) * amp; tot += amp; amp *= .5; f *= 2.03
    return out / tot

@spreadout
def cells(P, f, seed=0):
    """Distances to the nearest and second nearest of scattered points: F2-F1 is small along cracks"""
    p = P * np.float32(f); i = np.floor(p); t = p - i; x, y, z = i.astype(np.int32).T; a = np.full(len(P), 9, np.float32); b = a.copy()
    for j in range(27):
        g = (j % 3 - 1, j // 3 % 3 - 1, j // 9 - 1); X, Y, Z = x + g[0], y + g[1], z + g[2]
        d = sum((_at(X, Y, Z, seed + k) + g[k] - t[:, k]) ** 2 for k in range(3)); b = np.where(d < a, a, np.minimum(b, d)); a = np.minimum(a, d)
    return np.sqrt(a), np.sqrt(b)

def lerp(a, b, t): return a + (b - a) * (t[:, None] if np.ndim(t) else t)


# ---------------------------------------------------------------- meshes
def new_mesh(name, P, F):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(P)); me.vertices.foreach_set('co', np.asarray(P, np.float32).ravel())
    n = F.shape[1]; me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.ravel())
    me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(len(F), dtype=np.int32) * n)
    me.update(calc_edges=True)
    me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o

def co(me): a = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def normals(me): a = np.empty(len(me.vertices) * 3, np.float32); me.vertex_normals.foreach_get('vector', a); return a.reshape(-1, 3)
def edges(me): a = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', a); return a.reshape(-1, 2)
def spread(X, E_, n):    # averages with the neighbours, n times
    c = np.bincount(E_.ravel(), minlength=len(X)).astype(np.float32); c = np.maximum(c, 1)
    X = np.asarray(X, np.float32); one = X.ndim == 1; X = X[:, None] if one else X
    for _ in range(n):
        X = np.stack([np.bincount(E_[:, 0], X[E_[:, 1], j], len(X)) + np.bincount(E_[:, 1], X[E_[:, 0], j], len(X)) for j in range(X.shape[1])], 1) / c[:, None]
    return (X[:, 0] if one else X).astype(np.float32)

def finer(P, Q):
    """Every square in four, with the steps of the grid smoothed away. The first points stay the old ones"""
    n = len(P); e = np.sort(np.stack([Q, np.roll(Q, -1, 1)], 2).reshape(-1, 2), 1).astype(np.int64)
    u, i = np.unique(e[:, 0] * n + e[:, 1], return_inverse=True); i = i.reshape(-1, 4); e = np.stack([u // n, u % n], 1)
    mid = n + i; c = n + len(e) + np.arange(len(Q))[:, None]
    F = np.concatenate([np.concatenate([Q[:, k:k + 1], mid[:, k:k + 1], c, mid[:, k - 1:k] if k else mid[:, 3:4]], 1) for k in range(4)]).astype(np.int32)
    return np.concatenate([P, P[e].mean(1), P[Q].mean(1)]).astype(np.float32), F

def active(o, *more):
    bpy.ops.object.select_all(action='DESELECT')
    for q in (o, *more): q.select_set(True)
    bpy.context.view_layer.objects.active = o

def applied(o, kind, **k):
    m = o.modifiers.new('m', kind)
    for a, v in k.items(): setattr(m, a, v)
    active(o); bpy.ops.object.modifier_apply(modifier=m.name)


def build(S, relief, paint, tris):
    """The finished sculpture and its light version. `relief(P, N, is_)` gives metres outward, `paint(P, N, hollow, is_)` colour and glow"""
    P, Q = S.mesh(); step(f'sculpted {len(P)} points')
    F = np.concatenate([Q[:, (0, 1)], Q[:, (1, 2)]]); P = P + .5 * (spread(P, F, 1) - P); base = len(P); P, F = finer(P, Q)
    hi = new_mesh('high', P, F); P = P + .6 * (spread(P, edges(hi.data), 2) - P); hi.data.vertices.foreach_set('co', P.ravel()); hi.data.update(); N = normals(hi.data); M = S.mats(P); E_ = edges(hi.data)
    step('made finer')
    def is_(*names): return np.isin(M, [S.names.index(n) for n in names if n in S.names])
    P = P + N * relief(P, N, is_)[:, None]
    P[:, 2] = np.maximum(P[:, 2], .002)      # flat soles
    hi.data.vertices.foreach_set('co', P.ravel()); hi.data.update(); N = normals(hi.data)
    step('relief')
    fine = ((spread(P, E_, 2) - P) * N).sum(1); wide = ((spread(P, E_, 14) - P) * N).sum(1)    # above 0 in a hollow
    step('hollows')
    C, G = paint(P, N, np.clip(fine / .0006, -1, 1) * .5 + np.clip(wide / .003, -1, 1) * .5, is_)
    for name, v in (('paint', C), ('glow', G)):
        a = hi.data.color_attributes.new(name, 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.c_[np.clip(v, 0, 4), np.ones(len(v))].astype(np.float32).ravel())
    step(f'painted {len(P)} points')
    lo = new_mesh('body', P[:base] + .7 * (spread(P, E_, 3)[:base] - P[:base]), Q)
    step('copied')
    applied(lo, 'DECIMATE', ratio=min(1, tris / (len(Q) * 2)), use_collapse_triangulate=True)
    lo.data.polygons.foreach_set('use_smooth', np.ones(len(lo.data.polygons), bool))
    lo['m'] = [int(i) for i in S.mats(co(lo.data))]
    step(f'light version: {len(lo.data.polygons)} triangles')
    return hi, lo


# ---------------------------------------------------------------- textures
def gpu(scene):
    scene.render.engine = 'CYCLES'
    P = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
        try: P.compute_device_type = kind
        except TypeError: continue
        P.get_devices()
        if any(d.type == kind for d in P.devices):
            for d in P.devices: d.use = d.type == kind
            scene.cycles.device = 'GPU'; return

def srgb(x): return np.where(x <= .0031308, 12.92 * x, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)

def bake(hi, lo, name, out, size=1024, shade=.75, reach=.02):
    scene = bpy.context.scene; active(lo)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=rad(66), island_margin=.003, area_weight=.2, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    step('unwrapped'); gpu(scene); scene.render.use_persistent_data = True
    src = bpy.data.materials.new('src'); src.use_nodes = True; N, L = src.node_tree.nodes, src.node_tree.links; N.clear()
    at, em, o = N.new('ShaderNodeAttribute'), N.new('ShaderNodeEmission'), N.new('ShaderNodeOutputMaterial')
    L.new(at.outputs['Color'], em.inputs[0]); L.new(em.outputs[0], o.inputs[0]); hi.data.materials.clear(); hi.data.materials.append(src)
    dst = bpy.data.materials.new(name); dst.use_nodes = True; lo.data.materials.clear(); lo.data.materials.append(dst)
    N, L = dst.node_tree.nodes, dst.node_tree.links; b = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    t = N.new('ShaderNodeTexImage'); N.active = t
    tmp = bpy.data.images.new('tmp', size, size, float_buffer=True); tmp.colorspace_settings.name = 'Non-Color'; t.image = tmp
    active(lo, hi); px = {}
    for key, kind, attr, n in (('color', 'EMIT', 'paint', 4), ('glow', 'EMIT', 'glow', 4), ('normal', 'NORMAL', None, 4), ('ao', 'AO', None, 48)):
        if attr: at.attribute_name = attr
        scene.cycles.samples = n
        step(f'baking {key}')
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=reach, max_ray_distance=reach * 2.2, margin=6, normal_space='TANGENT')
        a = np.empty(size * size * 4, np.float32); tmp.pixels.foreach_get(a); px[key] = a.reshape(size, size, 4)[..., :3].copy()
    step(f'baked on {scene.cycles.device}')
    px['color'] = px['color'] * (1 - shade + shade * np.clip(px.pop('ao')[..., :1] * 1.15, 0, 1))
    px['glow'] = px['glow'].reshape(size // 2, 2, size // 2, 2, 3).mean((1, 3))       # half the size is plenty for a glow
    N.remove(t)
    def tex(key):
        q = px[key]; s = q.shape[0]; im = bpy.data.images.new(f'{name}_{key}', s, s)
        if key == 'normal': im.colorspace_settings.name = 'Non-Color'
        else: q = srgb(np.clip(q, 0, 1))
        im.pixels.foreach_set(np.dstack([q, np.ones(q.shape[:2])]).astype(np.float32).ravel()); im.update()
        im.filepath_raw = f'{out}/{name}_{key}.png'; im.file_format = 'PNG'; im.save(); im.pack()
        n = N.new('ShaderNodeTexImage'); n.image = im; return n.outputs[0]
    L.new(tex('color'), b.inputs['Base Color']); b.inputs['Roughness'].default_value = .72; b.inputs['Metallic'].default_value = 0
    nm = N.new('ShaderNodeNormalMap'); L.new(tex('normal'), nm.inputs['Color']); L.new(nm.outputs[0], b.inputs['Normal'])
    L.new(tex('glow'), b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 2
    bpy.data.images.remove(tmp)


# ---------------------------------------------------------------- skeleton
def RX(a): return Matrix.Rotation(rad(a), 3, 'X')
def RY(a): return Matrix.Rotation(rad(a), 3, 'Y')
def RZ(a): return Matrix.Rotation(rad(a), 3, 'Z')
def E(p=0, r=0, y=0): return RZ(y) @ RY(r) @ RX(p)      # pitch: + leans forward, roll: + leans to its left, yaw: + turns to its left

class Rig:
    """`bones`: name -> (parent, start, end). Left ones end in _l and are mirrored."""
    def __init__(s, bones):
        s.at, s.end, s.up = {}, {}, {}
        for n, (p, a, b) in bones.items():
            for sg, q in (((1, '_l'), (-1, '_r')) if n.endswith('_l') else ((1, ''),)):
                name = n[:-2] + q if q else n; par = p and (p[:-2] + q if p.endswith('_l') else p)
                s.at[name], s.end[name], s.up[name] = Vector((a[0] * sg, a[1], a[2])), Vector((b[0] * sg, b[1], b[2])), par
        s.order = list(s.at)
        arm = bpy.data.armatures.new('rig'); s.o = bpy.data.objects.new('rig', arm); bpy.context.scene.collection.objects.link(s.o)
        active(s.o); bpy.ops.object.mode_set(mode='EDIT')
        for n in s.order:
            e = arm.edit_bones.new(n); e.head, e.tail = s.at[n], s.end[n]; e.roll = 0
            if s.up[n]: e.parent = arm.edit_bones[s.up[n]]
        bpy.ops.object.mode_set(mode='OBJECT')
        s.rest = {n: arm.bones[n].matrix_local.to_3x3() for n in s.order}
        for pb in s.o.pose.bones: pb.rotation_mode = 'QUATERNION'

    def skin(s, o, names, fixed, thick={}, soft=4, power=5):
        """Weights by distance to the bones, evened out over the surface. `fixed`: material -> bone it belongs to"""
        P, M = co(o.data), np.array(o['m']); W = np.zeros((len(P), len(s.order)), np.float32)
        for j, n in enumerate(s.order):
            a, u = np.array(s.at[n]), np.array(s.end[n] - s.at[n]); t = np.clip(((P - a) @ u) / (u @ u), 0, 1)
            d = np.linalg.norm(P - a - t[:, None] * u, axis=1) / thick.get(n.rsplit('_', 1)[0] if n[-2:] in ('_l', '_r') else n, 1)
            W[:, j] = 1 / (d + .004) ** power
            if n.endswith('_l'): W[P[:, 0] < -.01, j] = 0
            if n.endswith('_r'): W[P[:, 0] > .01, j] = 0
        W /= W.sum(1, keepdims=True); E_ = edges(o.data)
        def lock():
            for m, b in fixed.items():
                if m not in names: continue
                i = np.flatnonzero(M == names.index(m))
                for sg, q in ((1, '_l'), (-1, '_r')) if b.endswith('_l') else ((0, ''),):
                    k = i if not sg else i[P[i, 0] * sg > 0]; W[k] = 0; W[k, s.order.index(b[:-2] + q if q else b)] = 1
        for _ in range(soft): lock(); W = .4 * W + .6 * spread(W, E_, 1)
        lock()
        cut = np.sort(W, 1)[:, -4][:, None]; W = np.where((W >= cut) & (W > .02), W, 0); W /= W.sum(1, keepdims=True)
        for j, n in enumerate(s.order):
            g = o.vertex_groups.new(name=n)
            for i in np.flatnonzero(W[:, j]): g.add((int(i),), float(W[i, j]), 'REPLACE')
        o.parent = s.o; o.modifiers.new('rig', 'ARMATURE').object = s.o

    # ---- One moment: turns {bone: E(...)} relative to the parent, plus targets for feet and hands
    def solve(s, p):
        D, X = {}, {}
        for n in s.order:
            up = s.up[n]; base = D[up] if up else Matrix.Identity(3)
            X[n] = X[up] + base @ (s.at[n] - s.at[up]) if up else s.at[n] + Vector(p.get('move', (0, 0, 0)))
            if n in D: continue
            t = p.get(n); D[n] = base @ (E(*t) if t is not None else Matrix.Identity(3))
            side = n[-2:]
            if n == 'thigh' + side: s.leg(p, side, D, X)
            elif n == 'upperarm' + side and 'hand' + side in p: s.reach(p, side, D, X)
        return D, X[s.order[0]] - s.at[s.order[0]]

    def frame(s, d, n):
        d = d.normalized(); n = (n - d * n.dot(d)).normalized(); return Matrix((d, n, d.cross(n))).transposed()

    def two(s, a, b, c, goal, bend, D, X, twist=0):
        """Points bones a and b so that c lands on `goal`, bending towards `bend`"""
        l1, l2 = (s.at[b] - s.at[a]).length, (s.at[c] - s.at[b]).length; to = goal - X[a]; L = to.length
        lim = (l1 + l2) * .995
        if L > lim: to *= lim / L; L = lim
        L = max(L, abs(l1 - l2) + .01); u = to.normalized(); bend = (bend - u * bend.dot(u)).normalized()
        k = (l1 * l1 - l2 * l2 + L * L) / (2 * L); mid = u * k + bend * math.sqrt(max(l1 * l1 - k * k, 0))
        r1, r2 = s.at[b] - s.at[a], s.at[c] - s.at[b]; ru = (r1 + r2).normalized(); rb = r1 - ru * r1.dot(ru)
        if rb.length < 1e-4: rb = Vector((0, 1, 0))
        D[a] = s.frame(mid, bend) @ s.frame(r1, rb).transposed(); D[b] = s.frame(to - mid, bend) @ s.frame(r2, rb).transposed()
        if twist: D[b] = Matrix.Rotation(rad(twist), 3, to - mid) @ D[b]

    def leg(s, p, q, D, X):
        """foot: (x, y, z of the ball of the foot against its place at rest, heel up, turned out, toes up, knee out)"""
        sg = 1 if q == '_l' else -1; x, y, z, pitch, yaw, toe, knee = (*p.get('foot' + q, (0, 0, 0)), 0, 0, 0, 0)[:7]
        F = RZ(yaw * sg) @ RX(pitch); ball = s.at['toe' + q] + Vector((x * sg, y, z))
        D['foot' + q] = F; D['toe' + q] = RZ(yaw * sg) @ RX(-toe)
        r = s.at['shin' + q] - s.at['thigh' + q]; r2 = s.at['foot' + q] - s.at['shin' + q]; way = 1 if (r.normalized() - r2.normalized()).y < 0 else -1
        s.two('thigh' + q, 'shin' + q, 'foot' + q, ball + F @ (s.at['foot' + q] - s.at['toe' + q]), RZ((yaw * .5 + knee) * sg) @ Vector((0, -way, 0)), D, X)

    def reach(s, p, q, D, X):
        """hand: ((out, forward, up) from the shoulder, elbow direction, turn of the hand, twist). Directions turn with the chest but don't lean with it"""
        base = RZ(sum(p.get(n, (0, 0, 0))[2] for n in ('hips', 'spine', 'chest')))
        h = p['hand' + q]; sg = 1 if q == '_l' else -1; at, elbow, turn, twist = (*h, *((.5, -.6, -.5), (0, 0, 0), 0)[len(h) - 1:])
        g = X['upperarm' + q] + base @ Vector((at[0] * sg, -at[1], at[2]))
        s.two('upperarm' + q, 'forearm' + q, 'hand' + q, g, base @ Vector((elbow[0] * sg, -elbow[1], elbow[2])), D, X, twist * sg)
        D['hand' + q] = D['forearm' + q] @ E(turn[0], turn[1] * sg, turn[2] * sg)

    def apply(s, D, off):
        for n in s.order:
            B = s.rest[n]; up = D[s.up[n]] if s.up[n] else Matrix.Identity(3)
            s.o.pose.bones[n].rotation_quaternion = (B.transposed() @ up.transposed() @ D[n] @ B).to_quaternion()
        r = s.order[0]; s.o.pose.bones[r].location = s.rest[r].transposed() @ off


# ---------------------------------------------------------------- moves
def K(t, *keys, loop=None):
    """Smooth curve through (time, value) keys; values may be tuples. `loop`: length after which it repeats"""
    T = [k[0] for k in keys]; V = np.array([np.atleast_1d(k[1]) for k in keys], float)
    if loop: t %= loop; T = [T[-1] - loop, *T, T[0] + loop]; V = np.vstack([V[-1], V, V[0]]); T0_, V0 = T, V
    n = len(T); M = np.zeros_like(V)
    for i in range(n):
        if loop and i in (0, n - 1): continue
        if 0 < i < n - 1:
            a, b = (V[i] - V[i - 1]) / (T[i] - T[i - 1]), (V[i + 1] - V[i]) / (T[i + 1] - T[i])
            M[i] = np.where(a * b > 0, 2 * a * b / np.where(a + b == 0, 1, a + b), 0)       # never overshoots
    if loop: M[0], M[-1] = M[-2], M[1]
    t = min(max(t, T[0]), T[-1]); i = min(max(int(np.searchsorted(T, t, 'right')) - 1, 0), n - 2); h = T[i + 1] - T[i]; u = (t - T[i]) / h
    r = V[i] * (1 + 2 * u) * (1 - u) ** 2 + M[i] * h * u * (1 - u) ** 2 + V[i + 1] * u * u * (3 - 2 * u) + M[i + 1] * h * u * u * (u - 1)
    return float(r[0]) if len(r) == 1 else tuple(float(x) for x in r)

def W(x, at=0): return math.cos(2 * math.pi * (x - at))    # 1 when the phase x (0..1) is `at`

def plant(x, stride, duty, lift, heel=35, strike=-12, drag=1):
    """A walking foot at phase x: on the ground for `duty` of the cycle moving back at walking speed, then swung forward.
    Returns (forward, up, heel up, toes up)"""
    x %= 1
    if x < duty:
        u = x / duty; return stride * (.5 - u), 0, max(0, u - .62) / .38 * heel, 0
    u = (x - duty) / (1 - duty); e = u * u * (3 - 2 * u); m = math.sin(math.pi * min(1, u * 1.05)) if u < .95 else 0
    return stride * (-.5 + e) , lift * math.sin(math.pi * u) ** 1.2, heel * (1 - u) ** 1.5 + strike * math.sin(math.pi * u ** 2.2) , drag * 18 * math.sin(math.pi * u)

def mixed(a, b, w):
    """Between two poses"""
    out = {}
    for k in {*a, *b}:
        x, y = a.get(k), b.get(k)
        if k.startswith('hand') and (x is None or y is None): out[k] = x if y is None else y; continue
        if k.startswith('hand'):
            f = lambda h: (*h, *((.5, -.6, -.5), (0, 0, 0), 0)[len(h) - 1:])
            x, y = f(x), f(y); out[k] = (*(tuple(p + (q - p) * w for p, q in zip(m, n)) for m, n in zip(x[:3], y[:3])), x[3] + (y[3] - x[3]) * w); continue
        n = max(len(x or ()), len(y or ()), 3); x, y = (*(x or ()), *(0,) * n)[:n], (*(y or ()), *(0,) * n)[:n]
        out[k] = tuple(p + (q - p) * w for p, q in zip(x, y))
    return out

def keyed(t, *keys):
    """Between whole poses: keys are (time, pose)"""
    if t <= keys[0][0]: return keys[0][1]
    for (a, p), (b, q) in zip(keys, keys[1:]):
        if t <= b: u = (t - a) / (b - a); return mixed(p, q, u * u * (3 - 2 * u))
    return keys[-1][1]

def animate(rig, body, clips, fps=30, floor=()):
    """`clips`: name -> (function of the time in seconds, length). Bodies in `floor` are lifted where they would sink into the ground"""
    bpy.context.scene.render.fps = fps      # the exporter turns frames into seconds with this
    rig.o.animation_data_create(); note = {}
    for name, (fn, T) in clips.items():
        n = round(T * fps); act = bpy.data.actions.new(name); act.use_fake_user = True; rig.o.animation_data.action = act
        poses = [rig.solve(fn(f / fps)) for f in range(n + 1)]; low = []
        def lowest():
            dg = bpy.context.evaluated_depsgraph_get(); return co(body.evaluated_get(dg).data)[:, 2].min()
        for D, off in poses: rig.apply(D, off); bpy.context.view_layer.update(); low.append(float(lowest()))
        if name in floor:
            up = np.maximum(0, -np.array(low)); pad = np.pad(up, 2, 'edge'); up = np.maximum(up, np.convolve(pad, [.1, .2, .4, .2, .1], 'valid'))
            poses = [(D, off + Vector((0, 0, float(l)))) for (D, off), l in zip(poses, up)]
        note[name] = (min(low), max(low)); prev = {}
        for f, (D, off) in enumerate(poses):
            rig.apply(D, off); rig.o.pose.bones[rig.order[0]].keyframe_insert('location', frame=f)
            for pb in rig.o.pose.bones:
                q = pb.rotation_quaternion.copy()
                if pb.name in prev and q.dot(prev[pb.name]) < 0: q.negate(); pb.rotation_quaternion = q
                prev[pb.name] = q; pb.keyframe_insert('rotation_quaternion', frame=f)
    rig.o.animation_data.action = None
    step('lowest point of each move: ' + ', '.join(f'{k} {a:+.2f}..{b:+.2f}' for k, (a, b) in note.items()))


# ---------------------------------------------------------------- pictures to judge by
def studio():
    scene = bpy.context.scene; scene.render.engine = 'BLENDER_EEVEE'; scene.eevee.taa_render_samples = 16; scene.view_settings.view_transform = 'Standard'
    top = bpy.data.objects.new('lamps', None); scene.collection.objects.link(top)
    for at, size, power, color in (((-2.2, -3, 3.4), 1.5, 300, (1, .93, .85)), ((3, -2.4, 1.6), 2.5, 90, (.75, .85, 1)), ((1.6, 2.8, 3), 1.2, 300, (1, .6, .4))):
        d = bpy.data.lights.new('l', 'AREA'); d.size, d.energy, d.color = size, power, color; o = bpy.data.objects.new('l', d); scene.collection.objects.link(o)
        o.location = at; o.rotation_euler = (Vector((0, 0, 1.1)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); o.parent = top
    w = scene.world = bpy.data.worlds.new('w'); w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value, bg.inputs[1].default_value = (.17, .17, .19, 1), 1
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
    return cam, top

def shot(cam, lamps, yaw, target, dist, lens, size, up=.08, tmp=''):
    scene = bpy.context.scene; a = rad(yaw); t = Vector(target)
    cam.location = t + Vector((math.sin(a) * dist, -math.cos(a) * dist, dist * up)); cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens; lamps.rotation_euler.z = a; scene.render.resolution_x, scene.render.resolution_y = size; scene.render.filepath = tmp + '_shot.png'
    bpy.ops.render.render(write_still=True); im = bpy.data.images.load(scene.render.filepath, check_existing=False)
    q = np.empty(size[0] * size[1] * 4, np.float32); im.pixels.foreach_get(q); bpy.data.images.remove(im); return q.reshape(size[1], size[0], 4)

def save(path, rows):      # rows from top to bottom, each a list of pictures
    q = np.concatenate([np.concatenate(r, 1) for r in rows[::-1]], 0); im = bpy.data.images.new('sheet', q.shape[1], q.shape[0]); im.pixels.foreach_set(q.ravel())
    im.filepath_raw = path; im.file_format = 'PNG'; im.save()

def film(rig, clips, path, plan, height, tmp):
    """One row per move: `plan` is a list of (move, camera angle, number of pictures)"""
    cam, lamps = studio(); rows = []
    for name, yaw, n in plan:
        fn, T = clips[name]; row = []
        for i in range(n):
            t = T * i / (n if fn.__name__.startswith('loop') else n - 1); rig.apply(*rig.solve(fn(t))); row.append(shot(cam, lamps, yaw, (0, 0, height * .46), 6, 62 * 2 / height, (230, 250), .12, tmp))
        rows.append(row)
    flat = [q for w in rows for q in w]; save(path, [flat[i:i + 8] for i in range(0, len(flat), 8)])


def export(path, rig, body):
    for o in list(bpy.data.objects):
        if o not in (rig.o, body): bpy.data.objects.remove(o)
    if 'm' in body: del body['m']
    for pb in rig.o.pose.bones: pb.matrix_basis = Matrix()
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False, export_image_format='WEBP', export_image_quality=86,
        export_tangents=False, export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_optimize_animation_size=True,
        export_def_bones=False, export_influence_nb=4, export_morph=False, export_cameras=False, export_lights=False, export_vertex_color='NONE')
    step(f'{path}: {os.path.getsize(path) / 1024:.0f} KB, {len(body.data.polygons)} triangles, {len(rig.order)} bones')


def job(name, bones, sculpt, relief, paint, tris, clips, plan, skin, height, floor, close=None):
    """blender -b --factory-startup --python build_<name>.py -- <folder for pictures> <look | pics | moves | export>
    `look` sculpts, bakes and draws the result (`pics` only draws), `moves` draws the moves, `export` writes the game's file. The sculpture is kept in between"""
    out, what = sys.argv[sys.argv.index('--') + 1:][:2]; os.makedirs(out, exist_ok=True); keep = f'{out}/{name}.blend'
    if what == 'look' or not os.path.exists(keep):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        S = sculpt(); hi, lo = build(S, relief, paint, tris); lo['names'] = ','.join(S.names); bake(hi, lo, name, out)
        bpy.data.objects.remove(hi); bpy.ops.wm.save_as_mainfile(filepath=keep, compress=True)
    else: bpy.ops.wm.open_mainfile(filepath=keep)
    body = bpy.data.objects['body']; rig = Rig(bones)
    if what in ('look', 'pics'):
        cam, lamps = studio(); top = close or height * .88
        save(f'{out}/{name}_look.png', [[shot(cam, lamps, y, (0, 0, height * .5), 6, 98 * 2 / height, (420, 690), .06, keep) for y in (0, -40, 90, 180)],
                                       [shot(cam, lamps, y, (0, -.06, top), 2.2, 105, (560, 480), .06, keep) for y in (0, -45, 60)]]); return step('pictures done')
    rig.skin(body, body['names'].split(','), **skin); step('skinned')
    if what == 'moves': film(rig, clips, f'{out}/{name}_moves.png', plan, height, keep); return step('pictures done')
    animate(rig, body, clips, floor=floor)
    export(os.path.join(os.path.dirname(os.path.abspath(__file__)), f'../../assets/models/enemies/{name}.glb'), rig, body)
