// Brute: a heavy furnace golem. Model, animation, AI and its shockwaves.
//
// Moves (e.move), each with a wind-up the player can read:
//   slam    close range: both fists come down and send out a ring you can jump over
//   charge  long range: runs in a nearly straight line; stuns itself if it hits a wall
//   leap    when the player stands on something it can't walk up; lands with a ring
import * as THREE from 'three';
import { G, rand, damp, clamp, team } from '../core/state.js';
import { rayWorld } from '../world/collision.js';
import { dropClimb } from '../player/climb.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { StaticBatch, blockGeo, rockGeo } from '../world/geometry.js';
import { level, surfaceMaterial } from '../core/quality.js';
import { burnIn, newBurn } from '../fx/entrance.js';

const SLAM = { range: 3.8, windup: 0.7, recover: 0.9, dmg: 24, radius: 7.5 };
const CHARGE = { min: 8, max: 26, windup: 0.75, speed: 17, time: 1.5, turn: 0.5, reach: 1.9, dmg: 30, stun: 2 };
const LEAP = { min: 5, max: 17, windup: 0.6, recover: 1.1, dmg: 24, radius: 6, rise: 1.6 };
const GRAVITY = 28;     // same as enemy gravity in enemies.js
const RING_SPEED = 15;
const RING_CLEAR = 0.8; // feet higher than this above the ring pass over it

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();

// ---------- Model ----------
let proto = null, baseMats = null, spare = null;

