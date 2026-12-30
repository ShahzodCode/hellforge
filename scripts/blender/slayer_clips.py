# Grips, pose solver, clips, bake and export for build_slayer.py (executed in its namespace).
# Gun space: origin = the gun's bounds centre, -Y = muzzle, +X = the character's left, +Z = up.

SG, PL = GUNS['shotgun']['at'], GUNS['plasma']['at']
# Right hand round a pistol grip, index finger on the trigger
WRAP = {'index': (22, 38, 22), 'middle': (56, 72, 40), 'ring': (60, 74, 42), 'pinky': (62, 74, 42), 'thumb': (14, 26, 22)}
G = {
    'shotgun': dict(
        r=Grip(SG(-13.4, -2.5, -5.4), (.22, -.89, -.40), (1, .22, 0), dict(WRAP)),
        l=Grip(SG(21.5, .8, -5.0), (-.86, -.50, .12), (.05, .0, 1), {})),
    'plasma': dict(
        r=Grip(PL(-11.8, -3.4, -8.0), (.22, -.89, -.40), (1, .22, 0), dict(WRAP)),
        l=Grip(PL(41, 1.0, -6.4), (-.86, -.50, .12), (.05, 0, 1), {}),
        mag=Grip(PL(13.5, 1.2, -16.6), (-.90, -.42, .10), (.05, 0, 1), {})),
}
for g in G:
    close(g, '_l', G[g]['l'])
close('plasma', '_l', G['plasma']['mag'])


# The chainsaw is modelled in src/weapons/gear.js; its handles (REAR and FRONT there) are repeated here as
# plain tubes for the fingers to close on. Game axes: x right, y up, -z along the bar.
def saw_space(x, y, z): return V3((-x, z, y))


def tubes(*lines, r=.016, n=10):
    vs, F = [], []
    for ln in lines:
        P = [saw_space(*p) for p in ln]
        for a, b in zip(P, P[1:]):
            d = (b - a).normalized()
            u = d.orthogonal().normalized(); v = d.cross(u)
            k = len(vs)
            for q in (a, b): vs += [q + (u * math.cos(6.2832 * i / n) + v * math.sin(6.2832 * i / n)) * r for i in range(n)]
            F += [(k + i, k + (i + 1) % n, k + n + (i + 1) % n, k + n + i) for i in range(n)]
    return vs, F


REAR = [(0, .075, .165), (0, -.035, .315)]
FRONT = [(-.125, -.07, -.03), (-.125, .10, -.045), (-.085, .165, -.05), (.075, .165, -.05), (.115, .11, -.04)]
_vs, _F = tubes(REAR, FRONT)
GUNS['saw'] = dict(bvh=BVHTree.FromPolygons(_vs, _F), mesh=(_vs, _F, [False] * len(_F)))
_m = saw_space(0, .022, .238)       # middle of the rear handle
G['saw'] = dict(
    r=Grip(_m + V3((-.030, .012, .010)), (.12, -.59, -.80), (1, 0, .12), {}),
    l=Grip(saw_space(-.012, .165, -.05) + V3((0, .008, .030)), (-.10, -1, -.12), (0, -.12, -1), {}))
close('saw', '_r', G['saw']['r'])
close('saw', '_l', G['saw']['l'])
G['saw']['r'].curl['index'] = (26, 40, 24)      # on the throttle
OPEN = {f: (6, 14, 8) for f in FINGERS}
FIST = {f: (72, 88, 45) if f != 'thumb' else (24, 30, 35) for f in FINGERS}


def blend(a, b, w):
    f, n = a.f.lerp(b.f, w), a.n.lerp(b.n, w)
    return Grip(a.at.lerp(b.at, w), f, n, {k: tuple(x + (y - x) * w for x, y in zip(a.curl[k], b.curl[k])) for k in FINGERS})


def moved(g, d=(0, 0, 0), curl=None, loosen=0):
    c = curl or g.curl
    return Grip(g.at + V3(d), g.f, g.n, {k: tuple(x * (1 - loosen) + 8 * loosen for x in c[k]) for k in FINGERS})


def path(t, *keys):
    """Hand travels through (time, grip) keys, easing in and out of each."""
    if t <= keys[0][0]: return keys[0][1]
    for (a, ga), (b, gb) in zip(keys, keys[1:]):
        if t <= b:
            x = (t - a) / (b - a)
            return blend(ga, gb, x * x * (3 - 2 * x))
    return keys[-1][1]


