# Third-person clips for the player that others see (build_slayer.py ... player), executed in its namespace.
#
# The game plays two layers at once, so any gun move works with any footwork:
#   lower  hips, spine1, spine2, legs    stand, run_*, air_*, land, dash
#   upper  chest and everything above    <gun>_hold / _shoot / ..., punch
# Every layered clip keeps spine2 at the same world turn (TORSO). That is what lets them mix: the gun stays
# on target whatever the hips do. Whole-body clips (hang, climb, saw, death*) use all bones.

TORSO = E(5, 0, -24)


def EASE(x):
    x = max(0, min(1, x))
    return x * x * (3 - 2 * x)


# ------------------------------------------------------------------ upper layer
# Gun held at the ribs, barrel straight ahead: where the shots go is plain from any side
HOLD = {'shotgun': (-.165, -.33, 1.30), 'plasma': (-.165, -.33, 1.30)}
AIM = (-.115, -.42, 1.50)


def stand_feet():
    return dict(foot_l=dict(x=.07, y=-.16, z=0, pitch=0, yaw=4), foot_r=dict(x=.09, y=.15, z=0, pitch=0, yaw=30))


def base(gun, h, at=None, rot=None, breath=0, **k):
    p = dict(hip=(0, .01, -.075), hipR=(4, 0, -20), torso=TORSO,
             chest=(3 - .9 * breath, 0, -6), neck=(-2, 0, 13), head=(-6, 0, 16),
             gun=(V3(at or HOLD[gun]) + V3((0, 0, .004 * breath)), rot or I3()), clav_l=-16, clav_r=2,
             pole_l=(.7, .1, -.75), pole_r=(-.75, .35, -.6), **stand_feet())
    return dict(p, **dict(h, **k))


def hold(gun, at=None, **k):
    return lambda t: base(gun, still(gun, t * .5), at, None, math.sin(2 * math.pi * t / 4), **k)


AIMING = dict(neck=(4, -4, 12), head=(4, -10, 14), clav_r=10, clav_l=-20)


def shotgun_shoot(t):
    h = pump_hands(t)
    k = h.pop('k')
    j = K(t, (0, 0), (.05, 1), (.24, 0))
    at = V3(HOLD['shotgun']) + V3((0, .06 * j + .012 * k, .02 * j))
    return base('shotgun', h, at, RX(-9 * j + 4 * k) @ RY(6 * k), chest=(3 - 6 * j, 0, -6 - 4 * j + 2 * k), head=(-6 + 3 * j, 0, 16))


def kick(gun, amount, at=None, **k):
    def f(t):
        j = K(t, (0, .35), (.033, 1), (.13, 0)) * amount
        g = G[gun]
        return base(gun, dict(r=g['r'], l=g['l']), V3(at or HOLD[gun]) + V3((0, .03 * j, .006 * j)), RX(-2.2 * j), chest=(3 - 2.5 * j, 0, -6 - j), **k)
    return f


def refill(t):
    h = reload_hands(t)
    w = K(t, (0, 0), (.16, 1), (.56, 1), (.74, 0))
    knock = K(t, (.5, 0), (.55, 1), (.66, 0))
    return base('plasma', h, V3(HOLD['plasma']) + V3((.02 * w, .08 * w, .08 * w + .015 * knock)), RX(-14 * w) @ RY(-16 * w),
                neck=(4 * w - 2, 0, 13), head=(-6 + 16 * w, 0, 16 + 6 * w))


def draw(gun):
    """The new gun swings up from the right hip."""
    def f(t):
        w = 1 - EASE(t / .3)
        g = G[gun]
        l = blend(g['l'], moved(g['l'], (.10, .10, -.10), loosen=.8), w)
        return base(gun, dict(r=g['r'], l=l), V3(HOLD[gun]) + V3((-.02, .10, -.20)) * w, RX(38 * w), head=(-6 + 8 * w, 0, 16))
    return f


