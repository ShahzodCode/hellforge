// Static geometry helpers: coherent rock displacement, metre-based UVs, and merging by material.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand } from '../core/state.js';
import { level } from '../core/quality.js';

const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const s = (t) => t * t * (3 - 2 * t), l = (a, b, t) => a + (b - a) * t;
  const u = s(x - ix), v = s(y - iy), w = s(z - iz);
  const c = (a, b, d) => hash(ix + a, iy + b, iz + d);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

// Moves vertices by a function of position, so duplicated corners stay welded.
export function roughen(geo, amount, freq) {
  const p = geo.attributes.position, seed = rand(0, 500);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = (k) => (noise3(x * freq + seed + k, y * freq + k, z * freq) - 0.5) * 1.4 + (noise3(x * freq * 2.7 + k, y * freq * 2.7 + seed, z * freq * 2.7) - 0.5) * 0.6;
    p.setXYZ(i, x + d(0) * amount, y + d(31) * amount, z + d(67) * amount);
  }
  geo.deleteAttribute('normal');
  const flat = geo.index ? geo.toNonIndexed() : geo;
  flat.computeVertexNormals();
  return flat;
}

export const slabGeo = (w, h, d) => roughen(new THREE.BoxGeometry(w, h, d, 5, Math.round(h / 1.4), 3), 0.55, 0.45);
export const rockGeo = (r, detail = 2) => roughen(new THREE.IcosahedronGeometry(r, level().flat ? detail - 1 : detail), r * 0.55, 1.6 / r);
export const blockGeo = (w, h, d, bevel = 0.07) => (level().flat ? new THREE.BoxGeometry(w, h, d)
  : new RoundedBoxGeometry(w, h, d, level().lite ? 1 : 2, Math.min(bevel, w / 3, h / 3, d / 3)));

// Stores normals and colours in bytes instead of floats: a third less memory to hold and to read
function packed(geo) {
  const pack = (name, Type, max) => {
    const from = geo.attributes[name], out = new Type(from.count * 4);
    for (let i = 0; i < from.count; i++) for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(THREE.MathUtils.clamp(from.getComponent(i, k), -1, 1) * max);
    if (max === 255) for (let i = 3; i < out.length; i += 4) out[i] = 255;
    geo.setAttribute(name, new THREE.BufferAttribute(out, 4, true));
  };
  pack('normal', Int8Array, 127);
  pack('color', Uint8Array, 255);
  return geo;
}
// For shapes that never change: the main-memory copy goes once the graphics card has it
function letGo(geo) {
  geo.computeBoundingSphere();
  for (const a of Object.values(geo.attributes)) a.onUpload(function () { this.array = null; });
}

