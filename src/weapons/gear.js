// The Ripper: a heavy chainsaw built in code. Bar along -Z, origin in the middle of the engine.
// The hands that hold it come from slayer_arms.glb (see player/character.js). REAR and FRONT are the
// handle centrelines the fingers were closed on; scripts/blender/slayer_clips.py repeats them.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { surfaceMaterial } from '../core/quality.js';
import { StaticBatch, blockGeo } from '../world/geometry.js';

const REAR = [[0, 0.075, 0.165], [0, -0.035, 0.315]];
const FRONT = [[-0.125, -0.07, -0.03], [-0.125, 0.10, -0.045], [-0.085, 0.165, -0.05], [0.075, 0.165, -0.05], [0.115, 0.11, -0.04]];

const IRON = 0x9a9694, DARK = 0x4a4848, STEEL = 0xf0ebe4;
const TILE = 0.3;             // viewmodel units per texture repeat
const BAR = { x: 0.03, r: 0.07, back: 0, nose: -0.80 }; // guide bar: half height, and z of both end centres
const CHAIN_R = BAR.r + 0.008, LINKS = 66;

function sawMaterials(plane) {
  const tex = G.world.textures;
  const surface = (maps, bump, more) => surfaceMaterial({ ...maps, normalScale: new THREE.Vector2(bump, bump), vertexColors: true, roughness: 1, metalness: 1, ...more }, true);
  const cut = { clippingPlanes: [plane] }; // these parts vanish where they are inside an enemy
  return {
    paint: surface(tex.paint, 0.6),
    iron: surface(tex.forged, 0.5),
    hide: surface(tex.hide, 1),
    blade: surface(tex.blade, 0.4, cut),
    chain: surface(tex.forged, 0.4, cut),
    ember: surfaceMaterial({ color: 0x1c0600, emissive: 0xff3c06, emissiveIntensity: 1.2, roughness: 0.6 }, true),
  };
}

// Side profile given as [z, y] points, extruded across X.
export function side(points, width, bevel = 0.006, holes = []) {
  const s = points instanceof THREE.Shape ? points : new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  s.holes.push(...holes);
  const depth = Math.max(0.001, width - bevel * 2);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 14 })
    .translate(0, 0, -depth / 2).rotateY(-Math.PI / 2);
}

export const tube = (points, r, segs = 40) => new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.35), segs, r, 12);
const hole = (z, y, r) => new THREE.Path().absarc(z, y, r, 0, Math.PI * 2, true);

// One link pair: side plates and rivets, and a raked cutter on every third. Travels toward -Z on top.
function linkGeo(pitch, cutter) {
  const b = new StaticBatch(), put = (geo, at, rot, tint) => b.add('chain', geo, (o) => { o.position.set(...at); o.rotation.set(...rot); }, { tile: TILE, tint });
  for (const s of [-1, 1]) {
    put(blockGeo(0.005, 0.013, pitch * 1.12, 0.002), [s * 0.0085, 0, 0], [0, 0, 0], DARK);
    put(new THREE.CylinderGeometry(0.0038, 0.0038, 0.004, 8), [s * 0.012, 0, pitch * 0.25], [0, 0, Math.PI / 2], STEEL);
  }
  put(blockGeo(0.010, 0.012, pitch * 0.6, 0.002), [0, -0.001, 0], [0, 0, 0], IRON);
  if (cutter) {
    // Hooked tooth with a depth gauge ahead of it
    put(side([[0.016, 0.003], [0.017, 0.016], [-0.013, 0.033], [-0.006, 0.014], [-0.012, 0.003]], 0.019, 0.0018), [0, 0, 0], [0, 0, 0], STEEL);
  }
  const holder = new THREE.Group();
  b.flush(holder, { chain: null });
  return holder.children[0].geometry;
}