def punch_out(t):
    """Right hook; the left hand keeps the gun, pulled down out of the way. The fist lands at .33 s of clip time."""
    g = G['shotgun']
    c = lambda *k: K(t, *k)
    w = c((0, 0), (.12, 1), (.72, 1), (1, 0))
    at = c((0, (-.30, -.25, 1.30)), (.14, (-.46, -.10, 1.50)), (.33, (-.06, -.52, 1.50)), (.45, (.04, -.44, 1.45)), (.75, (-.15, -.38, 1.30)))
    f = c((0, (.1, -1, 0)), (.14, (.25, -1, .1)), (.33, (.45, -1, 0)), (.45, (.9, -.7, 0)), (.75, (.4, -1, 0)))
    n = c((0, (1, .1, 0)), (.14, (.9, .2, -.4)), (.33, (.5, .4, -1)), (.45, (.4, .8, -1)), (.75, (1, .2, -.3)))
    tw = c((0, 0), (.14, -20), (.33, 34), (.45, 38), (1, 0))
    lean = c((0, 0), (.14, -2), (.33, 10), (.5, 9), (1, 0))
    return base('shotgun', dict(r=g['r'], l=g['l']), V3(HOLD['shotgun']) + V3((.22, .17, -.13)) * w, RX(34 * w) @ RZ(-18 * w),
                free_r=(Grip(at, f, n, FIST), w), chest=(3 + lean, 0, -6 + tw), neck=(-2 - lean * .4, 0, 13 - tw * .5),
                head=(-6 - lean * .4, 0, 16 - tw * .45), clav_r=2 + 18 * w * EASE(tw / 20), pole_r=(-.8, .3, -.25 - .3 * (1 - w)))


# ------------------------------------------------------------------ lower layer: hands and gun only fill in
def legs(**k):
    g = G['shotgun']
    return base('shotgun', dict(r=g['r'], l=g['l']), **k)


def stand(t):
    s = math.sin(2 * math.pi * t / 4)
    return legs(hip=(.004 * s, .01, -.075 - .005 * s), hipR=(4, 0, -20 + .6 * s))


RUN_T = .8     # clip seconds per cycle; the game sets the pace from the speed over the ground


def stride(face, travel, hips, reach, lift, contact, kick_up, lean, drop=.10, bob=.035, width=.075):
    """One run cycle. face: which way the feet point, travel: which way they carry the body (degrees, + = to the left)."""
    d = RZ(travel) @ V3((0, -1, 0))

    def foot(s, u):
        u %= 1
        if u < contact:
            q = u / contact
            a, z, pt = reach * (.46 - q), 0, K(q, (0, -6), (.3, 0), (.6, 10), (1, 48))
        else:
            q = (u - contact) / (1 - contact)
            a = K(q, (0, -.54), (.12, -.62), (.55, .12), (.85, .58), (1, .46)) * reach
            z = K(q, (0, 0), (.32, lift), (.62, lift * .72), (.86, .10), (1, 0))
            pt = K(q, (0, 48), (.28, kick_up), (.62, kick_up * .38), (.88, -14), (1, -6))
        w = RZ(face) @ V3((s * width, 0, 0)) + d * a + V3((0, .02, 0))
        # solve() wants offsets from the rest ball of the foot, x outward
        return dict(x=s * w.x - .13, y=w.y + .12, z=z, pitch=pt, yaw=s * face)

    def f(t):
        u = t / RUN_T
        s1 = lambda ph: math.sin(2 * math.pi * (u + ph))
        b = math.cos(4 * math.pi * (u - contact / 2))           # lowest while a foot carries the weight
        tilt = RZ(travel) @ RX(lean) @ RZ(-travel)
        return legs(hip=(d.x * .03, d.y * .03, -drop - bob * b), hipM=tilt @ RZ(hips + 9 * s1(.25)) @ RY(3 * s1(0)),
                    foot_l=foot(1, u), foot_r=foot(-1, u + .5))
    return f


