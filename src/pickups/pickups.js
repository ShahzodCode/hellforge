// What enemies drop: health, armor and ammo. Each kind has its own small model, built here in code. All drops of a
// kind are drawn at once, and so are the glows behind them, so a floor full of them costs a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G, rand } from '../core/state.js';
import { moveBody } from '../world/collision.js';
import { glowMaterial } from '../world/molten.js';
import { surfaceMaterial } from '../core/quality.js';

const MAX = 140;
const STEEL = 0x6d7278, DARK = 0x24262b, BRASS = 0xc08a3a;

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const rod = (r, h, n = 8, top = r) => new THREE.CylinderGeometry(top, r, h, n);
// A flat outline [x, y] given some depth, centred on it
function plate(points, depth) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}
const cross = (r, w, depth) => plate([[-w, -r], [w, -r], [w, -w], [r, -w], [r, w], [w, w], [w, r], [-w, r], [-w, w], [-r, w], [-r, -w], [-w, -w]], depth);
const shield = (k, depth) => plate([[0, -0.24], [0.15, -0.1], [0.19, 0.13], [0.09, 0.16], [0, 0.21], [-0.09, 0.16], [-0.19, 0.13], [-0.15, -0.1]].map(([x, y]) => [x * k, y * k]), depth);

// Pieces are ['solid' or 'glow', geometry, colour, place, turn]
const TYPES = {
  // A cross, lit from inside its steel frame
  health: { color: 0x2ec5ff, amount: 5, pieces: () => [
    ['solid', cross(0.2, 0.085, 0.09), STEEL], ['glow', cross(0.165, 0.05, 0.12), 0x2ec5ff], ['glow', cross(0.09, 0.022, 0.126), 0xd6f6ff],
  ] },
  // A shield with a bright rim and a chevron
  armor: { color: 0x6bff3a, amount: 5, pieces: () => [
    ['glow', shield(1, 0.05), 0x4fe028], ['solid', shield(0.86, 0.085), STEEL], ['solid', shield(0.6, 0.11), DARK],
    ['glow', plate([[0, -0.1], [0.09, 0], [0.09, 0.055], [0, -0.04], [-0.09, 0.055], [-0.09, 0]], 0.125), 0x8dff5e],
  ] },
  // Three shells held by a strap
  shells: { color: 0xff8a1a, amount: 3, pieces: () => [-0.092, 0, 0.092].flatMap((x, i) => {
    const y = i === 1 ? 0.03 : 0;
    return [['glow', rod(0.041, 0.19), 0xff5a14, [x, y + 0.03, 0]], ['solid', rod(0.045, 0.07), BRASS, [x, y - 0.1, 0]], ['solid', rod(0.034, 0.02), DARK, [x, y + 0.135, 0]]];
  }).concat([['solid', box(0.29, 0.045, 0.1), DARK, [0, 0.03, 0]]]) },
  // A power cell: lit core between two caps
  cells: { color: 0xb98cff, amount: 20, pieces: () => [
    ['glow', rod(0.062, 0.24, 6), 0xa66bff], ['solid', rod(0.1, 0.06, 6), STEEL, [0, 0.14, 0]], ['solid', rod(0.1, 0.06, 6), STEEL, [0, -0.14, 0]],
    ['solid', rod(0.045, 0.03, 6), BRASS, [0, 0.185, 0]],
    ...[0, 1, 2].map((k) => { const a = k * Math.PI * 2 / 3; return ['solid', box(0.03, 0.24, 0.03), DARK, [Math.sin(a) * 0.082, 0, Math.cos(a) * 0.082], [0, a, 0]]; }),
  ] },
  // A rocket, fins and all
  rockets: { color: 0xff5c86, amount: 1, pieces: () => [
    ['solid', rod(0.062, 0.26), STEEL], ['glow', rod(0.064, 0.03), 0xff5c86, [0, 0.07, 0]], ['glow', rod(0.062, 0.14, 8, 0.008), 0xff3f70, [0, 0.2, 0]], ['glow', rod(0.04, 0.04, 8, 0.05), 0xffb060, [0, -0.15, 0]],
    ...[0, 1, 2, 3].map((k) => ['solid', plate([[0.05, -0.02], [0.13, -0.12], [0.13, -0.17], [0.05, -0.13]], 0.014), DARK, [0, 0, 0], [0, k * Math.PI / 2, 0]]),
  ] },
};

function build(pieces) {
  const groups = { solid: [], glow: [] };
  for (const [kind, from, color, at = [0, 0, 0], turn = [0, 0, 0]] of pieces) {
    const g = from.index ? from.toNonIndexed() : from, c = new THREE.Color(color), col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) c.toArray(col, i);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at));
    g.computeVertexNormals();
    groups[kind].push(g);
  }
  return mergeGeometries([mergeGeometries(groups.solid), mergeGeometries(groups.glow)], true);
}

