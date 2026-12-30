import * as THREE from 'three';
import { G, rand } from '../core/state.js';
import { particleDensity } from '../core/settings.js';
import { level, surfaceMaterial } from '../core/quality.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _c = new THREE.Color(), _e = new THREE.Euler(), _v = new THREE.Vector3();

class Particles {
  constructor(scene, max, material, bounce) {
    this.max = max;
    this.bounce = bounce;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, _c.set(1, 1, 1));
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    if (bounce) this.mesh.castShadow = true;
    scene.add(this.mesh);
    this.list = [];
    this.oldest = 0;
    this.spare = [];
  }

  add(x, y, z, vx, vy, vz, life, size, color, gravity, drag) {
    const density = particleDensity();
    if (density < 1 && Math.random() > density) return;
    _c.set(color);
    const slot = this.list.length < this.max ? this.list.length : this.oldest++ % this.max; // full: replace one
    const q = this.list[slot] || this.spare.pop() || {}; // reused, so busy fights leave no garbage to collect
    this.list[slot] = Object.assign(q, { x, y, z, vx, vy, vz, life, max: life, size, r: _c.r, g: _c.g, b: _c.b, gravity, drag,
      rx: Math.random() * 6, ry: Math.random() * 6, spin: rand(-12, 12) });
  }

  update(dt) {
    const L = this.list;
    if (!L.length && !this.mesh.count) return; // nothing to move or upload
    for (let i = L.length - 1; i >= 0; i--) {
      const q = L[i];
      q.life -= dt;
      if (q.life <= 0) { L[i] = L[L.length - 1]; L.pop(); this.spare.push(q); continue; }
      q.vy -= q.gravity * dt;
      const k = Math.exp(-q.drag * dt);
      q.vx *= k; q.vy *= k; q.vz *= k;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (this.bounce && q.y < q.size * 0.5) {
        q.y = q.size * 0.5;
        q.vy = Math.abs(q.vy) * 0.3;
        q.vx *= 0.6; q.vz *= 0.6; q.spin *= 0.5;
      }
      q.rx += q.spin * dt;
    }
    let n = 0;
    for (const q of L) {
      const t = q.life / q.max;
      const s = this.bounce ? q.size * Math.min(1, t * 4) : q.size * t;
      _p.set(q.x, q.y, q.z);
      _q.setFromEuler(_e.set(q.rx, q.ry, 0));
      _s.set(s, s, s);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(n, _m);
      this.mesh.setColorAt(n, _c.setRGB(q.r, q.g, q.b));
      n++;
    }
    this.mesh.count = n;
    // Send only the live particles, not the whole pool
    for (const a of [this.mesh.instanceMatrix, this.mesh.instanceColor]) {
      a.clearUpdateRanges();
      if (n) { a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    }
  }
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.sparks = new Particles(scene, 2500, new THREE.MeshBasicMaterial({ toneMapped: false }), false);
    this.chunks = new Particles(scene, 500, surfaceMaterial({ roughness: 0.7, flatShading: true }), true);

    // Pooled tracers: thin additive boxes stretched between two points
    const tgeo = new THREE.BoxGeometry(1, 1, 1);
    tgeo.translate(0, 0, 0.5);
    this.tracers = [];
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(tgeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.visible = false;
      scene.add(m);
      this.tracers.push({ mesh: m, life: 0, max: 1 });
    }
    this.tracerIdx = 0;

    // Fixed pool of point lights (avoids shader recompiles from changing light counts)
    this.lights = [];
    for (let i = 0; i < level().flashLights; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 18, 1.8);
      scene.add(l);
      this.lights.push({ light: l, life: 0, max: 1, peak: 0 });
    }
    this.lightIdx = 0;

    // Shockwave spheres
    this.waves = [];
    const wgeo = new THREE.IcosahedronGeometry(1, 2);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(wgeo, new THREE.MeshBasicMaterial({ color: 0xff8a30, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.visible = false;
      scene.add(m);
      this.waves.push({ mesh: m, life: 0, max: 1, radius: 1 });
    }
    this.waveIdx = 0;
  }

  spark(pos, vel, life, size, color, gravity = 0, drag = 2) {
    this.sparks.add(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, life, size, color, gravity, drag);
  }

  // Radial burst. opts.up biases direction upward (1) or downward (-1); opts.dir biases along a vector.
  burst(pos, count, color, speed, life, size, gravity = 0, opts = {}) {
    const colors = Array.isArray(color) ? color : [color];
    for (let i = 0; i < count; i++) {
      _v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
      if (opts.up) _v.y = Math.abs(_v.y) * opts.up + opts.up * 0.3;
      if (opts.dir) _v.addScaledVector(opts.dir, opts.dirBias || 1.2).normalize();
      const sp = speed * rand(0.35, 1);
      this.sparks.add(pos.x, pos.y, pos.z, _v.x * sp, _v.y * sp, _v.z * sp,
        life * rand(0.5, 1), size * rand(0.6, 1.3), colors[i % colors.length], gravity, opts.drag ?? 2.5);
    }
  }

  gibs(pos, color, count, power = 7) {
    for (let i = 0; i < count; i++) {
      _v.set(rand(-1, 1), rand(0.2, 1.4), rand(-1, 1)).normalize();
      const sp = power * rand(0.4, 1.1);
      this.chunks.add(pos.x + rand(-0.3, 0.3), pos.y + rand(-0.4, 0.4), pos.z + rand(-0.3, 0.3),
        _v.x * sp, _v.y * sp, _v.z * sp, rand(2.5, 4), rand(0.1, 0.32), i % 3 ? color : 0x5a0a06, 22, 0.3);
    }
    this.burst(pos, count * 2, [0x8a0b05, 0xc21a0a, 0x4a0302], power * 1.2, 0.7, 0.12, 14);
  }

  // Broken paving thrown up around something `half` metres wide
  rubble(pos, count, half) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, 6.28), r = half * rand(0.5, 1.3);
      this.chunks.add(pos.x + Math.cos(a) * r, pos.y + 0.1, pos.z + Math.sin(a) * r, Math.cos(a) * rand(0.5, 2.5), rand(2, 5), Math.sin(a) * rand(0.5, 2.5),
        rand(0.8, 1.4), rand(0.08, 0.2), i % 3 ? 0x6a5448 : 0xff6a20, 20, 0.3);
    }
  }

  blood(point, dir, amount = 6) {
    this.burst(point, amount, [0xa0120a, 0x6a0804, 0xff4a20], 6, 0.45, 0.09, 12, { dir: _v.copy(dir).negate(), dirBias: 0.8 });
  }

  impact(point) {
    this.burst(point, 5, [0xffd28a, 0xff8a30, 0x777777], 7, 0.3, 0.06, 10);
  }

  tracer(from, to, color, width = 0.03, life = 0.07) {
    const t = this.tracers[this.tracerIdx++ % this.tracers.length];
    const len = from.distanceTo(to);
    if (len < 0.01) return;
    t.mesh.position.copy(from);
    t.mesh.lookAt(to);
    t.mesh.scale.set(width, width, len);
    t.mesh.material.color.set(color);
    t.mesh.material.opacity = 1;
    t.mesh.visible = true;
    t.life = t.max = life;
  }

  flash(pos, color, intensity, life = 0.08, distance = 18) {
    if (!this.lights.length) return;
    const l = this.lights[this.lightIdx++ % this.lights.length];
    l.light.position.copy(pos);
    l.light.color.set(color);
    l.light.distance = distance;
    l.peak = intensity;
    l.light.intensity = intensity;
    l.life = l.max = life;
  }

  // A ball of light that swells and is gone
  wave(pos, radius, color = 0xff8a30, life = 0.35) {
    const w = this.waves[this.waveIdx++ % this.waves.length];
    w.mesh.position.copy(pos);
    w.mesh.visible = true;
    w.mesh.material.color.set(color);
    w.life = w.max = life;
    w.radius = radius;
  }

  explosion(pos, radius = 4) {
    this.wave(pos, radius);
    this.burst(pos, 70, [0xffe08a, 0xff8a20, 0xff3a00, 0x552211], radius * 4, 0.8, 0.22, 6);
    this.burst(pos, 25, [0x332220, 0x221410], radius * 1.5, 1.4, 0.45, -1.5, { drag: 1.5 });
    this.flash(pos, 0xff7a20, 220, 0.25, radius * 6);
  }

  clear() {
    for (const p of [this.sparks, this.chunks]) { p.list = []; p.mesh.count = 0; }
    for (const t of this.tracers) t.mesh.visible = false;
    for (const l of this.lights) l.life = l.light.intensity = 0;
    for (const w of this.waves) w.mesh.visible = false;
  }

  // Short streaks around the camera when dashing
  dashLines() {
    const cam = G.camera;
    for (let i = 0; i < 18; i++) {
      const a = rand(0, Math.PI * 2), r = rand(0.9, 1.7); // around the view, never across it
      _v.set(Math.cos(a) * r * 1.3, Math.sin(a) * r, rand(-4, -1.5)).applyQuaternion(cam.quaternion).add(cam.position);
      const back = _p.set(0, 0, 1).applyQuaternion(cam.quaternion).multiplyScalar(28);
      this.sparks.add(_v.x, _v.y, _v.z, back.x, back.y, back.z, 0.18, 0.04, 0xfff2e0, 0, 0);
    }
  }

  update(dt) {
    this.sparks.update(dt);
    this.chunks.update(dt);
    for (const t of this.tracers) {
      if (!t.mesh.visible) continue;
      t.life -= dt;
      if (t.life <= 0) t.mesh.visible = false;
      else t.mesh.material.opacity = t.life / t.max;
    }
    for (const l of this.lights) {
      if (l.life <= 0) continue;
      l.life -= dt;
      l.light.intensity = l.life > 0 ? l.peak * (l.life / l.max) : 0;
    }
    for (const w of this.waves) {
      if (!w.mesh.visible) continue;
      w.life -= dt;
      if (w.life <= 0) { w.mesh.visible = false; continue; }
      const t = 1 - w.life / w.max;
      w.mesh.scale.setScalar(0.3 + w.radius * (1 - Math.pow(1 - t, 3)));
      w.mesh.material.opacity = (1 - t) * 0.6;
    }
  }
}
