// The Cinder Crucible: an original circular combat pit with three height tiers, lava pools and launch pads.
// An inner court is ringed by bastions, bridges and ruins. Collision is a set of AABBs + a radial wall, and is
// the same on every quality level: `solid` must never depend on chance or on level().
// Visuals are procedural: textures.js (surface maps), geometry.js (meshes), molten.js (lava, glow).
import * as THREE from 'three';
import { G, rand } from '../core/state.js';
import { ARENA_R, boxes, lavaPools } from './collision.js';
import { bakeTextures } from './textures.js';
import { StaticBatch, slabGeo, rockGeo, blockGeo, pavingGeo } from './geometry.js';
import { lavaMaterial, jointMaterial, glowMaterial } from './molten.js';
import { settings } from '../core/settings.js';
import { level, surfaceMaterial } from '../core/quality.js';

export const launchPads = [];

const animated = [];
const timed = []; // shader materials with a uTime uniform
let padMat;

const DARK = 0x9a8f8a; // tint for the darker rock pieces
const SUN = new THREE.Vector3(30, 36, 17);
const SHADE = ARENA_R + 5; // reach of the sun's shadows

export function buildWorld(scene) {
  const tex = bakeTextures(G.renderer, SUN.clone().normalize());
  // MICROWAVE: light is baked into the vertex colours, so the arena needs no lighting at all
  const surface = (maps, opts = {}) => (level().flat ? new THREE.MeshBasicMaterial({ map: maps.map, vertexColors: true })
    : surfaceMaterial({ ...maps, vertexColors: true, roughness: 1, metalness: 1, aoMapIntensity: 0.9, ...opts }));
  const materials = {
    floor: surface(tex.stone, { normalScale: new THREE.Vector2(0.9, 0.9) }),
    rock: surface(tex.rock),
    cliff: surface(tex.rock),
    iron: surface(tex.iron, level().lite ? { color: 0x8c8684 } : {}), // diffuse metal comes out too pale
    bone: surface(tex.bone),
    trim: surfaceMaterial({ color: 0x220800, emissive: 0xff5a14, emissiveIntensity: 2.2 }),
  };
  const batch = new StaticBatch();

  // Solid block: bevelled mesh plus the exact AABB used for collision
  const solid = (kind, cx, bottom, cz, sx, sy, sz, opts = {}, collide = true) => {
    batch.add(kind, blockGeo(sx, sy, sz, opts.bevel), (o) => o.position.set(cx, bottom + sy / 2, cz), opts);
    if (collide) boxes.push({ min: new THREE.Vector3(cx - sx / 2, bottom, cz - sz / 2), max: new THREE.Vector3(cx + sx / 2, bottom + sy, cz + sz / 2) });
  };
  const trim = (cx, cy, cz, sx, sy, sz) => batch.add('trim', new THREE.BoxGeometry(sx, sy, sz), (o) => o.position.set(cx, cy, cz));
  const IRON = { tile: 2.6, randomUV: false };

  buildSky(scene, tex.sky);
  buildLights(scene);

  // ---- Floor: ring paving over a bed whose joints glow near the lava
  batch.add('floor', pavingGeo(2.8, ARENA_R + 3, 4.5), null, { keepUV: true });
  // Four pools around the dais, four at the far corners
  const pools = [0, 1, 2, 3].map((k) => ({ at: ring(k * Math.PI / 2, 13.5), w: k % 2 ? 3.5 : 6, d: k % 2 ? 6 : 3.5 }))
    .concat([0, 1, 2, 3].map((k) => ({ at: ring(Math.PI / 4 + k * Math.PI / 2, 41), w: 5, d: 5 })));
  const poolCentres = pools.map((p) => p.at);
  const jointMat = jointMaterial(tex.lava, poolCentres);
  timed.push(jointMat);
  const bed = new THREE.Mesh(new THREE.CircleGeometry(ARENA_R + 5, 64).rotateX(-Math.PI / 2), jointMat);
  bed.position.y = -0.1;
  bed.renderOrder = 4;
  scene.add(bed);

  buildRim(batch);
  buildStructures(scene, batch, solid, trim, IRON);

  // ---- Lava pools (hazard)
  const lavaMat = lavaMaterial(tex.lava);
  timed.push(lavaMat);
  const heat = glowMaterial(0xff6418, 0.2);
  for (let k = 0; k < pools.length; k++) {
    const { at: { x: cx, y: cz }, w, d } = pools[k];
    const geo = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    const uv = geo.attributes.uv, off = k * 7.3;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w + off, uv.getY(i) * d + off);
    const lava = new THREE.Mesh(geo, lavaMat);
    lava.position.set(cx, 0.03, cz);
    scene.add(lava);
    // Low scorched kerb, split into stones
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const lw = (w + 0.6) / 4, ld = d / 3;
        batch.add('rock', blockGeo(lw - 0.03, 0.2, 0.32, 0.04), (o) => { o.position.set(cx - (w + 0.6) / 2 + lw * (i + 0.5), rand(-0.03, 0), cz + s * (d / 2 + 0.14)); o.rotation.y = rand(-0.03, 0.03); }, { tile: 2, tint: 0x7d706a });
        if (i < 3) batch.add('rock', blockGeo(0.32, 0.2, ld - 0.03, 0.04), (o) => { o.position.set(cx + s * (w / 2 + 0.14), rand(-0.03, 0), cz - d / 2 + ld * (i + 0.5)); o.rotation.y = rand(-0.03, 0.03); }, { tile: 2, tint: 0x7d706a });
      }
    }
    lavaPools.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, cx, cz });
    const card = new THREE.Sprite(heat);
    card.scale.set(8, 3.2, 1);
    card.position.set(cx, 0.7, cz);
    scene.add(card);
  }

  if (!level().flat) roamingLights(scene, poolCentres.map((p) => new THREE.Vector3(p.x, 1.1, p.y)), 4, 22, 11);
  buildHalo(scene, lavaMat, batch);
  batch.flush(scene, materials, { noCast: ['floor', 'cliff', 'trim'], order: { iron: 0, rock: 1, floor: 2, cliff: 3 }, fixed: true, sectors: 6, bake: level().flat ? bakeLight(poolCentres) : null });
  buildEmbers(scene);

  return { textures: tex, boxes, lavaPools, launchPads, update: updateWorld };
}

