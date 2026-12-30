# The marine's mask, in pieces a player can swap (executed in build_marine.py's namespace).
#
#   slot    shapes                 colour
#   mask    one, shared by all     mask    the plate behind the eyes, and the chin where the mouthpiece leaves it bare
#   mouth   one per style          mouth
#   eyes    one per style          eyes
#   band    one per style          band    the headband over the eyes
#
# Every piece fits every other: eyes sit on the shared plate, mouthpieces start at SEAM, and band_lift() raises
# a headband that would cover the eyes under it. Sizes here are before BIGGER and the 1.1 scale in build_helmet().
import json
from mathutils.bvhtree import BVHTree

SEAM = 1.79                     # height where the mask plate ends and the mouthpiece begins
BIGGER = Matrix.Translation((0, -.03, 1.82)) @ Matrix.Diagonal((1.1, 1.07, 1.12, 1)) @ Matrix.Translation((0, .03, -1.82))
PLACE = Matrix.Translation((0, 0, 1.785)) @ Matrix.Scale(1.1, 4) @ Matrix.Translation((0, 0, -1.8))
SLOTS = ('mask', 'mouth', 'eyes', 'band')
COLORS = dict(steel=(.075, .08, .088), tan=(.24, .17, .095), bone=(.5, .45, .35), black=(.014, .014, .016), red=(.24, .014, .01), blue=(.012, .1, .36),
              olive=(.07, .075, .035), amber=(1, .2, .006), ice=(.05, .5, 1), toxic=(.2, 1, .03), crimson=(1, .012, .008), white=(.9, .85, .75))
DEFAULT = 'recluse'
PRESETS = {
    'razor': dict(mask='steel', mouth='steel', eyes='amber', band='tan'),
    'gravedigger': dict(mask='tan', mouth='steel', eyes='amber', band='steel'),
    'halfblind': dict(mask='steel', mouth='steel', eyes='amber', band='tan'),
    'mantis': dict(mask='tan', mouth='steel', eyes='amber', band='steel'),
    'bulldog': dict(mask='steel', mouth='tan', eyes='amber', band='tan'),
    'recluse': dict(mask='steel', mouth='tan', eyes='amber', band='tan'),
}
M = {}                          # the material each slot is being built with


def paint(slot, color):
    c = COLORS[color]
    if slot == 'eyes': M[slot] = lens(f'eyes_{color}', c); return
    k = dict(metal=.75, rough=.45) if color == 'steel' else dict(metal=.1, rough=.58)
    M[slot] = grimy(f'{slot}_{color}', c, **k)
    CHIPPED[M[slot]] = grimy(f'{slot}_{color}_edge', c, **k, worn=True, dirt=.5)


# ------------------------------------------------------------------ shared parts
def helmet_shell():
    hull('helm_shell', [(0, -.105, 1.955), (.055, -.095, 1.95), (.095, -.06, 1.925), (.108, .0, 1.92), (.1, .075, 1.905), (.06, .125, 1.88), (0, .135, 1.89), (0, .04, 1.995), (.055, .04, 1.985),
                        (.04, -.05, 1.985), (.112, .0, 1.84), (.105, .08, 1.8), (.065, .128, 1.78), (0, .138, 1.78), (.1, -.07, 1.84), (.09, .06, 1.745), (.085, -.06, 1.76)], TAN, sym=True, bevel=.01, seg=2)
    disc('ear', (.1, .025, 1.84), (1, 0, 0), .043, .026, STEEL, n=8, r2=.034, mirror=True, bevel=.005)
    hull('helm_nape', [(.07, .135, 1.8), (.1, .08, 1.8), (.085, .15, 1.735), (.112, .08, 1.735), (0, .15, 1.8), (0, .165, 1.735), (.06, .06, 1.79), (.07, .06, 1.74)], STEEL, sym=True, bevel=.007)
    decal('helm_stripe', 'helm_shell', [[((x, .02 - math.cos(rad(a)), 1.88 + math.sin(rad(a))), (0, math.cos(rad(a)), -math.sin(rad(a)))) for x in (.02, .032, .045)] for a in range(52, 172, 5)], PAINT)