AIR = {
    'air_up': dict(hip=(0, .02, .0), hipR=(8, 0, -16), foot_l=dict(x=.02, y=-.20, z=.46, pitch=32, yaw=4), foot_r=dict(x=.02, y=.36, z=.14, pitch=62, yaw=12)),
    'air_down': dict(hip=(0, .0, .0), hipR=(-2, 0, -18), foot_l=dict(x=.07, y=-.14, z=.17, pitch=22, yaw=8), foot_r=dict(x=.08, y=.30, z=.30, pitch=52, yaw=18)),
    'dash': dict(hip=(0, -.10, -.10), hipR=(32, 0, -14), foot_l=dict(x=-.01, y=.34, z=.20, pitch=64, yaw=4), foot_r=dict(x=.0, y=.72, z=.32, pitch=82, yaw=10)),
}


def air(name):
    def f(t):
        p = {k: (dict(v) if isinstance(v, dict) else v) for k, v in AIR[name].items()}
        s = math.sin(2 * math.pi * t / 1.2)
        p['foot_l']['y'] += .02 * s; p['foot_r']['y'] -= .03 * s; p['foot_r']['z'] += .015 * s
        return legs(**p)
    return f


def land(t):
    return legs(hip=(0, .10, -.36), hipR=(16, 0, -18), foot_l=dict(x=.10, y=-.20, z=0, pitch=0, yaw=12), foot_r=dict(x=.12, y=.16, z=0, pitch=14, yaw=30))


# ------------------------------------------------------------------ ledges. The face of the wall is WALL ahead of the feet.
WALL = .41
HOOK = {f: (18, 36, 26) if f != 'thumb' else (4, 6, 8) for f in FINGERS}
FLAT = {f: (-13, -8, -5) if f != 'thumb' else (-26, -18, -8) for f in FINGERS}
LOOSE = {f: (20, 28, 16) for f in FINGERS}
BACK = ((-.02, .335, 1.33), RY(28) @ RX(-90))            # gun slung on the back, chest space
HANG_H = 2.02                                            # edge above the feet while hanging


def on_edge(s, face, h, press, apart=.29):
    hook = Grip((s * apart, face - .012, h - .012), (s * .30, -.62, .78), (0, -.78, -.62), HOOK)
    flat = Grip((s * apart, face - .11, h + .012), (s * .25, -1, 0), (0, 0, -1), FLAT)
    return blend(hook, flat, press)


def slung(**k):
    g = G['shotgun']
    return dict(dict(gun=BACK, ride=True, r=g['r'], l=g['l'], neck=(-6, 0, 0), head=(-10, 0, 0), chest=(0, 0, 0), clav_l=-6, clav_r=-6,
                     pole_l=(.75, .5, -.6), pole_r=(-.75, .5, -.6)), **k)


def hang(t):
    s, c = (math.sin(2 * math.pi * (t / 3.2 + ph)) for ph in (0, .25))
    return slung(hip=(.018 * s, .035, .02 - .008 * c), hipR=(-4 + .8 * c, 1.6 * s, 0), torso=E(-1 + .5 * c, -1.0 * s, 0), chest=(4, 0, 0),
                 neck=(-9, 0, 5 * s), head=(-16, 0, 9 * s), clav_up=.05,
                 free_l=(on_edge(1, -WALL, HANG_H, 0), 1), free_r=(on_edge(-1, -WALL, HANG_H, 0), 1),
                 pole_l=(.85, .25, -.6), pole_r=(-.85, .25, -.6),
                 foot_l=dict(x=.06, y=-.13, z=.50, pitch=-24, yaw=14), foot_r=dict(x=.04, y=-.10 + .02 * s, z=.20 + .01 * c, pitch=8 + 3 * s, yaw=16))