// Projects each triangle along its dominant axis, `tile` metres per texture repeat.
function boxUV(geo, tile, ox, oy) {
  const p = geo.attributes.position, uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    b.cross(c);
    const x = Math.abs(b.x), y = Math.abs(b.y), z = Math.abs(b.z);
    for (let k = i; k < i + 3; k++) {
      const u = x > y && x > z ? p.getZ(k) : p.getX(k), v = y >= x && y >= z ? p.getZ(k) : p.getY(k);
      uv[k * 2] = u / tile + ox; uv[k * 2 + 1] = v / tile + oy;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// Deals the triangles of a merged shape out by their direction from the centre
function slices(geo, count) {
  if (count < 2) return [geo];
  const p = geo.attributes.position, lists = Array.from({ length: count }, () => []);
  for (let i = 0; i < p.count; i += 3) {
    const a = Math.atan2(p.getX(i) + p.getX(i + 1) + p.getX(i + 2), p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / (Math.PI * 2) + 0.5;
    lists[Math.min(count - 1, Math.floor(a * count))].push(i);
  }
  return lists.filter((l) => l.length).map((list) => {
    const out = new THREE.BufferGeometry();
    for (const [name, from] of Object.entries(geo.attributes)) {
      const n = from.itemSize * 3, arr = new Float32Array(list.length * n);
      list.forEach((i, k) => arr.set(from.array.subarray(i * from.itemSize, i * from.itemSize + n), k * n));
      out.setAttribute(name, new THREE.BufferAttribute(arr, from.itemSize));
    }
    return out;
  });
}

// Collects static pieces and turns them into one mesh per bucket.
export class StaticBatch {
  constructor() { this.buckets = new Map(); this.obj = new THREE.Object3D(); }

  // `place` receives an Object3D to position; `tint` multiplies the texture colour.
  add(bucket, geo, place, { tile = 4, tint = 1, randomUV = true, keepUV = false } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (!keepUV) boxUV(g, tile, randomUV ? Math.random() : 0.5, randomUV ? Math.random() : 0.5);
    this.obj.position.set(0, 0, 0); this.obj.rotation.set(0, 0, 0, 'XYZ'); this.obj.scale.setScalar(1);
    if (place) place(this.obj);
    this.obj.updateMatrix();
    g.applyMatrix4(this.obj.matrix);
    if (!g.attributes.color) {
      const col = new THREE.Color(tint === 1 ? 0xffffff : tint), n = g.attributes.position.count, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.toArray(arr, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    g.clearGroups();
    if (!this.buckets.has(bucket)) this.buckets.set(bucket, []);
    this.buckets.get(bucket).push(g);
  }

  // `bake` may recolour the merged geometry; `fixed` means its shape is never read again; `sectors` cuts it
  // like a cake, so the slices behind the camera are skipped
  flush(scene, materials, { noCast = [], order = {}, bake = null, fixed = false, sectors = 1 } = {}) {
    for (const [name, geos] of this.buckets) for (const geo of slices(mergeGeometries(geos), sectors)) {
      if (bake) bake(geo, name);
      if (fixed) letGo(packed(geo));
      const m = new THREE.Mesh(geo, materials[name]);
      m.name = `arena-${name}`;
      m.castShadow = !noCast.includes(name);
      m.receiveShadow = true;
      m.renderOrder = order[name] || 0; // near things first: later layers skip covered pixels
      scene.add(m);
    }
    this.buckets.clear();
  }
}

// Ring paving: wedge slabs with chamfered edges, small gaps and uneven settling. Tops never rise above y=0.
export function pavingGeo(rInner, rOuter, tile) {
  const pos = [], uvs = [], cols = [];
  const col = new THREE.Color();
  let r = rInner;
  while (r < rOuter) {
    const depth = Math.min(rand(2.2, 3.2), rOuter - r), n = Math.max(8, Math.round((r + depth / 2) * 2 * Math.PI / 3.4)), off = rand(0, 1);
    for (let k = 0; k < n; k++) {
      const split = Math.random() < 0.3 ? rand(0.35, 0.65) : 0;
      for (const [f0, f1] of split ? [[0, split], [split, 1]] : [[0, 1]]) {
        const step = (Math.PI * 2) / n, a0 = (k + off) * step, a1 = a0 + step;
        const g = 0.035, ch = 0.05, r0 = r + depth * f0 + g, r1 = r + depth * f1 - g;
        const drop = Math.random() < 0.2 ? rand(0.01, 0.03) : rand(0, 0.006);
        const ou = Math.random(), ov = Math.random(), rot = Math.floor(rand(0, 4)) * Math.PI / 2, c = Math.cos(rot), s = Math.sin(rot);
        col.setHSL(rand(0.045, 0.075), rand(0.05, 0.22), rand(0.62, 0.95));
        const segs = 3, P = (t, rad, inset, y) => {
          const a = a0 + (a1 - a0) * t, ga = (g + inset) / rad;
          const aa = Math.min(a1 - ga, Math.max(a0 + ga, a));
          return [Math.sin(aa) * rad, y, Math.cos(aa) * rad];
        };
        const tri = (...v) => { for (const q of v) { pos.push(...q); uvs.push((q[0] * c - q[2] * s) / tile + ou, (q[0] * s + q[2] * c) / tile + ov); cols.push(col.r, col.g, col.b); } };
        const quad = (A, B, C, D) => tri(A, B, C, A, C, D);
        const yT = -drop, yB = -0.12;
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs, t1 = (i + 1) / segs;
          quad(P(t0, r0 + ch, ch, yT), P(t0, r1 - ch, ch, yT), P(t1, r1 - ch, ch, yT), P(t1, r0 + ch, ch, yT));
          quad(P(t0, r1 - ch, ch, yT), P(t0, r1, 0, yB), P(t1, r1, 0, yB), P(t1, r1 - ch, ch, yT));
          quad(P(t1, r0 + ch, ch, yT), P(t1, r0, 0, yB), P(t0, r0, 0, yB), P(t0, r0 + ch, ch, yT));
        }
        quad(P(0, r0, 0, yB), P(0, r1, 0, yB), P(0, r1 - ch, ch, yT), P(0, r0 + ch, ch, yT));
        quad(P(1, r0 + ch, ch, yT), P(1, r1 - ch, ch, yT), P(1, r1, 0, yB), P(1, r0, 0, yB));
      }
    }
    r += depth;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}
