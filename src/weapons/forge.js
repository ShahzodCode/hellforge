// Guns built in code: the Harrow, the Siege Launcher and the Rail Lance. Barrel along -Z.
//
// The hands come from slayer_arms.glb and were animated to other guns, so handles sit where those have
// them: with `shotgun` clips the grip is near z 0.18 and the forend near -0.25, with `plasma` clips near
// 0.40 and -0.06. Each gun is modelled once; copies share its geometry.
import * as THREE from 'three';
import { G, clamp } from '../core/state.js';
import { surfaceMaterial } from '../core/quality.js';
import { StaticBatch, blockGeo } from '../world/geometry.js';
import { side, tube } from './gear.js';

const TILE = 0.3; // viewmodel units per texture repeat
const IRON = 0x9a9694, DARK = 0x4a4848, STEEL = 0xe4dfd8, HIDE = 0xa08a78;
const PUMP_TRAVEL = 0.09; // as in weapons.js
const ALONG = [Math.PI / 2, 0, 0], ACROSS = [0, 0, Math.PI / 2];
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

let shared = null;
function materials(glow) {
  const tex = G.world.textures;
  const surface = (maps, bump) => surfaceMaterial({ ...maps, normalScale: new THREE.Vector2(bump, bump), vertexColors: true, roughness: 1, metalness: 1 }, true);
  shared ??= { paint: surface(tex.paint, 0.6), iron: surface(tex.forged, 0.5), hide: surface(tex.hide, 1), blade: surface(tex.blade, 0.4), bone: surface(tex.bone, 0.5) };
  return { ...shared, glow: surfaceMaterial({ color: 0x120804, emissive: glow, emissiveIntensity: 1.4, roughness: 0.6 }, true) };
}

// Collects the pieces of one rigid part of a gun
class Part {
  constructor(name, mats) { this.name = name; this.mats = mats; this.batch = new StaticBatch(); }
  put(kind, geo, at = [0, 0, 0], rot = [0, 0, 0], tint = 1) {
    this.batch.add(kind, geo, (o) => { o.position.set(...at); o.rotation.set(...rot); }, { tile: TILE, tint });
    return this;
  }
  block(kind, size, at, rot, tint, bevel = 0.005) { return this.put(kind, blockGeo(...size, bevel), at, rot, tint); }
  // A cylinder along the barrel; `front` is its radius at the muzzle end
  rod(kind, r, len, at, tint, n = 24, front = r) { return this.put(kind, new THREE.CylinderGeometry(r, front, len, n), at, ALONG, tint); }
  bolt(x, y, z, r = 0.007) { return this.put('iron', new THREE.CylinderGeometry(r, r, 0.008, 6), [x, y, z], ACROSS, STEEL); }
  done(parent) {
    const g = new THREE.Group();
    g.name = this.name;
    this.batch.flush(g, this.mats);
    g.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.userData.glows = o.material === this.mats.glow; } });
    parent.add(g);
    return this;
  }
}

// Raked handle with a trigger and its guard; `z` is where the fingers close
function handle(p, z, y) {
  p.put('hide', new THREE.CapsuleGeometry(0.0205, 0.085, 6, 14), [0, y - 0.052, z + 0.012], [-0.42, 0, 0], HIDE);
  p.block('iron', [0.036, 0.014, 0.046], [0, y - 0.112, z + 0.04], [-0.42, 0, 0], DARK);
  p.put('iron', tube([[0, y - 0.004, z - 0.075], [0, y - 0.046, z - 0.066], [0, y - 0.05, z - 0.03], [0, y - 0.03, z - 0.008]], 0.0045, 18), [0, 0, 0], [0, 0, 0], IRON);
  p.put('iron', side([[0, 0], [0.01, 0], [0.004, -0.03], [-0.006, -0.028]], 0.009, 0.002), [0, y - 0.004, z - 0.04], [0, 0, 0], STEEL);
}

