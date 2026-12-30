# Puts the marine on the game's skeleton (executed in build_marine.py's namespace, jobs rig_*).
#
#   rig_check   plays every move and lists armour that cuts into other armour
#   rig_pics    pictures of the marine in the moves; rig_worst the moments where most armour collides
#   rig_export  assets/models/player/marine_player.glb: skinned meshes for the body, the helmet and every mask piece
#               (mask, mouth_razor, eyes_mantis ...), textures without paint, skeleton and all moves
#
# Skeleton and clips are this project's own (slayer_player_clips.py). marine/moves.blend holds just those two, no
# meshes; delete it to read them again from the file named in FIRST.
import re
from mathutils import Quaternion
GAME = os.path.abspath(os.path.join(HERE, '..', '..', 'assets', 'models', 'player'))
FIRST, MOVES = os.path.join(GAME, 'slayer_player.glb'), os.path.join(HERE, 'marine', 'moves.blend')
scene.render.fps = 30

marine = [o for o in scene.objects if o.type == 'MESH']
had = set(scene.objects)
if os.path.exists(MOVES):
    with bpy.data.libraries.load(MOVES) as (src, dst): dst.objects, dst.actions = src.objects, src.actions
    for o in dst.objects: scene.collection.objects.link(o)
else: bpy.ops.import_scene.gltf(filepath=FIRST)
rig = next(o for o in scene.objects if o.type == 'ARMATURE' and o not in had)
for o in list(scene.objects):
    if o not in had and o is not rig: bpy.data.objects.remove(o)
for m in [m for m in bpy.data.meshes if not m.users]: bpy.data.meshes.remove(m)
for m in [m for m in bpy.data.materials if not m.users]: bpy.data.materials.remove(m)
for i in [i for i in bpy.data.images if not i.users]: bpy.data.images.remove(i)
CLIPS = {a.name: a for a in bpy.data.actions}
rig.animation_data_create()
for t in list(rig.animation_data.nla_tracks): rig.animation_data.nla_tracks.remove(t)
if not os.path.exists(MOVES) and MASK == 'rig_export': bpy.data.libraries.write(MOVES, {rig, *CLIPS.values()}, compress=True)
REST = {b.name: rig.matrix_world @ b.matrix_local for b in rig.data.bones}
for n, p in (('upperarm_l', SHO), ('forearm_l', ELB), ('hand_l', WRI), ('thigh_l', HIP), ('shin_l', KNEE), ('foot_l', ANK)):
    assert (REST[n].translation - p).length < .003, (n, REST[n].translation, p)


# ------------------------------------------------------------------ which bone carries what
RIGID = [   # name pattern -> group, bones and shares. `*` becomes the side
    (r'helm|ear_|mask|eye|chin|band|slit|tooth|filter|vent\d|snout|tube|jaw|grille|canister|muzzle|patch|nose', 'head', {'head': 1}),
    (r'chest_|back_plate|side_|collar|gorget|pack|aerial|radio', 'torso', {'chest': .6, 'spine2': .4}),
    (r'belly_plate', 'belly', {'spine1': 1}),
    (r'(pouch|flap)[01]$', 'frontpouch', {'hips': .6, 'thigh_r': .4}), (r'(pouch|flap)[23]$', 'frontpouch', {'hips': .6, 'thigh_l': .4}),    # give way to a raised knee
    (r'belt|buckle|pouch|flap|groin', 'hips', {'hips': 1}),
    (r'trap', 'trap*', {'clavicle*': .5, 'chest': .5}), (r'shoulder|num_', 'shoulder*', {'upperarm*': .55, 'clavicle*': .45}),
    (r'bicep', 'bicep*', {'upperarm*': 1}), (r'elbow', 'elbow*', {'upperarm*': .5, 'forearm*': .5}),
    (r'forearm', 'forearm*', {'forearm*': .5, 'foretwist*': .5}), (r'glove_plate', 'hand*', {'hand*': 1}),
    (r'thigh|sidearm', 'thigh*', {'thigh*': 1}), (r'knee', 'knee*', {'thigh*': .5, 'shin*': .5}),
    (r'shin|calf|boot_cuff', 'shin*', {'shin*': 1}), (r'boot_toe', 'toe*', {'toe*': 1}),
]