function buildProto() {
  const tex = G.world.textures;
  const surface = (maps, color) => surfaceMaterial({ ...maps, color, vertexColors: true, roughness: 1, metalness: 1 });
  baseMats = { rock: surface(tex.rock, 0x8d7b74), iron: surface(tex.iron, 0xb8a89c), bone: surface(tex.bone, 0xffffff) };
  const glow = surfaceMaterial({});
  const mats = { ...baseMats, glow };

  const root = new THREE.Group();
  const joint = (name, parent, x, y, z) => {
    const g = new THREE.Bone();
    g.name = name;
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  // Merges a joint's pieces into one mesh per material: [bucket, geometry, x, y, z, rx, ry, rz, sx, sy, sz]
  const fill = (group, pieces) => {
    const batch = new StaticBatch();
    for (const [kind, geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1] of pieces) {
      batch.add(kind, geo, (o) => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(sx, sy, sz); }, { tile: 1.6 });
    }
    batch.flush(group, mats, { noCast: ['glow'] });
  };

  const hips = joint('hips', root, 0, 1.25, 0);
  fill(hips, [
    ['rock', rockGeo(0.55), 0, 0.02, 0, 0, 0, 0, 1.15, 0.75, 0.9],
    ['iron', blockGeo(1.2, 0.24, 0.95), 0, 0.14, 0],
    ['iron', blockGeo(0.42, 0.6, 0.12), 0, -0.2, 0.48, -0.1],
  ]);

  const torso = joint('torso', hips, 0, 0.15, 0);
  const chest = [
    ['rock', rockGeo(0.85, 3), 0, 0.72, 0, 0, 0, 0, 1.2, 0.95, 0.85],
    ['rock', rockGeo(0.62), 0, 1.15, -0.32, 0, 0, 0, 1.45, 0.75, 0.9],
    // Furnace in the chest: molten core behind an iron grate
    ['glow', new THREE.IcosahedronGeometry(0.42, 2), 0, 0.68, 0.5, 0, 0, 0, 1, 1, 0.6],
    ['iron', blockGeo(1.05, 0.15, 0.2, 0.04), 0, 1.1, 0.7],
    ['iron', blockGeo(1.05, 0.15, 0.2, 0.04), 0, 0.26, 0.66],
    ['iron', blockGeo(0.15, 0.95, 0.2, 0.04), -0.5, 0.68, 0.68],
    ['iron', blockGeo(0.15, 0.95, 0.2, 0.04), 0.5, 0.68, 0.68],
  ];
  for (const x of [-0.25, 0, 0.25]) chest.push(['iron', blockGeo(0.07, 0.8, 0.07, 0.02), x, 0.68, 0.79]);
  // Chimney spikes along the back
  for (const [x, y, z, h] of [[-0.5, 1.45, -0.5, 0.6], [0, 1.6, -0.55, 0.8], [0.5, 1.45, -0.5, 0.6]]) {
    chest.push(['bone', new THREE.ConeGeometry(0.14, h, 8, 3), x, y, z, -0.7, 0, -x * 0.5]);
  }
  fill(torso, chest);

  const head = joint('head', torso, 0, 1.22, 0.55);
  fill(head, [
    ['rock', rockGeo(0.32), 0, 0.12, 0.04],
    ['iron', blockGeo(0.56, 0.16, 0.42, 0.05), 0, 0.3, 0.12, 0.15],
    ['iron', blockGeo(0.46, 0.18, 0.36, 0.05), 0, -0.1, 0.16, -0.1],
    ['glow', blockGeo(0.13, 0.06, 0.06, 0.02), -0.13, 0.15, 0.35, 0, 0, -0.25],
    ['glow', blockGeo(0.13, 0.06, 0.06, 0.02), 0.13, 0.15, 0.35, 0, 0, 0.25],
    ['bone', new THREE.ConeGeometry(0.08, 0.42, 8, 2), -0.27, 0.12, 0.3, 0.5, 0, 0.25],
    ['bone', new THREE.ConeGeometry(0.08, 0.42, 8, 2), 0.27, 0.12, 0.3, 0.5, 0, -0.25],
  ]);

  for (const [side, s] of [['L', -1], ['R', 1]]) {
    const arm = joint(`arm${side}`, torso, s * 1.08, 1.12, 0);
    fill(arm, [
      ['rock', rockGeo(0.42), 0, -0.05, 0],
      ['iron', blockGeo(0.78, 0.3, 0.86, 0.1), s * 0.08, 0.24, 0, 0, 0, -s * 0.3],
      ['bone', new THREE.ConeGeometry(0.11, 0.42, 8, 2), s * 0.26, 0.5, 0, 0, 0, -s * 0.45],
      ['rock', rockGeo(0.3), 0, -0.45, 0, 0, 0, 0, 1, 1.35, 1],
    ]);
    const fore = joint(`fore${side}`, arm, 0, -0.78, 0);
    fill(fore, [
      ['glow', new THREE.IcosahedronGeometry(0.2, 1), 0, 0, 0],
      ['rock', rockGeo(0.36), 0, -0.36, 0, 0, 0, 0, 1, 1.25, 1],
      ['iron', blockGeo(0.74, 0.2, 0.74), 0, -0.5, 0],
      ['rock', rockGeo(0.46), 0, -0.86, 0.04, 0, 0, 0, 1, 0.85, 1.05],
      ['iron', blockGeo(0.62, 0.24, 0.3), 0, -1.02, 0.34],
    ]);
    const leg = joint(`leg${side}`, hips, s * 0.42, -0.05, 0);
    fill(leg, [['rock', rockGeo(0.36), 0, -0.28, 0, 0, 0, 0, 1, 1.3, 1]]);
    const shin = joint(`shin${side}`, leg, 0, -0.58, 0);
    fill(shin, [
      ['iron', blockGeo(0.44, 0.3, 0.42, 0.08), 0, 0.0, 0.1],
      ['rock', rockGeo(0.32), 0, -0.26, 0, 0, 0, 0, 1, 1.15, 1],
      ['iron', blockGeo(0.58, 0.2, 0.78), 0, -0.52, 0.1],
    ]);
  }
  // One skinned mesh per material instead of about 25 loose parts: far fewer draw calls. Every
  // vertex follows exactly one joint.
  root.updateMatrixWorld(true);
  const bones = [], parts = {};
  root.traverse((o) => { if (o.isBone) bones.push(o); });
  bones.forEach((bone, i) => {
    for (const m of bone.children.filter((o) => o.isMesh)) {
      const geo = m.geometry.applyMatrix4(m.matrixWorld), n = geo.attributes.position.count;
      const index = new Uint8Array(n * 4), weight = new Uint8Array(n * 4);
      for (let k = 0; k < n; k++) { index[k * 4] = i; weight[k * 4] = 255; }
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true));
      (parts[m.name.replace('arena-', '')] ||= []).push(geo);
      bone.remove(m);
    }
  });
  const skeleton = new THREE.Skeleton(bones);
  for (const kind in parts) {
    const m = new THREE.SkinnedMesh(mergeGeometries(parts[kind]), mats[kind]);
    m.castShadow = kind !== 'glow';
    m.receiveShadow = true;
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.6, 0), 3.6); // room for every pose
    root.add(m);
    m.bind(skeleton);
  }
  root.userData.glow = glow;
  return root;
}