def solve(p):
    """params -> (world rotation per bone, world head position per bone)"""
    W, pos = {}, {}

    def put(n, rot=None, world=None, at=None):
        q = PARENT[n]
        pw = W[q] if q else I3()
        W[n] = world if world is not None else pw @ (rot or I3())
        pos[n] = at if at is not None else (pos[q] + pw @ (H[n] - H[q]) if q else H[n].copy())

    put('hips', p['hipM'] if 'hipM' in p else E(*p.get('hipR', (0, 0, 0))), at=H['hips'] + V3(p.get('hip', (0, 0, 0))))
    if 'torso' in p:           # world turn of spine2; spine1 goes half of the way there from the hips
        put('spine1', world=W['hips'].to_quaternion().slerp(p['torso'].to_quaternion(), .5).to_matrix())
        put('spine2', world=p['torso'])
    else:
        for n in ('spine1', 'spine2'): put(n, E(*p.get(n, (0, 0, 0))))
    for n in ('chest', 'neck', 'head'): put(n, E(*p.get(n, (0, 0, 0))))
    gp, gr = p['gun']
    if p.get('ride'):          # the gun moves with the chest
        gp, gr = pos['chest'] + W['chest'] @ (V3(gp) - H['chest']), W['chest'] @ gr
    put('gun', world=gr, at=V3(gp))
    put('part', at=pos['gun'] + gr @ V3(p.get('part', (0, 0, 0))))
    for sfx, s in (('_l', 1), ('_r', -1)):
        g = p['l' if s > 0 else 'r']
        R = gr @ hand_rot(sfx, g.f, g.n)
        at, curl = pos['gun'] + gr @ g.at, g.curl
        if 'free' + sfx in p:   # (grip in world space, share): the hand leaves the gun by that share
            fg, w = p['free' + sfx]
            R = R.to_quaternion().slerp(hand_rot(sfx, fg.f, fg.n).to_quaternion(), w).to_matrix()
            at = at.lerp(fg.at, w)
            curl = {k: tuple(x + (y - x) * w for x, y in zip(curl[k], fg.curl[k])) for k in FINGERS}
        wrist = at - R @ (HAND[sfx]['palm'] - H['hand' + sfx])
        put('clavicle' + sfx, E(0, -s * math.degrees(math.atan2(p.get('clav_up', 0), .2)), -s * p.get('clav' + sfx, 0)))
        a, b = (ELB_L[0], ELB_L[1])
        S = pos['clavicle' + sfx] + W['clavicle' + sfx] @ (H['upperarm' + sfx] - H['clavicle' + sfx])
        if KIND == 'arms': S = V3(p['sho' + sfx])
        v = wrist - S
        if v.length > (a + b) * .985:
            if KIND == 'arms': S = wrist - v.normalized() * (a + b) * .985   # out of frame: slide the shoulder
            else: REACH.append(v.length - (a + b) * .985)
            v = wrist - S
        L = min(v.length, (a + b) * .985)
        u = v.normalized()
        pole = V3(p['pole' + sfx])
        if KIND != 'arms': pole = W['chest'] @ pole
        pole = (pole - u * pole.dot(u)).normalized()
        ca = (a * a + L * L - b * b) / (2 * a * L)
        elbow = S + u * a * ca + pole * a * math.sqrt(max(0, 1 - ca * ca))
        end = S + u * L
        n = pole.cross(u)
        r0 = (H['forearm' + sfx] - H['upperarm' + sfx]).normalized()
        r1 = (H['hand' + sfx] - H['forearm' + sfx]).normalized()
        d1, d2 = (elbow - S).normalized(), (end - elbow).normalized()
        n0 = r0.cross(r1).normalized()        # rest bending axis
        n1 = d1.cross(d2).normalized()
        put('upperarm' + sfx, world=frame(d1, n1) @ frame(r0, n0).transposed(), at=S)
        F = frame(d2, n1) @ frame(r1, n0).transposed()
        # share the hand's roll along the forearm
        q = (R @ F.transposed()).to_quaternion()
        tw = 2 * math.atan2(V3((q.x, q.y, q.z)).dot(d2), q.w)
        tw = math.atan2(math.sin(tw), math.cos(tw))
        put('forearm' + sfx, world=Matrix.Rotation(tw * .35, 3, d2) @ F)
        put('foretwist' + sfx, world=Matrix.Rotation(tw * .85, 3, d2) @ F, at=elbow + (end - elbow) * .5)
        put('hand' + sfx, world=R, at=end)
        TW.append(math.degrees(tw))
        for f in FINGERS:
            for i in range(3):
                put(f'{f}{i + 1}{sfx}', Matrix.Rotation(rad(curl[f][i]), 3, HAND[sfx]['ax'][f]))
        if KIND == 'arms': continue
        # leg: ankle target from the ball of the foot, two-bone IK
        q = p['foot' + sfx]
        ball0, ank0 = H['toe' + sfx], H['foot' + sfx]
        fw = RZ(s * q['yaw']) @ RX(q['pitch'])
        ank = ball0 + V3((s * q['x'], q['y'], q['z'])) + fw @ (ank0 - ball0)
        put('thigh' + sfx)
        hip = pos['thigh' + sfx]
        a, b = (H['shin' + sfx] - H['thigh' + sfx]).length, (ank0 - H['shin' + sfx]).length
        v = ank - hip
        L, u = min(max(v.length, .3), (a + b) * .995), v.normalized()
        pole = W['hips'] @ RZ(s * q['yaw'] * .7) @ V3((0, -1, 0))
        pole = (pole - u * pole.dot(u)).normalized()
        ca = (a * a + L * L - b * b) / (2 * a * L)
        knee, end = hip + u * a * ca + pole * a * math.sqrt(max(0, 1 - ca * ca)), hip + u * L
        n = pole.cross(u)
        for bn, dv, rest in (('thigh', knee - hip, H['shin' + sfx] - H['thigh' + sfx]), ('shin', end - knee, ank0 - H['shin' + sfx])):
            put(bn + sfx, world=frame(dv, n) @ frame(rest, V3((1, 0, 0))).transposed())
        put('foot' + sfx, world=fw)
        put('toe' + sfx, RX(-q.get('toe', max(0, q['pitch']) * .8)))
    return W, pos


