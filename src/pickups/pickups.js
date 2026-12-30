import * as THREE from 'three';
import { G, rand } from '../core/state.js';
import { moveBody } from '../world/collision.js';
import { surfaceMaterial } from '../core/quality.js';

const TYPES = {
  health: { color: 0x2ec5ff, amount: 5, geo: new THREE.IcosahedronGeometry(0.17, 0), flash: '#2ec5ff' },
  armor: { color: 0x6bff3a, amount: 5, geo: new THREE.OctahedronGeometry(0.19, 0), flash: '#6bff3a' },
  shells: { color: 0xff8a1a, amount: 3, geo: new THREE.BoxGeometry(0.22, 0.12, 0.22), flash: '#fa3' },
  cells: { color: 0xb98cff, amount: 20, geo: new THREE.CylinderGeometry(0.1, 0.1, 0.26, 6), flash: '#b98cff' },
  rockets: { color: 0xff5c86, amount: 1, geo: new THREE.ConeGeometry(0.13, 0.34, 6), flash: '#ff6f91' },
};
const _v = new THREE.Vector3(), _c = new THREE.Vector3();
const MAX = 140;

export class Pickups {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    for (const t of Object.values(TYPES)) t.mat = surfaceMaterial({ color: t.color, emissive: t.color, emissiveIntensity: 1.6, flatShading: true });
  }

  spawn(type, pos, count = 1, power = 5) {
    const T = TYPES[type];
    for (let i = 0; i < count; i++) {
      if (this.list.length >= MAX) { const old = this.list.shift(); this.scene.remove(old.mesh); }
      const mesh = new THREE.Mesh(T.geo, T.mat);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      const a = rand(0, Math.PI * 2);
      this.list.push({
        type, mesh, age: 0, life: 25,
        pos: pos.clone(),
        vel: new THREE.Vector3(Math.cos(a) * power * rand(0.3, 1), rand(4, 8), Math.sin(a) * power * rand(0.3, 1)),
        spin: rand(2, 5),
      });
    }
  }

  update(dt) {
    const p = G.player;
    p.chest(_c);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const k = this.list[i];
      k.age += dt;
      const toP = _v.copy(_c).sub(k.pos);
      const dist = toP.length();
      const wanted = !p.dead && p.wants(k.type);

      if (wanted && k.age > 0.3 && dist < 6) {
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
        G.hud.pickup(TYPES[k.type].flash);
        this.remove(i);
        continue;
      }
      if (k.age > k.life) { this.remove(i); continue; }

      k.mesh.position.set(k.pos.x, k.pos.y + 0.2 + Math.sin(k.age * 4 + i) * 0.06, k.pos.z);
      k.mesh.rotation.y += k.spin * dt;
      k.mesh.rotation.x += k.spin * 0.5 * dt;
      k.mesh.visible = k.life - k.age > 3 || Math.sin(k.age * 25) > 0;
    }
  }

  clear() {
    for (const k of this.list) this.scene.remove(k.mesh);
    this.list = [];
  }

  remove(i) {
    this.scene.remove(this.list[i].mesh);
    this.list.splice(i, 1);
  }
}