def climb_out(u):
    """How far the feet are from the wall's face, and the edge's height over them, as climb.js moves the player."""
    return WALL + .03 - .94 * EASE(max(0, (u - .42) / .58)), HANG_H * (1 - EASE(u))


def climb(u):
    out, h = climb_out(u)
    c = lambda *k: K(u, *k)
    press = EASE((1.62 - h) / .5)
    grip = c((0, 1), (.56, 1), (.72, 0))                # hands leave the edge once the arms are straight
    side = lambda s: Grip((s * .40, -.16, .98), (s * .2, -.75, -.6), (-s, 0, -.1), LOOSE)
    hand = lambda s: blend(side(s), on_edge(s, -out, h, press), grip)
    top = lambda y, z: max(z, h) if y - .12 < -out + .05 else z  # a foot past the face stands on top of it
    ly, lz = c((0, (-.13, .50)), (.2, (-.05, .30)), (.42, (.02, .42)), (.60, (.22, .42)), (.78, (.16, .30)), (.92, (-.10, .08)), (1, (-.16, 0)))
    ry, rz = c((0, (-.10, .20)), (.2, (-.13, .52)), (.42, (.05, .55)), (.60, (-.26, .84)), (.72, (-.20, .40)), (.9, (.10, .03)), (1, (.15, 0)))
    return slung(hip=(0, c((0, .035), (.35, .06), (.58, .16), (.75, .06), (1, .01)), c((0, .02), (.4, .0), (.62, -.10), (.76, -.30), (1, -.075))),
                 hipR=(c((0, -4), (.35, 8), (.6, 34), (.78, 26), (1, 4)), 0, c((0, 0), (.8, 0), (1, -20))),
                 torso=E(c((0, -1), (.35, 12), (.58, 38), (.78, 26), (1, 5)), 0, c((0, 0), (.75, 0), (1, -24))),
                 chest=(c((0, 4), (.5, 10), (1, 3)), 0, c((0, 0), (.8, 0), (1, -6))), neck=(c((0, -9), (.55, -14), (1, -2)), 0, c((0, 0), (.8, 0), (1, 13))),
                 head=(c((0, -16), (.55, -18), (1, -6)), 0, c((0, 0), (.8, 0), (1, 16))),
                 clav_up=c((0, .05), (.4, .0)), free_l=(hand(1), 1), free_r=(hand(-1), 1),
                 pole_l=(.75, .55 + .4 * press, -.6 + .5 * press), pole_r=(-.75, .55 + .4 * press, -.6 + .5 * press),
                 foot_l=dict(x=.06, y=ly, z=top(ly, lz), pitch=c((0, -24), (.25, 25), (.6, 50), (.8, 45), (1, 0)), yaw=c((0, 14), (1, 4))),
                 foot_r=dict(x=.06, y=ry, z=top(ry, rz), pitch=c((0, 8), (.2, -20), (.45, 25), (.6, 5), (.75, 0), (1, 0)), yaw=c((0, 16), (1, 30))))