const ring = (angle, r) => new THREE.Vector2(Math.sin(angle) * r, Math.cos(angle) * r);

// Warm lights that flicker like fire. Every light costs time on every pixel, so there are only `count` of
// them: they sit at the spots nearest to the player, and fade out before moving to another.
function roamingLights(scene, spots, count, power, reach) {
  const lights = spots.slice(0, count).map((at) => {
    const light = new THREE.PointLight(0xff7a2c, power, reach, 1.7);
    light.position.copy(at);
    scene.add(light);
    return { light, at, k: 1, phase: rand(0, 6) };
  });
  animated.push({ type: 'fires', update(dt, t) {
    const eye = G.camera.position;
    const near = [...spots].sort((a, b) => a.distanceToSquared(eye) - b.distanceToSquared(eye)).slice(0, count);
    for (const l of lights) {
      const stay = near.includes(l.at);
      l.k = Math.max(0, Math.min(1, l.k + (stay ? dt : -dt) * 2));
      if (!stay && l.k === 0) {
        l.at = near.find((s) => !lights.some((o) => o.at === s)) || l.at;
        l.light.position.copy(l.at);
      }
      l.light.intensity = power * l.k * (0.85 + Math.sin(t * 7 + l.phase) * 0.1 + Math.random() * 0.08);
    }
  } });
}

// Sun, sky and lava light worked out once per corner and multiplied into its colour
function bakeLight(pools) {
  const sun = SUN.clone().normalize(), n = new THREE.Vector3();
  return (geo, kind) => {
    if (kind === 'trim') return; // glows by itself
    const { position: p, normal, color } = geo.attributes, metal = kind === 'iron' ? 0.62 : 1;
    for (let i = 0; i < p.count; i++) {
      n.fromBufferAttribute(normal, i);
      const up = n.y * 0.5 + 0.5, direct = Math.max(0, n.dot(sun)) * 1.15;
      let lava = 0;
      if (p.getY(i) < 7) for (const c of pools) lava += Math.max(0, 1 - Math.hypot(p.getX(i) - c.x, p.getZ(i) - c.y, p.getY(i)) / 9) ** 2;
      color.setXYZ(i, color.getX(i) * (direct + 0.34 + 0.16 * up + lava * 0.9) * metal * 0.6, color.getY(i) * (direct * 0.86 + 0.27 + 0.24 * up + lava * 0.3) * metal * 0.6,
        color.getZ(i) * (direct * 0.68 + 0.22 + 0.36 * up + lava * 0.08) * metal * 0.6);
    }
  };
}