def mask_plate():
    """Two flat planes for the eyes, meeting at the nose."""
    hull('mask', [(0, -.16, 1.905), (0, -.17, SEAM), (.094, -.092, 1.905), (.098, -.092, SEAM), (.09, -.02, 1.9), (.095, -.02, SEAM)], M['mask'], sym=True, bevel=.004)


def chin(pts, slot='mask'):
    hull('chin', [(0, -.17, SEAM), (.098, -.092, SEAM), (.095, -.02, SEAM), (.08, -.02, 1.75)] + pts, M[slot], sym=True, bevel=.004)


# ------------------------------------------------------------------ mouthpieces
def mouth_razor():
    chin([(0, -.198, 1.772), (.02, -.17, 1.725), (.075, -.09, 1.735), (0, -.17, 1.715)], 'mouth')
    for i in range(3): box(f'slit{i}', (.036 + i * .013, -.15 + i * .0105, 1.762 + i * .003), (.005, .018, .036 - i * .005), SUIT, rot=(-8, 0, 38), mirror=True, bevel=.001)


def mouth_gravedigger():
    chin([(0, -.168, 1.765), (.06, -.14, 1.765), (.082, -.09, 1.735), (.05, -.125, 1.705), (0, -.145, 1.703)])
    for i in range(7):
        x = (i - 3) * .0165
        box(f'tooth{i}', (x, -.166 + abs(x) * .55, 1.742), (.0115, .024, .05 - abs(x) * .22), M['mouth'], rot=(-14, 0, math.copysign(26, x) if x else 0), taper=.7, bevel=.002)


def mouth_halfblind():
    chin([(0, -.176, 1.772), (.05, -.14, 1.74), (.08, -.09, 1.73), (.03, -.135, 1.705), (0, -.15, 1.703)])
    d = V((-.55, -.8, -.25)).normalized()
    disc('filter', (-.05, -.115, 1.75), d, .034, .045, M['mouth'], n=8, bevel=.004)
    disc('filter_cap', V((-.05, -.115, 1.75)) + d * .043, d, .026, .01, WEB, n=8)
    for i in range(3): box(f'vent{i}', (.034, -.146 + i * .005, 1.764 - i * .015), (.042, .02, .006), SUIT, rot=(0, 0, 32), bevel=.001)


def mouth_mantis():
    chin([(0, -.166, 1.775), (.06, -.105, 1.755), (.022, -.142, 1.7), (0, -.15, 1.695), (.05, -.08, 1.715)])
    hull('snout', [(0, -.184, 1.768), (.016, -.172, 1.772), (.014, -.162, 1.69), (0, -.17, 1.685), (.02, -.13, 1.772), (.018, -.13, 1.69)], M['mouth'], sym=True, bevel=.003)
    loft('tube', [((.016, -.15, 1.725), .011, .011), ((.066, -.128, 1.718), .011, .011), ((.1, -.05, 1.74), .011, .011), ((.1, .02, 1.775), .011, .011)], SUIT, n=10, mirror=True)


def mouth_bulldog():
    chin([(0, -.172, 1.785), (.085, -.11, 1.77), (.08, -.09, 1.71), (0, -.15, 1.7)])
    hull('jaw', [(0, -.206, 1.78), (.052, -.182, 1.784), (.102, -.09, 1.789), (.104, -.03, 1.789), (.055, -.176, 1.708), (0, -.196, 1.7), (.09, -.08, 1.704), (.09, -.02, 1.72), (0, -.12, 1.788)], M['mouth'], sym=True, bevel=.006)
    for i in range(4): box(f'grille{i}', (.012 + i * .0165, -.189 + i * .0075, 1.743), (.007, .022, .043), SUIT, rot=(-6, 0, 24), mirror=True, bevel=.001)
    disc('canister', (.085, -.085, 1.735), (.85, -.5, -.1), .026, .036, STEEL, n=8, mirror=True, bevel=.004)