ELB_L = ((H['forearm_l'] - H['upperarm_l']).length, (H['hand_l'] - H['forearm_l']).length)
REACH, TW = [], []

# ------------------------------------------------------------------ hand work, shared by both files
PUMP_TRAVEL = 7 / 78.08          # metres the forend slides (7 file units, as in defs.js)
PUMP = (.24, .37, .41, .56)      # back starts, back ends, forward starts, forward ends
RELOAD = dict(grab=.14, out=.25, low=.36, seat=.54, back=.72)


def pump_hands(t):
    k = K(t, (PUMP[0], 0), (PUMP[1], 1), (PUMP[2], 1), (PUMP[3], 0))
    d = (0, PUMP_TRAVEL * k, 0)
    g = G['shotgun']
    pull = K(t, (0, 1), (.06, 1), (.16, 0))
    r = moved(g['r'], curl=dict(g['r'].curl, index=(22 + 4 * pull, 38 + 20 * pull, 22 + 8 * pull)))
    return dict(r=r, l=moved(g['l'], d), part=d, k=k)


def reload_hands(t):
    g, R = G['plasma'], RELOAD
    off = lambda y, z, x=0: V3((x, y, z))
    away, low = off(.02, -.10, .02), off(.10, -.34, .10)
    over = off(0, .010)
    mag = K(t, (R['grab'], (0, 0, 0)), (R['out'], away), (R['low'], low), (R['seat'] - .07, away * .7), (R['seat'], over),
            (R['seat'] + .05, (0, 0, 0)))
    held = moved(g['mag'], mag)
    if t < R['grab']: l = path(t, (0, g['l']), (R['grab'] * .5, moved(blend(g['l'], g['mag'], .5), (.02, 0, -.045), loosen=.7)), (R['grab'], g['mag']))
    elif t < R['seat'] + .06: l = held
    else: l = path(t, (R['seat'] + .06, g['mag']), ((R['seat'] + R['back']) / 2 + .03, moved(blend(g['mag'], g['l'], .5), (.02, 0, -.04), loosen=.7)), (R['back'], g['l']))
    return dict(r=g['r'], l=l, part=mag)