// ---------- Harrow: two six-sided barrels one above the other, clasped by ribs, a harpoon at its side
function modelHarrow(root, mats) {
  const BRONZE = 0x7a5a44, p = new Part('body', mats);
  for (const y of [0.088, 0.026]) {
    p.rod('iron', 0.029, 0.46, [0, y, -0.265], DARK, 6);
    p.rod('blade', 0.034, 0.03, [0, y, -0.488], IRON, 6);
    p.rod('glow', 0.021, 0.004, [0, y, -0.503], 1, 6);
  }
  p.block('iron', [0.018, 0.04, 0.42], [0, 0.057, -0.27], [0, 0, 0], IRON, 0.003);
  // Ribs of bone closing round the barrels
  for (const [z, r] of [[-0.40, 0.066], [-0.345, 0.069], [-0.12, 0.074]]) {
    p.put('bone', new THREE.TorusGeometry(r, 0.0085, 8, 22, Math.PI * 1.25), [0, 0.057, z], [0, 0, -Math.PI * 0.125], 0xe6d8c0);
  }
  // Receiver: hunched back, drawn out into a spur over the hand
  p.put('paint', side([[-0.075, -0.025], [-0.08, 0.095], [-0.04, 0.112], [0.03, 0.100], [0.09, 0.060], [0.19, 0.036], [0.215, 0.022], [0.17, 0.0], [0.10, -0.03]], 0.062, 0.010), [0, 0, 0], [0, 0, 0], BRONZE);
  p.put('iron', side([[-0.055, 0.0], [-0.055, 0.085], [0.02, 0.080], [0.07, 0.045], [0.06, 0.0]], 0.076, 0.005), [0, 0, 0], [0, 0, 0], DARK);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) p.block('glow', [0.004, 0.046 - i * 0.007, 0.008], [s * 0.0385, 0.046, -0.035 + i * 0.020], [0.35, 0, 0], 1, 0.001);
    p.bolt(s * 0.039, 0.010, -0.042).bolt(s * 0.039, 0.010, 0.045).bolt(s * 0.039, 0.074, -0.042);
  }
  p.put('bone', new THREE.ConeGeometry(0.011, 0.05, 7), [0, 0.148, -0.468], [-0.5, 0, 0], 0xe6d8c0); // front sight
  p.put('iron', side([[-0.05, 0.10], [-0.02, 0.124], [-0.01, 0.10]], 0.010, 0.002), [0, 0, 0], [0, 0, 0], STEEL);
  handle(p, 0.18, -0.005);
  // Rail and winch the harpoon runs on
  p.block('iron', [0.014, 0.022, 0.30], [0.050, 0.057, -0.28], [0, 0, 0], IRON, 0.003);
  p.put('iron', new THREE.CylinderGeometry(0.034, 0.034, 0.026, 20), [0.062, 0.055, -0.085], ACROSS, DARK);
  p.put('glow', new THREE.TorusGeometry(0.024, 0.0035, 6, 22), [0.076, 0.055, -0.085], [0, Math.PI / 2, 0]);
  p.done(root);

  const fore = new Part('fore', mats);
  fore.put('hide', side([[-0.335, -0.012], [-0.345, 0.012], [-0.165, 0.012], [-0.16, -0.016], [-0.19, -0.040], [-0.31, -0.036]], 0.066, 0.012), [0, 0, 0], [0, 0, 0], HIDE);
  for (const z of [-0.348, -0.158]) fore.block('iron', [0.074, 0.046, 0.013], [0, -0.008, z], [0, 0, 0], DARK, 0.003);
  fore.done(root);

  const spike = new Part('spike', mats);
  spike.rod('blade', 0.006, 0.34, [0.064, 0.057, -0.33], STEEL, 8);
  spike.put('blade', new THREE.ConeGeometry(0.017, 0.07, 4), [0.064, 0.057, -0.53], [-Math.PI / 2, 0, 0], STEEL);
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * Math.PI * 2 + 0.5;
    spike.put('blade', new THREE.ConeGeometry(0.005, 0.05, 5), [0.064 + Math.cos(a) * 0.017, 0.057 + Math.sin(a) * 0.017, -0.482], [Math.PI / 2 - Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55], IRON);
  }
  spike.done(root);
  return { muzzle: [0, 0.057, -0.51], lamp: [0.09, 0.08, -0.05] };
}