// Geometry is shared by every Brute; materials are per instance so each can flash on its own.
export function buildBrute(glowMat) {
  proto ||= buildProto();
  const root = SkeletonUtils.clone(proto);
  const own = new Map([[proto.userData.glow, glowMat]]);
  const mats = Object.values(baseMats).map((m) => { const c = m.clone(); own.set(m, c); return c; });
  root.traverse((o) => { if (o.isMesh) o.material = own.get(o.material); });
  const burn = level().lite ? null : newBurn();
  if (burn) for (const m of [...mats, glowMat]) {
    m.onBeforeCompile = (shader) => burnIn(shader, burn);
    m.customProgramCacheKey = () => 'burn-in';
  }
  const skeletons = new Set();
  root.traverse((o) => { if (o.isSkinnedMesh) skeletons.add(o.skeleton); });
  const j = {};
  for (const n of ['hips', 'torso', 'head', 'armL', 'armR', 'foreL', 'foreR', 'legL', 'legR', 'shinL', 'shinR']) j[n] = root.getObjectByName(n);
  return {
    root, mats, burn, joints: j, pose: { ...REST },
    headWorld(out) {
      j.head.updateWorldMatrix(true, false);
      return out.set(0, 0.12, 0.05).applyMatrix4(j.head.matrixWorld);
    },
    dispose() { for (const m of mats) m.dispose(); for (const s of skeletons) s.dispose(); },
  };
}

// Builds and draws one Brute under the arena during the title screen so its first spawn doesn't
// stutter. The spare is never disposed: its materials keep the compiled shaders alive.
export function warmUpBrute() {
  const glow = bruteGlow();
  spare = buildBrute(glow);
  spare.root.traverse((o) => { o.frustumCulled = false; });
  spare.root.position.y = -60;
  G.renderer.compileAsync(spare.root, G.camera, G.scene)
    .catch((err) => console.warn('[enemies] shader warm-up failed', err))
    .then(() => {
      G.scene.add(spare.root);
      setTimeout(() => G.scene.remove(spare.root), 500);
    });
}
export const bruteGlow = () => surfaceMaterial({ color: 0x441100, emissive: 0xff5a00, emissiveIntensity: 2, flatShading: true });

// ---------- Animation ----------
// Joint angles; arms and thighs swing forward with negative x, knees bend with positive x.
const REST = { hipY: 0, torso: 0.28, twist: 0, head: -0.2, armL: -0.15, armR: -0.15, spread: 0.18, foreL: -0.45, foreR: -0.45, legL: 0, legR: 0, shinL: 0.12, shinR: 0.12 };