# ------------------------------------------------------------------ first-person clips: gun fixed, camera near (.12, .5, .22)
def fp(h, **k):
    R = h['r'].at
    return dict(dict(gun=((0, 0, 0), I3()), sho_r=tuple(R + V3((-.15, .44, -.26))), sho_l=(.34, .42, -.30),
                     pole_r=(-.75, .1, -.7), pole_l=(.55, .1, -.85)), **h, **k)


def still(gun, t):
    g = G[gun]
    s = math.sin(2 * math.pi * t / 2)
    tap = {f: tuple(x - (1.6 + 1.2 * i) * (.5 + .5 * math.sin(2 * math.pi * (t / 2 - .08 * i))) for x in g['l'].curl[f])
           for i, f in enumerate(FINGERS)}
    del s
    return dict(r=g['r'], l=moved(g['l'], curl=tap))



# ------------------------------------------------------------------ hand moves: posed in the view camera's space, gun put away
def view(x, y, z): return V3((-x, z, y))                                  # game camera space -> work space
def turn(pitch, yaw, roll): return RZ(yaw) @ RX(-pitch) @ RY(roll)       # degrees; + is up, left, counter-clockwise


AWAY = Grip(view(-.45, -1.3, .1), (0, -1, 0), (0, 0, -1), FIST)           # left hand, out of view


def punch(t):
    """Right hook. Clip time 0..1 winds up to the blow, 1..2 follows through and leaves the view."""
    c = lambda *k: K(t, *k)
    at = c((0, (.46, -.50, -.22)), (.35, (.44, -.27, -.32)), (1, (-.005, -.075, -.62)), (1.3, (-.17, -.10, -.57)), (2, (-.10, -.66, -.30)))
    f = c((0, (.25, .5, -1)), (.35, (.15, .25, -1)), (1, (-.42, .10, -1)), (1.3, (-.85, .05, -1)), (2, (-.6, .3, -1)))
    n = c((0, (-1, -.2, 0)), (.35, (-1, -.3, 0)), (1, (-.45, -1, 0)), (1.3, (-.3, -1, .2)), (2, (-.5, -1, 0)))
    return dict(gun=((0, 0, 0), I3()), r=Grip(view(*at), view(*f), view(*n), FIST), l=AWAY,
                sho_r=view(.34, -.36, .10), sho_l=view(-.4, -1.2, .4), pole_r=view(.85, -.45, .1), pole_l=(.5, 0, -1))


SAW_SLOW = 2       # clip seconds per game second: the swing is too quick for 30 frames a second
SAW = dict(bite=.30, tear=1.0, end=1.35)   # keep in step with RIP in src/player/abilities.js


def saw(t):
    """Heave up on the right, chop down into the target, lean on it while it cuts, tear out low on the left."""
    t /= SAW_SLOW
    b, e, end = SAW['bite'], SAW['tear'], SAW['end']
    at = K(t, (0, (.34, -.78, -.40)), (.15, (.33, -.03, -.46)), (b, (.19, -.33, -.64)), (b + .05, (.185, -.345, -.65)),
           (e - .1, (.16, -.335, -.72)), (e + .07, (-.08, -.46, -.64)), (end, (-.22, -.95, -.45)))
    ro = K(t, (0, (30, 5, -10)), (.15, (52, 8, -24)), (b, (29, 27, -22)), (b + .05, (27, 28, -22)),
           (e - .1, (22, 30, -17)), (e + .07, (-6, 52, 10)), (end, (-10, 60, 20)))
    return dict(gun=(view(*at), turn(*ro)), r=G['saw']['r'], l=G['saw']['l'],
                sho_r=view(.36, -.42, .12), sho_l=view(-.46, -.62, -.24), pole_r=view(.8, -.6, .2), pole_l=view(-.8, -.7, -.1))


ARMS = [
    ('shotgun_idle', lambda t: fp(still('shotgun', t)), 60, 'shotgun'),
    ('shotgun_fire', lambda t: fp(pump_hands(t)), 21, 'shotgun'),
    ('plasma_idle', lambda t: fp(still('plasma', t)), 60, 'plasma'),
    ('plasma_reload', lambda t: fp(reload_hands(t)), 23, 'plasma'),
    ('hand_punch', punch, 60, 'none'),
    ('hand_saw', saw, 81, 'saw'),
]