def mouth_recluse():
    chin([(0, -.184, 1.775), (.07, -.105, 1.745), (.032, -.142, 1.705), (0, -.158, 1.7)])
    hull('muzzle', [(0, -.204, 1.783), (.026, -.184, 1.78), (.032, -.166, 1.71), (0, -.186, 1.704), (.034, -.13, 1.783), (.036, -.12, 1.71)], M['mouth'], sym=True, bevel=.004)
    for i in range(3): box(f'vent{i}', (.0095, -.194 + i * .005, 1.766 - i * .017), (.017, .014, .007), SUIT, rot=(0, 0, 36), mirror=True, bevel=.001)


# ------------------------------------------------------------------ eyes: corners as (x, z) on the character's left,
# inner top, outer top, outer bottom, inner bottom
EYES = {
    'razor': [[(.013, 1.846), (.088, 1.884), (.079, 1.858), (.021, 1.827)]],
    'gravedigger': [[(.018, 1.868), (.06, 1.882), (.083, 1.812), (.021, 1.803)]],
    'halfblind': [[(.012, 1.872), (.086, 1.886), (.072, 1.812), (.02, 1.822)], [(.022, 1.848), (.08, 1.861), (.074, 1.843), (.026, 1.835)]],     # right eye, left eye
    'mantis': [[(.02, 1.847), (.091, 1.897), (.093, 1.808), (.027, 1.829)]],
    'bulldog': [[(.011, 1.846), (.08, 1.861), (.07, 1.826), (.017, 1.818)]],
    'recluse': [[(.012, 1.862), (.088, 1.89), (.081, 1.864), (.018, 1.846)], [(.022, 1.829), (.076, 1.843), (.066, 1.818), (.028, 1.808)]],     # upper pair, lower pair
}


def eye(name, quad, side, w=.006, high=.009, hood=.016):
    bpy.context.view_layer.update()
    tree = BVHTree.FromObject(bpy.data.objects['mask'], bpy.context.evaluated_depsgraph_get())
    P = []
    for x, z in quad:
        hit = tree.ray_cast(V((x * side, -1, z)), V((0, 1, 0)))[0]
        assert hit, f'{name} misses the mask'
        P.append(hit)
    c = sum(P, V()) / 4
    n = (P[1] - P[3]).cross(P[2] - P[0]).normalized()
    if n.y > 0: n = -n
    out = lambda p, d: p + (p - c).normalized() * d
    hull(name + '_socket', [p + n * h for p in P for h in (-.01, .002)], SUIT, bevel=0)
    hull(name + '_lens', [out(p, -.003) + n * h for p in P for h in (0, .0045)], M['eyes'], bevel=.001)
    for i in range(4):
        a, b = P[i], P[(i + 1) % 4]
        hull(f'{name}_rim{i}', [q + n * h for q in (a, b, out(a, w * 1.4), out(b, w * 1.4)) for h in (-.008, hood if i == 0 else high)], STEEL, bevel=.0015)


def eyes_piece(style):
    Q = EYES[style]
    if style == 'halfblind':     # the left side has been bolted shut and cut open again
        eye('eye_r', Q[0], -1, w=.008, high=.014, hood=.018); eye('eye_l', Q[1], 1, w=.005)
        for n, q in (('patch', [(.016, 1.888), (.09, 1.892), (.09, 1.874), (.016, 1.862)]), ('patch_low', [(.028, 1.824), (.088, 1.832), (.084, 1.8), (.034, 1.796)])):
            y = lambda x: -.169 + x * .8
            hull(n, [(x, y(x) + d, z) for x, z in q for d in (-.004, .03)], TAN, bevel=.002)
        return
    for i, q in enumerate(Q):
        for s, t in ((1, 'l'), (-1, 'r')): eye(f'eye{i}_{t}', q, s, w={'recluse': .005}.get(style, .006), hood=.02 if style == 'razor' else .016)
    if style == 'gravedigger':
        hull('nose_cut', [(0, -.177, 1.815), (.009, -.169, 1.793), (0, -.16, 1.815), (.009, -.155, 1.793), (0, -.177, 1.793)], SUIT, sym=True, bevel=.001)


