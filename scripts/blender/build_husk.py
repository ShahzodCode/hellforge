"""Husk: a starved labourer of the Crucible. Iron collar, shackles, one boot, and an ember where the heart was. See monster.py."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from monster import *

SPEED = 2.6     # metres a second at normal playback; same as `speed` in src/enemies/defs.js
SH, EL, WR = (.19, 0, 1.44), (.40, .02, 1.23), (.595, -.01, 1.03)
BONES = {
    'hips': (None, (0, .01, .95), (0, .01, 1.06)), 'spine': ('hips', (0, .01, 1.06), (0, .01, 1.24)), 'chest': ('spine', (0, .01, 1.24), (0, .015, 1.47)),
    'neck': ('chest', (0, .015, 1.47), (0, -.01, 1.62)), 'head': ('neck', (0, -.01, 1.62), (0, -.01, 1.84)), 'jaw': ('head', (0, -.02, 1.65), (0, -.11, 1.59)),
    'clavicle_l': ('chest', (.03, 0, 1.45), SH), 'upperarm_l': ('clavicle_l', SH, EL), 'forearm_l': ('upperarm_l', EL, WR), 'hand_l': ('forearm_l', WR, (.66, -.02, .96)), 'fingers_l': ('hand_l', (.66, -.02, .96), (.71, -.03, .885)),
    'thigh_l': ('hips', (.095, 0, .92), (.11, -.02, .5)), 'shin_l': ('thigh_l', (.11, -.02, .5), (.115, .03, .085)), 'foot_l': ('shin_l', (.115, .03, .085), (.125, -.1, .025)), 'toe_l': ('foot_l', (.125, -.1, .025), (.13, -.18, .02)),
}


def sculpt():
    s = Sculpt((-.8, -.3, -.02), (.8, .24, 1.9), .004)
    # Trunk: hollow belly, barrel of ribs, shoulder blades, a spine that shows
    s.ell((0, .015, .95), (.14, .095, .1)); s.cone((0, .015, 1.0), (0, .015, 1.2), .092, .1, .04, flat=((0, 1, 0), .68))
    s.ell((0, .012, 1.31), (.15, .112, .18), k=.05); s.ell((0, .005, 1.41), (.165, .088, .07), k=.04)
    s.cone((.02, -.055, 1.445), (.18, -.012, 1.462), .013, .017, .02, both=True); s.ell((.198, .005, 1.425), (.05, .052, .062), k=.03, both=True)
    s.ell((.075, -.07, 1.385), (.07, .026, .042), (0, 12, 0), .03, both=True); s.ell((.088, .092, 1.36), (.05, .02, .082), (0, 12, 0), .025, both=True)
    for i in range(12): s.ell((0, .088 + .022 * math.sin(i / 11 * 3.1) + (.012 if i > 8 else 0), 1.0 + i * .041), (.011, .014, .014), k=.018)
    # The hole in its side, the ember, and the ribs left across it
    s.ell((.088, -.1, 1.25), (.07, .075, .085), k=.012, mat='gore', cut=True); s.ell((.062, -.035, 1.255), (.045, .035, .05), k=.012, mat='ember')
    for z in (1.19, 1.228, 1.266, 1.304): s.path([(.158, -.02, z + .022), (.142, -.075, z + .006), (.09, -.112, z - .006), (.02, -.112, z + .004)], (.0085, .008, .0075, .009), .008, 'bone')
    # Neck and head
    s.cone((0, .02, 1.44), (0, -.012, 1.62), .046, .043, .03); s.cone((.018, -.05, 1.455), (.05, .002, 1.625), .011, .012, .014, both=True); s.cone((0, -.05, 1.52), (0, -.052, 1.57), .014, .012, .016)
    s.ell((0, .006, 1.738), (.071, .097, .078)); s.ell((.052, -.03, 1.735), (.02, .05, .035), k=.02, both=True, mat='skin'); s.ell((0, -.055, 1.69), (.056, .058, .07), k=.03); s.ell((0, -.082, 1.64), (.036, .04, .026), k=.02)
    s.cone((.01, -.106, 1.722), (.056, -.082, 1.73), .013, .011, .014, both=True); s.ell((.05, -.075, 1.68), (.019, .034, .012), k=.014, both=True)
    s.ell((.031, -.116, 1.702), (.0205, .03, .017), (0, -8, 0), .008, 'socket', True, True); s.ell((.0305, -.0895, 1.701), (.0095, .0095, .009), k=0, mat='eye', both=True)
    s.cone((0, -.112, 1.708), (0, -.122, 1.68), .008, .01, .012); s.ell((0, -.13, 1.669), (.011, .018, .014), k=.006, mat='socket', cut=True)
    s.ell((.06, -.055, 1.645), (.016, .03, .022), k=.012, mat='gore', both=True, cut=True)       # no cheeks left
    s.ell((0, -.085, 1.618), (.036, .05, .017), k=.008, mat='gore', cut=True)
    s.ell((.077, .004, 1.7), (.007, .017, .024), (0, 0, 12), .008); s.ell((-.075, .004, 1.7), (.006, .01, .01), k=.008)
    s.path([(.054, -.012, 1.664), (.053, -.032, 1.612), (.034, -.088, 1.588), (0, -.112, 1.584)], (.011, .013, .013, .015), .01, 'jaw', True); s.ell((0, -.105, 1.582), (.022, .017, .015), k=.012, mat='jaw')
    for i in range(9):
        a = rad(-66 + i * 16.5); x, y = .031 * math.sin(a), -.079 - .036 * math.cos(a); L = .013 + .005 * ((i * 7) % 3)
        if i != 6: s.cone((x, y, 1.632), (x * .97, y, 1.632 - L), .0052, .003, .002, 'teeth')
        if i not in (2, 3): s.cone((x, y, 1.592), (x * .97, y, 1.592 + L * .9), .005, .003, .002, 'teethlo')
    # Arms, too long for the body
    s.cone(SH, EL, .04, .028, .03, both=True); s.ell((.29, .0, 1.335), (.036, .036, .085), (0, 135, 0), .03, both=True); s.ell((.402, .035, 1.232), (.022, .022, .026), k=.02, both=True)
    s.cone(EL, WR, .032, .02, .02, both=True); s.ell((.455, .008, 1.176), (.034, .034, .075), (0, 135, 0), .025, both=True); s.cone((.42, -.012, 1.21), (.585, -.026, 1.042), .012, .009, .012, both=True)
    d, n = A(.68, -.04, -.73), (.73, 0, .68); h = A(.655, -.018, .966)
    s.cone(WR, h, .021, .036, .02, both=True, flat=(n, .52)); s.path([(.605, -.03, 1.015), (.628, -.068, .985), (.655, -.09, .95), (.668, -.092, .92)], (.012, .012, .0105, .008), .012, both=True); s.cone((.668, -.092, .92), (.675, -.088, .895), .007, .002, .003, 'nail', True)
    for i, (o, L) in enumerate(((-.043, .088), (-.0145, .1), (.0145, .096), (.043, .078))):
        b = h + A(0, o, 0) - A(*n) * .002; f = A(0, o * .42, 0); m, e = b + d * L * .5 + f * .5 + A(*n) * .008, b + d * L * .92 + f - A(*n) * .014
        s.path([b - d * .02, b + d * .012, m, e], (.011, .0115, .0098, .0075), .01, both=True); s.cone(e, e + d * .022 - A(*n) * .012, .0068, .002, .003, 'nail', True)
    # Legs
    s.cone((.09, .005, .9), (.11, -.015, .5), .07, .043, .04, both=True); s.ell((.11, -.036, .5), (.032, .026, .038), k=.02, both=True)
    s.cone((.11, -.012, .5), (.115, .03, .1), .04, .026, .02, both=True); s.ell((.114, .03, .37), (.038, .04, .1), k=.03, both=True)
    s.path([(.115, .058, .036), (.118, -.02, .05), (.124, -.1, .032)], (.03, .034, .034), .02, flat=((0, 0, 1), .85))
    for i in range(5): s.cone((.095 + i * .0165, -.1 - .008 * (2 - abs(i - 1)), .024), (.09 + i * .0195, -.172 + abs(i - 1) * .009 + i * .004, .013), .0125, .0095 if i else .0125, .008)
    # What is left of its clothes: trousers torn below one knee, a boot on the other foot
    s.ell((0, .015, .95), (.15, .105, .085), k=.02, mat='cloth'); s.cone((.09, .008, .92), (.111, -.015, .52), .082, .06, .02, 'cloth', True); s.ell((0, .012, 1.0), (.137, .1, .035), k=.01, mat='cloth')
    s.cone((-.111, -.015, .52), (-.115, .025, .22), .058, .05, .02, 'cloth')
    for i, L in enumerate((.12, .05, .16, .08, .03, .13, .06)):
        a = i / 7 * 6.283; c = A(.111 + .046 * math.sin(a), -.008 + .046 * math.cos(a), .52); s.cone(c, c - A(-.004 * math.sin(a), 0, L), .017, .006, .014, 'cloth')
    s.cone((-.115, .022, .27), (-.115, .034, .09), .05, .043, .008, 'boot'); s.path([(-.115, .062, .05), (-.118, -.02, .064), (-.125, -.1, .046), (-.13, -.158, .04)], (.045, .045, .046, .038), .015, 'boot'); s.ring((-.115, .023, .262), (0, .06, -1), .05, .007, .004, 'boot', high=2)
    s.path([(-.115, .07, .012), (-.12, -.03, .012), (-.127, -.11, .012), (-.13, -.165, .014)], (.047, .044, .049, .04), .003, 'sole', flat=((0, 0, 1), .3))
    # Irons
    s.ring((0, .004, 1.522), (0, -.22, 1), .068, .0085, .002, 'iron', high=2.6); s.ell((0, -.074, 1.512), (.014, .012, .016), k=.004, mat='iron')
    for i in range(4): s.ring((0, -.09 - .004 * i, 1.49 - i * .025), (1, 0, 0) if i % 2 else (0, 1, .1), .0125, .0048, .001, 'chain')
    c = A(*EL) + (A(*WR) - A(*EL)) * .84; s.ring(c, A(*WR) - A(*EL), .03, .0075, .002, 'shackle', True, 2.6); s.ell(c + A(.022, 0, .03), (.01, .012, .01), k=.003, mat='shackle', both=True)
    return s


def bare(is_): return is_('skin', 'jaw')

def relief(P, N, is_):
    x, y, z = P.T; skin, cloth = bare(is_), is_('cloth'); d = np.zeros(len(P), np.float32)
    big = noise(P, 13, 1, 3) - .5; fine = noise(P * (1, 1, .6), 95, 2, 2) - .5
    trunk = ss(z, 1.12, 1.17) * (1 - ss(z, 1.38, 1.43)) * (1 - ss(np.abs(x), .155, .19)) * (.35 + .65 * ss(np.abs(N[:, 0]) + np.abs(N[:, 1]), .3, .9))
    ribs = np.sin((z + np.abs(x) * .32 - y * .25) * 2 * np.pi / .039)
    vein = np.clip(1 - np.abs(noise(P + big[:, None] * .02, 24, 5, 2) - .5) * 22, 0, 1) * ss(noise(P, 6, 9), .45, .6)
    rot = ss(noise(P, 17, 7, 3), .59, .66)
    d += skin * (big * .007 + fine * .0016 + trunk * ribs * .0042 + vein * .0013 - rot * .0035 * (.6 + cells(P, 130, 3)[0]))
    fold = 1 - np.abs(noise(P * (1, 1, .35) + big[:, None] * .03, 22, 11, 2) * 2 - 1)
    d += cloth * ((fold - .7) * .014 + fine * .001 + .003 * np.exp(-((z - 1.012) / .012) ** 2))
    d += is_('boot') * ((noise(P, 30, 12, 2) - .5) * .006) + is_('iron', 'chain', 'shackle') * (noise(P, 120, 13, 2) - .5) * .002 + is_('gore', 'ember') * (noise(P, 60, 14, 2) - .5) * .008
    return d


def paint(P, N, hollow, is_):
    x, y, z = P.T; big, mid, fine = noise(P, 7, 21, 3), noise(P, 26, 22, 3), noise(P, 130, 23, 2); C = np.zeros((len(P), 3), np.float32) + A(.2, .16, .12); G = np.zeros_like(C)
    def on(mask, color, t=1): C[mask] = lerp(C[mask], np.asarray(color, np.float32) if np.ndim(color) == 1 else color[mask], (np.broadcast_to(t, len(P))[mask] if np.ndim(t) else t))
    skin = bare(is_); c = lerp(A(.15, .125, .085), A(.29, .25, .175), ss(big, .35, .65)); c = lerp(c, A(.085, .08, .06), ss(mid, .48, .68) * .75); c = lerp(c, A(.17, .062, .045), ss(noise(P, 10, 24, 3), .56, .72) * .6); c = c * (.75 + .5 * fine)[:, None]
    c = lerp(c, A(.075, .06, .055), np.clip(ss(np.abs(x), .5, .68) + 1 - ss(z, .05, .3), 0, 1) * .75)         # hands and feet are black with soot
    c = lerp(c, A(.13, .085, .1), np.clip(1 - np.abs(noise(P + (noise(P, 13, 1, 3) - .5)[:, None] * .02, 24, 5, 2) - .5) * 18, 0, 1) * ss(noise(P, 6, 9), .42, .6) * .6)
    c = lerp(c, A(.085, .014, .01), ss(noise(P, 17, 7, 3), .59, .65) * .9); c = lerp(c, A(.04, .034, .03), ss(noise(P * (1, 1, .3), 15, 27, 3), .52, .7) * .7)      # soot that ran down
    mouth = np.exp(-(((P - A(0, -.12, 1.6)) / (.05, .06, .045)) ** 2).sum(1)); c = lerp(c, A(.09, .008, .006), np.clip(mouth * 1.6 * (mid + .2), 0, .9)); bib = (1 - ss(np.abs(x), .03, .09)) * ss(z, 1.2, 1.45) * (y < 0) * ss(mid, .42, .6); c = lerp(c, A(.13, .012, .008), bib * .8)
    on(skin, c); on(skin, A(.04, .025, .02), np.clip(hollow, 0, 1) * .75); on(skin, A(.42, .36, .27), np.clip(-hollow, 0, 1) * .2)
    cl = lerp(A(.1, .085, .07), A(.16, .125, .09), ss(mid, .35, .65)); cl = lerp(cl, A(.045, .035, .03), ss(big, .45, .7) * .8); cl = lerp(cl, A(.05, .035, .03), np.exp(-((z - 1.012) / .012) ** 2)); on(is_('cloth'), cl); on(is_('cloth'), A(.02, .016, .014), np.clip(hollow, 0, 1) * .6); on(is_('cloth'), A(.26, .22, .17), np.clip(-hollow, 0, 1) * .4)
    on(is_('boot'), lerp(A(.055, .035, .024), A(.12, .075, .045), ss(mid, .4, .7))); on(is_('boot'), A(.22, .16, .11), np.clip(-hollow, 0, 1) * .5); on(is_('sole'), A(.02, .018, .016))
    iron = is_('iron', 'chain', 'shackle'); on(iron, lerp(A(.075, .072, .07), A(.2, .075, .028), ss(mid, .45, .62))); on(iron, A(.36, .34, .32), np.clip(-hollow, 0, 1) * .5)
    on(is_('bone'), lerp(A(.5, .4, .26), A(.3, .13, .07), ss(mid, .4, .7))); on(is_('teeth', 'teethlo'), lerp(A(.46, .37, .2), A(.2, .1, .05), ss(mid, .4, .75))); on(is_('nail'), A(.045, .035, .03))
    on(is_('gore'), lerp(A(.16, .012, .008), A(.05, .005, .005), ss(mid, .4, .6))); on(is_('socket'), A(.012, .006, .005)); pit = np.exp(-(((np.abs(P) * (1, 0, 0) + P * (0, 1, 1) - A(.031, -.11, 1.703)) / .026) ** 2).sum(1)); on(skin, A(.03, .016, .013), np.clip(pit * 1.5, 0, .9)); on(is_('ember'), A(.06, .02, .012)); on(is_('eye'), A(.5, .3, .12))
    a, b = cells(P, 55, 31); crack = 1 - ss(b - a, .04, .3); near = np.exp(-(((P - A(.085, -.1, 1.25)) / (.1, .09, .11)) ** 2).sum(1))
    e = is_('ember'); G[e] = (A(1, .3, .035) * (.25 + crack * .9)[:, None])[e]; g = is_('gore') & (z < 1.45); G[g] = (A(.5, .09, .008) * (near * .55)[:, None])[g]
    vein = np.clip(1 - np.abs(noise(P, 19, 33, 3) - .5) * 26, 0, 1) * np.clip(near * 1.7 - .55, 0, 1); G += (skin * vein)[:, None] * A(.9, .2, .02)
    G[is_('eye')] = A(1, .42, .06)
    return C, G


# ---------------------------------------------------------------- moves
def add(p, **k): return {**p, **k}
def feet(l, r, wide=.0, out=8):
    f = lambda q, o: (wide, -q[0], q[1], q[2], o, q[3], 0); return dict(foot_l=f(l, out), foot_r=f(r, out + 6))

STAND = dict(move=(0, .02, -.07), hips=(8, 3, 6), spine=(12, -3, 4), chest=(12, 2, 4), neck=(-6, 4, 0), head=(-8, 12, -6), jaw=(12, 0, 0), foot_l=(.02, -.14, 0, 0, 10, 0, 4), foot_r=(.03, .12, 0, 14, 16, 0, 0),
             hand_l=((.1, .2, -.46), (.5, -.7, -.3), (0, 0, 0)), hand_r=((.09, .06, -.53), (.5, -.8, 0), (0, 0, 0)), fingers_l=(12, 0, 0), fingers_r=(18, 0, 0))

def loop_idle(t, T=3):
    x = t / T; b = W(x * 2); s = W(x, .2)
    return add(STAND, move=(.025 * s, .02, -.075 + .008 * b), hips=(8, 3 + 2.5 * s, 6), spine=(12 + 1.5 * b, -3 - 3 * s, 4), chest=(12 + 2 * b, 2 - 2 * s, 4 + 3 * W(x, .4)), neck=(-6, 4 + 3 * s, 0), head=(K(t, (0, -8), (1.1, -4), (1.25, -16), (1.4, -6), (3, -8)), 12 + 5 * W(x, .3), K(t, (0, -6), (1.1, -8), (1.25, 10), (1.9, 12), (2.2, -4), (3, -6))), jaw=(12 + 5 * W(x * 2, .2), 0, 0),
               hand_l=((.1, .2 + .02 * s, -.46 + .01 * b), (.5, -.7, -.3), (0, 0, 0)), hand_r=((.09 + .02 * s, .06, -.53), (.5, -.8, 0), (0, 0, 0)))

def loop_run(t, T=.8):      # hobbles: one good leg, one that drags
    x = t / T; l, r = plant(x, SPEED * T * .4, .4, .17, 45), plant(x + .55, SPEED * T * .47, .47, .055, 30, -4); s = W(x, .2)
    return add(feet(l, r, .015), move=(.035 * s, -.02 + .025 * W(x * 2, .1), -.105 - .03 * W(x, .7) - .018 * W(x * 2, .42)), hips=(11 + 3 * W(x * 2, .1), 5 * s, -10 * W(x, .02)), spine=(11 + 3 * W(x * 2, .2), -7 * W(x, .25), 9 * W(x, .05)), chest=(12, -5 * W(x, .3), 9 * W(x, .1) + 6),
               neck=(-8 + 3 * W(x * 2, .3), 5 * W(x, .4), 0), head=(-13 + 5 * W(x * 2, .35), 13 + 6 * W(x, .45), -8), jaw=(15 + 8 * W(x * 2, .4), 0, 0),
               hand_l=((.06, .43 + .05 * W(x, .55), -.16 + .05 * W(x * 2, .3)), (.7, -.3, -.6), (-18, 0, 0)), hand_r=((.13 + .03 * W(x, .1), .02 + .15 * W(x, .12), -.52), (.5, -.8, 0), (8 * W(x, .25), 0, 0)), clavicle_l=(0, -5, 6), fingers_l=(-4 + 10 * W(x * 2), 0, 0), fingers_r=(20, 0, 0))

def loop_run2(t, T=.72):    # arms out, falling forward from step to step
    x = t / T; l, r = plant(x, SPEED * T * .42, .42, .13, 45), plant(x + .5, SPEED * T * .42, .42, .13, 45); s = W(x, .2)
    return add(feet(l, r, .03, 14), move=(.03 * s, -.05, -.1 - .025 * W(x * 2, .4)), hips=(14, 6 * s, -9 * W(x, 0)), spine=(8, -8 * W(x, .22), 6 * W(x, .05)), chest=(8 + 3 * W(x * 2, .2), -7 * W(x, .28), 7 * W(x, .1)), neck=(-4, 6 * W(x, .4), 0), head=(-10 + 5 * W(x * 2, .3), -10 + 9 * W(x, .45), 6), jaw=(20 + 7 * W(x * 2, .3), 0, 0),
               hand_l=((-.02, .51 + .03 * W(x, .5), .0 + .06 * W(x, .3)), (.8, -.2, -.6), (-22, 0, 0)), hand_r=((.0, .47 + .04 * W(x, 0), -.1 + .06 * W(x, .8)), (.8, -.2, -.6), (-28, 0, 0)), clavicle_l=(0, -8, 10), clavicle_r=(0, 8, -8), fingers_l=(-8 + 12 * W(x, .1), 0, 0), fingers_r=(-2 + 12 * W(x, .6), 0, 0))

def loop_run3(t, T=.66):    # bent double, arms swinging like dead weight
    x = t / T; l, r = plant(x, SPEED * T * .43, .43, .12, 50), plant(x + .5, SPEED * T * .43, .43, .12, 50); s = W(x, .2)
    return add(feet(l, r, .05, 18), move=(.02 * s, .03, -.17 - .025 * W(x * 2, .4)), hips=(24 + 3 * W(x * 2, .1), 4 * s, -12 * W(x, 0)), spine=(20, -5 * s, 8 * W(x, .05)), chest=(16 + 4 * W(x * 2, .25), -4 * s, 12 * W(x, .1)), neck=(-22, 0, -4 * W(x, .1)), head=(-26 + 5 * W(x * 2, .35), 7 * W(x, .4), -6 * W(x, .1)), jaw=(10 + 8 * W(x * 2, .5), 0, 0),
               hand_l=((.08, .1 - .24 * W(x, .08), -.5 + .05 * W(x * 2, .1)), (.6, -.7, 0), (10 * W(x, .2), 0, 0)), hand_r=((.08, .1 + .24 * W(x, .08), -.5 + .05 * W(x * 2, .1)), (.6, -.7, 0), (-10 * W(x, .2), 0, 0)), fingers_l=(22, 0, 0), fingers_r=(22, 0, 0))

LUNGE = dict(foot_l=(.02, -.34, 0, 0, 6, 0, 0), foot_r=(.02, .3, 0, 42, 12, 0, 0))
def attack(t):      # grabs with both hands; lands at 0.38 s
    back = add(STAND, move=(0, .06, -.1), hips=(-2, 0, 8), spine=(-2, 0, 8), chest=(-6, 0, 8), neck=(4, 0, 0), head=(-14, 6, -14), jaw=(26, 0, 0), hand_l=((.22, .1, .26), (.8, -.3, -.2), (-30, 0, 0)), hand_r=((.24, .06, .2), (.8, -.3, -.2), (-30, 0, 0)), fingers_l=(-18, 0, 0), fingers_r=(-18, 0, 0))
    grab = add(STAND, **LUNGE, move=(0, -.2, -.17), hips=(20, 0, -4), spine=(16, 0, -4), chest=(20, 0, -4), neck=(-14, 0, 0), head=(-24, 0, 8), jaw=(4, 0, 0), hand_l=((-.08, .5, -.2), (.8, -.2, -.5), (18, 0, 0)), hand_r=((-.06, .48, -.26), (.8, -.2, -.5), (18, 0, 0)), fingers_l=(36, 0, 0), fingers_r=(36, 0, 0))
    pull = add(grab, move=(0, -.12, -.17), hand_l=((.04, .3, -.42), (.8, -.5, -.2), (20, 0, 0)), hand_r=((.04, .24, -.44), (.8, -.5, -.2), (20, 0, 0)), jaw=(18, 0, 0), head=(-10, 8, -6))
    return keyed(t, (0, STAND), (.22, back), (.26, back), (.38, grab), (.45, grab), (.62, pull), (.9, STAND))

def attack2(t):     # one long swing from the side; lands at 0.38 s
    back = add(STAND, move=(-.03, .05, -.1), hips=(4, -4, -18), spine=(4, -4, -16), chest=(2, -6, -18), neck=(0, 4, 14), head=(-10, -10, 26), jaw=(22, 0, 0), hand_r=((.4, -.22, .16), (.5, -.8, .2), (-34, 0, 0)), hand_l=((.1, .34, -.3), (.6, -.5, -.5), (0, 0, 0)), fingers_r=(-14, 0, 0))
    hit_ = add(STAND, foot_l=(.02, .26, 0, 40, 8, 0, 0), foot_r=(.02, -.32, 0, 0, 8, 0, 0), move=(.02, -.2, -.17), hips=(16, 4, 20), spine=(14, 4, 18), chest=(14, 6, 18), neck=(-8, 0, -14), head=(-14, 6, -24), jaw=(8, 0, 0), hand_r=((-.16, .5, -.18), (.9, -.1, .1), (22, 0, 0)), hand_l=((.16, -.16, -.44), (.5, -.8, 0), (0, 0, 0)), fingers_r=(12, 0, 0))
    past = add(hit_, move=(.04, -.16, -.17), hips=(16, 6, 28), chest=(18, 8, 28), hand_r=((-.3, .24, -.36), (.8, .3, .2), (24, 0, 0)))
    return keyed(t, (0, STAND), (.22, back), (.27, back), (.38, hit_), (.5, past), (.58, past), (.9, STAND))

def hit(t):
    o = add(STAND, move=(.02, .09, -.1), hips=(-6, 4, 12), spine=(-8, 4, 14), chest=(-12, 5, 16), neck=(14, 0, 0), head=(16, 14, -4), jaw=(26, 0, 0), hand_l=((.24, .22, -.34), (.6, -.6, -.4), (-20, 0, 0)), hand_r=((.24, .16, -.42), (.6, -.6, -.4), (-20, 0, 0)))
    return keyed(t, (0, STAND), (.08, o), (.13, o), (.37, STAND))

def hit2(t):
    o = add(STAND, move=(-.03, .04, -.16), hips=(18, -6, -14), spine=(20, -6, -12), chest=(20, -6, -12), neck=(10, 0, 0), head=(20, -12, 0), jaw=(22, 0, 0), hand_l=((.0, .24, -.3), (.6, -.6, -.4), (10, 0, 0)), hand_r=((.05, .24, -.34), (.6, -.6, -.4), (10, 0, 0)))
    return keyed(t, (0, STAND), (.08, o), (.14, o), (.37, STAND))

def loop_stagger(t, T=1.6):     # out on its feet
    x = t / T; s, b = W(x), W(x * 2, .1)
    return dict(move=(.05 * s, .03, -.2 + .012 * b), hips=(16 + 2 * b, 6 * s, 0), spine=(20 + 2 * b, 5 * W(x, .08), 3 * s), chest=(20 + 3 * b, 5 * W(x, .12), 3 * s), neck=(20, 6 * W(x, .2), 0), head=(18 + 4 * b, 12 * W(x, .25), 0), jaw=(24, 0, 0), foot_l=(.08, -.1, 0, 0, 16, 0, -6), foot_r=(.08, .1, 0, 12, 20, 0, -8),
                hand_l=((.05 + .05 * s, .1 + .04 * W(x, .3), -.53), (.4, -.8, 0), (0, 0, 0)), hand_r=((.05 - .05 * s, .06 - .04 * W(x, .3), -.53), (.4, -.8, 0), (0, 0, 0)), fingers_l=(16, 0, 0), fingers_r=(16, 0, 0))

def death(t):       # thrown onto its back
    a = add(STAND, move=(0, .16, -.1), hips=(-16, 4, 6), spine=(-14, 3, 6), chest=(-16, 0, 6), neck=(10, 0, 0), head=(22, 8, 0), jaw=(28, 0, 0), hand_l=((.3, .34, .1), (.6, -.5, -.6), (-20, 0, 0)), hand_r=((.34, .28, .0), (.6, -.5, -.6), (-20, 0, 0)))
    b = add(a, move=(.02, .42, -.42), hips=(-48, 5, 8), foot_l=(.04, -.3, .16, -26, 10, 0, 0), foot_r=(.05, .1, 0, -4, 20, 0, 0), hand_l=((.42, .3, .2), (.6, -.5, -.6), (-20, 0, 0)), hand_r=((.42, .3, .1), (.6, -.5, -.6), (-20, 0, 0)))
    c = dict(move=(.03, .6, -.82), hips=(-86, 4, 8), spine=(-2, 2, 2), chest=(-2, 0, 0), neck=(-8, 0, 0), head=(-14, 0, 22), jaw=(26, 0, 0), foot_l=(.08, .02, .16, -58, 24, 0, 6), foot_r=(.08, .26, .02, -8, 26, 0, 16), hand_l=((.46, .06, -.02), (.3, -.2, .4), (0, 0, 0)), hand_r=((.4, -.26, -.02), (.3, -.2, .4), (0, 0, 0)), fingers_l=(24, 0, 0), fingers_r=(24, 0, 0))
    up = add(c, move=(.03, .62, -.79), hand_l=((.45, .06, .08), (.3, -.2, .4), (0, 0, 0)), hand_r=((.39, -.26, .08), (.3, -.2, .4), (0, 0, 0)), head=(-4, 0, 10), foot_l=(.08, 0, .2, -58, 24, 0, 6))
    return keyed(t, (0, STAND), (.12, a), (.32, b), (.56, c), (.68, up), (.82, c), (1.2, c))

def death2(t):      # knees give way, then onto its face
    a = add(STAND, move=(0, -.02, -.2), hips=(16, 0, 0), spine=(24, 4, 0), chest=(24, 4, 0), neck=(12, 0, 0), head=(16, 10, 0), jaw=(24, 0, 0), hand_l=((-.05, .2, -.24), (.8, -.4, -.3), (20, 0, 0)), hand_r=((-.02, .2, -.28), (.8, -.4, -.3), (20, 0, 0)))
    k = add(a, move=(.0, -.12, -.5), hips=(6, 3, -4), spine=(14, 4, -4), chest=(10, 4, -4), head=(-4, 16, 10), foot_l=(.04, .32, .02, 72, 8, 0, 0), foot_r=(.05, .36, .02, 76, 14, 0, 0), hand_l=((.12, .06, -.5), (.6, -.7, 0), (0, 0, 0)), hand_r=((.1, .04, -.5), (.6, -.7, 0), (0, 0, 0)))
    f = dict(move=(.02, -.3, -.82), hips=(84, 0, -4), spine=(4, 0, -4), chest=(2, 0, 0), neck=(-6, 0, 10), head=(-4, 0, 46), jaw=(18, 0, 0), foot_l=(.06, .56, .0, 112, 10, 0, 0), foot_r=(.08, .5, .0, 108, 26, 0, 14), hand_l=((.26, .36, -.03), (.8, -.3, .4), (0, 0, 0)), hand_r=((.3, -.4, -.03), (.6, .2, .5), (0, 0, 0)), fingers_l=(8, 0, 0), fingers_r=(20, 0, 0))
    up = add(f, move=(.02, -.3, -.78), hips=(80, 0, -4))
    return keyed(t, (0, STAND), (.16, a), (.42, k), (.56, k), (.86, f), (.94, up), (1.04, f), (1.3, f))

def death3(t):      # spun around and down on its side
    a = add(STAND, move=(-.04, .08, -.12), hips=(0, -8, -34), spine=(4, -8, -20), chest=(0, -10, -20), neck=(0, -10, 0), head=(4, -18, 10), jaw=(28, 0, 0), hand_l=((.34, .3, -.02), (.6, -.5, -.6), (0, 0, 0)), hand_r=((.4, -.2, -.1), (.6, -.5, -.6), (0, 0, 0)), foot_r=(.06, .2, 0, 20, 30, 0, 0))
    b = add(a, move=(-.2, .2, -.42), hips=(14, -40, -80), spine=(8, -10, -10), chest=(6, -8, -8), foot_l=(-.06, -.05, .05, 20, -40, 0, 0), foot_r=(.08, .16, .0, 20, 70, 0, 0), hand_l=((.2, .3, .15), (.6, -.5, -.6), (0, 0, 0)), hand_r=((.3, .1, -.36), (.6, -.5, -.6), (0, 0, 0)))
    c = dict(move=(-.42, .24, -.8), hips=(10, -84, -96), spine=(12, 0, 6), chest=(14, 4, 4), neck=(8, -4, 0), head=(10, -14, 8), jaw=(22, 0, 0), foot_l=(-.36, .1, .1, 30, -84, 0, 0), foot_r=(.28, .3, .03, 40, 84, 0, 0), hand_l=((-.1, .36, -.32), (.4, -.5, .6), (0, 0, 0)), hand_r=((.0, .46, -.1), (.2, -.3, .6), (0, 0, 0)), fingers_l=(22, 0, 0), fingers_r=(22, 0, 0))
    return keyed(t, (0, STAND), (.16, a), (.42, b), (.66, c), (.74, add(c, move=(-.42, .24, -.77))), (.84, c), (1.2, c))


CLIPS = dict(idle=(loop_idle, 3), run=(loop_run, .8), run2=(loop_run2, 22 / 30), run3=(loop_run3, 20 / 30), attack=(attack, .9), attack2=(attack2, .9), hit=(hit, 11 / 30), hit2=(hit2, 11 / 30), stagger=(loop_stagger, 1.6), death=(death, 1.2), death2=(death2, 1.3), death3=(death3, 1.2))
PLAN = [('run', -55, 8), ('run2', -55, 8), ('run3', -55, 8), ('attack', -55, 8), ('attack2', -40, 8), ('stagger', 0, 4), ('idle', 0, 4), ('hit', -55, 4), ('hit2', -55, 4), ('death', -60, 8), ('death2', -60, 8), ('death3', -30, 8)]
if __name__ == '__main__':
    job('husk', BONES, sculpt, relief, paint, 6000, CLIPS, PLAN, dict(fixed=dict(jaw='jaw', teethlo='jaw', teeth='head', eye='head', socket='head', iron='chest', chain='chest', shackle='forearm_l', nail='fingers_l', bone='chest', ember='chest'), thick=dict(chest=1.6, spine=1.3, hips=1.5, thigh=1.2, head=1.3)), 1.9, ('death', 'death2', 'death3'))