# ------------------------------------------------------------------ chainsaw, same beats as the first-person clip
def saw_body(t):
    t /= SAW_SLOW
    b, e, end = SAW['bite'], SAW['tear'], SAW['end']
    c = lambda *k: K(t, *k)
    buzz = math.sin(t * 70) * (b < t < e)
    at = c((0, (-.24, -.22, 1.05)), (.15, (-.26, -.24, 1.52)), (b, (-.12, -.47, 1.30)), (b + .06, (-.11, -.50, 1.27)), (e - .1, (-.08, -.52, 1.26)),
           (e + .08, (.16, -.42, 1.10)), (end, (.10, -.30, 1.06)))
    ro = c((0, (20, 0, -10)), (.15, (62, 6, -20)), (b, (12, 14, -14)), (b + .06, (6, 16, -14)), (e - .1, (4, 20, -10)), (e + .08, (-18, 50, 8)), (end, (-14, 30, 10)))
    yaw = c((0, -16), (.15, -34), (b, 4), (e - .1, 8), (e + .08, 34), (end, 6))
    lean = c((0, 4), (.15, -5), (b, 15), (e - .1, 19), (e + .08, 12), (end, 4))
    low = c((0, -.07), (.15, -.05), (b, -.18), (e - .1, -.20), (e + .08, -.15), (end, -.075))
    return dict(hip=(0, -.02, low), hipR=(lean * .5, 0, yaw * .5 - 10), torso=E(lean, 0, yaw * .8 - 6), chest=(lean * .3, 0, yaw * .2),
                neck=(-lean * .5, 0, -yaw * .4), head=(-lean * .4 + 8, 0, -yaw * .4),
                gun=(V3(at) + V3((.002 * buzz, 0, .003 * buzz)), turn(*ro)), r=G['saw']['r'], l=G['saw']['l'], clav_l=-12, clav_r=-12,
                pole_l=(.8, .1, -.5), pole_r=(-.9, .3, -.3),
                foot_l=dict(x=.08, y=c((0, -.16), (.12, -.22), (b, -.34)), z=c((0, 0), (.12, .10), (.24, 0)), pitch=0, yaw=6),
                foot_r=dict(x=.10, y=.24, z=0, pitch=c((0, 0), (b, 16)), yaw=30))


# ------------------------------------------------------------------ deaths: the gun stays in the right hand
# time, (hips offset, hips turn, torso turn, (head pitch, yaw), gun centre, gun turn, left palm, left foot, right foot)
H0 = tuple(HOLD['shotgun'])
START = ((0, .01, -.075), (4, 0, -20), (5, 0, -24), (-8, 0), H0, (0, 0, 0), (.25, -.55, 1.35), (.07, -.16, 0, 0, 4), (.09, .15, 0, 0, 30))
FALL_BACK = [
    (0, START),
    (.12, ((0, .06, -.10), (-6, 0, -16), (-16, 0, -20), (18, 0), (-.24, -.33, 1.38), (-20, 0, 0), (.50, -.45, 1.45), (.07, -.18, 0, -10, 4), (.09, .15, 0, 0, 30))),
    (.42, ((0, .34, -.48), (-34, 0, -8), (-44, 0, -10), (30, 6), (-.36, .10, 1.04), (-40, 0, 14), (.56, .30, 1.06), (.08, -.24, .05, -20, 8), (.10, .10, 0, 10, 24))),
    (.66, ((0, .52, -.80), (-72, 0, -4), (-82, 0, -4), (16, 10), (-.48, .66, .30), (-78, 0, 34), (.62, .98, .32), (.10, -.28, .20, -24, 10), (.12, .02, 0, 0, 20))),
    (.80, ((0, .54, -.775), (-80, 0, -2), (-88, 0, -2), (4, 14), (-.50, .66, .15), (-6, 0, 40), (.68, 1.0, .12), (.12, -.34, .06, -30, 14), (.14, .0, 0, 0, 18))),
    (1.2, ((0, .55, -.80), (-84, 0, 0), (-88, 0, 0), (0, 18), (-.50, .66, .12), (0, 0, 42), (.68, 1.0, .10), (.14, -.40, .03, -48, 24), (.17, .02, 0, 0, 16))),
]
FALL_FRONT = [
    (0, START),
    (.18, ((0, -.02, -.22), (10, 0, -14), (18, 0, -18), (14, 0), (-.24, -.30, 1.15), (24, 0, 0), (.38, -.40, 1.10), (.07, -.10, 0, 10, 4), (.09, .20, 0, 30, 20))),
    (.46, ((0, -.02, -.52), (8, 0, -6), (20, 0, -10), (26, 0), (-.40, -.28, .72), (34, 0, 14), (.44, -.36, .70), (.05, .34, .04, 84, 4), (.07, .42, .04, 84, 8))),
    (.74, ((0, -.12, -.62), (46, 0, -2), (62, 0, -2), (6, 0), (-.52, -.74, .30), (10, 0, 30), (.56, -.86, .30), (.05, .52, .05, 86, 6), (.07, .60, .05, 86, 10))),
    (.92, ((0, -.22, -.80), (80, 0, 0), (88, 0, 0), (-10, 30), (-.55, -.86, .13), (0, 0, 38), (.58, -.98, .10), (.07, .72, .05, 86, 12), (.09, .74, .05, 86, 16))),
    (1.2, ((0, -.22, -.81), (82, 0, 0), (88, 0, 0), (-12, 40), (-.55, -.86, .12), (0, 0, 40), (.58, -.98, .10), (.08, .74, .05, 88, 16), (.10, .76, .05, 88, 20))),
]