export function animateBrute(e, dt) {
  const r = e.rig, j = r.joints, t = { ...REST };
  let rate = 12;
  const hs = Math.hypot(e.vel.x, e.vel.z);
  const before = Math.sin(e.walk);
  e.walk += dt * hs * (e.move === 'charge' ? 0.95 : 1.5);
  const sw = Math.sin(e.walk), amt = Math.min(1, hs / 3);

  if (e.state === 'spawn') {
    // Drags itself up, or unfolds inside the fire
    const pull = Math.sin(e.t * 13);
    Object.assign(t, { torso: 0.5, head: -0.45, armL: -1.5 + pull * 0.55, armR: -1.5 - pull * 0.55, foreL: -0.7, foreR: -0.7, legL: pull * 0.4, legR: -pull * 0.4, shinL: 0.4, shinR: 0.4 });
  } else if (e.state === 'stagger' || e.state === 'held') {
    Object.assign(t, { hipY: -0.42, torso: 0.75, head: 0.35 + Math.sin(G.time * 3) * 0.12, armL: -0.7, armR: -0.5, legL: -0.95, legR: 0.1, shinL: 1.3, shinR: 1.15 });
  } else if (e.move === 'slam') {
    // Up slowly, then down fast just before the hit
    const down = e.moveT < 0.13;
    Object.assign(t, down
      ? { hipY: -0.35, torso: 0.95, armL: -1.25, armR: -1.25, foreL: -0.1, foreR: -0.1, legL: -0.6, legR: -0.6, shinL: 0.95, shinR: 0.95 }
      : { torso: -0.22, head: 0.1, armL: -2.85, armR: -2.85, foreL: -0.5, foreR: -0.5, spread: 0.05 });
    rate = down ? 30 : 9;
  } else if (e.move === 'recover') {
    Object.assign(t, { hipY: -0.3, torso: 0.85, armL: -1.1, armR: -1.1, foreL: -0.1, foreR: -0.1, legL: -0.55, legR: -0.55, shinL: 0.9, shinR: 0.9 });
    rate = 7;
  } else if (e.move === 'brace' || e.move === 'crouch') {
    Object.assign(t, { hipY: -0.32, torso: 0.7 + Math.sin(G.time * 45) * 0.025, head: -0.6, armL: 0.6, armR: 0.6, foreL: -0.9, foreR: -0.9, legL: -0.6, legR: -0.4, shinL: 1, shinR: 0.9 });
  } else if (e.move === 'charge') {
    Object.assign(t, { hipY: -0.12 + Math.abs(sw) * 0.12, torso: 0.68, twist: sw * 0.12, head: -0.45, armL: -0.7 + sw * 0.5, armR: -0.7 - sw * 0.5, foreL: -1.3, foreR: -1.3,
      legL: sw * 0.95, legR: -sw * 0.95, shinL: 0.5 + sw * 0.4, shinR: 0.5 - sw * 0.4 });
    rate = 20;
  } else if (e.move === 'leap') {
    const falling = e.vel.y < 0;
    Object.assign(t, { torso: falling ? 0.35 : -0.05, armL: -2.7, armR: -2.7, foreL: -0.4, foreR: -0.4, legL: -0.7, legR: -0.35, shinL: 1.1, shinR: 0.9 });
  } else if (e.move === 'stunned') {
    Object.assign(t, { hipY: -0.18, torso: 0.45 + Math.sin(G.time * 5) * 0.08, twist: Math.sin(G.time * 3.4) * 0.15, head: 0.3, armL: 0.1, armR: 0.1, foreL: -0.15, foreR: -0.15, shinL: 0.4, shinR: 0.4, legL: -0.25, legR: -0.25 });
  } else {
    const k = amt;
    Object.assign(t, { hipY: Math.abs(Math.cos(e.walk)) * 0.07 * k, twist: sw * 0.13 * k, torso: 0.28 + Math.sin(G.time * 1.8) * 0.02,
      armL: -0.15 + -sw * 0.45 * k, armR: -0.15 + sw * 0.45 * k, legL: sw * 0.6 * k, legR: -sw * 0.6 * k,
      shinL: 0.12 + Math.max(0, sw) * 0.55 * k, shinR: 0.12 + Math.max(0, -sw) * 0.55 * k });
    rate = 16;
  }

  if (e.move === 'charge') G.fx.spark(_a.set(e.pos.x, e.pos.y + 0.15, e.pos.z), _b.set(rand(-2, 2), rand(1, 3), rand(-2, 2)), 0.5, 0.16, 0xff7a20, 4, 1.5);

  // Heavy footfalls
  if (e.grounded && hs > 1.5 && before * Math.sin(e.walk) < 0) {
    const near = 1 - clamp(e.pos.distanceTo(G.player.pos) / 18, 0, 1);
    if (near > 0) { G.sfx.stomp(e.pos); G.trauma = Math.max(G.trauma, near * 0.22); }
  }

  const p = r.pose;
  for (const k in t) p[k] = damp(p[k], t[k], rate, dt);
  j.hips.position.y = 1.25 + p.hipY;
  j.torso.rotation.set(p.torso, p.twist, 0);
  j.head.rotation.x = p.head;
  j.armL.rotation.set(p.armL, 0, -p.spread);
  j.armR.rotation.set(p.armR, 0, p.spread);
  j.foreL.rotation.x = p.foreL; j.foreR.rotation.x = p.foreR;
  j.legL.rotation.x = p.legL; j.legR.rotation.x = p.legR;
  j.shinL.rotation.x = p.shinL; j.shinR.rotation.x = p.shinR;
  if (e.state === 'held') { e.mesh.position.x += rand(-0.04, 0.04); e.mesh.position.z += rand(-0.04, 0.04); }

  // The furnace flares during wind-ups and gutters while stunned
  const windup = e.move === 'slam' || e.move === 'brace' || e.move === 'crouch';
  const heat = e.state !== 'active' || e.move === 'stunned' ? 0.6 : windup || e.move === 'charge' || e.move === 'leap' ? 7 : 2;
  e.handMat.emissiveIntensity = damp(e.handMat.emissiveIntensity, heat, 7, dt);

  // Hit flash > stagger pulse > burning, like the other enemies
  let cr = 0, cg = 0, cb = 0;
  if (e.flash > 0) { cr = 0.4; cg = 0.36; cb = 0.32; }
  else if (e.state === 'stagger') { const s = (Math.sin(G.time * 12) + 1) * 0.5; cr = 0.3 * (1 - s * 0.8); cg = 0.3 * (0.45 + s * 0.15); cb = 0.3 * s; }
  else if (e.burnT > 0) { const f = 0.2 + Math.random() * 0.12; cr = f; cg = f * 0.35; }
  for (const m of r.mats) m.emissive.setRGB(cr, cg, cb);
}