# ------------------------------------------------------------------ whole-body clips: gun carried across the chest
def carry(gun, h, t, T_, sway=1, **k):
    s = lambda n, ph=0: math.sin(2 * math.pi * (n * t / T_ + ph))
    pose = dict(
        hip=(0, .0, -.045 - .004 * s(1) * sway), hipR=(3, 0, -16),
        spine1=(2 + .5 * s(1) * sway, 0, -5), spine2=(2 + .8 * s(1, -.05) * sway, 0, -6), chest=(3 - 1.2 * s(1, -.1) * sway, 0, -8),
        neck=(2, 0, 14), head=(-3, 0, 18 + 2 * s(1, .2) * sway),
        gun=((-.03, -.36, 1.335 if gun == 'shotgun' else 1.30), RZ(38) @ RX(16)), ride=True,
        clav_l=-14, clav_r=4, pole_l=(.75, .15, -.65), pole_r=(-.8, .25, -.55),
        foot_l=dict(x=.06, y=-.12, z=0, pitch=0, yaw=6), foot_r=dict(x=.07, y=.10, z=0, pitch=0, yaw=26))
    return dict(pose, **h, **k)


def run(gun):
    def f(t, T_=.7):
        s = lambda n, ph=0: math.sin(2 * math.pi * (n * t / T_ + ph))
        def foot(u, x):
            u %= 1
            if u < .42:
                q = u / .42
                return dict(x=x, yaw=5, y=-.44 + .86 * q, z=0, pitch=K(q, (0, -8), (.25, 0), (.6, 8), (1, 52)))
            q = (u - .42) / .58
            return dict(x=x, yaw=5, y=K(q, (0, .42), (.15, .50), (.6, -.2), (.88, -.50), (1, -.44)),
                        z=K(q, (0, 0), (.3, .30), (.6, .22), (.85, .08), (1, 0)),
                        pitch=K(q, (0, 52), (.25, 70), (.6, 24), (.88, -12), (1, -8)))
        p = carry(gun, dict(r=G[gun]['r'], l=G[gun]['l']), t, T_, 0)
        b = s(2, .1)
        p.update(hip=(0, -.02, -.10 + .03 * b), hipR=(9, 2 * s(1), -6 + 8 * s(1, .25)), spine1=(3, 0, -6 - 3 * s(1, .25)),
                 spine2=(3, 0, -7 - 3 * s(1, .25)), chest=(2 + 1.5 * b, 0, -8 - 3 * s(1, .25)), neck=(-5, 0, 13), head=(-9, 0, 14),
                 foot_l=foot(t / T_, -.03), foot_r=foot(t / T_ + .5, -.03))
        return p
    return f


def fire_body(t):
    h = pump_hands(t)
    k = h.pop('k')
    p = carry('shotgun', h, t, 1, 0)
    j = K(t, (0, 0), (.05, 1), (.22, 0))
    gp, gr = p['gun']
    p['gun'] = (V3(gp) + V3((-.02, .035 * j + .01 * k, .015 * j)), gr @ RX(-7 * j + 3 * k))
    p['chest'] = (3 - 5 * j, 0, -8 - 3 * j + 3 * k)
    return p


BODY = [
    ('shotgun_idle', lambda t: carry('shotgun', still('shotgun', t * .5), t, 4), 120, 'shotgun'),
    ('shotgun_run', run('shotgun'), 21, 'shotgun'), ('shotgun_fire', fire_body, 21, 'shotgun'),
    ('plasma_idle', lambda t: carry('plasma', still('plasma', t * .5), t, 4), 120, 'plasma'),
    ('plasma_run', run('plasma'), 21, 'plasma'),
    ('plasma_reload', lambda t: carry('plasma', reload_hands(t), t, 1, 0), 23, 'plasma'),
]
if KIND == 'player': exec(open(os.path.join(os.path.dirname(__file__), 'slayer_player_clips.py')).read())
CLIPS = {c[0]: c for c in (ARMS if KIND == 'arms' else BODY if KIND == 'body' else PLAYER)}

# ------------------------------------------------------------------ bake
for pb in rig.pose.bones: pb.rotation_mode = 'QUATERNION'


def basis(W, pos):
    """World pose -> each bone's local (quaternion, location)."""
    M = {n: Matrix.Translation(pos[n]) @ (W[n] @ REST[n]).to_4x4() for n in ORDER}
    B = {n: Matrix.Translation(H[n]) @ REST[n].to_4x4() for n in ORDER}
    out = {}
    for n in ORDER:
        q = PARENT[n]
        L = (B[q].inverted() @ B[n]).inverted() @ (M[q].inverted() @ M[n]) if q else B[n].inverted() @ M[n]
        out[n] = (L.to_quaternion(), L.to_translation())
    return out