def falling(keys, lf, ln):
    def f(t):
        g = G['shotgun']
        hip, hipr, tor, head, gun, grot, lh, fl, fr = (K(t, *[(k, v[i]) for k, v in keys]) for i in range(9))
        let = EASE(t / .25)
        foot = lambda q: dict(x=q[0], y=q[1], z=q[2], pitch=q[3], yaw=q[4])
        return dict(hip=hip, hipR=hipr, torso=E(*tor), chest=(tor[0] * .03, 0, -6 * (1 - let)), neck=(head[0] * .5, 0, 13 * (1 - let)),
                    head=(head[0] * .5, 0, 16 * (1 - let) + head[1]), gun=(gun, E(*grot)), r=g['r'], l=g['l'],
                    free_l=(Grip(lh, lf, ln, LOOSE), let), clav_l=-16 * (1 - let), clav_r=2,
                    pole_l=(.8, .3, -.4), pole_r=(-.8, .3, -.4), foot_l=foot(fl), foot_r=foot(fr))
    return f


PLAYER = [
    ('stand', stand, 120, 'shotgun'),
    ('run_f', stride(0, 0, 0, 1.0, .52, .27, 78, 13), 24, 'shotgun'),
    ('run_b', stride(0, 180, -10, .74, .26, .34, 50, 3), 24, 'shotgun'),
    ('run_l', stride(38, 90, 26, .80, .34, .32, 56, 7), 24, 'shotgun'),
    ('run_r', stride(-62, -90, -58, .80, .34, .32, 56, 7), 24, 'shotgun'),
    ('air_up', air('air_up'), 36, 'shotgun'), ('air_down', air('air_down'), 36, 'shotgun'), ('dash', air('dash'), 36, 'shotgun'),
    ('land', land, 1, 'shotgun'),
    ('shotgun_hold', hold('shotgun'), 120, 'shotgun'), ('shotgun_shoot', shotgun_shoot, 21, 'shotgun'), ('shotgun_kick', kick('shotgun', 1.6), 4, 'shotgun'),
    ('shotgun_draw', draw('shotgun'), 9, 'shotgun'),
    ('plasma_hold', hold('plasma'), 120, 'plasma'), ('plasma_shoot', kick('plasma', 1), 4, 'plasma'), ('plasma_refill', refill, 23, 'plasma'),
    ('plasma_aim', hold('plasma', AIM, **AIMING), 120, 'plasma'), ('plasma_snipe', kick('plasma', 1.8, AIM, **AIMING), 4, 'plasma'),
    ('plasma_draw', draw('plasma'), 9, 'plasma'),
    ('punch', punch_out, 30, 'shotgun'),
    ('hang', hang, 96, 'shotgun'), ('climb', climb, 30, 'shotgun'),
    ('saw', saw_body, 81, 'saw'),
    ('death', falling(FALL_BACK, (.6, -.3, .1), (0, -.2, 1)), 36, 'shotgun'),
    ('death_front', falling(FALL_FRONT, (.5, -.8, 0), (0, .2, -1)), 36, 'shotgun'),
]