const _v = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const css = (color) => `#${color.toString(16).padStart(6, '0')}`;

export class Pickups {
  constructor(scene) {
    this.list = [];
    const solid = surfaceMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.4 }), glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const many = (geo, mat) => {
      const m = new THREE.InstancedMesh(geo, mat, MAX);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      scene.add(m);
      return m;
    };
    this.meshes = {};
    for (const [type, t] of Object.entries(TYPES)) { this.meshes[type] = many(build(t.pieces()), [solid, glow]); t.tint = new THREE.Color(t.color).multiplyScalar(0.55); }
    this.halo = many(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowMaterial(0xffffff, 1).map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    this.halo.setColorAt(0, new THREE.Color());
    this.halo.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }

  spawn(type, pos, count = 1, power = 5) {
    for (let i = 0; i < count; i++) {
      if (this.list.length >= MAX) this.list.shift();
      const a = rand(0, Math.PI * 2);
      this.list.push({
        type, age: 0, life: 25, pos: pos.clone(), turn: rand(0, 6.28), spin: rand(1.6, 2.6), phase: rand(0, 6.28),
        vel: new THREE.Vector3(Math.cos(a) * power * rand(0.3, 1), rand(4, 8), Math.sin(a) * power * rand(0.3, 1)),
      });
    }
  }

  update(dt) {
    const p = G.player;
    p.chest(_c);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const k = this.list[i];
      k.age += dt;
      const toP = _v.copy(_c).sub(k.pos), dist = toP.length(), wanted = !p.dead && p.wants(k.type);
      k.pulled = wanted && k.age > 0.3 && dist < 6;
      if (k.pulled) {
        // Magnetize toward the player
        const pull = 30 + (6 - dist) * 12;
        k.vel.lerp(toP.normalize().multiplyScalar(pull), Math.min(1, dt * 10));
        k.pos.addScaledVector(k.vel, dt);
      } else {
        k.vel.y -= 22 * dt;
        k.vel.x *= Math.exp(-2 * dt); k.vel.z *= Math.exp(-2 * dt);
        const vy = k.vel.y;
        const res = moveBody(k.pos, k.vel, dt, 0.15, 0.3);
        if (res.grounded && vy < -3) k.vel.y = -vy * 0.35;
      }
      if (wanted && dist < 1.1 && p.give(k.type, TYPES[k.type].amount)) {
        G.sfx.pickup(k.type);
        G.hud.pickup(css(TYPES[k.type].color));
        this.list.splice(i, 1);
      } else if (k.age > k.life) this.list.splice(i, 1);
      else {
        k.turn += (k.pulled ? 12 : k.spin) * dt;
        if (k.pulled && Math.random() < dt * 40) G.fx.spark(k.pos, _s.copy(k.vel).multiplyScalar(0.15), 0.25, 0.06, TYPES[k.type].color, 0, 1);
      }
    }
    this.draw();
  }

  draw() {
    for (const m of [...Object.values(this.meshes), this.halo]) m.count = 0;
    for (const k of this.list) {
      const left = k.life - k.age;
      if (left < 3 && Math.sin(k.age * 25) < 0) continue; // about to vanish
      const size = Math.min(1, k.age * 6), mesh = this.meshes[k.type];
      _v.set(k.pos.x, k.pos.y + 0.32 + Math.sin(k.age * 2.6 + k.phase) * 0.06, k.pos.z);
      // Swings from side to side in front of the player rather than spinning, so it is never seen edge-on
      _q.setFromEuler(_e.set(0.16, Math.atan2(G.camera.position.x - k.pos.x, G.camera.position.z - k.pos.z) + Math.sin(k.turn) * 0.8, 0, 'YXZ'));
      mesh.setMatrixAt(mesh.count++, _m.compose(_v, _q, _s.setScalar(size)));
      const pulse = size * (1.05 + Math.sin(k.age * 4 + k.phase) * 0.12);
      this.halo.setColorAt(this.halo.count, TYPES[k.type].tint);
      this.halo.setMatrixAt(this.halo.count++, _m.compose(_v, G.camera.quaternion, _s.setScalar(pulse)));
    }
    for (const m of [...Object.values(this.meshes), this.halo]) {
      m.visible = m.count > 0;
      if (!m.count) continue;
      for (const a of [m.instanceMatrix, m.instanceColor]) if (a) { a.clearUpdateRanges(); a.addUpdateRange(0, m.count * a.itemSize); a.needsUpdate = true; }
    }
  }

  clear() { this.list = []; this.draw(); }
}