// ---------- AI ----------
function begin(e, move, t) { e.move = move; e.moveT = t; }

// Ran into a wall at full speed
export function crash(e) {
  _a.set(e.pos.x + Math.sin(e.facing), e.pos.y + 1.4, e.pos.z + Math.cos(e.facing));
  G.fx.burst(_a, 40, [0xffb060, 0x8a7a70, 0x554840], 9, 0.7, 0.16, 12);
  G.sfx.slam(e.pos);
  shake(e.pos, 0.5);
}

export function aiBrute(e, dt, p, enemies, rings) {
  const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, dy = p.pos.y - e.pos.y;
  const dist = Math.hypot(dx, dz) || 1, nx = dx / dist, nz = dz / dist;
  const [wx, wz] = enemies.heading(e, p, dt); // the way round, if something is in between
  e.cool -= dt;
  e.chargeCD -= dt;
  e.moveT -= dt;
  const stop = () => enemies.accelerate(e, 0, 0, 0, dt);
  const face = () => { e.facing = Math.atan2(dx, dz); };

  switch (e.move) {
    case 'slam':
      stop();
      if (e.moveT > 0.25) face();
      if (e.moveT <= 0) {
        _a.set(e.pos.x + Math.sin(e.facing) * 1.5, e.pos.y, e.pos.z + Math.cos(e.facing) * 1.5);
        rings.spawn(_a, SLAM.radius, SLAM.dmg);
        begin(e, 'recover', SLAM.recover);
      }
      return;

    case 'brace':
      stop();
      face();
      if (e.moveT <= 0) {
        e.dirX = nx; e.dirZ = nz;
        begin(e, 'charge', CHARGE.time);
        e.vel.x = nx * CHARGE.speed; e.vel.z = nz * CHARGE.speed;
      }
      return;

    case 'charge': {
      // The move just made lost most of its speed: it ran into something solid
      if (e.hitWall && Math.hypot(e.vel.x, e.vel.z) < CHARGE.speed * 0.7) {
        begin(e, 'stunned', CHARGE.stun);
        e.vel.x = -e.dirX * 3; e.vel.z = -e.dirZ * 3;
        enemies.cue(e, 'crash');
        return;
      }
      // Slight homing, only while the player is still ahead
      const ahead = e.dirX * nx + e.dirZ * nz;
      if (ahead > 0.3) {
        const cross = e.dirZ * nx - e.dirX * nz, turn = clamp(cross, -1, 1) * CHARGE.turn * dt;
        const c = Math.cos(turn), s = Math.sin(turn), ox = e.dirX;
        e.dirX = ox * c + e.dirZ * s; e.dirZ = e.dirZ * c - ox * s;
      }
      e.facing = Math.atan2(e.dirX, e.dirZ);
      e.vel.x = e.dirX * CHARGE.speed; e.vel.z = e.dirZ * CHARGE.speed;
      // Whoever is in the way, not only the one it was after
      const struck = team().find((q) => !q.dead && Math.hypot(q.pos.x - e.pos.x, q.pos.z - e.pos.z) < CHARGE.reach && q.pos.y - e.pos.y < 2.2 && q.pos.y - e.pos.y > -1.8);
      if (struck) {
        strikePlayer(struck, CHARGE.dmg, e.pos, e.dirX, e.dirZ, 17, 8);
        enemies.cue(e, 'thud');
        begin(e, 'recover', 0.7);
      } else if (e.moveT <= 0) begin(e, 'recover', 0.6);
      return;
    }

    case 'crouch':
      stop();
      face();
      if (e.moveT <= 0) {
        const up = Math.sqrt(2 * GRAVITY * (Math.max(0, dy) + LEAP.rise));
        const air = up / GRAVITY + Math.sqrt((2 * LEAP.rise) / GRAVITY);
        const speed = Math.max(0, dist - 1) / air;
        e.dirX = nx * speed; e.dirZ = nz * speed;
        e.vel.set(e.dirX, up, e.dirZ);
        e.grounded = false;
        begin(e, 'leap', 3);
        enemies.cue(e, 'leap');
      }
      return;

    case 'leap':
      if (e.grounded || e.moveT <= 0) {
        rings.spawn(e.pos, LEAP.radius, LEAP.dmg);
        begin(e, 'recover', LEAP.recover);
        e.vel.x = e.vel.z = 0;
        return;
      }
      // Reapplied every frame so it slides up and over a ledge it brushes against
      e.vel.x = e.dirX; e.vel.z = e.dirZ;
      return;

    case 'recover':
    case 'stunned':
      stop();
      if (e.moveT <= 0) { begin(e, 'walk', 0); e.cool = rand(0.7, 1.3); }
      return;
  }

  // ---- Walking: pick the next attack
  face();
  const unreachable = dy > 0.9 && p.grounded;
  if (e.cool <= 0 && e.grounded && !p.dead) {
    if (dist < SLAM.range && Math.abs(dy) < 2 && !unreachable) {
      begin(e, 'slam', SLAM.windup);
      enemies.cue(e, 'roar');
      return;
    }
    if (unreachable && dist > LEAP.min && dist < LEAP.max) {
      begin(e, 'crouch', LEAP.windup);
      enemies.cue(e, 'roar');
      return;
    }
    if (!unreachable && Math.abs(dy) < 2.2 && dist > CHARGE.min && dist < CHARGE.max && e.chargeCD <= 0) {
      _a.set(e.pos.x, e.pos.y + 1, e.pos.z);
      p.chest(_b);
      const len = _d.copy(_b).sub(_a).length();
      if (rayWorld(_a, _d.normalize(), len) >= len - 0.5) {
        begin(e, 'brace', CHARGE.windup);
        e.chargeCD = rand(5, 7);
        enemies.cue(e, 'roar');
        return;
      }
      e.chargeCD = 0.4;
    }
  }
  // Too close under a ledge to leap: back off to get a run-up
  const back = unreachable && dist < LEAP.min + 1 ? -1 : 1;
  const [sx, sz] = back < 0 ? enemies.steer(e, -nx, -nz, dt) : enemies.steer(e, wx, wz, dt);
  enemies.accelerate(e, sx, sz, back > 0 && dist < 2.2 && !e.way ? 0 : enemies.pace(e, dist), dt);
}