// ---------- Siege Launcher: a squat furnace kettle with a bell mouth, fed by a turning five-shell drum
const DRUM = { y: 0.062, z: 0.03, n: 5 };
function modelSiege(root, mats) {
  const SLAG = 0x8f6a5e, p = new Part('body', mats), y = DRUM.y;
  p.rod('iron', 0.060, 0.30, [0, y, -0.215], DARK, 8);
  p.rod('paint', 0.064, 0.12, [0, y, -0.40], SLAG, 8, 0.092); // bell
  p.put('iron', new THREE.TorusGeometry(0.088, 0.011, 8, 8), [0, y, -0.462], [0, 0, Math.PI / 8], IRON);
  p.rod('glow', 0.054, 0.004, [0, y, -0.455], 1, 8);
  for (const z of [-0.325, -0.225, -0.115]) p.rod('iron', 0.069, 0.022, [0, y, z], IRON, 8);
  // Cooling slots between the hoops, lit from inside
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) / 8 * Math.PI * 2;
    if (Math.sin(a) < -0.5) continue; // the hand is there
    for (const z of [-0.275, -0.17]) p.block('glow', [0.018, 0.004, 0.05], [Math.cos(a) * 0.0565, y + Math.sin(a) * 0.0565, z], [0, 0, a - Math.PI / 2], 1, 0.001);
  }
  p.block('iron', [0.05, 0.03, 0.23], [0, -0.006, -0.245], [0, 0, 0], DARK);
  p.put('hide', side([[-0.33, -0.014], [-0.335, 0.004], [-0.165, 0.004], [-0.165, -0.018], [-0.195, -0.040], [-0.305, -0.036]], 0.064, 0.012), [0, 0, 0], [0, 0, 0], HIDE);
  // Frame that carries the drum, and the breech block behind it
  p.block('iron', [0.036, 0.018, 0.22], [0, y + 0.092, 0.0], [0, 0, 0], DARK);
  p.put('iron', side([[-0.095, -0.03], [-0.095, 0.0], [0.115, 0.0], [0.13, -0.035], [0.05, -0.045]], 0.05, 0.005), [0, -0.012, 0], [0, 0, 0], DARK);
  p.put('paint', side([[0.095, -0.03], [0.095, 0.125], [0.125, 0.122], [0.17, 0.070], [0.215, 0.035], [0.215, 0.015], [0.17, -0.005]], 0.078, 0.012), [0, 0, 0], [0, 0, 0], SLAG);
  p.block('iron', [0.088, 0.034, 0.022], [0, 0.045, 0.145], [0, 0, 0], IRON);
  for (const s of [-1, 1]) {
    p.bolt(s * 0.042, 0.096, 0.112).bolt(s * 0.042, 0.01, 0.112);
    p.put('iron', side([[-0.105, 0.155], [-0.115, 0.20], [-0.098, 0.20], [-0.075, 0.155]], 0.009, 0.002), [s * 0.022, 0, 0], [0, 0, 0], STEEL); // forked sight
  }
  handle(p, 0.18, -0.012);
  p.done(root);

  const drum = new Part('drum', mats);
  drum.rod('iron', 0.040, 0.15, [0, 0, 0], DARK, 20);
  for (let k = 0; k < DRUM.n; k++) {
    const a = k / DRUM.n * Math.PI * 2 + Math.PI / 2, x = Math.cos(a) * 0.052, v = Math.sin(a) * 0.052;
    drum.rod('paint', 0.030, 0.128, [x, v, 0], SLAG, 16);
    drum.rod('iron', 0.032, 0.014, [x, v, -0.05], STEEL, 16).rod('iron', 0.032, 0.014, [x, v, 0.05], IRON, 16);
    drum.rod('glow', 0.013, 0.134, [x, v, 0], 1, 10);
  }
  drum.done(root);
  root.getObjectByName('drum').position.set(0, DRUM.y, DRUM.z);
  return { muzzle: [0, DRUM.y, -0.48], lamp: [0.09, 0.12, 0.02] };
}

