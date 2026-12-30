import * as THREE from 'three';
import { G, rand, clamp, damp, team, myId } from '../core/state.js';
import { moveBody, rayWorld, lavaPools, pointInSolid } from '../world/collision.js';
import { updateNav, wayTo } from '../world/nav.js';
import { Entrances, arrived } from '../fx/entrance.js';
import { DEFS, ENTRANCE } from './defs.js';
import { skin, buildHusk, buildSpitter } from './models.js';
import { createRig, preloadRigs } from './rigged.js';
import { Blobs } from '../fx/blobs.js';
import { surfaceMaterial } from '../core/quality.js';
import { buildBrute, bruteGlow, warmUpBrute, animateBrute, aiBrute, crash, Rings } from './brute.js';
import { followHost } from '../net/world.js';

const CORPSE_TIME = 3.2; // seconds a body stays before it has sunk away
const HOLD_LIMIT = 3;    // seconds another player may hold an enemy; longer means they are gone

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const fireMat = new THREE.MeshBasicMaterial({ color: 0xff7a1a, toneMapped: false });
const fireCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff0a0, toneMapped: false });
const fireGeo = new THREE.IcosahedronGeometry(0.3, 1);
const fireCoreGeo = new THREE.IcosahedronGeometry(0.16, 0);

// Moments of an attack that are seen and heard. The host's AI gives them, and guests repeat them (net/coop.js).
const CUES = {
  shriek(e) { e.attackT = 0.38; G.sfx.shriek(e.pos); e.rigged?.once('attack'); },
  charge(e) { e.attackT = 0.6; G.sfx.charge(e.pos); e.rigged?.once('attack'); },
  swipe(e) { e.meleeT = 0.2; e.rigged?.once('melee'); },
  claw(e) { G.sfx.claw(e.pos); },
  roar(e) { G.sfx.roar(e.pos); },
  leap(e) { G.sfx.pad(e.pos); },
  thud(e) { G.sfx.slam(e.pos); },
  crash,
};

let nextId = 1;

class Enemy {
  constructor(type, pos, id = nextId++) {
    this.id = id;
    this.type = type;
    this.def = DEFS[type];
    this.pos = pos.clone();
    this.vel = new THREE.Vector3();
    this.hp = this.maxHp = this.def.hp;
    this.state = 'spawn';
    this.t = 0;
    this.dead = false;
    this.staggered = false;
    this.staggerT = 0;
    this.burnT = 0;
    this.burnTick = 0;
    this.burnBy = 0;      // number of the player who lit it
    this.holder = 0;      // ... and of the one executing or sawing it (state 'held')
    this.holdT = 0;
    this.target = null;   // the player it is after
    this.targetT = 0;
    this.shardCD = 0;
    this.flash = 0;
    this.attackT = 0;
    this.cool = rand(0.3, 1);
    this.fireCD = rand(1.5, 3);
    this.strafe = Math.random() < 0.5 ? -1 : 1;
    this.strafeT = rand(1.5, 3);
    this.detour = 0;
    this.detourSign = 1;
    this.walk = rand(0, 6);
    this.voiceT = rand(1, 5); // seconds until the next idle growl
    this.mat = skin(type === 'husk' ? 0xb08a6a : 0x8a4a56);
    this.handMat = type === 'brute' ? bruteGlow() : surfaceMaterial({ color: 0x441100, emissive: 0xff5a00, emissiveIntensity: 0.6, flatShading: true });
    this.rigged = createRig(type);
    this.meleeT = 0;
    this.rig = this.rigged || (type === 'husk' ? buildHusk(this.mat) : type === 'brute' ? buildBrute(this.handMat) : buildSpitter(this.mat, this.handMat));
    // Brute only: current move, its timer and direction (see brute.js)
    this.move = 'walk';
    this.moveT = 0;
    this.chargeCD = rand(1.5, 3);
    this.dirX = this.dirZ = 0;
    this.grounded = this.hitWall = false;
    if (this.rigged && type === 'spitter') {
      // Fireball that grows in the throwing hand during the wind-up
      this.charge = new THREE.Group();
      this.charge.add(new THREE.Mesh(fireGeo, fireMat), new THREE.Mesh(fireCoreGeo, fireCoreMat));
      this.charge.visible = false;
      this.rig.root.add(this.charge);
    }
    this.mesh = this.rig.root;
    this.mesh.position.copy(this.pos);
    this.shown = 0;       // 0..1 while arriving, then 1
    this.way = null;      // next point to walk to, null when the player is straight ahead
    this.wayT = rand(0, 0.2);
    this.stuckT = 0;
    this.facing = 0;
    this.mesh.rotation.y = this.facing;
  }

