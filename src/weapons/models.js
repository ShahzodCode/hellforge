// First-person viewmodels: procedural low-poly fallbacks, plus fitting for loaded glTF models.
import * as THREE from 'three';
import { level } from '../core/quality.js';
import { addLods, simpleBeyond } from '../core/lod.js';
import { loadModel } from '../core/assets.js';
import { DEFS } from './defs.js';
import { buildForged } from './forge.js';

// A copy of any gun, for the body and for other players. `prepare` gets the plain model first.
export async function loadGun(name, prepare) {
  const cfg = DEFS[name].model;
  if (!cfg) {
    const built = buildForged(name);
    prepare?.(built.group);
    return built;
  }
  const scene = await loadModel(cfg.url);
  prepare?.(scene);
  return fitModel(scene, cfg);
}

const FORWARD_YAW = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': Math.PI, '-z': 0 };

// Moves the connected pieces of `mesh` that lie fully inside [from, to] along the file's barrel
// axis into their own mesh, so they can slide independently. Vertex buffers are shared.
// `height` optionally also limits the piece's extent along the file's y axis.
const splits = new WeakMap(); // geometry -> finished splits; the title character carries the same guns
function detachPart(mesh, axis, from, to, height = [-Infinity, Infinity]) {
  const source = mesh.geometry, key = [axis, from, to, ...height].join();
  if (!splits.has(source)) splits.set(source, {});
  const done = splits.get(source)[key] ??= splitGeometry(source, axis, from, to, height);
  if (!done.moved) return null;
  const part = new THREE.Mesh(done.moved, mesh.material);
  part.frustumCulled = false;
  mesh.geometry = done.kept;
  mesh.add(part);
  return part;
}

function splitGeometry(geometry, axis, from, to, height) {
  const { index, attributes: { position: pos } } = geometry;
  const parent = Int32Array.from({ length: pos.count }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const seen = new Map(); // weld vertices split by UV seams
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    if (seen.has(key)) parent[find(i)] = find(seen.get(key)); else seen.set(key, i);
  }
  for (let i = 0; i < index.count; i += 3) {
    const r = find(index.getX(i));
    parent[find(index.getX(i + 1))] = r;
    parent[find(index.getX(i + 2))] = r;
  }
  const lo = new Map(), hi = new Map(), low = new Map(), high = new Map();
  for (let i = 0; i < pos.count; i++) {
    const r = find(i), v = pos.getComponent(i, axis);
    lo.set(r, Math.min(lo.get(r) ?? Infinity, v));
    hi.set(r, Math.max(hi.get(r) ?? -Infinity, v));
    low.set(r, Math.min(low.get(r) ?? Infinity, pos.getY(i)));
    high.set(r, Math.max(high.get(r) ?? -Infinity, pos.getY(i)));
  }
  const kept = [], moved = [];
  for (let i = 0; i < index.count; i += 3) {
    const r = find(index.getX(i));
    const inside = lo.get(r) >= from && hi.get(r) <= to && low.get(r) >= height[0] && high.get(r) <= height[1];
    (inside ? moved : kept).push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  if (!moved.length) return {};
  const withIndex = (list) => {
    const g = new THREE.BufferGeometry();
    for (const k in geometry.attributes) g.setAttribute(k, geometry.attributes[k]);
    g.setIndex(list);
    return g;
  };
  return { kept: withIndex(kept), moved: withIndex(moved) };
}

// Wraps a loaded model so it matches the procedural viewmodels: barrel along -Z, centered,
// scaled to `cfg.length`, with a muzzle marker. Returns { group, muzzle, glow, slide }:
// glow(k) drives the emissive accents, slide(k) moves the animated part back (both 0..1), and
// setPart(v) places the hand-worked part (magazine, else the slide) at a gun-space offset.
export function fitModel(scene, cfg) {
  const hidden = new Set(cfg.hide || []);
  const forward = cfg.forward || '-z';
  const accents = [];
  let part = null, mag = null;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.some((mt) => hidden.has(mt.name))) { o.visible = false; return; }
    o.frustumCulled = false; // viewmodel sits right at the near plane
    for (const mt of mats) {
      if (mt.opacity <= 0.01) o.visible = false;
      const look = { ...cfg.look?.all, ...cfg.look?.[mt.name] };
      mt.setLook?.(look);
      if (look.heatRect || mt.emissiveMap) accents.push(mt);
    }
  });
  if (cfg.slide) {
    const axis = 'xyz'.indexOf(forward[1]);
    let host = null;
    scene.traverse((o) => { if (o.isMesh && o.material.name === cfg.slide.material) host = o; });
    part = host && detachPart(host, axis, cfg.slide.from, cfg.slide.to);
    if (part) part.userData = { axis, dir: forward[0] === '+' ? -1 : 1 };
  }

  if (cfg.mag) {
    let host = null;
    scene.traverse((o) => { if (o.isMesh && o.material.name === cfg.mag.material && o.visible) host ||= o; });
    mag = host && detachPart(host, 'xyz'.indexOf(forward[1]), cfg.mag.from, cfg.mag.to, cfg.mag.height);
  }

  // Detail under half a percent of the gun's length is merged in its shadow, and always on MICROWAVE
  scene.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    o.geometry.computeBoundingBox();
    addLods(o.geometry, o.geometry.boundingBox.getSize(new THREE.Vector3()).length() * 0.005);
    if (level().flat) simpleBeyond(o, 0);
  });

  const pivot = new THREE.Group();
  scene.rotation.y = FORWARD_YAW[forward];
  pivot.add(scene);
  pivot.updateMatrixWorld(true);

  // Bounds from visible meshes only, so hidden attachments don't skew the fit
  const box = new THREE.Box3();
  scene.traverse((o) => { if (o.isMesh && o.visible) box.expandByObject(o); });
  const size = box.getSize(new THREE.Vector3());
  const k = cfg.length / size.z;
  scene.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-k);
  scene.scale.setScalar(k);

  // Muzzle from bounds fractions (z=0 is the front of the gun)
  const at = ([x, y, z]) => new THREE.Vector3((x - 0.5) * size.x, (y - 0.5) * size.y, (z - 0.5) * size.z).multiplyScalar(k);
  const muzzle = new THREE.Object3D();
  muzzle.position.copy(at(cfg.muzzle || [0.5, 0.7, 0]));
  muzzle.position.z -= 0.005;
  pivot.add(muzzle);

  // Gun-space offsets -> the moving part's own file units
  const worked = mag || part;
  const toFile = new THREE.Matrix3();
  if (worked) {
    pivot.updateMatrixWorld(true);
    toFile.setFromMatrix4(worked.parent.matrixWorld).invert();
  }

  const tint = new THREE.Color(cfg.glow?.color ?? 0xffffff);
  const [idle, hot] = cfg.glow?.power || [1, 2];
  return {
    group: pivot,
    muzzle,
    lamp: cfg.lamp ? at(cfg.lamp) : null,
    glow(t) {
      const power = idle + (hot - idle) * t;
      for (const mt of accents) {
        if (mt.emissiveMap) { mt.emissive.copy(tint); mt.emissiveIntensity = power; }
        else mt.sg.sgHeat.value.copy(tint).multiplyScalar(power);
      }
    },
    slide(t) {
      if (part) part.position.setComponent(part.userData.axis, part.userData.dir * cfg.slide.travel * t);
    },
    setPart(v) { if (worked) worked.position.copy(v).applyMatrix3(toFile); },
  };
}

