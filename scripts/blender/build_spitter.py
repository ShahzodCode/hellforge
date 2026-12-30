"""Spitter, the cinder imp: a lean four-eyed predator with hocks, swept horns, a tail, and fire under its skin. See monster.py."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from monster import *

SPEED = 3.8     # metres a second at normal playback; same as `speed` in src/enemies/defs.js
SH, EL, WR, PALM = (.25, -.03, 1.78), (.47, .05, 1.49), (.68, -.06, 1.2), (.755, -.1, 1.09)
HIP, KNEE, HOCK, BALL = (.13, .03, 1.08), (.19, -.17, .7), (.18, .14, .34), (.19, -.04, .055)
BONES = {
    'hips': (None, (0, .04, 1.12), (0, .02, 1.27)), 'spine': ('hips', (0, .02, 1.27), (0, -.02, 1.48)), 'chest': ('spine', (0, -.02, 1.48), (0, -.06, 1.8)),
    'neck': ('chest', (0, -.06, 1.8), (0, -.17, 1.96)), 'head': ('neck', (0, -.17, 1.96), (0, -.33, 2.05)), 'jaw': ('head', (0, -.2, 1.96), (0, -.39, 1.91)),
    'clavicle_l': ('chest', (.04, -.04, 1.76), SH), 'upperarm_l': ('clavicle_l', SH, EL), 'forearm_l': ('upperarm_l', EL, WR), 'hand_l': ('forearm_l', WR, PALM), 'fingers_l': ('hand_l', PALM, (.83, -.15, .95)),
    'thigh_l': ('hips', HIP, KNEE), 'shin_l': ('thigh_l', KNEE, HOCK), 'foot_l': ('shin_l', HOCK, BALL), 'toe_l': ('foot_l', BALL, (.2, -.22, .03)),
    'tail1': ('hips', (0, .13, 1.16), (0, .38, 1.13)), 'tail2': ('tail1', (0, .38, 1.13), (0, .64, 1.04)), 'tail3': ('tail2', (0, .64, 1.04), (0, .92, 1.0)),
}


def sculpt():
    s = Sculpt((-.96, -.5, -.02), (.96, 1.0, 2.42), .0055)
    # Trunk: deep chest, narrow waist
    s.ell((0, .05, 1.12), (.135, .11, .1)); s.cone((0, .03, 1.16), (0, -.01, 1.44), .1, .125, .05, flat=((0, 1, 0), .8)); s.ell((0, -.02, 1.6), (.195, .15, .2), k=.06)
    s.ell((.088, -.142, 1.665), (.092, .04, .062), (0, 14, 0), .025, both=True); s.ell((.16, .045, 1.56), (.055, .075, .16), (0, 12, 0), .04, both=True); s.ell((0, .08, 1.73), (.14, .07, .13), k=.05)
    s.cone((.03, .02, 1.85), (.22, -.01, 1.82), .062, .058, .05, both=True); s.cone((.1, -.05, 1.68), (.25, -.03, 1.75), .085, .068, .05, both=True)
    for z, w in ((1.24, .036), (1.315, .04), (1.39, .044)): s.ell((w, -.082 - (z - 1.24) * .12, z), (w * 1.05, .03, .04), k=.035, both=True)
    s.cone((0, -.02, 1.8), (0, -.18, 1.98), .088, .068, .05); s.cone((.03, -.12, 1.78), (.055, -.2, 1.95), .02, .018, .02, both=True)
    # Head
    s.ell((0, -.2, 2.045), (.082, .13, .072)); s.cone((0, -.27, 2.008), (0, -.385, 1.99), .06, .038, .03); s.ell((.062, -.245, 1.99), (.03, .065, .028), k=.02, both=True)
    s.ell((0, -.31, 1.945), (.046, .11, .02), k=.008, mat='mouth', cut=True)
    s.ell((.05, -.318, 2.034), (.021, .03, .0135), (0, 24, 12), .008, 'socket', True, True); s.ell((.046, -.307, 2.032), (.014, .016, .0095), (0, 24, 12), 0, 'eye', True)
    s.ell((.041, -.283, 2.082), (.013, .02, .009), (0, 30, 12), .006, 'socket', True, True); s.ell((.038, -.276, 2.079), (.0085, .011, .0065), (0, 30, 12), 0, 'eye', True)
    s.cone((.012, -.352, 2.045), (.082, -.262, 2.074), .013, .016, .012, both=True); s.cone((.004, -.32, 2.09), (.06, -.23, 2.112), .013, .018, .014, both=True)
    s.ell((.014, -.425, 2.0), (.006, .014, .011), (0, 20, 0), .004, 'socket', True, True)
    s.path([(.06, -.2, 1.962), (.057, -.29, 1.92), (.032, -.375, 1.902), (0, -.396, 1.9)], (.022, .02, .018, .02), .014, 'jaw', True); s.cone((0, -.24, 1.93), (0, -.37, 1.902), .03, .02, .02, 'jaw', flat=((0, 0, 1), .5))
    for i in range(6):
        y = -.4 + i * .024; x = .02 + .024 * min(1, i / 2.2); L = (.034, .022, .03, .018, .024, .014)[i]
        s.cone((x, y, 1.968), (x * 1.04, y - .004, 1.968 - L), .008, .002, .003, 'teeth', True)
        if i != 1: s.cone((x * .92, y + .006, 1.912), (x * .95, y, 1.912 + L * .8), .0075, .002, .003, 'teethlo', True)
    s.cone((.036, -.382, 1.912), (.052, -.4, 1.985), .0115, .002, .004, 'teethlo', True)
    # Horns, back spines, shoulder plates
    s.path([(.052, -.2, 2.085), (.115, -.13, 2.17), (.15, .0, 2.235), (.135, .13, 2.34)], (.034, .03, .021, .004), .012, 'horn', True)
    s.path([(.078, -.2, 2.0), (.125, -.13, 1.985), (.15, -.05, 2.015)], (.017, .013, .003), .008, 'horn', True)
    for i in range(11):
        t = i / 10; z = 1.93 - t * .75; b = A(0, s.back(z) - .012, z); L = .035 + .06 * math.sin(math.pi * min(1, t * 1.25 + .12)) * (t < .95); s.cone(b, b + A(0, .75, .5 - t * .3) * L, .02, .003, .01, 'horn', flat=((1, 0, 0), .6))
    s.ell((.275, -.02, 1.765), (.082, .084, .092), k=.03, both=True); s.ell((.298, -.01, 1.822), (.07, .088, .034), (0, 34, 0), .008, 'horn', True)
    for y, L in ((-.055, .05), (.0, .085), (.052, .06)): s.cone((.315, y, 1.845), (.315 + L * .75, y * 1.5 + .015, 1.845 + L * .9), .019, .003, .01, 'horn', True)
    # Arms
    s.cone(SH, EL, .062, .046, .03, both=True); s.ell((.365, -.03, 1.66), (.045, .045, .1), (0, 143, 0), .03, both=True); s.ell((.36, .045, 1.63), (.04, .04, .11), (0, 143, 0), .03, both=True)
    s.cone(EL, WR, .05, .032, .03, both=True); s.ell((.53, .02, 1.42), (.056, .054, .11), (0, 144, 0), .03, both=True)
    s.cone((.485, .08, 1.5), (.55, .17, 1.545), .024, .003, .014, 'horn', True)
    for t, L in ((.25, .06), (.45, .075), (.65, .05)): b = A(*EL) + (A(*WR) - A(*EL)) * t + A(.022, .036, .014); s.cone(b, b + A(.5, .75, .35) * L, .016, .003, .008, 'horn', True)
    d, n = A(.56, -.3, -.77), (.8, .1, .6); h = A(*PALM)
    s.cone(WR, h, .034, .048, .025, both=True, flat=(n, .55)); s.path([(.69, -.09, 1.17), (.695, -.155, 1.125), (.71, -.195, 1.07)], (.02, .018, .013), .014, both=True); s.cone((.71, -.195, 1.07), (.722, -.212, 1.01), .012, .002, .004, 'nail', True)
    for o, L in ((-.045, .115), (0, .13), (.045, .115)):
        f = A(o * .15, o, 0); b = h + f; m, e = b + d * L * .5 + f * .35 + A(*n) * .012, b + d * L + f * .7 - A(*n) * .012
        s.path([b - d * .03, b + d * .02, m, e], (.018, .0185, .0155, .012), .012, both=True); s.cone(e, e + d * .055 - A(*n) * .028, .0115, .002, .004, 'nail', True)
    # Legs that stand on their toes
    s.cone(HIP, KNEE, .098, .056, .04, both=True); s.ell((.155, -.085, .92), (.07, .075, .15), (-26, 0, 0), .04, both=True); s.ell((.19, -.185, .705), (.038, .034, .046), k=.02, both=True)
    s.cone(KNEE, HOCK, .052, .031, .03, both=True); s.ell((.187, .02, .555), (.046, .055, .12), (40, 0, 0), .03, both=True); s.cone(HOCK, BALL, .033, .036, .02, both=True); s.cone((.18, .16, .345), (.18, .235, .4), .02, .003, .012, 'horn', True)
    s.ell((.19, -.05, .05), (.055, .06, .036), k=.02, both=True)
    for o in (-.05, 0, .05): e = A(.192 + o * 1.6, -.19 + abs(o) * .5, .026); s.path([(.19 + o * .7, -.06, .045), (.191 + o * 1.25, -.13, .046), e], (.027, .025, .019), .014, both=True); s.cone(e, e + A(o * .35, -.06, -.014), .016, .002, .005, 'toenail', True)
    s.path([(0, .08, 1.15), (0, .38, 1.13), (0, .64, 1.04), (0, .92, 1.0)], (.075, .046, .03, .014), .04)
    s.cone((0, .89, 1.003), (0, .99, 1.03), .02, .002, .006, 'horn', flat=((1, 0, 0), .5)); s.cone((0, .9, 1.003), (.05, .94, 1.01), .012, .002, .006, 'horn', True)
    return s


HOT = ((0, -.15, 1.6), (.1, .1, .15)), ((0, -.14, 1.86), (.07, .08, .1)), ((.66, -.07, 1.2), (.12, .12, .16)), ((.16, -.02, .86), (.06, .16, .12))
def heat(P):     # where the fire shows through
    q = np.abs(P) * (1, 0, 0) + P * (0, 1, 1); return np.clip(sum(k * np.exp(-(((q - A(*c)) / r) ** 2).sum(1)) for (c, r), k in zip(HOT, (1.2, 1, 1.2, .55))), 0, 1)

def relief(P, N, is_):
    x, y, z = P.T; skin = is_('skin', 'jaw'); big = noise(P, 11, 1, 3) - .5; a, b = cells(P, 42, 5); c, e = cells(P + big[:, None] * .02, 13, 8)
    ribs = np.sin((z + np.abs(x) * .3) * 2 * np.pi / .058) * ss(z, 1.44, 1.49) * (1 - ss(z, 1.6, 1.64)) * ss(np.abs(x), .06, .11) * (1 - ss(np.abs(x), .2, .23))
    d = skin * (big * .006 + (ss(b - a, .0, .25) - .8) * .002 + ribs * .004 - (1 - ss(e - c, .03, .14)) * heat(P) * .007 + (noise(P * (1, 1, .5), 70, 3, 2) - .5) * .0016)
    grow = noise(P * (1, 1, 1), 16, 9, 2); d += is_('horn') * (np.sin((z * 1.6 + y * 1.3 + np.abs(x) + grow * .02) * 2 * np.pi / .034) * .0018 + (grow - .5) * .003)
    return d

def paint(P, N, hollow, is_):
    x, y, z = P.T; big, mid, fine = noise(P, 5, 21, 3), noise(P, 22, 22, 3), noise(P, 110, 23, 2); C = np.zeros((len(P), 3), np.float32) + A(.2, .1, .08); G = np.zeros_like(C); h = heat(P); skin = is_('skin', 'jaw')
    def on(mask, color, t=1): C[mask] = lerp(C[mask], np.asarray(color, np.float32) if np.ndim(color) == 1 else color[mask], (np.broadcast_to(t, len(P))[mask] if np.ndim(t) else t))
    front = ss(-N[:, 1], .0, .8) * (np.abs(x) < .2); c = lerp(A(.13, .06, .055), A(.27, .115, .08), ss(big, .35, .66)); c = lerp(c, A(.42, .24, .17), front * ss(z, 1.0, 1.3) * .7); c = lerp(c, A(.06, .045, .05), ss(mid, .52, .7) * .6)
    c = lerp(c, A(.035, .028, .03), np.clip(1 - ss(z, .1, .5) + ss(np.abs(x), .5, .72) + ss(y, .3, .8), 0, 1) * .75); c = lerp(c, A(.05, .035, .04), ss(N[:, 1], .2, .9) * .6); c = c * (.82 + .36 * fine)[:, None]
    on(skin, c * A(.62, .55, .6)); on(skin, A(.02, .012, .012), np.clip(hollow, 0, 1) * .6); on(skin, A(.4, .24, .17), np.clip(-hollow, 0, 1) * .2)
    horn = is_('horn'); tip = np.clip(ss(z, 2.12, 2.32) + ss(np.hypot(np.abs(x) - .36, z - 1.9), .09, .03), 0, 1); on(horn, lerp(lerp(A(.1, .075, .06), A(.2, .15, .11), ss(mid, .4, .65)), A(.62, .5, .35), tip * .8)); on(horn, A(.025, .018, .015), np.clip(hollow, 0, 1) * .6); on(horn, A(.7, .58, .42), np.clip(-hollow, 0, 1) * .35)
    on(is_('teeth', 'teethlo'), lerp(A(.62, .5, .32), A(.26, .15, .08), ss(mid, .45, .7))); on(is_('nail', 'toenail'), A(.03, .024, .024)); on(is_('mouth'), A(.12, .02, .012)); on(is_('socket'), A(.02, .01, .01)); on(is_('eye'), A(.5, .25, .08))
    a, b = cells(P + ((noise(P, 11, 1, 3) - .5) * .02)[:, None], 13, 8); vein = np.exp(-((b - a) / .055) ** 2) * ss(h, .08, .6); G += (skin * vein)[:, None] * A(1, .26, .025); G += (skin * h * h * .05)[:, None] * A(1, .15, .02)
    G[is_('mouth')] = A(.7, .14, .012); G[is_('eye')] = A(1, .4, .05)
    return C, G


# ---------------------------------------------------------------- moves
def add(p, **k): return {**p, **k}
def feet(l, r, wide=0., out=8, ahead=0.):
    f = lambda q: (wide, -q[0] - ahead, q[1], q[2], out, q[3], 0); return dict(foot_l=f(l), foot_r=f(r))
def tail(s, up=0, lag=0): return dict(tail1=(up, 0, 10 * s), tail2=(up * .5 - 4, 0, 14 * s + lag), tail3=(-6, 0, 18 * s + lag))
def lash(x, size=1, up=0): return dict(tail1=(up, 0, 9 * size * W(x)), tail2=(up * .5, 0, 13 * size * W(x, .13)), tail3=(4, 0, 17 * size * W(x, .27)))

# Low, on bent legs, claws ready. Every move starts and ends near it
STAND = dict(move=(0, .04, -.13), hips=(16, 0, 0), spine=(12, 0, 0), chest=(8, 0, 0), neck=(-14, 0, 0), head=(-20, 0, 0), jaw=(6, 0, 0), foot_l=(.05, -.12, 0, 0, 12, 0, 6), foot_r=(.07, .16, 0, 10, 16, 0, 6),
             hand_l=((.16, .3, -.42), (.7, -.7, -.2), (-10, 0, 0)), hand_r=((.18, .22, -.46), (.7, -.7, -.2), (-10, 0, 0)), fingers_l=(8, 0, 0), fingers_r=(8, 0, 0), tail1=(-8, 0, 6), tail2=(6, 0, 10), tail3=(8, 0, 12))

def loop_idle(t, T=2.6):
    x = t / T; b, s = W(x * 2), W(x, .15); look = K(t, (0, 0), (.7, -14), (1.2, -14), (1.45, 18), (2.1, 18), (2.6, 0))
    return add(STAND, move=(.03 * s, .04, -.13 + .01 * b), hips=(16, 2 * s, 0), spine=(12 + 1.5 * b, -2 * s, look * .15), chest=(8 + 2.5 * b, -2 * s, look * .2), neck=(-14 - b, 0, look * .3), head=(-20 - 2 * b, 3 * W(x, .4), look * .5), jaw=(7 + 5 * W(x * 2, .15), 0, 0),
               hand_l=((.16 + .015 * b, .3, -.42 + .02 * W(x * 2, .1)), (.7, -.7, -.2), (-10, 0, 0)), hand_r=((.18 + .015 * b, .22, -.46 + .02 * W(x * 2, .2)), (.7, -.7, -.2), (-10, 0, 0)), fingers_l=(8 + 14 * W(x * 2, .3), 0, 0), fingers_r=(8 + 14 * W(x * 2, .6), 0, 0), **lash(x, 1.3, -8))

def loop_run(t, T=.6):      # a low lope, head still
    x = t / T; l, r = plant(x, SPEED * T * .38, .38, .24, 38, -10), plant(x + .5, SPEED * T * .38, .38, .24, 38, -10); s = W(x, .19); b = W(x * 2, .38)
    return add(feet(l, r, -.03, 4), move=(.025 * s, 0, -.15 - .045 * b), hips=(27 + 3 * W(x * 2, .1), 4 * s, -9 * W(x, 0)), spine=(13 - 3 * W(x * 2, .1), -4 * s, 8 * W(x, .03)), chest=(8, -3 * s, 9 * W(x, .06)), neck=(-20 + 3 * b, 0, -4 * W(x, .05)), head=(-26 + 4 * W(x * 2, .45), 0, -4 * W(x, .05)), jaw=(9 + 5 * b, 0, 0),
               hand_l=((.12, .2 - .27 * W(x, .02), -.42 + .09 * W(x, .55)), (.6, -.8, .1), (-6 - 16 * W(x, .1), 0, 0)), hand_r=((.12, .2 + .27 * W(x, .02), -.42 - .09 * W(x, .55)), (.6, -.8, .1), (-6 + 16 * W(x, .1), 0, 0)), fingers_l=(16, 0, 0), fingers_r=(16, 0, 0),
               tail1=(-14 + 5 * b, 0, 9 * W(x, .1)), tail2=(-2 + 6 * W(x * 2, .5), 0, 12 * W(x, .22)), tail3=(4 + 6 * W(x * 2, .62), 0, 14 * W(x, .34)))

def loop_gallop(t, T=.54):  # on all fours, to close a long distance; made for one and a half times the speed
    x = t / T; V = SPEED * 1.5; f = lambda at, d, lift: plant(x + at, V * T * d, d, lift, 48, -10); hl, hr = f(.0, .27, .2), f(.1, .27, .2)
    def fore(at):
        q = (x + at) % 1; d = .26
        if q < d: u = q / d; return .24 * (1 - 2 * u) , 0
        u = (q - d) / (1 - d); e = u * u * (3 - 2 * u); return .24 * (2 * e - 1), .2 * math.sin(math.pi * u)
    (fl, ul), (fr, ur) = fore(.52), fore(.64); s = W(x, .1); g = W(x, .62)
    return add(feet(hl, hr, .02, 6, .08), move=(0, .1, -.3 - .05 * W(x, .33)), hips=(52 + 9 * g, 0, 0), spine=(17 - 11 * g, 0, 0), chest=(9 - 7 * g, 0, 3 * W(x, .5)), neck=(-28 + 5 * s, 0, 0), head=(-40 - 6 * s, 0, 0), jaw=(12 + 6 * s, 0, 0),
               hand_l=((.02, .14 + fl, -.74 + ul), (.5, -.7, .2), (-46 + 60 * ul / .2, 0, 0)), hand_r=((.02, .14 + fr, -.74 + ur), (.5, -.7, .2), (-46 + 60 * ur / .2, 0, 0)), fingers_l=(-24 + 200 * ul, 0, 0), fingers_r=(-24 + 200 * ur, 0, 0), tail1=(-30 + 12 * g, 0, 0), tail2=(-8 + 12 * W(x, .75), 0, 0), tail3=(12 * W(x, .88), 0, 0))

def loop_strafe(t, T=.6):   # circling to its left, chest towards the prey
    x = t / T; w = lambda at: plant(x + at, SPEED * T * .42, .42, .15, 16, 0); l, r = w(0), w(.5); b = W(x * 2, .42); s = W(x, .2)
    return add(STAND, foot_l=(.04 + l[0], -.1, l[1], 12 + l[2] * .6, 22, 0, 8), foot_r=(.04 - r[0], .14, r[1], 14 + r[2] * .6, -4, 0, 4), move=(.05, .03, -.2 - .025 * b), hips=(18, 7 + 3 * s, 12), spine=(13, -4 - 3 * s, -6), chest=(9, -3 * s, -6), neck=(-15, -2, 0), head=(-23 + 2 * b, 2 * s, -2), jaw=(9 + 4 * b, 0, 0),
               hand_l=((.26 + .03 * s, .24, -.32 + .03 * b), (.8, -.6, -.1), (-16, 0, 0)), hand_r=((.2 - .03 * s, .32, -.36 + .03 * b), (.8, -.6, -.1), (-16, 0, 0)), fingers_l=(-4 + 8 * b, 0, 0), fingers_r=(-4 - 8 * b, 0, 0), tail1=(-10, 0, -16 + 4 * s), tail2=(2, 0, -14 + 6 * W(x, .3)), tail3=(6, 0, -10 + 8 * W(x, .4)))

def loop_back(t, T=.66):    # giving ground without looking away
    x = t / T; w = lambda at: plant(-x + at, SPEED * T * .4, .4, .15, 26, 0); l, r = w(0), w(.5); b = W(x * 2, .3); s = W(x, .3)
    return add(feet(l, r, .05, 10), move=(-.03 * s, -.02, -.2 - .03 * b), hips=(20, -4 * s, 8 * W(x, 0)), spine=(16, 3 * s, -5 * W(x, 0)), chest=(10 + 2 * b, 2 * s, -5 * W(x, .05)), neck=(-20, 0, 0), head=(-25 + 3 * b, 0, 0), jaw=(16 + 4 * b, 0, 0),
               hand_l=((.3, .26 + .05 * W(x, .1), -.2 + .04 * b), (.8, -.5, -.3), (-24, 0, 0)), hand_r=((.3, .26 - .05 * W(x, .1), -.24 + .04 * b), (.8, -.5, -.3), (-24, 0, 0)), fingers_l=(-10, 0, 0), fingers_r=(-10, 0, 0), tail1=(-2, 0, 10 * s), tail2=(8, 0, 12 * W(x, .4)), tail3=(10, 0, 14 * W(x, .5)))

def hop(t, sg):             # a quick leap to one side
    m = lambda p: p if sg > 0 else {(k[:-1] + ('r' if k[-1] == 'l' else 'l') if k[-2:] in ('_l', '_r') else k): ((-v[0], v[1], v[2]) if k == 'move' else v if k[-2:] in ('_l', '_r') else (v[0], -v[1], -v[2])) for k, v in p.items()}
    load = add(STAND, move=(-.1, .04, -.36), hips=(26, -12, 0), spine=(18, 8, 0), chest=(10, 4, 0), head=(-28, 4, 0), hand_l=((.2, .2, -.4), (.7, -.7, 0), (0, 0, 0)), hand_r=((.24, .1, -.42), (.7, -.7, 0), (0, 0, 0)), foot_l=(.06, -.06, 0, 6, 14, 0, 8), foot_r=(.12, .1, 0, 6, 14, 0, 8))
    air = add(STAND, move=(.12, .02, .12), hips=(12, 20, 6), spine=(8, -10, 0), chest=(6, -8, 0), head=(-18, -8, 0), foot_l=(.2, -.06, .34, 24, 16, -10, 10), foot_r=(.2, .14, .2, 48, 10, -14, 0), hand_l=((.42, .14, -.1), (.6, -.7, .2), (-20, 0, 0)), hand_r=((.38, .06, -.26), (.6, -.7, .2), (-20, 0, 0)), tail1=(6, 0, -24), tail2=(6, 0, -20), tail3=(6, 0, -16))
    land = add(STAND, move=(.06, .04, -.34), hips=(26, 6, 0), spine=(18, -4, 0), chest=(12, -2, 0), head=(-30, 0, 0), foot_l=(.14, -.08, 0, 4, 18, 0, 10), foot_r=(.08, .12, 0, 8, 14, 0, 8), tail1=(-16, 0, 14), tail2=(0, 0, 18), tail3=(4, 0, 20))
    return keyed(t, (0, m(STAND)), (.07, m(load)), (.2, m(air)), (.27, m(air)), (.38, m(land)), (.56, m(STAND)))
def hop_l(t): return hop(t, 1)
def hop_r(t): return hop(t, -1)

def attack(t):      # fire gathers over the shoulder, then an overarm throw; leaves the hand at 0.6 s
    gather = add(STAND, move=(-.03, .1, -.18), hips=(8, -4, -22), spine=(4, -4, -16), chest=(-2, -6, -18), neck=(-8, 2, 14), head=(-14, 4, 32), jaw=(14, 0, 0), foot_r=(.08, .3, 0, 16, 22, 0, 8), hand_r=((.28, -.18, .24), (.8, -.6, -.2), (-34, 0, 0)), hand_l=((.1, .52, .02), (.7, -.4, -.6), (-24, 0, 0)), fingers_r=(-20, 0, 0), tail1=(-4, 0, 18), tail2=(8, 0, 20), tail3=(8, 0, 20))
    full = add(gather, move=(-.04, .15, -.2), hips=(4, -4, -28), chest=(-8, -8, -22), hand_r=((.3, -.26, .34), (.8, -.6, -.2), (-40, 0, 0)), jaw=(24, 0, 0))
    throw = add(STAND, move=(.02, -.18, -.24), hips=(24, 4, 14), spine=(18, 4, 14), chest=(18, 5, 16), neck=(-18, 0, -14), head=(-28, 0, -20), jaw=(32, 0, 0), foot_l=(.05, -.3, 0, 0, 8, 0, 6), foot_r=(.06, .4, 0, 44, 12, 0, 0), hand_r=((-.02, .7, .06), (.8, -.2, .3), (-10, 0, 0)), hand_l=((.26, -.16, -.4), (.6, -.8, .1), (0, 0, 0)), fingers_r=(-26, 0, 0), tail1=(-16, 0, -14), tail2=(-4, 0, -16), tail3=(0, 0, -18))
    past = add(throw, move=(.03, -.2, -.28), hips=(28, 6, 22), chest=(22, 6, 24), hand_r=((-.24, .42, -.44), (.8, -.2, .3), (24, 0, 0)), fingers_r=(20, 0, 0), jaw=(14, 0, 0))
    return keyed(t, (0, STAND), (.26, gather), (.46, full), (.6, throw), (.72, past), (.8, past), (1.1, STAND))

def attack2(t):     # scooped up from below across the body; leaves the hand at 0.6 s
    gather = add(STAND, move=(.03, .06, -.3), hips=(22, -6, -26), spine=(20, -6, -18), chest=(14, -8, -18), neck=(-16, 0, 16), head=(-24, 0, 38), jaw=(12, 0, 0), foot_r=(.1, .26, 0, 10, 24, 0, 10), hand_r=((.36, -.3, -.42), (.5, -.8, .3), (-30, 0, 0)), hand_l=((.06, .36, -.3), (.7, -.6, -.4), (-14, 0, 0)), fingers_r=(-24, 0, 0), tail1=(-20, 0, 20), tail2=(0, 0, 22), tail3=(6, 0, 20))
    full = add(gather, move=(.04, .1, -.36), chest=(16, -8, -26), hand_r=((.38, -.4, -.34), (.5, -.8, .3), (-36, 0, 0)))
    throw = add(STAND, move=(0, -.12, -.06), hips=(6, 4, 16), spine=(2, 4, 16), chest=(-6, 6, 18), neck=(-6, 0, -16), head=(-12, 0, -26), jaw=(32, 0, 0), foot_l=(.05, -.26, 0, 0, 8, 0, 6), foot_r=(.06, .34, 0, 42, 12, 0, 0), hand_r=((.04, .68, .12), (.7, -.5, -.5), (-34, 0, 0)), hand_l=((.34, -.1, -.3), (.6, -.8, .1), (0, 0, 0)), fingers_r=(-30, 0, 0), tail1=(4, 0, -14), tail2=(8, 0, -18), tail3=(8, 0, -18))
    past = add(throw, move=(0, -.12, -.04), chest=(-12, 8, 26), hand_r=((-.14, .42, .46), (.8, -.3, -.4), (-20, 0, 0)), jaw=(18, 0, 0))
    return keyed(t, (0, STAND), (.24, gather), (.44, full), (.6, throw), (.72, past), (.8, past), (1.1, STAND))

def rake(t, q, o, sg):      # claws; land at 0.2 s
    back = add(STAND, **{'move': (-.03 * sg, .02, -.16), 'hips': (12, 0, -16 * sg), 'spine': (8, 0, -14 * sg), 'chest': (4, -6 * sg, -16 * sg), 'neck': (-12, 0, 12 * sg), 'head': (-20, 0, 26 * sg), 'jaw': (26, 0, 0), 'hand_' + q: ((.4, -.1, .22), (.7, -.7, .1), (-30, 0, 0)), 'fingers_' + q: (-22, 0, 0)})
    hit_ = add(STAND, **{'move': (.02 * sg, -.22, -.26), 'hips': (26, 0, 16 * sg), 'spine': (18, 0, 16 * sg), 'chest': (16, 6 * sg, 18 * sg), 'neck': (-20, 0, -14 * sg), 'head': (-28, 0, -24 * sg), 'jaw': (30, 0, 0), 'foot_' + o: (.05, -.34, 0, 0, 8, 0, 6), 'foot_' + q: (.06, .34, 0, 40, 12, 0, 0), 'hand_' + q: ((-.12, .66, -.12), (.8, -.2, .3), (6, 0, 0)), 'hand_' + o: ((.3, -.06, -.36), (.6, -.8, .1), (0, 0, 0)), 'fingers_' + q: (10, 0, 0)})
    past = add(hit_, **{'hips': (28, 0, 24 * sg), 'chest': (18, 8 * sg, 26 * sg), 'hand_' + q: ((-.34, .3, -.42), (.8, .1, .3), (22, 0, 0))})
    return keyed(t, (0, STAND), (.1, back), (.2, hit_), (.3, past), (.38, past), (.7, STAND))
def melee(t): return rake(t, 'r', 'l', 1)
def melee2(t): return rake(t, 'l', 'r', -1)

def hit(t):
    o = add(STAND, move=(.02, .14, -.16), hips=(4, 4, 10), spine=(-2, 5, 12), chest=(-8, 6, 14), neck=(4, 0, 0), head=(4, 14, 8), jaw=(30, 0, 0), hand_l=((.34, .3, -.12), (.7, -.6, -.3), (-24, 0, 0)), hand_r=((.36, .2, -.2), (.7, -.6, -.3), (-24, 0, 0)), tail1=(10, 0, -10), tail2=(14, 0, -12), tail3=(14, 0, -14))
    return keyed(t, (0, STAND), (.08, o), (.13, o), (.37, STAND))
def hit2(t):
    o = add(STAND, move=(-.05, .08, -.26), hips=(26, -8, -14), spine=(20, -8, -14), chest=(16, -8, -14), neck=(-2, -8, 0), head=(6, -16, -10), jaw=(26, 0, 0), hand_l=((.1, .3, -.2), (.8, -.6, -.2), (0, 0, 0)), hand_r=((.38, .02, -.3), (.7, -.6, -.3), (-10, 0, 0)), tail1=(-20, 0, 16), tail2=(-6, 0, 18), tail3=(0, 0, 20))
    return keyed(t, (0, STAND), (.08, o), (.14, o), (.37, STAND))

def loop_stagger(t, T=1.6):     # down on one knee, head hanging
    x = t / T; s, b = W(x), W(x * 2, .1)
    return dict(move=(.03 * s, .02, -.5 + .012 * b), hips=(22 + 2 * b, 4 * s, 0), spine=(20 + 2 * b, 3 * s, 4), chest=(18 + 3 * b, 3 * W(x, .1), 4), neck=(16, 4 * W(x, .15), 0), head=(16 + 4 * b, 9 * W(x, .22), 0), jaw=(24 + 4 * b, 0, 0), foot_l=(.08, -.26, 0, 0, 14, 0, 14), foot_r=(.06, .4, .02, 46, 10, 0, 14),
                hand_l=((.12, .22, -.52), (.7, -.6, 0), (0, 0, 0)), hand_r=((.06 + .02 * s, .24, -.66), (.7, -.6, 0), (-30, 0, 0)), fingers_l=(20, 0, 0), fingers_r=(-10, 0, 0), tail1=(-26, 0, 6 * s), tail2=(-4, 0, 8 * W(x, .15)), tail3=(10, 0, 10 * W(x, .3)))

def death(t):       # blown over backwards
    a = add(STAND, move=(0, .2, -.12), hips=(-14, 4, 8), spine=(-10, 4, 8), chest=(-16, 4, 8), neck=(4, 0, 0), head=(12, 10, 0), jaw=(36, 0, 0), hand_l=((.42, .3, .14), (.6, -.5, -.5), (-24, 0, 0)), hand_r=((.42, .26, .06), (.6, -.5, -.5), (-24, 0, 0)), tail1=(16, 0, 0), tail2=(16, 0, 0), tail3=(16, 0, 0))
    b = add(a, move=(.02, .5, -.46), hips=(-46, 6, 12), foot_l=(.08, -.3, .24, -10, 14, 0, 0), foot_r=(.08, .06, .02, 6, 20, 0, 0), hand_l=((.5, .3, .26), (.6, -.5, -.5), (-24, 0, 0)))
    c = dict(move=(.04, .74, -.96), hips=(-86, 6, 14), spine=(-2, 3, 4), chest=(-4, 2, 0), neck=(4, 0, 0), head=(2, 6, 34), jaw=(32, 0, 0), foot_l=(.14, .1, .3, -36, 26, 0, 14), foot_r=(.14, .42, .02, 4, 30, 0, 22), hand_l=((.56, .1, -.04), (.2, -.3, .5), (0, 0, 0)), hand_r=((.46, -.34, -.04), (.2, -.3, .5), (0, 0, 0)), fingers_l=(26, 0, 0), fingers_r=(26, 0, 0), tail1=(62, 0, 24), tail2=(18, 0, 24), tail3=(6, 0, 22))
    up = add(c, move=(.04, .75, -.92), hand_l=((.54, .1, .1), (.2, -.3, .5), (0, 0, 0)), head=(-8, 4, 20), foot_l=(.14, .06, .36, -36, 26, 0, 14))
    return keyed(t, (0, STAND), (.13, a), (.34, b), (.58, c), (.7, up), (.84, c), (1.3, c))

def death2(t):      # folds up, then falls on its face
    a = add(STAND, move=(0, .02, -.3), hips=(30, 0, 4), spine=(26, 3, 4), chest=(24, 3, 4), neck=(2, 0, 0), head=(8, 10, 0), jaw=(30, 0, 0), hand_l=((-.08, .24, -.3), (.8, -.5, -.1), (24, 0, 0)), hand_r=((-.04, .24, -.34), (.8, -.5, -.1), (24, 0, 0)), tail1=(-20, 0, 10), tail2=(-10, 0, 10), tail3=(0, 0, 10))
    k = add(a, move=(.02, -.04, -.6), hips=(18, 4, -6), spine=(12, 6, -6), chest=(4, 6, -6), neck=(-10, 0, 0), head=(-18, 18, 12), foot_l=(.06, .34, .02, 50, 10, 0, 10), foot_r=(.08, .42, .02, 54, 16, 0, 12), hand_l=((.24, .1, -.5), (.6, -.7, 0), (0, 0, 0)), hand_r=((.22, .06, -.52), (.6, -.7, 0), (0, 0, 0)))
    f = dict(move=(.02, -.24, -.98), hips=(82, 0, -6), spine=(6, 0, -6), chest=(2, 0, -4), neck=(-14, 0, 14), head=(-24, 0, 40), jaw=(24, 0, 0), foot_l=(.1, .74, .02, 74, 14, 0, 22), foot_r=(.12, .5, .02, 66, 28, 0, 40), hand_l=((.3, .46, -.06), (.8, -.3, .4), (0, 0, 0)), hand_r=((.4, -.36, -.06), (.6, .2, .5), (0, 0, 0)), fingers_l=(4, 0, 0), fingers_r=(24, 0, 0), tail1=(-52, 0, -22), tail2=(-10, 0, -22), tail3=(-4, 0, -20))
    return keyed(t, (0, STAND), (.18, a), (.44, k), (.6, k), (.88, f), (.96, add(f, move=(.02, -.24, -.93), hips=(78, 0, -6))), (1.06, f), (1.4, f))


CLIPS = dict(idle=(loop_idle, 2.6), run=(loop_run, .6), gallop=(loop_gallop, 16 / 30), strafe=(loop_strafe, .6), back=(loop_back, 20 / 30), hop_l=(hop_l, 17 / 30), hop_r=(hop_r, 17 / 30), attack=(attack, 1.1), attack2=(attack2, 1.1), melee=(melee, .7), melee2=(melee2, .7),
             hit=(hit, 11 / 30), hit2=(hit2, 11 / 30), stagger=(loop_stagger, 1.6), death=(death, 1.3), death2=(death2, 1.4))
PLAN = [('run', -60, 8), ('gallop', -60, 8), ('strafe', 0, 8), ('back', -50, 8), ('hop_l', 0, 8), ('attack', -45, 8), ('attack2', -45, 8), ('melee', -45, 8), ('stagger', -40, 4), ('idle', 0, 4), ('hit', -50, 4), ('hit2', -50, 4), ('death', -60, 8), ('death2', -60, 8)]
if __name__ == '__main__':
    job('spitter', BONES, sculpt, relief, paint, 7500, CLIPS, PLAN, dict(fixed=dict(jaw='jaw', teethlo='jaw', teeth='head', eye='head', socket='head', mouth='head', nail='fingers_l', toenail='toe_l'), thick=dict(chest=1.9, spine=1.4, hips=1.5, thigh=1.5, head=1.5, neck=1.2, tail1=.8)), 2.4, ('death', 'death2'))
