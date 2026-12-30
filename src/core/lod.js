// Simpler versions of a model's triangles for shadows and for things far away.
//
// Vertices that fall in the same small cell are merged into one of them, and triangles that collapse are
// dropped. The result is only another list of indices, stored behind the full one in the same buffer, so
// it needs no extra vertices and works with skinned models. A mesh picks a list just before it is drawn.
import * as THREE from 'three';

function cluster(geo, cell, uvCell) {
  const { index, attributes: { position: p, uv } } = geo;
  const ids = new Map(), remap = new Uint32Array(p.count), out = [], seen = new Set();
  const q = (v, c) => Math.round(v / c);
  for (let i = 0; i < p.count; i++) {
    let key = `${q(p.getX(i), cell)},${q(p.getY(i), cell)},${q(p.getZ(i), cell)}`;
    if (uvCell && uv) key += `,${q(uv.getX(i), uvCell)},${q(uv.getY(i), uvCell)}`; // keep texture seams apart
    if (!ids.has(key)) ids.set(key, i);
    remap[i] = ids.get(key);
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = remap[index.getX(i)], b = remap[index.getX(i + 1)], c = remap[index.getX(i + 2)];
    if (a === b || b === c || a === c) continue;
    const lo = Math.min(a, b, c), key = a === lo ? `${a},${b},${c}` : b === lo ? `${b},${c},${a}` : `${c},${a},${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a, b, c);
  }
  return out;
}

// `cell` is the size of the merged detail in the file's units. `uvCell` is the same on the texture: small for
// textures made of many little patches, where merging points of two patches would smear their colours
export function addLods(geo, cell, uvCell = 0.12) {
  if (geo.userData.lod || !geo.index) return;
  const full = Array.from(geo.index.array), low = cluster(geo, cell, uvCell), shadow = cluster(geo, cell * 1.6, 0);
  geo.setIndex([...[full, low, shadow].flatMap((l) => l)]);
  geo.userData.lod = {
    full: [0, full.length], low: [full.length, low.length], shadow: [full.length + low.length, shadow.length], none: [0, 0],
  };
  geo.setDrawRange(0, full.length);
}

// Same for a whole model; `share` is the merged detail as a fraction of the model's size, because
// files differ in units. Meshes for which `keep` is true stay as they are
export function addModelLods(root, share, uvCell, keep) {
  const box = new THREE.Box3(), meshes = [];
  root.traverse((o) => { if (o.isMesh && !meshes.includes(o)) meshes.push(o); });
  for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); }
  const size = box.getSize(new THREE.Vector3()), cell = Math.max(size.x, size.y, size.z) * share;
  for (const m of meshes) if (!keep?.(m)) addLods(m.geometry, cell, uvCell);
  return cell;
}

const use = (o, name) => { const l = o.geometry.userData.lod[name]; o.geometry.setDrawRange(l[0], l[1]); };

export function simpleShadow(mesh) {
  if (!mesh.geometry.userData.lod) return;
  mesh.onBeforeShadow = () => use(mesh, 'shadow');
  mesh.onAfterShadow = () => use(mesh, 'full');
}

// Draws the simple version beyond `distance` metres (0: always)
export function simpleBeyond(mesh, distance) {
  if (!mesh.geometry.userData.lod) return;
  const at = new THREE.Vector3(), d2 = distance * distance;
  mesh.onBeforeRender = (r, s, camera) => {
    if (at.setFromMatrixPosition(mesh.matrixWorld).distanceToSquared(camera.position) >= d2) use(mesh, 'low');
  };
  mesh.onAfterRender = () => use(mesh, 'full');
}

// Casts a shadow but is never seen itself
export function shadowOnly(mesh) {
  if (!mesh.geometry.userData.lod) return; // its material must then draw nothing
  mesh.onBeforeRender = () => use(mesh, 'none');
  mesh.onAfterRender = () => use(mesh, 'full');
}
