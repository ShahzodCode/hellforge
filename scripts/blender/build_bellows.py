"""Bellows, the floating furnace: a ribbed gas sac with a three-lipped mouth, a row of small eyes, chimneys, ray's fins and trailing cords. See monster.py."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from monster import *

MZ = 1.34                       # height of the middle of the mouth
LOW = (.866, -.5)               # which way the lower left lip lies from there (out, up)
def lip(u, r, y): return (u[0] * r, y, MZ + u[1] * r)
LIP = ((.42, -.6), (.43, -.77), (.36, -.91), (.24, -1.0))      # (from the middle, forward) along each lip. Open, so that no tooth touches another lip
BONES = {
    'body': (None, (0, .05, 1.1), (0, .08, 1.75)), 'crown': ('body', (0, .1, 1.85), (0, .3, 2.3)), 'head': ('body', (0, -.5, MZ), (0, -.8, MZ)),
    'lipu': ('body', lip((0, 1), .4, -.6), lip((0, 1), .24, -.98)), 'lip_l': ('body', lip(LOW, .4, -.6), lip(LOW, .24, -.98)),
    'fin1_l': ('body', (.6, .12, 1.52), (.88, .24, 1.6)), 'fin2_l': ('fin1_l', (.88, .24, 1.6), (1.18, .42, 1.62)),
    'cord1': ('body', (0, .2, .95), (0, .26, .68)), 'cord2': ('cord1', (0, .26, .68), (0, .3, .38)), 'cord3': ('cord2', (0, .3, .38), (0, .27, .06)),
    'front1_l': ('body', (.2, -.1, .92), (.24, -.12, .7)), 'front2_l': ('front1_l', (.24, -.12, .7), (.27, -.1, .46)), 'front3_l': ('front2_l', (.27, -.1, .46), (.24, -.05, .22)),
    'side1_l': ('body', (.36, .2, 1.0), (.43, .26, .78)), 'side2_l': ('side1_l', (.43, .26, .78), (.46, .32, .5)),
}
EYES = ((0, 1.95, .062), (.185, 1.9, .052), (.345, 1.78, .04))      # out, up, size; those off the middle are on both sides
spots = []


def sculpt():
    s = Sculpt((-1.24, -1.24, -.02), (1.24, .84, 2.58), .011)
    # A pear standing on its thin end, the mouth pushed forward out of it
    s.ell((0, .09, 1.64), (.68, .68, .6)); s.ell((0, .02, 1.16), (.48, .47, .36), k=.22); s.ell((.36, .16, 1.6), (.36, .44, .44), k=.1, both=True)
    s.ell((0, -.46, MZ), (.43, .24, .42), k=.12); s.ell((0, -.66, MZ), (.31, .5, .31), k=.03, mat='mouth', cut=True)
    # Lips with teeth along their edges
    for u, both, mat in (((0, 1), False, 'u'), (LOW, True, 'l')):
        n, side = A(u[0] * .78, -.62, u[1] * .78), A(-u[1], 0, u[0]); wide = (.2, .19, .135, .04)
        s.path([lip(u, *q) for q in LIP], wide, .02, 'lip' + mat, both, flat=(n, .24)); s.path([A(*lip(u, *q)) + n * .04 for q in LIP], (.05, .044, .034, .02), .025, 'lip' + mat, both)
        for i in range(5):
            t = .5 + i * .52; j = min(int(t), 2); f = t - j; q = A(*lip(u, *LIP[j])) * (1 - f) + A(*lip(u, *LIP[j + 1])) * f; w = (wide[j] * (1 - f) + wide[j + 1] * f) * .96
            for sg in (1, -1):
                b = q + side * w * sg; L = (.15, .1, .165, .1, .13)[i]; d = -A(u[0], 0, u[1]) * .62 + A(0, -.5, 0) + side * sg * .6
                s.cone(b - d * .02, b + d * L, .027, .003, .008, 'teeth' + mat, both)
        b = A(*lip(u, *LIP[3])); s.cone(b, b + A(-u[0] * .3, -.9, -u[1] * .3) * .17, .03, .004, .012, 'teeth' + mat, both)
    # Eyes under heavy lids
    def front(x, z):
        i = np.rint((A(x, 0, z) - s.lo) / s.h).astype(int); return float(s.lo[1] + s.h * np.flatnonzero(s.d[i[0], :, i[2]] < 0).min())
    at = [(x, front(x, z), z, r) for x, z, r in EYES]
    for x, y, z, r in at:
        both = x > 0; s.ell((x * 1.02, y + .01, z), (r * 1.75, .06, r * 1.6), k=.04, both=both); s.ell((x, y - .035, z), (r * 1.2, .05, r * .85), (0, x * 60, 0), .012, 'socket', both, True); s.ell((x, y - .005, z), (r, .035, r), k=0, mat='eye', both=both)
        s.cone((x - r * 1.3, y - .03, z + r * .62), (x + r * 1.6, y - .03 + x * .1, z + r * .95 + x * .22), .034, .036, .02, 'crust', both); spots.append((x, y, z, r))
    # Chimneys in a crust along the back
    for a, b, c, r, both in (((0, .4, 2.05), (0, .5, 2.28), (0, .56, 2.46), .11, False), ((.27, .36, 2.0), (.37, .46, 2.17), (.43, .53, 2.3), .085, True), ((.2, .62, 1.72), (.27, .72, 1.84), (.3, .76, 1.97), .07, True)):
        s.path([a, b, c], (r * 1.5, r * 1.05, r), .05, 'crust', both); d = A(*c) - A(*b); d /= np.linalg.norm(d); s.ring(A(*c), d, r * .92, r * .3, .02, 'crust', both); s.cone(A(*c) + d * .1, A(*c) - d * .12, r * .66, r * .5, .01, 'vent', both, cut=True)
    for i, (x, y, z, r) in enumerate(((.14, .3, 2.16, .05), (.12, .56, 2.0, .06), (.42, .2, 2.02, .045), (.34, .56, 1.95, .05), (.52, .34, 1.9, .04), (.1, .7, 1.8, .05))): s.ell((x, y, z), (r, r, r * .8), k=.03, mat='crust', both=True)
    # Fins like a ray's, stretched between spars
    s.cone((.5, .2, 1.52), (1.1, .36, 1.6), .4, .1, .04, 'fin', True, flat=((-.12, -.1, 1), .075))
    for e, r in (((1.18, .42, 1.62), .036), ((1.08, .62, 1.56), .03), ((.86, .74, 1.5), .026)): s.path([(.56, .08 + (.62 - e[0] * .5) * .2, 1.52), ((.56 + e[0]) / 2, e[1] * .5 + .02, 1.585), e], (r * 1.4, r, .008), .015, 'fin', True)
    # Cords hanging below
    s.path([(0, .16, 1.0), (0, .26, .68), (0, .3, .38), (0, .27, .06)], (.11, .06, .04, .014), .05, 'cord'); s.path([(.17, -.08, .98), (.24, -.12, .7), (.27, -.1, .46), (.24, -.05, .22)], (.085, .046, .032, .012), .05, 'cord', True)
    s.path([(.32, .17, 1.06), (.43, .26, .78), (.46, .32, .5)], (.085, .044, .012), .05, 'cord', True)
    for c, r in (((0, .28, .52), .058), ((0, .29, .24), .044)): s.ell(c, (r, r, r * 1.2), k=.03, mat='cord')
    s.ell((.255, -.115, .58), (.048, .048, .06), k=.03, mat='cord', both=True)
    return s


def ribbed(P):      # the folds that let it swell, strongest low on the sides and back
    x, y, z = P.T; return ss(z, .92, 1.02) * (1 - ss(z, 1.56, 1.86)) * ss(np.hypot(x, z - MZ) + ss(y, -.5, -.3), .46, .62)

def relief(P, N, is_):
    x, y, z = P.T; skin = is_('skin'); big = noise(P, 7, 1, 3) - .5; a, b = cells(P, 30, 5); c, e = cells(P + big[:, None] * .03, 7, 8)
    fold = np.abs(np.sin((z + big * .03 + np.abs(x) * .05) * np.pi / .092))
    d = skin * (big * .014 + (ss(b - a, .0, .25) - .8) * .003 - (1 - fold) ** 2 * ribbed(P) * .034 - (1 - ss(e - c, .02, .1)) * ss(z, 1.6, 1.9) * .006)
    d += is_('crust') * ((noise(P, 24, 9, 3) - .5) * .022 - (1 - ss(b - a, 0, .2)) * .006) + is_('lipu', 'lipl') * (np.sin(np.hypot(x, z - MZ) * 2 * np.pi / .045 + big * 9) * .0028 + big * .006)
    d += is_('cord') * np.sin(z * 2 * np.pi / .04) * .004 + is_('fin') * (noise(P, 26, 4, 2) - .5) * .006; return d

def paint(P, N, hollow, is_):
    x, y, z = P.T; big, mid, fine = noise(P, 3.5, 21, 3), noise(P, 14, 22, 3), noise(P, 70, 23, 2); C = np.zeros((len(P), 3), np.float32) + A(.2, .2, .2); G = np.zeros_like(C); skin = is_('skin'); lips = is_('lipu', 'lipl')
    def on(mask, color, t=1): C[mask] = lerp(C[mask], np.asarray(color, np.float32) if np.ndim(color) == 1 else color[mask], (np.broadcast_to(t, len(P))[mask] if np.ndim(t) else t))
    # Ash grey over slate, a pale ribbed belly, soot around the chimneys
    c = lerp(A(.17, .2, .215), A(.36, .37, .35), ss(big, .34, .66)); c = lerp(c, A(.55, .5, .4), (1 - ss(z, 1.0, 1.45)) * .7); c = lerp(c, A(.1, .115, .14), ss(mid, .54, .7) * .65)
    c = lerp(c, A(.035, .035, .04), np.clip(ss(z + y * .6, 2.02, 2.42) + ss(y, .45, .75) * .5, 0, 1) * .85); c = lerp(c, A(.2, .1, .1), ss(noise(P, 5, 41, 3), .52, .68) * .55); c = c * ((.27 + .2 * fine) * (.6 + .75 * ss(mid, .3, .65)))[:, None]; on(skin, c)
    fold = np.abs(np.sin((z + (noise(P, 7, 1, 3) - .5) * .03 + np.abs(x) * .05) * np.pi / .092)); deep = (1 - fold) ** 3 * ribbed(P); on(skin, A(.05, .04, .03), deep * .85)
    G += (skin * deep ** 1.5 * ss(noise(P, 4, 31, 2), .5, .66))[:, None] * A(.8, .44, .02)      # the fire shows at the bottom of the folds
    on(skin, A(.03, .03, .035), np.clip(hollow, 0, 1) * .5); on(skin, A(.62, .6, .52), np.clip(-hollow, 0, 1) * .2)
    r = np.hypot(x, z - MZ); inner = lips & ((N[:, 0] * x + N[:, 2] * (z - MZ)) / np.maximum(r, .01) - N[:, 1] * .6 < 0); on(lips, lerp(A(.075, .05, .055), A(.2, .13, .115), ss(mid, .38, .66)) * (.7 + .6 * fine)[:, None]); on(inner, lerp(A(.26, .07, .05), A(.1, .025, .025), ss(mid, .4, .6))); G[inner] = A(.03, .014, .001); on(lips, A(.03, .02, .02), np.clip(hollow, 0, 1) * .6)
    on(is_('teethu', 'teethl'), lerp(A(.66, .6, .44), A(.3, .22, .12), ss(mid, .45, .7))); m = is_('mouth'); a, b = cells(P + ((noise(P, 16, 14, 3) - .5) * .16)[:, None], 11, 12); vein = np.exp(-((b - a) / .055) ** 2) * ss(noise(P, 6, 15, 2), .35, .6) * ss(y, -.72, -.4); throat = 1 - ss(np.hypot(x, z - MZ), .03, .2) ; on(m, lerp(A(.2, .05, .04), A(.05, .012, .012), ss(y, -.6, -.3))); G += (m * (vein * .45 + throat * ss(y, -.34, -.2) * 1.1 + .004))[:, None] * A(1, .52, .03)
    k = is_('crust'); on(k, lerp(A(.07, .06, .06), A(.15, .12, .1), ss(mid, .42, .66))); on(k, A(.02, .017, .017), np.clip(hollow, 0, 1) * .7); on(k, A(.5, .44, .34), np.clip(-hollow, 0, 1) * .35)
    v = is_('vent'); on(v, A(.06, .03, .01)); G[v] = A(.8, .42, .02)
    f = is_('fin'); on(f, lerp(A(.055, .055, .065), A(.2, .15, .13), ss(mid, .38, .66))); on(f, A(.04, .035, .04), ss(np.abs(x), .8, 1.15) * .7); q = is_('cord'); on(q, lerp(A(.17, .14, .115), A(.03, .027, .028), 1 - ss(z, .2, .9)) * (.7 + .6 * fine)[:, None]); on(q, A(.03, .025, .025), np.clip(hollow, 0, 1) * .5)
    on(is_('socket'), A(.02, .018, .02)); e = is_('eye'); C[e] = A(.5, .34, .06); G[e] = A(.62, .4, .03)
    for ex, ey, ez, er in spots:    # upright slits
        slit = e & (((np.abs(x) - ex) / (er * .2)) ** 2 + ((z - ez) / (er * .85)) ** 2 < 1); C[slit] = .01; G[slit] = 0
    return C, G


# ---------------------------------------------------------------- moves
def add(p, **k): return {**p, **k}
def maw(o):     # 0 is half open
    o -= 16; return dict(lipu=(-o, 0, 0), lip_l=(.5 * o, 0, .87 * o), lip_r=(.5 * o, 0, -.87 * o))
def fins(a, b=None, back=0):    # up is +
    b = a if b is None else b; return dict(fin1_l=(0, -a, back), fin1_r=(0, a, -back), fin2_l=(0, -b, back), fin2_r=(0, b, -back))
def cords(p, r=0, x=0, sway=0, spread_=0):      # p trails back, r to its side; a wave runs down them
    w = lambda at: sway * W(x, at)
    return dict(cord1=(p + w(0), r, 0), cord2=(p * .6 + w(.18), r * .7, 0), cord3=(p * .5 + w(.36), r * .6, 0), front1_l=(p + w(.1), r - spread_, 0), front1_r=(p + w(.3), r + spread_, 0), front2_l=(p * .7 + w(.28), r * .7, 0), front2_r=(p * .7 + w(.48), r * .7, 0),
                front3_l=(p * .5 + w(.46), r * .6, 0), front3_r=(p * .5 + w(.66), r * .6, 0), side1_l=(p + w(.2), r - spread_, 0), side1_r=(p + w(.4), r + spread_, 0), side2_l=(p * .8 + w(.38), r * .7 - spread_, 0), side2_r=(p * .8 + w(.58), r * .7 + spread_, 0))
REST = dict(body=(0, 0, 0), crown=(0, 0, 0), **maw(-14), **fins(0), **cords(4))

def loop_idle(t, T=3.0):
    x = t / T; b = W(x); return add(REST, move=(0, 0, .035 * b), body=(2 * W(x, .2), 2 * W(x, .1), 0), crown=(-3 * b, 0, 0), **maw(-10 + 6 * W(x, .15)), **fins(10 * W(x, .3), 14 * W(x, .45)), **cords(4, 0, x, 8))
def loop_run(t, T=1.4):     # leaning into it, cords streaming behind
    x = t / T; b = W(x); return add(REST, move=(0, 0, .04 * b), body=(13 + 2 * W(x, .1), 0, 0), crown=(-5 - 3 * b, 0, 0), **maw(-12 + 8 * W(x, .3)), **fins(20 * W(x, .25), 26 * W(x, .42), 10), **cords(24, 0, x, 9))
def loop_strafe(t, T=1.4):  # to its left
    x = t / T; b = W(x); return add(REST, move=(0, 0, .03 * b), body=(4, 13 + 2 * b, 0), crown=(0, -5, 0), **maw(-10 + 6 * W(x, .3)), **{**fins(14 * W(x, .25), 20 * W(x, .42)), 'fin1_r': (0, 10 + 18 * W(x, .5), 0)}, **cords(5, 18, x, 8))
def loop_back(t, T=1.4):
    x = t / T; b = W(x); return add(REST, move=(0, 0, .04 * b), body=(-9 + 2 * b, 0, 0), crown=(5, 0, 0), **maw(0 + 8 * W(x, .3)), **fins(18 * W(x, .25), 24 * W(x, .42), -8), **cords(-14, 0, x, 8))

def attack(t):      # draws breath, then spits; leaves the mouth at 0.7 s
    draw = add(REST, move=(0, .12, .06), body=(-14, 0, 0), crown=(8, 0, 0), **maw(20), **fins(24, 26, -14), **cords(-12, 0, 0, 0, 10))
    full = add(REST, move=(0, .2, .09), body=(-20, 0, 0), crown=(12, 0, 0), **maw(52), **fins(34, 34, -18), **cords(-18, 0, 0, 0, 16))
    spit = add(REST, move=(0, -.22, -.03), body=(16, 0, 0), crown=(-12, 0, 0), **maw(62), **fins(-26, -30, 16), **cords(34, 0, 0, 0, 0))
    past = add(REST, move=(0, -.12, -.02), body=(8, 0, 0), crown=(-6, 0, 0), **maw(18), **fins(-14, -20, 8), **cords(22))
    return keyed(t, (0, REST), (.3, draw), (.6, full), (.7, spit), (.86, past), (1.25, REST))
def attack2(t):     # the same breath, rolled over its shoulder
    draw = add(REST, move=(.05, .1, .04), body=(-8, 16, 14), crown=(6, 6, 0), **maw(18), **fins(20, 24, -10), **cords(-8, -10, 0, 0, 8))
    full = add(REST, move=(.09, .17, .07), body=(-14, 24, 20), crown=(8, 10, 0), **maw(50), **fins(30, 32, -14), **cords(-12, -16, 0, 0, 14))
    spit = add(REST, move=(-.04, -.22, -.02), body=(14, -10, -6), crown=(-10, -6, 0), **maw(60), **fins(-24, -28, 14), **cords(30, 12))
    past = add(REST, move=(-.02, -.12, -.02), body=(7, -6, -3), crown=(-5, 0, 0), **maw(16), **fins(-12, -18, 8), **cords(20, 6))
    return keyed(t, (0, REST), (.3, draw), (.6, full), (.7, spit), (.86, past), (1.25, REST))
def melee(t):       # the lips snap shut at 0.45 s
    wide = add(REST, move=(0, .22, .04), body=(-18, 0, 0), crown=(8, 0, 0), **maw(66), **fins(36, 36, -20), **cords(-16, 0, 0, 0, 14))
    over = add(REST, move=(0, -.4, -.12), body=(12, 0, 0), crown=(-4, 0, 0), **maw(62), **fins(-10, -20, 14), **cords(36))
    shut = add(REST, move=(0, -.52, -.14), body=(20, 0, 0), crown=(-10, 0, 0), **maw(-32), **fins(-28, -34, 18), **cords(40))
    tug = add(shut, body=(16, 12, 10), move=(.02, -.4, -.08))
    return keyed(t, (0, REST), (.24, wide), (.39, over), (.45, shut), (.58, tug), (.95, REST))

def hit(t):
    o = add(REST, move=(0, .16, .02), body=(-16, 8, 8), crown=(14, -6, 0), **maw(26), **fins(-20, -26, -10), **cords(-18, -6, 0, 0, 14)); return keyed(t, (0, REST), (.08, o), (.13, o), (.4, REST))
def hit2(t):
    o = add(REST, move=(-.08, .1, -.05), body=(6, -20, -12), crown=(-6, 14, 0), **maw(20), **fins(22, 26, -10), **cords(8, 20, 0, 0, 10)); return keyed(t, (0, REST), (.08, o), (.13, o), (.4, REST))
def loop_stagger(t, T=2.0): # choking: lolls to one side with its lips hanging open
    x = t / T; s, b = W(x), W(x * 2, .1); return add(REST, move=(.03 * s, 0, -.03 + .02 * b), body=(15 + 3 * b, 14 + 5 * s, 0), crown=(12 + 4 * b, 8 + 5 * W(x, .15), 0), **maw(48 + 8 * b), **fins(-38 + 5 * b, -30), **cords(10, -12, x, 4, 4))
def death(t):       # the gas goes out of it; it rolls onto its back and lies there
    a = add(REST, move=(0, .18, .06), body=(-24, 8, 0), crown=(20, 0, 0), **maw(60), **fins(30, 34, -16), **cords(-20, 0, 0, 0, 20))
    b = add(REST, move=(.04, .2, -.3), body=(-46, 14, 10), crown=(10, 8, 0), **maw(40), **fins(48, 40, 0), **cords(-34, 8, 0, 0, 24))
    c = add(REST, move=(.06, .22, -.62), body=(-72, 14, 14), crown=(-16, 6, 0), **maw(56), **fins(10, -16, 0), **cords(-16, 10, 0, 0, 26)); up = add(c, move=(.06, .22, -.56), body=(-66, 12, 14), **maw(34))
    return keyed(t, (0, REST), (.14, a), (.42, b), (.66, c), (.8, up), (.95, c), (1.4, c))
def death2(t):      # pitches forward onto its mouth
    a = add(REST, move=(0, -.06, .05), body=(10, -14, 0), crown=(-14, 0, 0), **maw(56), **fins(34, 36, 0), **cords(20, 0, 0, 0, 20))
    b = add(REST, move=(0, -.14, -.28), body=(38, -20, 0), crown=(14, -8, 0), **maw(60), **fins(46, 44, 0), **cords(34, 0, 0, 0, 24))
    c = add(REST, move=(0, -.16, -.6), body=(62, -26, 0), crown=(20, -10, 0), **maw(68), **fins(-4, -20, 0), **cords(22, 0, 0, 0, 30)); up = add(c, move=(0, -.16, -.53), body=(56, -24, 0))
    return keyed(t, (0, REST), (.16, a), (.44, b), (.68, c), (.82, up), (.98, c), (1.4, c))


CLIPS = dict(idle=(loop_idle, 3.0), run=(loop_run, 1.4), strafe=(loop_strafe, 1.4), back=(loop_back, 1.4), attack=(attack, 1.25), attack2=(attack2, 1.25), melee=(melee, .95), hit=(hit, .4), hit2=(hit2, .4), stagger=(loop_stagger, 2.0), death=(death, 1.4), death2=(death2, 1.4))
PLAN = [('idle', -20, 4), ('run', -70, 4), ('strafe', 0, 4), ('back', -70, 4), ('attack', -45, 8), ('attack2', -30, 8), ('melee', -60, 8), ('hit', -50, 4), ('hit2', 0, 4), ('stagger', -30, 8), ('death', -60, 8), ('death2', -60, 8)]
if __name__ == '__main__':
    job('bellows', BONES, sculpt, relief, paint, 7000, CLIPS, PLAN, dict(fixed=dict(lipu='lipu', teethu='lipu', lipl='lip_l', teethl='lip_l', mouth='body', eye='body', socket='body'), thick=dict(body=3.4, crown=1.6, head=.2, cord1=.7, front1=.7, side1=.7)), 3.1, ('death', 'death2'), close=1.55)
