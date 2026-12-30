"""Shrinks the downloaded gun models: drops attachments the game never shows, stores textures as WebP.

    python scripts/slim_guns.py <original.glb> <output.glb> <hidden material> [<hidden material> ...]

Pass the materials listed under `hide` in src/weapons/defs.js. Shapes that stay are untouched.
"""
import io, json, struct, sys
from PIL import Image

src, dst, hidden = sys.argv[1], sys.argv[2], set(sys.argv[3:])
raw = open(src, 'rb').read()
n = struct.unpack('<I', raw[12:16])[0]
g = json.loads(raw[20:20 + n])
blob = raw[28 + n:]

view = lambda i: blob[g['bufferViews'][i].get('byteOffset', 0):][:g['bufferViews'][i]['byteLength']]

for mesh in g['meshes']:
    mesh['primitives'] = [p for p in mesh['primitives'] if g['materials'][p['material']]['name'] not in hidden]
for node in g['nodes']:
    if 'mesh' in node and not g['meshes'][node['mesh']]['primitives']:
        del node['mesh']


def compact(key, used):
    """Keeps only the used entries of g[key]; returns old index -> new index."""
    order = sorted(used)
    g[key] = [g[key][i] for i in order]
    return {old: new for new, old in enumerate(order)}


meshes = compact('meshes', {x['mesh'] for x in g['nodes'] if 'mesh' in x})
for x in g['nodes']:
    if 'mesh' in x:
        x['mesh'] = meshes[x['mesh']]
prims = [p for m in g['meshes'] for p in m['primitives']]
mats = compact('materials', {p['material'] for p in prims})
for p in prims:
    p['material'] = mats[p['material']]


def texture_refs(o):
    if isinstance(o, dict):
        for k, v in o.items():
            if k.lower().endswith('texture') and isinstance(v, dict) and 'index' in v:
                yield v
            yield from texture_refs(v)
    elif isinstance(o, list):
        for v in o:
            yield from texture_refs(v)


refs = list(texture_refs(g['materials']))
texs = compact('textures', {r['index'] for r in refs})
for r in refs:
    r['index'] = texs[r['index']]
imgs = compact('images', {t['source'] for t in g['textures']})
for t in g['textures']:
    t['extensions'] = {'EXT_texture_webp': {'source': imgs[t.pop('source')]}}
accs = compact('accessors', {i for p in prims for i in [p.get('indices'), *p['attributes'].values()] if i is not None})
for p in prims:
    if 'indices' in p:
        p['indices'] = accs[p['indices']]
    p['attributes'] = {k: accs[v] for k, v in p['attributes'].items()}

out, views = bytearray(), []


def put(data, extra):
    while len(out) % 4:
        out.append(0)
    views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(data), **extra})
    out.extend(data)
    return len(views) - 1


SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
COMPS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
for a in g['accessors']:
    bv, item = g['bufferViews'][a['bufferView']], SIZE[a['componentType']] * COMPS[a['type']]
    data, off, stride = view(a['bufferView']), a.pop('byteOffset', 0), bv.get('byteStride', item)
    packed = b''.join(data[off + i * stride:off + i * stride + item] for i in range(a['count']))
    a['bufferView'] = put(packed, {'target': bv['target']} if 'target' in bv else {})
for im in g['images']:
    pic, f = Image.open(io.BytesIO(view(im['bufferView']))), io.BytesIO()
    pic.save(f, 'WEBP', quality=93, method=6, exact=True)
    im['mimeType'], im['bufferView'] = 'image/webp', put(f.getvalue(), {})
g['bufferViews'] = views
while len(out) % 4:
    out.append(0)
g['buffers'] = [{'byteLength': len(out)}]
g['extensionsUsed'] = sorted({*g.get('extensionsUsed', []), 'EXT_texture_webp'})
g['extensionsRequired'] = sorted({*g.get('extensionsRequired', []), 'EXT_texture_webp'})
head = json.dumps(g, separators=(',', ':')).encode()
head += b' ' * (-len(head) % 4)
with open(dst, 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(head) + len(out)))
    f.write(struct.pack('<I4s', len(head), b'JSON') + head + struct.pack('<I4s', len(out), b'BIN\0') + out)
print(f'{dst}: {len(raw) >> 10} KB -> {(28 + len(head) + len(out)) >> 10} KB')