def pose(fn, t):
    b = basis(*solve(fn(t)))
    for n, (q, l) in b.items():
        rig.pose.bones[n].rotation_quaternion, rig.pose.bones[n].location = q, l
    return b


if DRAFT:
    out, shots = DRAFT
    scene.render.engine = 'BLENDER_WORKBENCH'
    sh = scene.display.shading
    sh.light, sh.show_cavity, sh.color_type = 'STUDIO', True, 'OBJECT'
    scene.render.resolution_x, scene.render.resolution_y = 960, 600
    scene.world = bpy.data.worlds.new('w')
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_start = .01
    body.color = (.45, .55, .4, 1)
    gobs = {}
    for g in GUNS:
        vs, F, mv = GUNS[g]['mesh']
        gobs[g] = []
        for flag, col in ((False, (.35, .35, .4, 1)), (True, (.8, .4, .2, 1))):
            me = bpy.data.meshes.new(g)
            me.from_pydata(vs, [], [f for f, m in zip(F, mv) if m == flag])
            o = bpy.data.objects.new(g, me)
            o.color = col
            scene.collection.objects.link(o)
            gobs[g].append(o)
        print('PART', g, len(gobs[g][1].data.polygons), 'faces')
    for s in shots.split(','):
        cn, t, side = s.split('@')
        REACH.clear()
        _, fn, N, gun = CLIPS[cn]
        W_, P_ = solve(fn(float(t)))
        pose(fn, float(t))
        if max(REACH, default=0) > .004: print('REACH', s, round(max(REACH), 3))
        for g, os_ in gobs.items():
            for o, bn in zip(os_, ('gun', 'part')):
                o.hide_render = g != gun
                o.matrix_world = Matrix.Translation(P_[bn]) @ W_['gun'].to_4x4()
        c = P_['gun']
        cam.data.type = 'PERSP'
        cam.data.sensor_fit, cam.data.angle = 'VERTICAL', rad(58)
        if side == 'cam': eye, d = V3((0, 0, 0)), V3((0, -1, 0))
        elif side == 'fp': eye, d = V3((.12, .56, .20)), V3((-.03, -1, 0))
        else:
            d = {'left': (-1, 0, 0), 'right': (1, 0, 0), 'front': (0, 1, 0), 'below': (0, -.2, 1), 'top': (0, -.2, -1), 'q': (-.7, .75, -.2)}[side]
            r, tgt = (1.0, c + V3((0, .1, 0))) if KIND == 'arms' else (2.4, V3((0, 0, 1.0)))
            d = V3(d).normalized(); eye = tgt - d * r
        cam.location = eye
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(out, f'{KIND}_{cn}_{t}_{side}.png')
        bpy.ops.render.render(write_still=True)
    print('REACH over by', round(max(REACH, default=0), 3), 'twist', round(min(TW)), round(max(TW)))
    sys.exit()

rig.animation_data_create()
for name, fn, N, _ in CLIPS.values():
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data.action = act
    prev = {}
    for f in range(N + 1):
        for n, (q, _l) in pose(fn, f / FPS).items():
            pb = rig.pose.bones[n]
            if n in prev and q.dot(prev[n]) < 0: q = -q; pb.rotation_quaternion = q
            prev[n] = q
            pb.keyframe_insert('rotation_quaternion', frame=f)
            if n.split('_')[0] in ('hips', 'gun', 'part', 'upperarm'): pb.keyframe_insert('location', frame=f)
print('REACH over by', round(max(REACH, default=0), 3))
rig.animation_data.action = None
for pb in rig.pose.bones: pb.matrix_basis = Matrix()
for im in list(bpy.data.images):
    if im.users == 0: bpy.data.images.remove(im)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_yup=True, export_apply=False, export_image_format='JPEG', export_image_quality=88,
    export_tangents=False, export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_frame_step=1,
    export_optimize_animation_size=True, export_def_bones=False, export_influence_nb=4, export_morph=False, export_cameras=False, export_lights=False)
print('DONE bones', len(ORDER), 'MB', round(os.path.getsize(OUT) / 1e6, 1))