# ------------------------------------------------------------------ headbands: lower edge at the nose and at the temples, reach, height
BANDS = {
    'razor': dict(zc=1.872, zo=1.9, reach=-.2, h=.045, look='angled'),
    'gravedigger': dict(zc=1.895, zo=1.9, reach=-.18, h=.032, look='flat'),
    'halfblind': dict(zc=1.89, zo=1.898, reach=-.188, h=.045, look='angled'),
    'mantis': dict(zc=1.862, zo=1.912, reach=-.186, h=.034, look='flat'),
    'bulldog': dict(zc=1.862, zo=1.876, reach=-.212, h=.062, look='angled'),
    'recluse': dict(zc=1.882, zo=1.906, reach=-.19, h=.036, look='flat'),
}


def band_piece(style):
    b = BANDS[style]; zc, zo, y, h = b['zc'], b['zo'], b['reach'], b['h']
    hull('band', [(0, y, zc), (0, y + .025, zc + h), (.08, -.15, zo), (.078, -.135, zo + h), (.117, -.03, zo + .004), (.117, -.05, zo + h * .85), (0, -.09, zc + h + .008), (.1, 0, zo + h)], M['band'], sym=True, bevel=.005)


def band_lift(eyes, band):
    """How far a headband moves up (before scaling) so that it keeps clear of these eyes."""
    b = BANDS[band]
    low = lambda x: b['zc'] + min(x / .08, 1) * (b['zo'] - b['zc'])
    return round(max([0] + [z + .0115 - low(x) for q in EYES[eyes] for x, z in q[:2]]), 4)


# ------------------------------------------------------------------ putting it together
def piece(slot, style):
    """Builds one piece and returns its objects. Eyes need the mask plate to be there, unscaled."""
    before = set(scene.objects)
    if slot == 'mask': mask_plate()
    elif slot == 'mouth': globals()['mouth_' + style]()
    elif slot == 'eyes': eyes_piece(style)
    else: band_piece(style)
    new = [o for o in scene.objects if o not in before]
    for o in new: o['slot'], o['helmet'] = slot, True
    return new


def build_helmet(mouth=DEFAULT, eyes=None, band=None, colors=None):
    """`mouth` alone means that whole preset."""
    for o in [o for o in scene.objects if o.get('helmet')]: bpy.data.objects.remove(o)
    eyes, band = eyes or mouth, band or mouth
    for slot, c in {**PRESETS[mouth], **(colors or {})}.items(): paint(slot, c)
    before = set(scene.objects)
    helmet_shell()
    for o in set(scene.objects) - before: o['slot'], o['helmet'] = 'shell', True
    for slot, style in (('mask', None), ('eyes', eyes), ('mouth', mouth), ('band', band)): piece(slot, style)
    up = Matrix.Translation((0, 0, band_lift(eyes, band)))
    for o in scene.objects:
        if not o.get('helmet'): continue
        o.data.transform(PLACE if o['slot'] == 'shell' else PLACE @ BIGGER @ (up if o['slot'] == 'band' else Matrix()))


def build_all():
    """Every piece of every style at once, for the game's file. Each object knows its part: helmet, mask, mouth_razor ..."""
    for slot in SLOTS: paint(slot, 'amber' if slot == 'eyes' else 'tan')       # colours come from the game, tan stands for any paint
    before = set(scene.objects)
    helmet_shell()
    built = {'helmet': [o for o in scene.objects if o not in before], 'mask': piece('mask', None)}
    for style in PRESETS:
        for slot in ('mouth', 'eyes', 'band'): built[f'{slot}_{style}'] = piece(slot, style)
    for part, objs in built.items():
        for o in objs:
            o['part'], o['helmet'] = part, True
            o.data.transform(PLACE if part == 'helmet' else PLACE @ BIGGER)


MIXES = [
    dict(mouth='bulldog', eyes='recluse', band='mantis', colors=dict(mask='black', mouth='bone', eyes='crimson', band='steel')),
    dict(mouth='gravedigger', eyes='razor', band='bulldog', colors=dict(mask='bone', mouth='steel', eyes='ice', band='black')),
    dict(mouth='recluse', eyes='mantis', band='razor', colors=dict(mask='olive', mouth='black', eyes='toxic', band='olive')),
    dict(mouth='mantis', eyes='bulldog', band='gravedigger', colors=dict(mask='red', mouth='steel', eyes='white', band='red')),
    dict(mouth='razor', eyes='gravedigger', band='recluse', colors=dict(mask='black', mouth='red', eyes='amber', band='tan')),
    dict(mouth='halfblind', eyes='halfblind', band='recluse', colors=dict(mask='blue', mouth='steel', eyes='ice', band='bone')),
]