// Soft star with a hot core, drawn once and tinted per weapon.
export function buildFlash() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.translate(64, 64);
  x.globalCompositeOperation = 'lighter';
  const glow = (r, stops) => {
    const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
    stops.forEach(([o, a]) => g.addColorStop(o, `rgba(255,255,255,${a})`));
    return g;
  };
  x.fillStyle = glow(62, [[0, 0.55], [0.35, 0.16], [1, 0]]);
  x.fillRect(-64, -64, 128, 128);
  x.fillStyle = glow(62, [[0, 1], [0.5, 0.5], [1, 0]]);
  for (let i = 0; i < 6; i++) {
    const len = i % 2 ? 40 : 61;
    x.rotate(Math.PI / 3);
    x.beginPath(); x.moveTo(-6, 0); x.quadraticCurveTo(-1, len * 0.4, 0, len); x.quadraticCurveTo(1, len * 0.4, 6, 0); x.fill();
  }
  x.fillStyle = glow(20, [[0, 1], [0.5, 0.8], [1, 0]]);
  x.fillRect(-20, -20, 40, 40);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const flash = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1, 1);
  flash.add(new THREE.Mesh(geo, mat)); // faces the camera
  flash.visible = false;
  return { group: flash, mat };
}

function m(color, emissive, ei = 1.5) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, flatShading: true,
    emissive: emissive || 0, emissiveIntensity: emissive ? ei : 0 });
}
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  return mesh;
}
function cyl(r, len, mat, x, y, z, seg = 8) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  return mesh;
}

export function buildScattergun() {
  const g = new THREE.Group();
  const metal = m(0x77706a), dark = m(0x3e3a38), glow = m(0x331100, 0xff7a1a, 2.5), wood = m(0x8a5634);
  g.add(box(0.13, 0.13, 0.5, metal, 0, 0, -0.1));
  g.add(cyl(0.028, 0.52, dark, -0.032, 0.035, -0.4), cyl(0.028, 0.52, dark, 0.032, 0.035, -0.4));
  g.add(box(0.11, 0.07, 0.22, wood, 0, -0.035, -0.36));
  g.add(box(0.08, 0.2, 0.1, wood, 0, -0.12, 0.1).rotateX(0.35));
  g.add(box(0.015, 0.02, 0.32, glow, 0.068, 0.02, -0.1), box(0.015, 0.02, 0.32, glow, -0.068, 0.02, -0.1));
  g.add(box(0.05, 0.03, 0.08, glow, 0, 0.08, 0.02));
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.035, -0.68);
  g.add(muzzle);
  return { group: g, muzzle, glow: (t) => { glow.emissiveIntensity = 1 + t * 2; }, slide() {}, setPart() {} };
}

export function buildPulse() {
  const g = new THREE.Group();
  const metal = m(0x66737c), dark = m(0x353c42), glow = m(0x1a0a33, 0xa070ff, 2.5);
  g.add(box(0.1, 0.14, 0.62, metal, 0, 0, -0.12));
  g.add(cyl(0.025, 0.45, dark, 0, 0.02, -0.55));
  for (let i = 0; i < 4; i++) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 5, 10), glow);
    coil.position.set(0, 0.02, -0.4 - i * 0.07);
    g.add(coil);
  }
  g.add(box(0.06, 0.16, 0.09, dark, 0, -0.14, -0.05).rotateX(-0.2));
  g.add(box(0.07, 0.18, 0.08, metal, 0, -0.12, 0.12).rotateX(0.3));
  g.add(box(0.04, 0.05, 0.16, dark, 0, 0.1, -0.1));
  g.add(box(0.012, 0.02, 0.5, glow, 0.052, 0.03, -0.12));
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, -0.8);
  g.add(muzzle);
  return { group: g, muzzle, glow: (t) => { glow.emissiveIntensity = 1 + t * 2; }, slide() {}, setPart() {} };
}