export function buildSaw() {
  // Everything beyond this plane (view space) is cut off, so the bar looks buried in the target
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e3);
  G.renderer.localClippingEnabled = true;
  const materials = sawMaterials(plane);
  const batch = new StaticBatch();
  const put = (kind, geo, at = [0, 0, 0], rot = [0, 0, 0], tint = 1) => batch.add(kind, geo, (o) => { o.position.set(...at); o.rotation.set(...rot); }, { tile: TILE, tint });
  const block = (kind, size, at, rot, tint, bevel = 0.005) => put(kind, blockGeo(...size, bevel), at, rot, tint);
  const X = [0, 0, Math.PI / 2]; // turns a cylinder's axis onto X
  const disc = (kind, r, w, at, tint, n = 28, r2 = r) => put(kind, new THREE.CylinderGeometry(r, r2, w, n), at, X, tint);
  const bolt = (x, y, z, r = 0.007) => disc('iron', r, 0.009, [x, y, z], STEEL, 6);

  // ---- Engine: iron crankcase below, painted cowl above
  put('iron', side([[-0.165, -0.075], [-0.15, -0.10], [0.13, -0.105], [0.17, -0.08], [0.17, 0.005], [-0.165, 0.005]], 0.15), [0, 0, 0], [0, 0, 0], DARK);
  put('paint', side([[-0.075, 0.0], [-0.085, 0.045], [-0.03, 0.098], [0.075, 0.112], [0.15, 0.085], [0.178, 0.03], [0.172, 0.0]], 0.166, 0.012));
  put('iron', side([[-0.06, 0.085], [-0.03, 0.106], [0.07, 0.120], [0.135, 0.097], [0.13, 0.085]], 0.05, 0.004), [0, 0, 0], [0, 0, 0], DARK); // spine plate
  for (const z of [-0.02, 0.03, 0.08]) block('iron', [0.062, 0.006, 0.012], [0, 0.114 + (z - 0.02) * 0.1, z], [-0.14, 0, 0], IRON, 0.002);
  put('paint', side([[-0.15, -0.085], [0.10, -0.092], [0.145, -0.07], [0.12, -0.045], [-0.14, -0.045]], 0.17, 0.008)); // belly guard
  // Cylinder head at the front: cooling fins, glowing a little between them
  block('ember', [0.10, 0.055, 0.05], [0, 0.04, -0.115], [0, 0, 0], 1, 0.002);
  for (let i = 0; i < 6; i++) block('iron', [0.142 - i * 0.004, 0.0065, 0.082], [0, 0.012 + i * 0.0125, -0.115], [0, 0, 0], i % 2 ? DARK : IRON, 0.002);
  disc('iron', 0.012, 0.03, [-0.05, 0.075, -0.125], STEEL, 6);

  // ---- Left side: recoil starter with raked vents
  disc('paint', 0.078, 0.022, [-0.088, -0.005, 0.06], 1, 32, 0.084);
  disc('iron', 0.062, 0.012, [-0.098, -0.005, 0.06], DARK, 32);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    block('iron', [0.007, 0.012, 0.042], [-0.104, -0.005 + Math.sin(a) * 0.036, 0.06 + Math.cos(a) * 0.036], [-a + 0.5, 0, 0], IRON, 0.002);
  }
  disc('iron', 0.018, 0.016, [-0.106, -0.005, 0.06], STEEL, 20);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6; bolt(-0.1, -0.005 + Math.sin(a) * 0.071, 0.06 + Math.cos(a) * 0.071, 0.006); }
  disc('iron', 0.02, 0.018, [-0.088, -0.055, -0.095], DARK, 12); // oil cap
  // ---- Right side: clutch cover clamping the bar, exhaust
  put('paint', side([[-0.155, -0.06], [-0.165, 0.0], [-0.135, 0.05], [0.0, 0.07], [0.075, 0.045], [0.09, -0.02], [0.05, -0.075], [-0.09, -0.082]], 0.03, 0.007), [0.092, 0, 0]);
  for (const z of [-0.105, -0.055]) disc('iron', 0.013, 0.016, [0.112, -0.005, z], STEEL, 6);
  for (let i = 0; i < 4; i++) block('iron', [0.008, 0.05, 0.007], [0.108, 0.0, 0.0 + i * 0.017], [0.35, 0, 0], DARK, 0.002);
  put('iron', tube([[0.06, 0.05, -0.13], [0.105, 0.065, -0.11], [0.118, 0.085, -0.03], [0.118, 0.10, 0.05]], 0.014, 24), [0, 0, 0], [0, 0, 0], DARK);
  put('ember', new THREE.CylinderGeometry(0.010, 0.010, 0.003, 14), [0.118, 0.1005, 0.0525], [Math.PI / 2 - 0.2, 0, 0]);

  // ---- Bucking spikes either side of the bar
  const claw = [[0.03, -0.012], [0.03, 0.012], [-0.012, 0.012], [-0.05, 0.03], [-0.03, -0.002], [-0.012, -0.012]];
  for (const s of [-1, 1]) for (const [y, a] of [[0.05, -0.25], [0.012, 0], [-0.028, 0.1], [-0.066, 0.3]]) {
    put('iron', side(claw, 0.011, 0.0025), [BAR.x + s * 0.026, y, -0.175], [a, 0, 0], STEEL);
  }
  block('iron', [0.075, 0.16, 0.02], [BAR.x, -0.008, -0.158], [0, 0, 0], DARK);

  // ---- Guide bar: thick, drilled, with a riveted spine
  const bar = new THREE.Shape();
  bar.moveTo(BAR.back, BAR.r); bar.lineTo(BAR.nose, BAR.r);
  bar.absarc(BAR.nose, 0, BAR.r, Math.PI / 2, Math.PI * 1.5, false);
  bar.lineTo(BAR.back, -BAR.r); bar.closePath();
  put('blade', side(bar, 0.013, 0.003, [hole(-0.77, 0, 0.016), hole(-0.66, 0.026, 0.011), hole(-0.66, -0.026, 0.011), hole(-0.58, 0.026, 0.011), hole(-0.58, -0.026, 0.011)]), [BAR.x, 0, 0]);
  for (const s of [-1, 1]) {
    put('blade', side([[-0.15, 0.030], [-0.46, 0.022], [-0.51, 0.0], [-0.46, -0.022], [-0.15, -0.030]], 0.007, 0.002), [BAR.x + s * 0.008, 0, 0], [0, 0, 0], 0x8a8582);
    for (const z of [-0.22, -0.31, -0.40, -0.47]) put('blade', new THREE.CylinderGeometry(0.0065, 0.0065, 0.008, 10), [BAR.x + s * 0.011, 0, z], X, STEEL);
  }

  // ---- Handles
  put('iron', tube(FRONT, 0.0135), [0, 0, 0], [0, 0, 0], DARK);
  const [, b, c, d] = FRONT;
  put('hide', new THREE.CylinderGeometry(0.017, 0.017, d[0] - c[0] - 0.02, 14), [(c[0] + d[0]) / 2, c[1], c[2]], X, 0xb09a88);
  disc('iron', 0.021, 0.03, [-0.105, -0.06, -0.03], IRON, 10);
  disc('iron', 0.021, 0.03, [0.105, 0.11, -0.04], IRON, 10);
  block('iron', [0.03, 0.03, 0.05], [0.095, 0.085, -0.04], [0, 0, 0], DARK);
  // Hand guard ahead of the front handle
  put('paint', side([[-0.012, 0], [-0.034, 0.075], [-0.022, 0.082], [0.004, 0.0]], 0.15, 0.004), [0, 0.105, -0.095]);
  put('iron', side([[-0.014, 0], [-0.037, 0.05], [-0.030, 0.052], [-0.004, 0]], 0.09, 0.002), [0, 0.112, -0.099], [0, 0, 0], DARK);
  // Rear handle: raked grip, throttle, and a loop closing it below
  const [p, q] = REAR, mid = p.map((v, i) => (v + q[i]) / 2), len = Math.hypot(q[1] - p[1], q[2] - p[2]);
  const rake = Math.atan2(q[1] - p[1], q[2] - p[2]);
  put('hide', new THREE.CapsuleGeometry(0.0175, len - 0.01, 6, 14), mid, [Math.PI / 2 - rake, 0, 0], 0xb09a88);
  put('paint', side([[0.135, 0.09], [0.175, 0.098], [0.20, 0.068], [0.18, 0.04], [0.135, 0.03]], 0.05, 0.008));
  put('iron', tube([[0, q[1] + 0.012, q[2] - 0.012], [0, -0.075, 0.325], [0, -0.095, 0.27], [0, -0.09, 0.15]], 0.0135, 28), [0, 0, 0], [0, 0, 0], DARK);
  put('iron', side([[0.0, 0.0], [0.012, 0.004], [0.020, -0.024], [0.010, -0.032]], 0.012, 0.002), [0, 0.028, 0.185], [0, 0, 0], STEEL);

  const group = new THREE.Group();
  batch.flush(group, materials);

  // ---- Chain: instances moved along the bar's outline
  const straight = BAR.back - BAR.nose, turn = Math.PI * CHAIN_R, loop = 2 * (straight + turn), pitch = loop / LINKS;
  const cutters = LINKS / 3;
  const plain = new THREE.InstancedMesh(linkGeo(pitch, false), materials.chain, LINKS - cutters);
  const sharp = new THREE.InstancedMesh(linkGeo(pitch, true), materials.chain, cutters);
  group.add(plain, sharp);
  for (const m of group.children) { m.frustumCulled = false; m.castShadow = m.receiveShadow = false; }
  const o = new THREE.Object3D();
  let travel = 0;
  function run(distance) {
    travel = (travel + distance) % loop;
    for (let i = 0, a = 0, b2 = 0; i < LINKS; i++) {
      let s = (i * pitch + travel) % loop;
      o.position.x = BAR.x;
      if (s < straight) { o.position.set(BAR.x, CHAIN_R, BAR.back - s); o.rotation.x = 0; }
      else if ((s -= straight) < turn) { const t = s / CHAIN_R; o.position.set(BAR.x, Math.cos(t) * CHAIN_R, BAR.nose - Math.sin(t) * CHAIN_R); o.rotation.x = -t; }
      else if ((s -= turn) < straight) { o.position.set(BAR.x, -CHAIN_R, BAR.nose + s); o.rotation.x = Math.PI; }
      else { const t = (s - straight) / CHAIN_R; o.position.set(BAR.x, -Math.cos(t) * CHAIN_R, BAR.back + Math.sin(t) * CHAIN_R); o.rotation.x = Math.PI - t; }
      o.updateMatrix();
      if (i % 3) plain.setMatrixAt(a++, o.matrix); else sharp.setMatrixAt(b2++, o.matrix);
    }
    plain.instanceMatrix.needsUpdate = sharp.instanceMatrix.needsUpdate = true;
  }
  run(0);

  return {
    group, run, toothPitch: pitch * 3,
    // Depth in front of the eye where the target's body starts; no argument shows the whole bar
    buryAt(depth = 1e3) { plane.constant = depth; },
    heat(k) { materials.ember.emissiveIntensity = 0.8 + k * 1.6; },
  };
}