  get alive() { return !this.dead; }
  center(out) { return out.set(this.pos.x, this.pos.y + this.def.height * 0.55, this.pos.z); }
}

export class Enemies {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.fireballs = [];
    this.corpses = [];
    this.rings = new Rings(scene);
    this.blobs = new Blobs(scene);
    this.entrances = new Entrances(scene);
    this.entrances.warmUp(true);
    setTimeout(() => this.entrances.warmUp(false), 1500);
    preloadRigs(Object.keys(DEFS).filter((t) => !DEFS[t].procedural));
    warmUpBrute();
  }

  // `id` and `t` (seconds into its entrance) are given for copies of the host's enemies
  spawn(type, pos, { id, t = 0 } = {}) {
    const e = new Enemy(type, pos, id);
    e.t = t;
    this.chase(e, 0);
    e.facing = e.mesh.rotation.y = Math.atan2(e.target.pos.x - pos.x, e.target.pos.z - pos.z);
    this.scene.add(e.mesh);
    this.list.push(e);
    if (t < ENTRANCE) { this.entrances.start(e); G.sfx.spawn(pos); }
    this.arrive(e);
    e.mesh.position.copy(e.pos).y -= e.sunk;
    return e;
  }

  find(id) { return this.list.find((e) => e.id === id && !e.dead); }

  cue(e, name) {
    CUES[name]?.(e);
    if (G.net?.host) G.net.tell('c', e.id, name);
  }

  // Who to go after: the closest player still standing, with a liking for the current one and for those few others are after
  chase(e, dt) {
    const all = team();
    if (all.length === 1) { e.target = all[0]; return; }
    e.targetT -= dt;
    const lost = !all.includes(e.target) || e.target.dead, busy = e.attackT > 0 || e.meleeT > 0 || e.move !== 'walk';
    if (!lost && (e.targetT > 0 || busy)) return;
    e.targetT = rand(0.8, 1.4);
    let best = null, least = Infinity;
    for (const p of all) {
      if (p.dead) continue;
      const others = this.list.reduce((n, q) => n + (q !== e && !q.dead && q.target === p ? 1 : 0), 0);
      const cost = p.pos.distanceTo(e.pos) * (p === e.target ? 0.75 : 1) + others * 1.5;
      if (cost < least) { least = cost; best = p; }
    }
    if (best && best !== e.target) { e.target = best; e.wayT = 0; }
    e.target ||= all[0];
  }

  // Shows as much of the body as has arrived by now: burnt in where the materials can, else risen that far
  arrive(e) {
    const whole = e.t >= ENTRANCE, burn = e.rig.burn;
    e.shown = whole ? 1 : arrived(e.t);
    e.sunk = whole || burn ? 0 : (1 - e.shown) * (e.def.height + 0.35);
    if (!burn) return;
    burn.uBurn.value = whole ? 2 : e.shown;
    burn.uFoot.value = e.pos.y;
    burn.uTall.value = e.def.height;
    const solid = whole || e.shown > 0.55; // shadows can't burn in, so they join late
    if (solid !== e.solid) { e.solid = solid; e.mesh.traverse((o) => { if (o.isMesh && (o.userData.casts ??= o.castShadow)) o.castShadow = solid; }); }
  }

  get aliveCount() { return this.list.filter((e) => !e.dead).length; }

  update(dt) {
    const guest = !!G.net?.guest; // the host thinks for the enemies, these are copies
    if (!guest) updateNav(dt, team());
    this.entrances.update(dt);
    for (const e of this.list) {
      if (e.dead) continue;
      if (!guest) this.chase(e, dt);
      const p = e.target;
      e.t += dt;
      e.flash = Math.max(0, e.flash - dt);
      e.shardCD = Math.max(0, e.shardCD - dt);

      if (guest) {
        if (e.state === 'spawn') this.arrive(e);
        else if (e.state === 'active' && (e.voiceT -= dt) <= 0) { e.voiceT = rand(3.5, 8); G.sfx.growl(e.type, e.pos); }
        if (e.type === 'spitter') e.handMat.emissiveIntensity = 0.6 + (e.attackT > 0 ? (1 - e.attackT / 0.6) * 4 : 0);
        followHost(e, dt);
      } else if (e.state === 'spawn') {
        e.facing = Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
        this.arrive(e);
        if (e.shown >= 1 && e.t >= ENTRANCE) e.state = 'active';
      } else if (e.state === 'active') {
        if ((e.voiceT -= dt) <= 0) { e.voiceT = rand(3.5, 8); G.sfx.growl(e.type, e.pos); }
        if (e.type === 'husk') this.aiHusk(e, dt, p);
        else if (e.type === 'brute') aiBrute(e, dt, p, this, this.rings);
        else this.aiSpitter(e, dt, p);
      } else if (e.state === 'stagger') {
        e.staggerT -= dt;
        e.vel.x = damp(e.vel.x, 0, 8, dt);
        e.vel.z = damp(e.vel.z, 0, 8, dt);
        if (e.staggerT <= 0) { e.state = 'active'; e.attackT = 0; }
      } else if (e.state === 'held') {
        e.vel.set(0, 0, 0);
        if (e.holder !== myId() && ((e.holdT += dt) > HOLD_LIMIT || !G.others.some((m) => m.id === e.holder))) { e.state = 'active'; e.attackT = 0; }
      }

      // Burning damage over time
      if (e.burnT > 0) {
        e.burnT -= dt;
        e.burnTick -= dt;
        if (Math.random() < dt * 30) {
          e.center(_c).add(_v.set(rand(-0.4, 0.4), rand(-0.6, 0.6), rand(-0.4, 0.4)));
          G.fx.spark(_c, _w.set(rand(-0.5, 0.5), rand(2, 4), rand(-0.5, 0.5)), rand(0.3, 0.6), rand(0.08, 0.16), Math.random() < 0.5 ? 0xff6a00 : 0xffc040, -2, 1);
        }
        if (e.burnTick <= 0 && e.state !== 'held' && !guest) {
          e.burnTick = 0.5;
          this.damage(e, 2, e.center(_c), _d.set(0, -1, 0), { source: 'burn', by: e.burnBy });
          if (e.dead) continue;
        }
      }

      if (e.state !== 'held' && !guest) {
        e.vel.y -= 28 * dt;
        const res = moveBody(e.pos, e.vel, dt, e.def.half, e.def.height);
        e.grounded = res.grounded;
        e.hitWall = res.hitWall;
        // Pushing against something without getting on: try another way round for a moment
        e.stuckT = res.hitWall && Math.hypot(e.vel.x, e.vel.z) < e.def.speed * 0.5 ? e.stuckT + dt : 0;
        if (e.stuckT > 0.35 && e.state === 'active' && e.move === 'walk' && e.detour <= 0) {
          e.detour = 0.8;
          e.detourSign = Math.random() < 0.5 ? -1 : 1;
        }
      }
      this.animate(e, dt);
    }

    // Light separation so packs don't stack
    for (let i = 0; i < this.list.length && !guest; i++) {
      const a = this.list[i];
      if (a.dead || a.state === 'held') continue;
      for (let j = i + 1; j < this.list.length; j++) {
        const b = this.list[j];
        if (b.dead || b.state === 'held') continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const min = a.def.half + b.def.half + 0.25, d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2), push = min - d;
          const pa = push * b.def.mass / (a.def.mass + b.def.mass), pb = push - pa; // the lighter one gives way
          a.pos.x -= (dx / d) * pa; a.pos.z -= (dz / d) * pa;
          b.pos.x += (dx / d) * pb; b.pos.z += (dz / d) * pb;
        }
      }
    }

    this.list = this.list.filter((e) => !e.dead);
    this.updateFireballs(dt);
    this.rings.update(dt);
    this.updateCorpses(dt);
    this.blobs.update(this.list);
  }

  // Unit direction to walk in to reach the player, around whatever is in between (e.way is set meanwhile)
  heading(e, p, dt) {
    if ((e.wayT -= dt) <= 0) { e.wayT = 0.2; e.way = wayTo(e.pos, p); }
    const to = e.way || p.pos;
    const dx = to.x - e.pos.x, dz = to.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
    return [dx / d, dz / d];
  }

  // Walking speed. Those left far behind hurry, or a fast player would never meet them again
  pace(e, dist) { return e.def.speed * (1 + clamp((dist - 18) / 16, 0, 1) * 0.6); }

  // Desired movement direction toward `target` with detours and lava avoidance.
  steer(e, dirX, dirZ, dt) {
    if (e.detour > 0) {
      e.detour -= dt;
      const ang = 1.2 * e.detourSign, c = Math.cos(ang), s = Math.sin(ang);
      const nx = dirX * c - dirZ * s, nz = dirX * s + dirZ * c;
      dirX = nx; dirZ = nz;
    }
    for (const l of lavaPools) { // away from the nearest edge
      const dx = e.pos.x - clamp(e.pos.x, l.minX, l.maxX), dz = e.pos.z - clamp(e.pos.z, l.minZ, l.maxZ), d = Math.hypot(dx, dz);
      const reach = e.def.half + 0.9;
      if (d === 0) { dirX += (e.pos.x - l.cx) * 2; dirZ += (e.pos.z - l.cz) * 2; }
      else if (d < reach) { dirX += (dx / d) * (reach - d) * 1.6; dirZ += (dz / d) * (reach - d) * 1.6; }
    }
    const l = Math.hypot(dirX, dirZ) || 1;
    return [dirX / l, dirZ / l];
  }

  accelerate(e, dirX, dirZ, speed, dt) {
    e.vel.x = damp(e.vel.x, dirX * speed, 6, dt);
    e.vel.z = damp(e.vel.z, dirZ * speed, 6, dt);
  }

  aiHusk(e, dt, p) {
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, dy = p.pos.y - e.pos.y;
    const dist = Math.hypot(dx, dz);
    e.cool -= dt;
    e.facing = Math.atan2(dx, dz);
    if (e.attackT > 0) {
      e.attackT -= dt;
      this.accelerate(e, dx / dist, dz / dist, 1.5, dt);
      if (e.attackT <= 0) {
        if (dist < 2.6 && Math.abs(dy) < 1.6 && !p.dead) p.damage(12, e.pos);
        this.cue(e, 'claw');
        e.cool = 1.1;
      }
      return;
    }
    if (dist < 1.9 && Math.abs(dy) < 1.6 && e.cool <= 0) { this.cue(e, 'shriek'); return; }
    const [wx, wz] = this.heading(e, p, dt);
    const [sx, sz] = this.steer(e, wx, wz, dt);
    // If the player is out of reach above, circle beneath them instead of grinding against the ledge
    const speed = dy > 2.5 && dist < 6 ? e.def.speed * 0.4 : this.pace(e, dist);
    this.accelerate(e, sx, sz, dist > 1.4 || e.way ? speed : 0, dt);
  }

  aiSpitter(e, dt, p) {
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, dy = p.pos.y - e.pos.y;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist, nz = dz / dist;
    e.facing = Math.atan2(dx, dz);
    e.fireCD -= dt;
    e.cool -= dt;
    e.strafeT -= dt;
    if (e.strafeT <= 0) { e.strafe *= -1; e.strafeT = rand(1.5, 3); }

    if (e.attackT > 0) {
      // Winding up a fireball
      e.attackT -= dt;
      this.accelerate(e, 0, 0, 0, dt);
      e.handMat.emissiveIntensity = 0.6 + (1 - e.attackT / 0.6) * 4;
      if (e.attackT <= 0) { this.throwFireball(e, p); e.handMat.emissiveIntensity = 0.6; }
      return;
    }
    if (dist < 2.4 && Math.abs(dy) < 1.8 && e.cool <= 0) {
      this.cue(e, 'swipe');
      e.cool = 1.4;
    }
    if (e.meleeT > 0) {
      e.meleeT -= dt;
      if (e.meleeT <= 0) {
        if (dist < 2.9 && Math.abs(dy) < 1.8 && !p.dead) p.damage(16, e.pos);
        this.cue(e, 'claw');
      }
    }
    let mx, mz;
    const [wx, wz] = this.heading(e, p, dt);
    if (dist > 18 || (e.blind && e.way)) { mx = wx; mz = wz; } // too far, or something is in the line of fire
    else if (dist < 9) { mx = -nx + -nz * e.strafe * 0.5; mz = -nz + nx * e.strafe * 0.5; }
    else { mx = -nz * e.strafe; mz = nx * e.strafe; }
    const [sx, sz] = this.steer(e, mx, mz, dt);
    this.accelerate(e, sx, sz, this.pace(e, dist), dt);

    if (e.fireCD <= 0 && dist < 40 && e.meleeT <= 0) {
      // only cast with line of sight
      e.center(_c).setY(e.pos.y + 2.0);
      p.chest(_w);
      _d.copy(_w).sub(_c);
      const len = _d.length();
      _d.normalize();
      e.blind = rayWorld(_c, _d, len) < len - 0.5;
      if (!e.blind) { this.cue(e, 'charge'); e.fireCD = rand(2.4, 3.4); }
      else e.fireCD = 0.5;
    }
  }

  throwFireball(e, p) {
    const origin = new THREE.Vector3(e.pos.x, e.pos.y + 2.0, e.pos.z);
    // Leave from the throwing hand unless it is poking into a wall
    if (e.rigged?.handWorld(_v) && !pointInSolid(_v)) origin.copy(_v);
    const target = p.chest(new THREE.Vector3());
    const speed = 19;
    const t = origin.distanceTo(target) / speed;
    target.addScaledVector(p.vel, t * 0.6); // partial lead so strafing still works
    const vel = target.sub(origin).normalize().multiplyScalar(speed);
    this.addFireball(origin, vel);
    if (G.net?.host) G.net.tell('f', ...[...origin.toArray(), ...vel.toArray()].map((v) => Math.round(v * 100) / 100));
  }

  addFireball(origin, vel) {
    const mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(fireGeo, fireMat), new THREE.Mesh(fireCoreGeo, fireCoreMat));
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.fireballs.push({ mesh, pos: origin, vel, life: 4, sound: G.sfx.fireball(origin) });
    G.sfx.spit(origin);
  }

  // Everyone sees the same fireballs and decides for themselves whether they were hit
  updateFireballs(dt) {
    const everyone = team();
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const f = this.fireballs[i];
      f.life -= dt;
      f.pos.addScaledVector(f.vel, dt);
      f.mesh.position.copy(f.pos);
      f.sound.move(f.pos);
      f.mesh.rotation.x += dt * 8; f.mesh.rotation.y += dt * 6;
      if (Math.random() < 0.8) G.fx.spark(f.pos, _v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)), 0.35, rand(0.08, 0.16), Math.random() < 0.5 ? 0xff5a00 : 0xffaa30, -1, 2);
      const struck = everyone.find((p) => !p.dead && p.chest(_c).distanceTo(f.pos) < 0.85);
      if (struck || f.life <= 0 || pointInSolid(f.pos)) {
        if (struck === G.player) struck.damage(16, f.pos);
        G.fx.burst(f.pos, 25, [0xff5a00, 0xffc040, 0x552200], 6, 0.5, 0.14, 5);
        G.fx.flash(f.pos, 0xff6a00, 40, 0.15);
        f.sound.stop();
        this.scene.remove(f.mesh);
        this.fireballs.splice(i, 1);
      }
    }
  }

  animate(e, dt) {
    const r = e.rig;
    e.mesh.position.copy(e.pos);
    if (e.state === 'spawn') e.mesh.position.y -= e.sunk;
    if (e.state !== 'held') {
      let diff = e.facing - e.mesh.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      e.mesh.rotation.y += diff * Math.min(1, dt * 10);
    }
    if (e.rigged) { this.animateRigged(e, dt); return; }
    if (e.type === 'brute') { animateBrute(e, dt); return; }
    const hs = Math.hypot(e.vel.x, e.vel.z);
    e.walk += dt * hs * (e.type === 'husk' ? 2.2 : 1.6);
    const sw = Math.sin(e.walk) * Math.min(1, hs / 3) * 0.7;
    r.legs[0].rotation.x = sw;
    r.legs[1].rotation.x = -sw;
    r.hips.position.y = (e.type === 'husk' ? 0.95 : 1.15) + Math.abs(Math.cos(e.walk)) * 0.05 * Math.min(1, hs / 3);

    if (e.type === 'husk') {
      const lunge = e.attackT > 0 ? 1 - e.attackT / 0.38 : 0;
      r.arms[0].rotation.x = -0.9 - sw * 0.5 - lunge * 1.2;
      r.arms[1].rotation.x = -0.9 + sw * 0.5 - lunge * 1.2;
      r.torso.rotation.x = 0.35 + lunge * 0.3;
    } else {
      const cast = e.attackT > 0 ? 1 - e.attackT / 0.6 : 0;
      r.arms[0].rotation.x = -0.4 - sw * 0.3 - cast * 2.2;
      r.arms[1].rotation.x = -0.4 + sw * 0.3 - cast * 2.2;
    }

    // Stagger: slumped and pulsing; held: shaking
    if (e.state === 'stagger') {
      r.torso.rotation.x = 0.8 + Math.sin(G.time * 4) * 0.05;
      r.head.rotation.z = Math.sin(G.time * 3) * 0.3;
    } else r.head.rotation.z = 0;
    if (e.state === 'held') {
      e.mesh.position.x += rand(-0.04, 0.04);
      e.mesh.position.z += rand(-0.04, 0.04);
    }

    // Emissive priority: hit flash > stagger pulse > burning
    const em = e.mat.emissive;
    if (e.flash > 0) { em.setRGB(1, 1, 1); e.mat.emissiveIntensity = 0.9; }
    else if (e.state === 'stagger') {
      const s = (Math.sin(G.time * 12) + 1) * 0.5;
      em.setRGB(1 - s * 0.8, 0.45 + s * 0.15, s);
      e.mat.emissiveIntensity = 0.9;
    } else if (e.burnT > 0) { em.setRGB(1, 0.35, 0); e.mat.emissiveIntensity = 0.35 + Math.random() * 0.2; }
    else { em.setRGB(0, 0, 0); e.mat.emissiveIntensity = 0; }
  }

  animateRigged(e, dt) {
    const r = e.rigged;
    if (e.state === 'stagger' || e.state === 'held') r.loop('stagger', 1, 0.12);
    else if (e.state === 'spawn' && !r.burn) r.loop('run', 1.1, 0.05); // arms work it out of the ground
    else r.locomote(e.vel, e.mesh.rotation.y, e.def.speed);
    r.update(dt);
    if (e.state === 'held') {
      e.mesh.position.x += rand(-0.04, 0.04);
      e.mesh.position.z += rand(-0.04, 0.04);
    }

    if (e.charge) {
      e.charge.visible = e.attackT > 0;
      if (e.charge.visible) {
        r.handWorld(e.charge.position);
        e.mesh.worldToLocal(e.charge.position);
        e.charge.scale.setScalar(0.15 + (1 - e.attackT / 0.6) * 0.85);
        e.charge.rotation.x += dt * 8;
      }
    }

    // Same priority as the procedural rigs: hit flash > stagger pulse > burning
    const c = r.tint.value;
    if (e.flash > 0) c.setRGB(0.55, 0.5, 0.45);
    else if (e.state === 'stagger') {
      const s = (Math.sin(G.time * 12) + 1) * 0.5;
      c.setRGB(1 - s * 0.8, 0.45 + s * 0.15, s).multiplyScalar(0.55);
    } else if (e.burnT > 0) c.setRGB(1, 0.35, 0).multiplyScalar(0.2 + Math.random() * 0.12);
    else c.setRGB(0, 0, 0);
  }

  // Bodies fall, lie for a moment, then sink into the floor.
  updateCorpses(dt) {
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const e = this.corpses[i];
      e.corpseT += dt;
      e.vel.x = damp(e.vel.x, 0, 5, dt);
      e.vel.z = damp(e.vel.z, 0, 5, dt);
      e.vel.y -= 28 * dt;
      moveBody(e.pos, e.vel, dt, e.def.half, e.def.height);
      e.rigged.tint.value.setRGB(0, 0, 0);
      e.rigged.update(dt);
      e.mesh.position.copy(e.pos);
      e.mesh.position.y -= Math.max(0, e.corpseT - (CORPSE_TIME - 1)) * 0.9;
      if (e.corpseT >= CORPSE_TIME) {
        this.disposeBody(e);
        this.corpses.splice(i, 1);
      }
    }
  }

  disposeBody(e) {
    this.scene.remove(e.mesh);
    if (e.rig.dispose) e.rig.dispose();
    else e.mesh.traverse((o) => { if (o.geometry && o.geometry !== fireGeo) o.geometry.dispose(); });
    e.mat.dispose();
    e.handMat.dispose();
  }

  // ---- Combat interface ----

  raycast(o, d, maxT) {
    let best = null;
    for (const e of this.list) {
      const hit = this.rayEnemy(e, o, d, maxT);
      if (hit && (!best || hit.t < best.t)) best = hit;
    }
    return best;
  }

  // Everything along the ray, nearest first
  raycastAll(o, d, maxT) {
    return this.list.map((e) => this.rayEnemy(e, o, d, maxT)).filter(Boolean).sort((a, b) => a.t - b.t);
  }

  rayEnemy(e, o, d, maxT) {
    let best = null;
    if (!e.dead && e.state !== 'spawn') {
      for (const s of e.def.spheres) {
        // Animated heads bob and lean, so the headshot sphere follows the bone
        if (!(s.head && e.rig.headWorld?.(_c))) _c.set(e.pos.x, e.pos.y + s.y, e.pos.z);
        _c.sub(o);
        const b = _c.dot(d);
        if (b < 0) continue;
        const c2 = _c.lengthSq() - b * b, r2 = s.r * s.r;
        if (c2 > r2) continue;
        const t = b - Math.sqrt(r2 - c2);
        if (t < maxT && (!best || t < best.t)) best = { enemy: e, t: Math.max(0, t), head: !!s.head };
      }
    }
    return best;
  }

  // opts: source ('gun', 'explosion' or 'burn'), by (number of the player, this one if left out), push (extra shove)
  damage(e, amount, point, dir, opts = {}) {
    const me = myId(), by = opts.by ?? me, guest = !!G.net?.guest;
    if (e.dead || e.state === 'spawn' || (e.state === 'held' && e.holder !== by)) return;
    if (guest) G.net.hit(e, amount, point, dir, opts);
    e.hp -= amount;
    e.flash = opts.source === 'burn' ? 0 : 0.06;
    if (opts.source !== 'burn') {
      if (e.def.molten) G.fx.impact(point);
      else G.fx.blood(point, dir, Math.min(10, 2 + amount * 0.3));
    }

    // Burning enemies shed armor when you hit them. Everyone has their own pickups, so only for own hits
    if (by === me && e.burnT > 0 && opts.source !== 'burn' && e.shardCD <= 0) {
      G.pickups.spawn('armor', point, 1, 4);
      e.shardCD = 0.25;
    }
    if (e.hp <= 0) { this.kill(e, 'normal', by); return; }
    if (!guest && !e.staggered && e.state === 'active' && e.hp <= e.maxHp * e.def.staggerAt) {
      e.state = 'stagger';
      e.staggered = true;
      e.staggerT = 4;
      this.slump(e);
    } else if (e.rigged && e.state === 'active' && opts.source !== 'burn' && amount >= 7 && e.rigged.locked <= 0 && e.t - (e.lastFlinch || 0) > 0.7) {
      e.lastFlinch = e.t;
      e.rigged.once('hit', 0.05);
    }
    if (e.state !== 'held' && dir) {
      const k = (opts.source === 'explosion' ? 0.12 : 0.04) / e.def.mass;
      const push = amount * k + (opts.push || 0) / e.def.mass;
      e.vel.x += dir.x * push;
      e.vel.z += dir.z * push;
    }
  }

  // The moment an enemy becomes ready for an execution
  slump(e) {
    e.attackT = 0;
    e.meleeT = 0;
    e.move = 'walk';
    e.handMat.emissiveIntensity = 0.6;
    e.rigged?.interrupt();
    G.sfx.stagger(e.pos);
  }

  ignite(e, by = myId()) {
    e.burnT = 6;
    e.burnTick = 0.5;
    e.burnBy = by;
  }

  // Player `by` takes hold of it for an execution or the Ripper; nobody else can hurt it meanwhile
  hold(e, by = myId()) {
    e.state = 'held';
    e.holder = by;
    e.holdT = 0;
    if (!G.net?.guest) return;
    e.mine = true; // until the host agrees or not, see net/world.js
    e.grabbedIn = G.net.n + 1;
    G.net.tell('g', e.id);
  }

  // A copy the host no longer has
  vanish(e) {
    e.dead = true;
    this.disposeBody(e);
  }

  kill(e, how = 'normal', by = myId()) {
    if (e.dead) return;
    e.dead = true;
    const c = e.center(new THREE.Vector3());
    const big = how !== 'normal';
    // Ordinary kills leave a falling body; executions and rips burst apart
    if (e.rigged && !big && e.rigged.actions.death) {
      if (e.charge) e.charge.visible = false;
      e.rigged.interrupt();
      e.rigged.once('death', 0.1);
      e.corpseT = 0;
      this.corpses.push(e);
      G.fx.gibs(c, e.def.gib, 5, 5);
    } else {
      this.disposeBody(e);
      G.fx.gibs(c, e.def.gib, big ? 26 : 14, big ? 9 : 7);
      if (e.def.molten) { G.fx.explosion(c, 2.5); G.sfx.explode(c); } // the furnace bursts; looks only, no damage
    }
    G.fx.flash(c, 0xff3010, big ? 70 : 30, 0.15);
    if (e.burnT > 0 && by === myId()) G.pickups.spawn('armor', c, 3, 5);
    G.sfx.kill(e.pos);
    G.net?.fell(e, how, by);
    if (!G.net?.guest) G.director.onKill(e, how, by);
  }

  radiusDamage(center, radius, dmg) {
    for (const e of [...this.list]) {
      if (e.dead) continue;
      e.center(_c);
      const d = _c.distanceTo(center);
      if (d > radius + e.def.half) continue;
      const k = 1 - clamp(d / (radius + e.def.half), 0, 1) * 0.6;
      _d.copy(_c).sub(center).normalize();
      _d.y = Math.max(_d.y, 0.3);
      this.damage(e, dmg * k, _c, _d, { source: 'explosion' });
      if (!e.dead && e.state !== 'held') e.vel.y += 6 * k / e.def.mass;
    }
  }

  // Best enemy in front of the player for melee-style abilities.
  findTarget(origin, fwd, maxDist, minDot, filter) {
    let best = null, bestScore = Infinity;
    for (const e of this.list) {
      if (e.dead || e.state === 'spawn' || e.state === 'held') continue;
      if (filter && !filter(e)) continue;
      e.center(_c).sub(origin);
      const dist = _c.length();
      if (dist > maxDist + e.def.half) continue;
      _c.normalize();
      const dot = _c.x * fwd.x + _c.z * fwd.z + _c.y * fwd.y;
      if (dot < minDot && dist > 1.2) continue;
      const score = dist * (2 - dot);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  igniteCone(origin, fwd, range, minDot) {
    const lit = [];
    for (const e of this.list) {
      if (e.dead || e.state === 'spawn') continue;
      e.center(_c).sub(origin);
      const dist = _c.length();
      if (dist > range) continue;
      _c.normalize();
      if (_c.dot(fwd) < minDot && dist > 2) continue;
      this.ignite(e);
      lit.push(e.id);
      if (G.net?.guest) e.litIn = G.net.n + 1;
    }
    if (lit.length && G.net?.guest) G.net.tell('i', ...lit);
    return lit.length;
  }

  clear() {
    for (const e of [...this.list, ...this.corpses]) this.disposeBody(e);
    for (const f of this.fireballs) { f.sound.stop(); this.scene.remove(f.mesh); }
    this.rings.clear();
    this.entrances.clear();
    this.list = [];
    this.corpses = [];
    this.fireballs = [];
  }
}