def side(n): return '_l' if re.search(r'_l(\b|_|$)', n) or n.startswith('num_') else '_r' if re.search(r'_r(\b|_|$)', n) or n.startswith('sidearm') else ''


def rigid(o):
    if o.name.startswith(('suit_', 'boot_l', 'boot_r', 'boot_sole')) or (o.name.startswith('glove') and 'plate' not in o.name): return None
    for pat, g, w in RIGID:
        if re.match(pat, o.name): return g.replace('*', side(o.name)), {k.replace('*', side(o.name)): v for k, v in w.items()}
    raise KeyError(o.name)


def ss(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def seg(P, a, b):
    a, b = np.array(a), np.array(b)
    return np.linalg.norm(P - a - np.clip(((P - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)[:, None] * (b - a), axis=1)


def across(P, a, b, c, w):   # 0 before joint b, 1 after it
    a, b, c = (np.array(q, float) for q in (a, b, c))
    n = (b - a) / np.linalg.norm(b - a) + (c - b) / np.linalg.norm(c - b)
    return ss((P - b) @ (n / np.linalg.norm(n)), -w, w)


def soft(o, P):
    n, s = o.name, side(o.name)
    if s == '_r': P = P * (-1, 1, 1)
    x, y, z = P.T
    if n.startswith('suit_leg') or n.startswith('boot'):
        leg = ss(.95 + .5 * x - z, -.05, .07) if n.startswith('suit') else np.ones(len(P))
        kn, an, to = across(P, HIP, KNEE, ANK, .06), ss(.15 - z + .2 * (.03 - y), -.035, .035), ss(-y, .09, .15)
        W = {'hips': 1 - leg, 'thigh': leg * (1 - kn), 'shin': leg * kn * (1 - an), 'foot': leg * kn * an * (1 - to), 'toe': leg * kn * an * to}
    elif n.startswith(('suit_arm', 'glove')):
        k = np.mean([J[0] for f, J in FINGERS.items() if f != 'thumb'], 0)
        d = np.array((ELB - SHO).normalized())
        sh = ss((P - np.array(SHO)) @ d, -.05, .03)
        el, wr = across(P, SHO, ELB, WRI, .045), across(P, ELB, WRI, k, .022)
        tw = ss((P - np.array(ELB)) @ np.array((WRI - ELB).normalized()) / (WRI - ELB).length, .3, .75)
        W = {'clavicle': 1 - sh, 'upperarm': sh * (1 - el), 'forearm': sh * el * (1 - wr) * (1 - tw), 'foretwist': sh * el * (1 - wr) * tw, 'hand': sh * el * wr}
        f = next((f for f in FINGERS if n.startswith('glove_' + f)), None)
        if f:
            J = FINGERS[f]
            a = across(P, WRI, J[0], J[1], .01); b = across(P, J[0], J[1], J[2], .007); c = across(P, J[1], J[2], J[3], .006)
            W = {'hand': 1 - a, f + '1': a * (1 - b), f + '2': a * b * (1 - c), f + '3': a * b * c}
    else:
        ax = np.abs(x)
        s1, s2, s3 = ss(z, 1.03, 1.17), ss(z, 1.17, 1.33), ss(z, 1.32, 1.48)
        nk, hd = ss(z, 1.62, 1.7), ss(z, 1.7, 1.77)
        cl = ss(ax, .1, .24) * ss(z, 1.42, 1.56) * (1 - nk) * .7
        top = s1 * s2 * s3
        return {'hips': 1 - s1, 'spine1': s1 * (1 - s2), 'spine2': s1 * s2 * (1 - s3), 'chest': top * (1 - nk) * (1 - cl), 'neck': top * nk * (1 - hd), 'head': top * nk * hd,
                'clavicle_l': top * (1 - nk) * cl * (x > 0), 'clavicle_r': top * (1 - nk) * cl * (x <= 0)}
    return {k if k == 'hips' else k + s: v for k, v in W.items()}


# ------------------------------------------------------------------ moves changed for this body
# clip pattern, bone, axis (rest pose: X = to the left, Y = back), degrees, when it applies (0..1 of the clip, None = always)
TWEAKS = [
    (r'run_', 'thigh_l', 'Y', -3.5, None), (r'run_', 'thigh_r', 'Y', 3.5, None),      # room between the knee guards
    (r'saw$', 'head', 'X', -16, (.0, .14, .72, .9)), (r'saw$', 'head', 'Z', -22, (.0, .14, .72, .9)),   # face clear of the left arm
]


def tweak():
    for pat, bone, axis, deg, win in TWEAKS:
        R = REST[bone].to_3x3().normalized()
        for name, a in CLIPS.items():
            if not re.match(pat, name): continue
            bag = a.layers[0].strips[0].channelbag(a.slots[0])
            fc = [bag.fcurves.find(f'pose.bones["{bone}"].rotation_quaternion', index=i) for i in range(4)]
            assert all(fc), (name, bone)
            f0, f1 = a.frame_range
            for k in range(len(fc[0].keyframe_points)):
                pts = [c.keyframe_points[k] for c in fc]
                u = (pts[0].co.x - f0) / max(1, f1 - f0)
                w = 1 if win is None else float(ss(u, win[0], win[1]) * (1 - ss(u, win[2], win[3])))
                A = Matrix.Rotation(rad(deg * w), 3, axis)
                q = (R.transposed() @ A @ R).to_quaternion() @ Quaternion([p.co.y for p in pts])
                for p, v in zip(pts, q): p.co.y = v
            for c in fc: c.update()


ELBOWS = [(r'(shotgun|plasma)_(?!aim|snipe)', '_l', 16), (r'(shotgun|plasma)_(?!aim|snipe)', '_r', 9)]     # degrees outward


def elbows_out():
    """Swings the elbows away from the wide chest, round the line from shoulder to wrist: the hands stay put."""
    for name, a in CLIPS.items():
        todo = [(s, d) for pat, s, d in ELBOWS if re.match(pat, name)]
        if not todo: continue
        rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
        bag = a.layers[0].strips[0].channelbag(a.slots[0])
        curves = {b: [bag.fcurves.find(f'pose.bones["{b}"].rotation_quaternion', index=i) for i in range(4)] for s, _ in todo for b in ('upperarm' + s, 'hand' + s)}
        frames = sorted({p.co.x for c in curves.values() for p in c[0].keyframe_points})
        new = {}
        for f in frames:
            scene.frame_set(int(f), subframe=f - int(f))
            for s, deg in todo:
                M = {b: rig.pose.bones[b + s].matrix.copy() for b in ('clavicle', 'upperarm', 'forearm', 'foretwist', 'hand')}
                S, E, W = (M[b].translation for b in ('upperarm', 'forearm', 'hand'))
                ax = (W - S).normalized()
                out = V((1 if s == '_l' else -1, 0, 0))
                R = max((Matrix.Rotation(rad(q), 3, ax) for q in (deg, -deg)), key=lambda R: (R @ (E - S)).dot(out))
                rest = lambda b, q: (rig.data.bones[q + s].matrix_local.inverted() @ rig.data.bones[b + s].matrix_local).to_3x3()
                up = (M['clavicle'].to_3x3() @ rest('upperarm', 'clavicle')).inverted() @ R @ M['upperarm'].to_3x3()
                ha = (R @ M['foretwist'].to_3x3() @ rest('hand', 'foretwist')).inverted() @ M['hand'].to_3x3()
                new['upperarm' + s, f], new['hand' + s, f] = up.to_quaternion(), ha.to_quaternion()
        for b, cs in curves.items():
            last = None
            for k in range(len(cs[0].keyframe_points)):
                q = new[b, cs[0].keyframe_points[k].co.x]
                if last and last.dot(q) < 0: q = -q
                last = q
                for c, v in zip(cs, q): c.keyframe_points[k].co.y = v
            for c in cs: c.update()


def hands():
    out = {}
    for n in ('shotgun_hold', 'plasma_refill', 'shotgun_draw', 'saw'):
        a = CLIPS[n]; rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]
        for f in range(int(a.frame_range[0]), int(a.frame_range[1]) + 1, 7):
            scene.frame_set(f)
            for s in ('_l', '_r'): out[n, f, s] = rig.pose.bones['hand' + s].matrix.copy()
    return out


tweak()
was = hands()
elbows_out()
now = hands()
print('MARINE HANDS moved at most', round(max((now[k].translation - was[k].translation).length for k in was) * 1000, 2), 'mm, turned',
      round(math.degrees(max(now[k].to_quaternion().rotation_difference(was[k].to_quaternion()).angle for k in was)), 2), 'degrees')


# ------------------------------------------------------------------ posing
LOWER_CLIPS = ('stand', 'run_f', 'run_b', 'run_l', 'run_r', 'air_up', 'air_down', 'dash', 'land')
LOWER = re.compile(r'(hips|spine\d|thigh|shin|foot|toe)(_[lr])?$')


def play(clip, t):
    """Sets a clip at `t` (0..1 of its length). Leg clips get the gun-holding upper body, as in the game."""
    def put(name, t):
        a = CLIPS[name]
        rig.animation_data.action = a
        if a.slots: rig.animation_data.action_slot = a.slots[0]
        f = a.frame_range[0] + t * (a.frame_range[1] - a.frame_range[0])
        scene.frame_set(int(f), subframe=f - int(f))
    if clip in LOWER_CLIPS:
        put('shotgun_hold', 0)
        up = {b.name: b.matrix_basis.copy() for b in rig.pose.bones if not LOWER.match(b.name)}
        put(clip, t)
        rig.animation_data.action = None
        for n, m in up.items(): rig.pose.bones[n].matrix_basis = m
    else: put(clip, t)
    bpy.context.view_layer.update()


def look(pitch, turn=0):
    """Aims the upper body on top of a clip, with the shares avatar.js uses."""
    for b, k, y in (('spine1', .22, .4), ('spine2', .33, .35), ('chest', .45, .25)):
        pb = rig.pose.bones[b]
        W = rig.matrix_world @ pb.matrix
        at = Matrix.Translation(W.translation)
        pb.matrix = rig.matrix_world.inverted() @ at @ Matrix.Rotation(-pitch * k, 4, 'X') @ Matrix.Rotation(turn * y, 4, 'Z') @ at.inverted() @ W
        bpy.context.view_layer.update()


JOINTS = [{'bicep', 'elbow', 'forearm'}, {'thigh', 'knee', 'shin'}, {'shoulder', 'trap', 'bicep'}, {'shin', 'toe'}, {'frontpouch', 'thigh'}, {'frontpouch', 'hips'}, {'hand', 'forearm'}]


def check():
    """Every armour piece counts as solid (its convex hull). Depth = how far a corner of one sits inside another,
    beyond what the two already share when standing in the rest pose."""
    items = []
    for o in marine:
        r = rigid(o)
        if not r: continue
        bm = bmesh.new(); bm.from_mesh(o.data)
        P = np.array([v.co[:] for v in bm.verts])
        h = bmesh.ops.convex_hull(bm, input=bm.verts)
        F = {f for f in h['geom'] if isinstance(f, bmesh.types.BMFace)}
        mid = P.mean(0); pl = []
        for f in F:
            f.normal_update(); n = np.array(f.normal); d = n @ np.array(f.verts[0].co)
            if n @ n < .5: continue
            if n @ mid > d: n, d = -n, -d
            pl.append((*n, d))
        bm.free()
        items.append((r[0], o.name, r[1], P, np.unique(np.round(pl, 4), axis=0)))
    N = len(items)

    def depth(i, j, T):
        Q = items[i][3] @ T[:3, :3].T + T[:3, 3]
        return max(0, (items[j][4][:, 3] - Q @ items[j][4][:, :3].T).min(1).max())

    pairs = np.array([[a[0] != b[0] for b in items] for a in items])
    rest, worst = {}, {}
    poses = [(c, t, 0) for c in CLIPS for t in (np.linspace(0, .9, 8) if c.startswith('run') else np.linspace(0, 1, 6) if c in ('hang', 'climb', 'saw', 'punch', 'plasma_refill', 'death', 'death_front') else (0, .5))]
    poses += [('shotgun_hold', 0, 1.0), ('shotgun_hold', 0, -1.0), ('plasma_aim', 0, 1.0), ('plasma_aim', 0, -1.0)]
    part, of = map(int, os.environ.get('CHECK_PART', '0/1').split('/'))      # shares of the poses can run side by side
    poses = poses[part::of]
    R = np.array([np.linalg.norm(np.ptp(it[3], 0)) / 2 for it in items])
    for c, t, up in poses:
        play(c, float(t))
        if up: look(up)
        B = {b.name: np.array(rig.matrix_world @ b.matrix @ REST[b.name].inverted()) for b in rig.pose.bones}
        M = [sum(B[b] * w for b, w in it[2].items()) for it in items]
        I = [np.linalg.inv(m) for m in M]
        C = np.array([(m @ np.append((it[3].min(0) + it[3].max(0)) / 2, 1))[:3] for m, it in zip(M, items)])
        near = pairs & (np.linalg.norm(C[:, None] - C[None], axis=2) < (R[:, None] + R[None]) * .95)
        for i, j in zip(*np.nonzero(near)):
            d = depth(i, j, I[j] @ M[i])
            if d < .015: continue
            if (i, j) not in rest: rest[i, j] = depth(i, j, np.eye(4))
            d -= rest[i, j]
            g = {items[q][0].rsplit('_', 1)[0] if items[q][0][-2:] in ('_l', '_r') else items[q][0] for q in (i, j)}
            same = items[i][0][-2:] == items[j][0][-2:] or items[i][0][-2:-1] != '_' or items[j][0][-2:-1] != '_'
            k = (same and any(g <= J for J in JOINTS), *sorted(re.sub(r'\d+', '', items[q][1]) for q in (i, j)))
            if d > .015 and d > worst.get(k, (0,))[0]: worst[k] = (d, f'{c}@{t:.2f}' + (f' look {up:+.0f}' if up else ''))
    for k, (d, w) in worst.items(): print('MARINE_RAW', f'{d:.4f}', int(k[0]), k[1], k[2], w.replace(' ', '_'))
    if of > 1: return
    for joint in (False, True):
        W = sorted(((k, v) for k, v in worst.items() if k[0] == joint), key=lambda q: -q[1][0])
        print(f'MARINE CLIPPING {len(poses)} poses, {"next to a bending joint" if joint else "elsewhere"}: {len(W)} pairs over 1.5 cm, {sum(v[0] > .04 for _, v in W)} over 4 cm')
        for k, (d, w) in W[:12 if joint else 32]: print(f'MARINE  {d * 100:4.1f} cm  {k[1]} / {k[2]}   {w}')


# ------------------------------------------------------------------ skinned meshes
def skin():
    dg = bpy.context.evaluated_depsgraph_get()
    out = []
    groups = {}
    for o in marine: groups.setdefault(o.get('part') or ('helmet' if o.get('helmet') else 'body'), []).append(o)
    for name, objs in groups.items():
        made = []
        for o in objs:
            me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
            q = bpy.data.objects.new(o.name + '_skin', me)
            scene.collection.objects.link(q)
            pts = np.array([v.co[:] for v in me.vertices])
            r = rigid(o)
            W = {b: np.full(len(pts), w) for b, w in r[1].items()} if r else soft(o, pts)
            tot = sum(W.values())
            for b, w in W.items():
                assert b in REST, b
                g = q.vertex_groups.new(name=b)
                for i in np.nonzero(w > .004)[0]: g.add([int(i)], float(w[i] / tot[i]), 'REPLACE')
            made.append(q)
        bpy.ops.object.select_all(action='DESELECT')
        for q in made: q.select_set(True)
        bpy.context.view_layer.objects.active = made[0]
        bpy.ops.object.join()
        q = made[0]; q['part'] = name
        q.parent = rig
        q.modifiers.new('rig', 'ARMATURE').object = rig
        out.append(q)
    for o in marine: bpy.data.objects.remove(o)
    for m in [m for m in bpy.data.meshes if not m.users]: bpy.data.meshes.remove(m)
    for q in out: q.name = q.data.name = q['part']     # free now that the loose parts are gone
    return out


# ------------------------------------------------------------------ the painted surface as textures
# Paint is not baked: the game adds it, so players can choose colours. What gets baked is
#   color   everything but the paint (dirt, dust, bare metal, cloth); alpha = 1 - KEEP * how much of the paint still shows
#   rm      roughness (green) and metalness (blue), as for the finish FINISH
# and every vertex says which paint it takes, in the attribute _slot: the place of its material in PAINTS.
PAINTS = ('plate', 'team', 'mask_', 'mouth_', 'band_')      # armour, stripes, mask, mouthpiece, headband; same order in src/player/look.js
KEEP = .75                                                  # alpha never reaches 0, where browsers lose the colour


def bake(size=1024):     # the game never shows more than 1024, see PRESETS in src/core/settings.js
    """Two atlases, one for the body and one for the helmet with all its pieces."""
    import time
    t0 = time.time()
    step = lambda what: print(f'MARINE {time.time() - t0:5.1f} s  {what}', flush=True)
    rig.data.pose_position = 'REST'
    parts = {o.name: o for o in SKIN}
    slot_of = lambda m: next((i for i, n in enumerate(PAINTS) if m.name.startswith(n)), -1)
    for o in SKIN:
        me = o.data
        at = me.attributes.new('_slot', 'FLOAT', 'POINT')
        v = np.zeros(len(me.vertices), np.float32)
        for p in me.polygons: v[list(p.vertices)] = max(0, slot_of(me.materials[p.material_index]))
        at.data.foreach_set('value', v)
        while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
        me.uv_layers.new(name='UVMap')
    atlas = {'body': [parts['body']], 'head': [o for o in SKIN if o.name != 'body']}
    for objs in atlas.values():
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=rad(60), island_margin=.002, area_weight=.3, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
    step('unwrapped')

    outs = {}
    for m in {s.material for o in SKIN for s in o.material_slots}:
        T = m.node_tree; N, L = T.nodes, T.links
        b = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
        out = next(n for n in N if n.type == 'OUTPUT_MATERIAL')
        em, mix = N.new('ShaderNodeEmission'), N.new('ShaderNodeCombineColor')
        if slot_of(m) >= 0:     # no paint of its own, only a note of where it was
            full = tuple(round(c, 5) for c in m.diffuse_color[:3])
            for n in N:
                if n.type != 'MIX': continue
                for i in n.inputs:
                    if i.type == 'RGBA' and not i.is_linked and tuple(round(c, 5) for c in i.default_value[:3]) == full: i.default_value = (0, 0, 0, 1)
            L.new(N['paint left'].outputs[0], mix.inputs[0])
        else: mix.inputs[0].default_value = 0
        for i, k in ((1, 'Roughness'), (2, 'Metallic')):
            s = b.inputs[k]
            if s.is_linked: L.new(s.links[0].from_socket, mix.inputs[i])
            else: mix.inputs[i].default_value = s.default_value
        L.new(em.outputs[0], out.inputs['Surface'])
        t = N.new('ShaderNodeTexImage'); N.active = t
        outs[m] = (L, em, b, mix, t)
    scene.render.engine = 'CYCLES'
    try:        # a graphics card makes this much quicker
        P = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
            try: P.compute_device_type = kind
            except TypeError: continue
            P.get_devices()
            if any(d.type == kind for d in P.devices):
                for d in P.devices: d.use = d.type == kind
                scene.cycles.device = 'GPU'; break
    except Exception as e: print('MARINE baking on the processor', e)

    tmp = bpy.data.images.new('tmp', size, size, alpha=True, float_buffer=True); tmp.colorspace_settings.name = 'Non-Color'
    blank = np.full(size * size * 4, -1, np.float32)      # marks what no patch covers
    sheets = {(a, k): np.zeros((size, size, 4), np.float32) for a in atlas for k in ('color', 'rm')}
    # Dirt gathers in corners, so only what is worn together may be there. Every bake takes seconds to get going:
    # the pieces of a style are baked as one object
    def joined(name, parts_of):
        bpy.ops.object.select_all(action='DESELECT')
        new = []
        for n in parts_of:
            q = parts[n].copy(); q.data = parts[n].data.copy(); q.modifiers.clear()
            scene.collection.objects.link(q); q.select_set(True); new.append(q)
        bpy.context.view_layer.objects.active = new[0]
        if len(new) > 1: bpy.ops.object.join()
        new[0].name = name
        return new[0]
    jobs = {'body': [joined('b_body', ['body'])], 'head': [joined('b_' + DEFAULT, ['helmet', 'mask', *(f'{q}_{DEFAULT}' for q in ('mouth', 'eyes', 'band'))])]
            + [joined('b_' + st, [f'{q}_{st}' for q in ('mouth', 'eyes', 'band')]) for st in PRESETS if st != DEFAULT]}
    base = joined('b_base', ['helmet', 'mask'])     # what the other styles sit on
    extra = [base, *(o for v in jobs.values() for o in v)]
    for q in SKIN: q.hide_render = True
    scene.render.use_persistent_data = True
    for k, n in (('color', 16), ('rm', 8)):
        scene.cycles.samples = n
        for L, em, b, mix, t in outs.values():
            t.image = tmp
            for l in list(em.inputs[0].links): L.remove(l)
            s = b.inputs['Base Color']
            if k == 'rm': L.new(mix.outputs[0], em.inputs[0])
            elif s.is_linked: L.new(s.links[0].from_socket, em.inputs[0])
            else: em.inputs[0].default_value = s.default_value
        for a, objs in jobs.items():
            for o in objs:
                there = {o, jobs['body'][0], jobs['head'][0] if o.name in ('b_body', 'b_' + DEFAULT) else base}
                for q in extra: q.hide_render = q not in there
                bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
                tmp.pixels.foreach_set(blank); tmp.update()
                bpy.ops.object.bake(type='EMIT', margin=0, use_clear=False)
                A = np.empty(size * size * 4, np.float32); tmp.pixels.foreach_get(A); A = A.reshape(size, size, 4)
                on = A[..., 0] >= 0
                A[..., 3] = 1
                assert .0005 < on.mean() < .95, (o.name, on.mean())
                sheets[a, k][on] = A[on]
        step(f'baked {k} on {scene.cycles.device}')

    mats = {'eyes': material('marine_eyes', (1, 1, 1), 0, .35, 1)}
    for a in atlas:
        S = {k: sheets[a, k] for k in ('color', 'rm')}
        S['color'] = np.concatenate([S['color'][..., :3], S['rm'][..., :1], S['color'][..., 3:]], 2)   # with the paint left as a fourth channel
        for k in S:
            for _ in range(6):      # a little beyond every patch, for the smaller versions of the picture
                on = S[k][..., -1] > 0
                near = [np.roll(S[k], d, (0, 1)) for d in ((0, 1), (0, -1), (1, 0), (-1, 0))]
                hits = sum((q[..., -1:] > 0).astype(np.float32) for q in near)
                fill = sum(q * (q[..., -1:] > 0) for q in near) / np.maximum(hits, 1)
                S[k] = np.where(on[..., None], S[k], fill)
        C, R = S['color'], S['rm']
        srgb = lambda x: np.where(x <= .0031308, 12.92 * x, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)
        pics = dict(color=np.dstack([srgb(np.clip(C[..., :3], 0, 1)), 1 - KEEP * np.clip(C[..., 3], 0, 1)]), rm=np.dstack([np.ones_like(R[..., 0]), R[..., 1], R[..., 2], np.ones_like(R[..., 0])]))
        im = {}
        for k, px in pics.items():
            i = im[k] = bpy.data.images.new(f'marine_{a}_{k}', size, size, alpha=k == 'color')
            if k == 'rm': i.colorspace_settings.name = 'Non-Color'
            i.pixels.foreach_set(px.astype(np.float32).ravel()); i.update()
            i.filepath_raw = f'{OUT}/marine_{a}_{k}.png'; i.file_format = 'PNG'; i.save()
        suit = mats[a] = material(f'marine_{a}', (1, 1, 1), 0, 1)
        N, L = suit.node_tree.nodes, suit.node_tree.links
        b = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
        c, r, sp = N.new('ShaderNodeTexImage'), N.new('ShaderNodeTexImage'), N.new('ShaderNodeSeparateColor')
        c.image, r.image = im['color'], im['rm']
        L.new(c.outputs[0], b.inputs['Base Color']); L.new(r.outputs[0], sp.inputs[0])
        L.new(sp.outputs[1], b.inputs['Roughness']); L.new(sp.outputs[2], b.inputs['Metallic'])
        for o in atlas[a]:
            me = o.data
            glow = [s.material.name.startswith(('lens', 'eyes_')) for s in o.material_slots]
            is_glow = [glow[p.material_index] for p in me.polygons]
            me.materials.clear(); me.materials.append(suit)
            if any(is_glow): me.materials.append(mats['eyes'])
            for p, g in zip(me.polygons, is_glow): p.material_index = int(g)
    for o in extra: bpy.data.objects.remove(o)
    for o in SKIN: o.hide_render = False
    rig.data.pose_position = 'POSE'
    k = PLACE[2][2] * BIGGER[2][2]      # how far each headband moves up for each pair of eyes, in metres
    rig['bandLift'] = json.dumps({e: {b: round(band_lift(e, b) * k, 4) for b in BANDS} for e in EYES})
    step('done')


# ------------------------------------------------------------------ jobs
if MASK == 'rig_check': check()
else: SKIN = skin()
if MASK == 'rig_export': bake()