function buildSky(scene, map) {
  const skyMat = new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, fog: false, depthWrite: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(250, 48, 24), skyMat);
  dome.renderOrder = 5; // after everything solid, so hidden sky pixels are never shaded
  scene.add(dome);
  scene.fog = new THREE.Fog(0xb23a1c, 40, 230);
  if (level().flat) return; // nothing there uses reflections
  // Reflections and ambient light come from the same sky, over a warm rock-coloured ground. Most of its red is
  // taken out and its brightness made up for: the sky looks like Hell, but the arena stays as clear as by day.
  const lightMat = skyMat.clone();
  lightMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.0, 0.95, 0.92), diffuseColor.rgb, 0.2) * 2.2;`);
  };
  dome.material = lightMat;
  const envScene = new THREE.Scene();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(240, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5a3d2c }));
  ground.position.y = -6;
  envScene.add(dome, ground);
  const pmrem = new THREE.PMREMGenerator(G.renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02, 0.1, 300).texture;
  scene.environmentIntensity = 0.75;
  pmrem.dispose();
  ground.geometry.dispose();
  ground.material.dispose();
  lightMat.dispose();
  dome.material = skyMat;
  scene.add(dome); // back from the reflection scene
}

function buildLights(scene) {
  // Low warm sun for long shadows, cool sky fill so the shaded side stays readable
  scene.add(new THREE.HemisphereLight(0xbcd2ff, 0x9a6a48, 0.95));
  // Simple materials don't see the reflected sky, so give them its light directly
  if (level().lite) scene.add(new THREE.AmbientLight(0xc9b6a6, 1.5));
  const sun = new THREE.DirectionalLight(0xffd9ae, 4.4);
  sun.position.copy(SUN).multiplyScalar(1.4);
  sun.castShadow = true;
  sun.name = 'sun';
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -SHADE, right: SHADE, top: SHADE, bottom: -SHADE, near: 1, far: 150 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
}

function buildRim(batch) {
  // ---- Outer wall: ring of weathered basalt slabs (collision handled radially)
  const slabs = Math.round(ARENA_R * 1.375);
  for (let i = 0; i < slabs; i++) {
    const a = (i / slabs) * Math.PI * 2, h = rand(9, 17);
    batch.add('rock', slabGeo(rand(4.8, 6.2), h, rand(2.5, 3.6)), (o) => {
      o.position.set(Math.sin(a) * (ARENA_R + 2.1), h / 2 - 0.5, Math.cos(a) * (ARENA_R + 2.1));
      o.rotation.set(rand(-0.05, 0.05), a, rand(-0.08, 0.08));
    }, { tile: 6, tint: i % 3 ? 1 : DARK });
    if (i % 2 === 0) {
      // Bone spikes leaning over the pit
      batch.add('bone', new THREE.ConeGeometry(0.6, rand(5, 9), 10, 6), (o) => {
        o.position.set(Math.sin(a) * (ARENA_R + 0.5), h - 0.5, Math.cos(a) * (ARENA_R + 0.5));
        o.rotation.set(-0.9, a, 0, 'YXZ');
      }, { tile: 2.5 });
    }
    // Scree at the foot of the wall, outside the walkable radius
    for (let k = 0; k < 2; k++) {
      const b = a + rand(-0.07, 0.07), r = rand(0.3, 0.75);
      batch.add('rock', rockGeo(r, 1), (o) => {
        o.position.set(Math.sin(b) * (ARENA_R + 0.25), r * 0.25, Math.cos(b) * (ARENA_R + 0.25));
        o.rotation.y = rand(0, 6);
      }, { tile: 3 });
    }
  }
  // Cliffs behind the wall close the gaps; far crags give depth
  const cliffs = Math.round(ARENA_R * 0.8), detail = level().rich ? 3 : 2;
  for (let i = 0; i < cliffs; i++) {
    const a = (i / cliffs) * Math.PI * 2, r = rand(6, 8.5);
    batch.add('cliff', rockGeo(r, detail), (o) => {
      o.position.set(Math.sin(a) * (ARENA_R + 11), rand(3, 8), Math.cos(a) * (ARENA_R + 11));
      o.scale.y = rand(1.2, 1.9);
    }, { tile: 10, tint: DARK });
  }
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + rand(-0.1, 0.1), d = ARENA_R + rand(34, 52);
    batch.add('cliff', rockGeo(rand(12, 19), detail), (o) => {
      o.position.set(Math.sin(a) * d, rand(4, 12), Math.cos(a) * d);
      o.scale.y = rand(1.4, 2.3);
    }, { tile: 16 });
  }
}

function buildStructures(scene, batch, solid, trim, IRON) {
  const rivetBand = (cx, y, cz, sx, sz, h = 0.35) => solid('iron', cx, y, cz, sx, h, sz, { ...IRON, bevel: 0.04 }, false);

  // ---- Central dais (tier 0.5) with a cover altar
  solid('iron', 0, 0, 0, 8, 1.2, 8, IRON);
  solid('rock', 0, 1.2, 0, 2.2, 1.1, 2.2, { tile: 3, tint: DARK });
  rivetBand(0, 1.2, 0, 2.32, 2.32, 0.16);
  for (const s of [-1, 1]) {
    trim(0, 0.98, s * 4.0, 7.7, 0.07, 0.06);
    trim(s * 4.0, 0.98, 0, 0.06, 0.07, 7.7);
    for (const t of [-1, 1]) solid('iron', s * 3.9, 0, t * 3.9, 0.5, 1.19, 0.5, { ...IRON, bevel: 0.05 }, false);
  }

  // ---- Tier 1: four cardinal ledges (double-jump height)
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2, fx = Math.sin(a), fz = Math.cos(a);
    const cx = fx * 24, cz = fz * 24;
    const along = k % 2 === 1; // ledge length runs tangent to the circle
    const size = (tangent, radial) => (along ? [radial, tangent] : [tangent, radial]);
    const [sx, sz] = size(9, 5);
    solid('rock', cx, 0, cz, sx, 3.4, sz, { tile: 5, bevel: 0.12 });
    const [px, pz] = size(9.12, 5.12);
    rivetBand(cx, 0, cz, px, pz, 0.45);
    rivetBand(cx, 2.98, cz, px, pz, 0.38);
    const [lx, lz] = size(8.6, 0.06);
    trim(cx - fx * 2.57, 3.17, cz - fz * 2.57, lx, 0.07, lz);
    for (const t of [-3.4, 0, 3.4]) { // iron ribs down the face
      const [rx, rz] = size(0.42, 5.18);
      solid('iron', cx + (along ? 0 : t), 0.4, cz + (along ? t : 0), rx, 2.65, rz, { ...IRON, bevel: 0.05 }, false);
    }
  }

  // ---- Tier 2: four diagonal high perches reached by launch pads
  padMat = surfaceMaterial({ color: 0x002a10, emissive: 0x33ff88, emissiveIntensity: 1.5 });
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    const dx = Math.sin(a), dz = Math.cos(a);
    solid('iron', dx * 26, 6.6, dz * 26, 5, 0.8, 5, { ...IRON, bevel: 0.1 });
    solid('rock', dx * 26, 0, dz * 26, 1.2, 6.6, 1.2, { tile: 3, tint: DARK });
    for (const y of [0, 2.1, 4.3]) rivetBand(dx * 26, y, dz * 26, 1.32, 1.32);
    for (const s of [-1, 1]) {
      trim(dx * 26, 7.0, dz * 26 + s * 2.51, 4.6, 0.07, 0.05);
      trim(dx * 26 + s * 2.51, 7.0, dz * 26, 0.05, 0.07, 4.6);
    }
    // One pad on the inner side, one on the outer; both throw the player onto the perch
    for (const [r, way] of [[18, 1], [34, -1]]) launchPad(scene, batch, dx * r, dz * r, dx * way, dz * way, IRON);
  }

  buildOuterRing(solid, trim, rivetBand, IRON);

  // ---- Cover pillars
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2 + 0.35;
    const x = Math.sin(a) * 11, z = Math.cos(a) * 11, h = k % 2 ? 4.5 : 6.5;
    solid('rock', x, 0, z, 1.8, h, 1.8, { tile: 4, bevel: 0.12 });
    rivetBand(x, 0, z, 1.94, 1.94, 0.5);
    rivetBand(x, h * 0.55, z, 1.92, 1.92, 0.3);
    solid('iron', x, h, z, 2.4, 0.4, 2.4, IRON);
    for (const s of [-1, 1]) { trim(x, h * 0.55 + 0.15, z + s * 0.965, 1.3, 0.06, 0.02); trim(x + s * 0.965, h * 0.55 + 0.15, z, 0.02, 0.06, 1.3); }
  }

  // ---- Lanterns on the rim wall
  const halo = glowMaterial(0xff7a2a, 0.55);
  const lamps = [];
  for (let k = 0; k < 12; k++) {
    const a = k * Math.PI / 6, x = Math.sin(a) * (ARENA_R - 0.35), z = Math.cos(a) * (ARENA_R - 0.35);
    const at = (geo, kind, y) => batch.add(kind, geo, (o) => { o.position.set(x, y, z); o.rotation.y = a; }, kind === 'iron' ? IRON : {});
    at(blockGeo(0.5, 0.14, 0.9, 0.03), 'iron', 6.05);
    at(blockGeo(0.5, 0.14, 0.9, 0.03), 'iron', 5.1);
    at(new THREE.CylinderGeometry(0.16, 0.16, 0.8, 10), 'trim', 5.6);
    const card = new THREE.Sprite(halo);
    card.scale.setScalar(3);
    card.position.set(x * 0.985, 5.6, z * 0.985);
    scene.add(card);
    lamps.push(new THREE.Vector3(x * 0.96, 5.3, z * 0.96));
  }
  if (level().rich) roamingLights(scene, lamps, 6, 26, 12);
}

function launchPad(scene, batch, x, z, dirX, dirZ, IRON) {
  batch.add('iron', new THREE.CylinderGeometry(1.3, 1.5, 0.25, 24), (o) => o.position.set(x, 0.12, z), IRON);
  const pad = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.08, 8, 40), padMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.26;
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.5, 4), padMat);
  arrow.position.y = 0.8;
  pad.add(rim, arrow);
  pad.position.set(x, 0, z);
  scene.add(pad);
  launchPads.push({ x, z, r: 1.35, dir: { x: dirX, z: dirZ }, arrow });
}

// Everything beyond the ledges: a bastion behind each one with a bridge across, and ruins for cover between them
function buildOuterRing(solid, trim, rivetBand, IRON) {
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2, fx = Math.round(Math.sin(a)), fz = Math.round(Math.cos(a)), along = k % 2 === 1;
    // t runs along the wall, r away from the centre
    const at = (t, r) => [fx * r + fz * t, fz * r + fx * t];
    const size = (tangent, radial) => (along ? [radial, tangent] : [tangent, radial]);
    const block = (kind, t, r, y, st, h, sr, opts, collide) => { const [x, z] = at(t, r), [sx, sz] = size(st, sr); solid(kind, x, y, z, sx, h, sz, opts, collide); };
    const band = (t, r, y, st, sr, h) => { const [x, z] = at(t, r), [sx, sz] = size(st, sr); rivetBand(x, y, z, sx, sz, h); };
    const line = (t, r, y, st, sr) => { const [x, z] = at(t, r), [sx, sz] = size(st, sr); trim(x, y, z, sx, 0.07, sz); };

    // Bastion: same height as the ledge, with a keep on top
    block('rock', 0, 40, 0, 14, 3.4, 5, { tile: 5, bevel: 0.12 });
    band(0, 40, 0, 14.12, 5.12, 0.45);
    band(0, 40, 2.98, 14.12, 5.12, 0.38);
    line(0, 37.43, 3.17, 13.6, 0.06);
    for (const t of [-6, -3, 3, 6]) block('iron', t, 40, 0.4, 0.42, 2.65, 5.18, { ...IRON, bevel: 0.05 }, false);
    block('rock', 0, 41.2, 3.4, 5, 2, 2.6, { tile: 4, tint: DARK, bevel: 0.1 });
    band(0, 41.2, 5.04, 5.12, 2.72, 0.32); // ends just under the rock's top: level with it, the two would flicker
    line(0, 39.83, 5.24, 4.6, 0.06);
    // Steps up its two ends
    for (const s of [-1, 1]) {
      block('iron', s * 8.1, 40, 0, 2.2, 1.7, 3, IRON);
      line(s * 8.1, 38.47, 1.5, 1.9, 0.05);
    }

    // Bridge from the ledge: walk over it, or pass underneath
    block('iron', 0, 32, 3.06, 3, 0.34, 11, { ...IRON, bevel: 0.05 });
    block('rock', 0, 32, 0, 1, 3.06, 1, { tile: 3, tint: DARK });
    band(0, 32, 2.7, 1.5, 1.5, 0.36);
    for (const s of [-1, 1]) line(s * 1.52, 32, 3.23, 0.05, 10.6);

    // Ruins on both sides, mirrored on every other quarter so no two neighbours look alike
    const m = k % 2 ? -1 : 1;
    const wall = (t, r, st, sr, h, lip = 0.12) => { block('rock', t, r, 0, st, h, sr, { tile: 4, bevel: 0.12 }); band(t, r, 0, st + lip, sr + lip, 0.28 + lip); };
    wall(m * 13.5, 34, 6.5, 1.1, 2.9);            // a broken corner
    wall(m * 16.2, 36.6, 1.1, 4.1, 1.7, 0.16);      // a wider foot, so the two never share a face
    block('iron', m * 11.6, 34, 2.9, 1.6, 0.3, 1.4, IRON);
    wall(-m * 11.5, 32.5, 1.8, 1.8, 5);           // a colonnade
    wall(-m * 15.5, 35.5, 1.8, 1.8, 3.2);
    for (const [t, r, h] of [[-m * 11.5, 32.5, 5], [-m * 15.5, 35.5, 3.2]]) {
      block('iron', t, r, h, 2.4, 0.4, 2.4, IRON);
      line(t, r - 0.94, h * 0.6, 1.3, 0.04);
    }
    block('rock', -m * 13.6, 31, 0, 2.6, 1.1, 1.8, { tile: 3, tint: DARK, bevel: 0.1 });
  }
}

// Landmark: a molten ring hanging above the pit
const HALO = 18; // its radius
function buildHalo(scene, lavaMat, batch) {
  const geo = new THREE.TorusGeometry(HALO, 0.75, 14, 96), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 112.5, uv.getY(i) * 6.25); // whole mask repeats
  const halo = new THREE.Mesh(geo, lavaMat);
  halo.position.y = 26;
  halo.rotation.x = Math.PI / 2;
  halo.castShadow = true;
  scene.add(halo);
  animated.push({ type: 'spin', obj: halo });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    batch.add('iron', new THREE.CylinderGeometry(0.12, 0.12, ARENA_R - HALO + 3, 6), (o) => {
      o.position.set(Math.sin(a) * (ARENA_R + HALO + 3) / 2, 26, Math.cos(a) * (ARENA_R + HALO + 3) / 2);
      o.rotation.set(Math.PI / 2, a, 0, 'YXZ');
    }, { tile: 2.6 });
  }
}

function buildEmbers(scene) {
  const N = level().rich ? 1100 : 450, pos = new Float32Array(N * 3), geo = new THREE.BufferGeometry();
  for (let i = 0; i < N; i++) { pos[i * 3] = rand(-ARENA_R, ARENA_R); pos[i * 3 + 1] = rand(0, 30); pos[i * 3 + 2] = rand(-ARENA_R, ARENA_R); }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const embers = new THREE.Points(geo, new THREE.PointsMaterial({ map: glowMaterial(0xffffff, 1).map, color: 0xff8a3a, size: 0.16, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  embers.frustumCulled = false;
  embers.visible = settings.get('video.ambient');
  settings.on(() => { embers.visible = settings.get('video.ambient'); });
  scene.add(embers);
  // Drift runs in the vertex shader: re-uploading even these few points every frame stalls some GPUs
  const uTime = { value: 0 };
  timed.push({ uniforms: { uTime } });
  embers.material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float id = float(gl_VertexID);
        transformed.y = mod(position.y + uTime * 1.2, 30.0);
        transformed.x += 0.3 * (cos(id) - cos(uTime + id));`);
  };
}

export function updateWorld(dt) {
  const t = G.time;
  for (const m of timed) m.uniforms.uTime.value = t;
  padMat.emissiveIntensity = 1.2 + Math.sin(t * 6) * 0.5;
  for (const pad of launchPads) pad.arrow.position.y = 0.8 + Math.sin(t * 4) * 0.15;
  for (const a of animated) {
    if (a.type === 'fires') a.update(dt, t);
    else if (a.type === 'spin') a.obj.rotation.z += dt * 0.05;
  }
}