# ------------------------------------------------------------------ the pieces as files for a customisation menu
def export_parts():
    """marine_mask_parts.glb (one node per piece, materials named after the slots) + marine_mask_parts.json."""
    for o in list(scene.objects): bpy.data.objects.remove(o)
    for slot, c in PRESETS[DEFAULT].items(): paint(slot, c)
    helmet_shell()
    built = {'helmet': list(scene.objects), 'mask': piece('mask', None)}
    for style in PRESETS:
        for slot in ('mouth', 'eyes', 'band'): built[f'{slot}_{style}'] = piece(slot, style)

    # does any mouthpiece or headband cover any eyes, seen from the front?
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    trees = {k: [BVHTree.FromObject(o, dg) for o in v] for k, v in built.items()}
    worst, pairs = 0, 0
    for e in PRESETS:
        pts = []
        for o in built[f'eyes_{e}']:
            if '_lens' not in o.name: continue
            vs = [v.co for v in o.data.vertices]; c = sum(vs, V()) / len(vs)
            pts += [c.lerp(v, t) + V((0, -.006, 0)) for v in vs for t in (0, .3, .6, .9)]
        for slot in ('mouth', 'band'):
            for s in PRESETS:
                up = V((0, 0, band_lift(e, s) if slot == 'band' else 0))
                hid = sum(any(t.ray_cast(p - up, V((0, -1, 0)))[0] for t in trees[f'{slot}_{s}']) for p in pts) / len(pts)
                worst, pairs = max(worst, hid), pairs + 1
                if hid > .02: print(f'MARINE COVERED eyes {e} by {slot} {s}: {hid:.0%}')
    print(f'MARINE FIT {pairs} pairs checked, worst cover {worst:.0%}')

    plain = {}
    def simple(m):
        slot = next((s for s in SLOTS if m == M[s]), None)
        edge = next((s for s in SLOTS if CHIPPED.get(M[s]) == m), None)
        name = slot or (edge and edge + '_edge') or m.name.split('.')[0]
        if name not in plain:
            b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            g = lambda k: b.inputs[k].default_value
            plain[name] = material(name, tuple(g('Base Color'))[:3], g('Metallic'), g('Roughness'), 1.3 if name == 'eyes' else 0)
            plain[name].name = name
        return plain[name]
    out = []
    for name, objs in built.items():
        bm, mats = bmesh.new(), []
        for o in objs:
            me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
            me.transform(PLACE if name == 'helmet' else PLACE @ BIGGER)
            idx = []
            for m in o.data.materials:
                p = simple(m)
                if p not in mats: mats.append(p)
                idx.append(mats.index(p))
            for f in me.polygons: f.material_index = idx[min(f.material_index, len(idx) - 1)]
            bm.from_mesh(me)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        for m in mats: me.materials.append(m)
        out.append(bpy.data.objects.new('piece_' + name, me))
    for o in list(scene.objects): bpy.data.objects.remove(o)
    for o in out: scene.collection.objects.link(o); o.name = o.name[6:]
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/marine_mask_parts.glb', export_apply=True)
    k = PLACE[2][2] * BIGGER[2][2]
    hexed = lambda c: '#' + ''.join(f'{round(255 * (12.92 * x if x <= .0031308 else 1.055 * x ** (1 / 2.4) - .055)):02x}' for x in c)
    json.dump(dict(default=DEFAULT, always=['helmet', 'mask'], slots={s: [f'{s}_{p}' for p in PRESETS] for s in ('mouth', 'eyes', 'band')},
                   bandLook={p: b['look'] for p, b in BANDS.items()}, presets=PRESETS, colors={n: hexed(c) for n, c in COLORS.items()},
                   bandLift={e: {b: round(band_lift(e, b) * k, 4) for b in BANDS} for e in EYES}), open(f'{OUT}/marine_mask_parts.json', 'w'), indent=1)
    print('MARINE PARTS', len(out))