// ---------- Rail Lance: two long blades like a tuning fork, with charged shards hanging between them
function modelLance(root, mats) {
  const PALE = 0xc9d2da, p = new Part('body', mats), y = 0.035;
  p.put('iron', side([[-0.13, -0.035], [-0.15, 0.03], [-0.10, 0.085], [0.10, 0.095], [0.30, 0.075], [0.40, 0.045], [0.41, 0.0], [0.30, -0.035]], 0.066, 0.010), [0, 0, 0], [0, 0, 0], PALE);
  p.put('iron', side([[-0.16, -0.045], [-0.16, -0.01], [0.33, -0.01], [0.36, -0.05], [0.20, -0.055]], 0.054, 0.006), [0, 0, 0], [0, 0, 0], DARK);
  p.put('hide', side([[-0.135, -0.05], [-0.13, -0.03], [0.045, -0.03], [0.05, -0.05], [0.02, -0.066], [-0.105, -0.064]], 0.056, 0.008), [0, 0, 0], [0, 0, 0], HIDE);
  // Vertebrae along the back, each with a lit seam
  for (let i = 0; i < 6; i++) {
    p.block('iron', [0.040, 0.030, 0.026], [0, 0.094 - i * 0.004, -0.055 + i * 0.052], [0.12, 0, 0], i % 2 ? IRON : DARK, 0.004);
    if (i < 5) p.block('glow', [0.026, 0.014, 0.010], [0, 0.092 - i * 0.004, -0.029 + i * 0.052], [0, 0, 0], 1, 0.001);
  }
  // Ring the blades grow from
  p.put('iron', new THREE.TorusGeometry(0.056, 0.014, 10, 26), [0, y, -0.165], [0, 0, 0], IRON);
  p.put('glow', new THREE.TorusGeometry(0.042, 0.004, 6, 26), [0, y, -0.178]);
  for (const s of [-1, 1]) {
    p.put('glow', side([[-0.08, 0.036], [-0.08, 0.044], [0.27, 0.034], [0.27, 0.028]], 0.003, 0.0008), [s * 0.0345, 0, 0]);
    p.bolt(s * 0.035, 0.0, -0.09).bolt(s * 0.035, 0.0, 0.26).bolt(s * 0.035, 0.066, 0.12);
  }
  // Open shoulder stock
  p.put('iron', tube([[0, 0.05, 0.38], [0, 0.055, 0.50], [0, -0.01, 0.525], [0, -0.06, 0.50], [0, -0.03, 0.39]], 0.011, 30), [0, 0, 0], [0, 0, 0], DARK);
  handle(p, 0.39, -0.028);
  p.done(root);

  for (const s of [-1, 1]) {
    const b = new Part(s < 0 ? 'railL' : 'railR', mats);
    b.put('iron', side([[-0.15, -0.034], [-0.15, 0.034], [-0.42, 0.030], [-0.66, 0.006], [-0.67, -0.010], [-0.50, -0.022]], 0.013, 0.003), [s * 0.031, y, 0], [0, 0, 0], STEEL);
    b.put('iron', side([[-0.15, -0.018], [-0.15, 0.018], [-0.36, 0.013], [-0.36, -0.013]], 0.008, 0.002), [s * 0.041, y, 0], [0, 0, 0], DARK);
    b.put('glow', side([[-0.20, -0.003], [-0.20, 0.003], [-0.60, 0.002], [-0.60, -0.002]], 0.002, 0.0006), [s * 0.0235, y, 0]);
    b.done(root);
  }
  const shards = new Part('shards', mats);
  for (let i = 0; i < 4; i++) shards.put('glow', new THREE.OctahedronGeometry(0.013 - i * 0.0015, 0).scale(0.8, 1.5, 1), [0, 0, i * -0.105], [0, i * 0.7, 0]);
  shards.done(root);
  root.getObjectByName('shards').position.set(0, y, -0.235);
  return { muzzle: [0, y, -0.68], lamp: [0.06, 0.09, -0.12] };
}

// ---------- Moving parts. `t` is seconds since the last shot
const MOVES = {
  siege(find) {
    const drum = find('drum');
    return (t) => { drum.rotation.z = smooth((t - 0.22) / 0.36) * Math.PI * 2 / DRUM.n; };
  },
  // The blades spring apart and close again as the next shot charges, so the gun shows when it is ready
  lance(find) {
    const l = find('railL'), r = find('railR'), shards = find('shards');
    return (t, interval) => {
      const charge = smooth(t / interval), gap = (1 - charge) * 0.02 * smooth(t / 0.05 + 0.4);
      l.position.x = -gap; r.position.x = gap;
      shards.scale.setScalar(0.25 + 0.75 * charge);
      shards.rotation.z = G.time * 0.8;
    };
  },
};

const BUILD = {
  harrow: { model: modelHarrow, glow: 0xff9a1e, power: [1.1, 5] },
  siege: { model: modelSiege, glow: 0xff3a0a, power: [1.5, 6] },
  lance: { model: modelLance, glow: 0x58d8ff, power: [1.6, 6] },
};
export const isForged = (name) => name in BUILD;

const protos = {};
// Same interface as fitModel() in models.js, plus `cycle(t, interval)` for parts that move by themselves
// and `spike(on)`, which shows the Harrow's harpoon in its rail.
export function buildForged(name) {
  const cfg = BUILD[name];
  if (!protos[name]) {
    const root = new THREE.Group();
    protos[name] = { root, ...cfg.model(root, materials(cfg.glow)) };
  }
  const proto = protos[name], group = proto.root.clone(), find = (n) => group.getObjectByName(n);
  const lit = [];
  group.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; if (o.userData.glows) lit.push(o); } });
  const muzzle = new THREE.Object3D();
  muzzle.position.set(...proto.muzzle);
  group.add(muzzle);
  const fore = find('fore'), spike = find('spike'), [idle, hot] = cfg.power;
  return {
    group, muzzle, lamp: new THREE.Vector3(...proto.lamp),
    glow(t) { for (const o of lit) o.material.emissiveIntensity = idle + (hot - idle) * t; },
    slide(t) { fore?.position.set(0, 0, PUMP_TRAVEL * t); },
    setPart(v) { fore?.position.copy(v); },
    cycle: MOVES[name]?.(find),
    spike(on) { if (spike) spike.visible = on; },
  };
}