function shake(pos, amount) {
  const near = 1 - clamp(pos.distanceTo(G.player.pos) / 22, 0, 1);
  G.trauma = Math.min(1, G.trauma + amount * near);
}

// Hurts a player and throws them back. For another player, their own computer does it
export function strikePlayer(p, dmg, from, nx, nz, push, lift) {
  if (p.remote) { p.struck(dmg, from, nx, nz, push, lift); return; }
  if (p.dead || p.invuln > 0) return;
  p.damage(dmg, from);
  p.dashTime = 0;
  dropClimb(p); // knocked off the ledge
  p.vel.set(nx * push, lift, nz * push);
  p.grounded = false;
}

// ---------- Shockwaves ----------
// Rings that spread along the ground, for every player to dodge on their own screen. Being airborne when one passes avoids it, and so does cover.
export class Rings {
  constructor(scene) {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true).translate(0, 0.5, 0);
    const y = geo.attributes.position, col = new Float32Array(y.count * 3);
    for (let i = 0; i < y.count; i++) col.fill(y.getY(i) > 0.5 ? 0 : 1, i * 3, i * 3 + 3); // fades out at the top
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.pool = [];
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff7a20, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, r: 0, max: 1, dmg: 0, hit: false, live: false });
    }
    this.idx = 0;
  }

  spawn(pos, radius, dmg) {
    if (G.net?.host) G.net.tell('o', ...pos.toArray().map((v) => Math.round(v * 100) / 100), radius, dmg);
    const w = this.pool[this.idx++ % this.pool.length];
    w.mesh.position.copy(pos);
    w.mesh.position.y += 0.05;
    Object.assign(w, { r: 0, max: radius, dmg, hit: false, live: true });
    G.fx.burst(_a.copy(pos).setY(pos.y + 0.2), 45, [0xffc060, 0xff6a10, 0x6a5a50], 9, 0.6, 0.16, 12, { up: 1 });
    G.fx.flash(_a.setY(pos.y + 0.8), 0xff7a20, 90, 0.2);
    G.sfx.slam(pos);
    shake(pos, 0.55);
  }

  update(dt) {
    const p = G.player;
    for (const w of this.pool) {
      if (!w.live) continue;
      const prev = w.r, at = w.mesh.position;
      w.r += RING_SPEED * dt;
      if (w.r >= w.max) { w.live = w.mesh.visible = false; continue; }
      const k = 1 - w.r / w.max;
      w.mesh.visible = true;
      w.mesh.scale.set(w.r, 0.35 + k * 0.75, w.r);
      w.mesh.material.opacity = Math.min(1, k * 1.6);
      if (w.hit || p.dead) continue;
      const dx = p.pos.x - at.x, dz = p.pos.z - at.z, d = Math.hypot(dx, dz), dy = p.pos.y - at.y;
      if (d > w.r || d < prev - 0.5 || dy > RING_CLEAR || dy < -1.5) continue;
      w.hit = true;
      _a.copy(at).setY(at.y + 0.6);
      _d.set(dx, 0, dz).normalize();
      if (d > 0.1 && rayWorld(_a, _d, d) < d - 0.4) continue; // behind cover
      strikePlayer(p, w.dmg, at, _d.x, _d.z, 9, 6);
    }
  }

  clear() { for (const w of this.pool) w.live = w.mesh.visible = false; }
}
