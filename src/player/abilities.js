// The resource loop: Execution (health), Ripper (ammo), Ember Burst (armor), plus a basic melee.
import * as THREE from 'three';
import { G, rand } from '../core/state.js';

const EXEC_RANGE = 4.2;
const RIP_RANGE = 3.8;
const RIP_MAX = 3;
const RIP_REGEN = 10; // seconds per fuel pip
const EMBER_CD = 15;
// Ripper: chain bites, target comes apart, saw is out of view (seconds). SAW in slayer_clips.py matches.
export const RIP = { bite: 0.30, tear: 1.0, dur: 1.35 };
const PUNCH = { time: 0.34, hit: 0.11 }; // whole melee move, and when the fist connects

const _f = new THREE.Vector3(), _o = new THREE.Vector3(), _c = new THREE.Vector3(), _v = new THREE.Vector3();

export class Abilities {
  constructor() {
    this.action = null;
    this.fuel = RIP_MAX;
    this.fuelRegen = 0;
    this.emberCD = 0;
    this.meleeCD = 0;
    this.armT = 0;
    this.armDur = PUNCH.time;
    this.armHit = PUNCH.hit;  // seconds into the swing when the fist connects
    this.striking = false;    // a melee swing that has not connected yet
  }

  get busy() { return !!this.action || !!G.player.climb; } // both hands taken
  get fuelMax() { return RIP_MAX; }
  get fuelProgress() { return this.fuel >= RIP_MAX ? 1 : this.fuelRegen / RIP_REGEN; }
  get emberReady() { return 1 - this.emberCD / EMBER_CD; }

  aim() {
    const p = G.player;
    _o.set(p.pos.x, p.pos.y + p.eye, p.pos.z);
    G.camera.getWorldDirection(_f);
  }

  execTarget() {
    this.aim();
    return G.enemies.findTarget(_o, _f, EXEC_RANGE, 0.35, (e) => e.state === 'stagger');
  }
  ripTarget() {
    this.aim();
    return G.enemies.findTarget(_o, _f, RIP_RANGE, 0.5);
  }

  update(dt, input) {
    const p = G.player;
    this.emberCD = Math.max(0, this.emberCD - dt);
    this.meleeCD = Math.max(0, this.meleeCD - dt);
    this.armT = Math.max(0, this.armT - dt);
    if (this.striking && (p.dead || this.armDur - this.armT >= this.armHit)) {
      this.striking = false;
      if (!p.dead) this.strike();
    }
    if (this.fuel < RIP_MAX) {
      this.fuelRegen += dt;
      if (this.fuelRegen >= RIP_REGEN) { this.fuel++; this.fuelRegen = 0; }
    }

    if (this.action) { this.updateAction(dt); return; }
    if (p.dead || p.climb) return;

    if (input.hit('melee')) {
      const t = this.execTarget();
      if (t) this.startExecution(t);
      else if (this.meleeCD <= 0) this.melee();
    }
    if (input.hit('ripper')) {
      const t = this.ripTarget();
      if (!t) G.sfx.empty();
      else if (this.fuel < t.def.ripCost) { G.sfx.denied(); G.hud.denyRipper(); }
      else this.startRip(t);
    }
    if (input.hit('ember')) {
      if (this.emberCD > 0) G.sfx.empty();
      else this.ember();
    }
  }

  // Spot just in front of an enemy, on the player's side of it
  standBy(e) {
    const p = G.player, dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, k = (e.def.half + 0.9) / (Math.hypot(dx, dz) || 1);
    return new THREE.Vector3(e.pos.x + dx * k, Math.max(p.pos.y, e.pos.y), e.pos.z + dz * k);
  }

  startExecution(e) {
    const p = G.player;
    G.enemies.hold(e);
    p.locked = true;
    p.invuln = 1.0;
    this.action = { type: 'exec', e, t: 0, dur: 0.5, hitAt: 0.24, from: p.pos.clone(), to: this.standBy(e), done: false };
    this.armT = this.armDur = 0.46;
    this.armHit = this.action.hitAt;
    this.striking = false;
    p.show('exec');
    G.sfx.punch();
  }

  startRip(e) {
    const p = G.player;
    this.fuel -= e.def.ripCost;
    this.fuelRegen = this.fuel >= RIP_MAX ? 0 : this.fuelRegen;
    G.enemies.hold(e);
    p.locked = true;
    p.invuln = RIP.dur + 0.3;
    this.action = { type: 'rip', e, t: 0, dur: RIP.dur, hitAt: RIP.bite, from: p.pos.clone(), to: this.standBy(e), done: false, bitten: false };
    this.armT = 0;
    this.striking = false;
    p.show('saw');
    G.sfx.ripper(RIP.tear);
  }

  // Co-op: somebody else got to this enemy first
  lose(e) {
    const a = this.action;
    if (a?.e !== e || a.done) return;
    if (a.type === 'rip') this.fuel = Math.min(RIP_MAX, this.fuel + e.def.ripCost);
    this.action = null;
    G.player.locked = false;
    G.player.invuln = 0.4;
  }

  updateAction(dt) {
    const a = this.action, p = G.player, e = a.e;
    a.t += dt;
    // Turn the view toward the target
    const want = Math.atan2(-(e.pos.x - p.pos.x), -(e.pos.z - p.pos.z));
    let diff = want - p.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    if (!a.done || a.type === 'exec') {
      p.yaw += diff * Math.min(1, dt * 14);
      p.pitch += (-0.25 - p.pitch) * Math.min(1, dt * 8);
    }

    if (a.type === 'exec') {
      const k = Math.min(1, a.t / a.hitAt);
      p.pos.lerpVectors(a.from, a.to, 1 - Math.pow(1 - k, 3));
      if (!a.done && a.t >= a.hitAt) {
        a.done = true;
        const c = e.center(new THREE.Vector3());
        G.enemies.kill(e, 'exec');
        G.pickups.spawn('health', c, e.def.healthDrop, 4);
        G.hitstop = 0.09;
        G.trauma = Math.min(1, G.trauma + 0.5);
        G.sfx.execute();
        G.fx.flash(c, 0xff2010, 120, 0.2);
      }
    } else if (a.type === 'rip') {
      if (!a.done) {
        const k = Math.min(1, a.t / a.hitAt);
        p.pos.lerpVectors(a.from, a.to, 1 - Math.pow(1 - k, 3));
      }
      // The wound: on the near side of the body, just below the middle of the view
      e.center(_c);
      _v.set(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z).normalize();
      _c.addScaledVector(_v, e.def.half * 0.6);
      _c.y = p.pos.y + p.eye - 0.42;
      if (!a.bitten && a.t >= a.hitAt) {
        a.bitten = true;
        e.flash = 0.1;
        G.fx.burst(_c, 26, [0xa0120a, 0x6a0806, 0xff8a20], 8, 0.4, 0.06, 12);
        G.hitstop = 0.06;
        G.trauma = Math.min(1, G.trauma + 0.35);
        G.sfx.sawBite(RIP.tear - RIP.bite);
      }
      if (a.bitten && !a.done) {
        G.fx.burst(_c, 3, [0xffe0a0, 0xa0120a, 0x7a0a08], 7, 0.3, 0.04, 12);
        G.trauma = Math.max(G.trauma, 0.32);
      }
      if (!a.done && a.t >= RIP.tear) {
        a.done = true;
        p.locked = false; // free to move while the saw swings out
        const c = e.center(new THREE.Vector3());
        G.enemies.kill(e, 'rip');
        // Ammo piñata: scales with how expensive the rip was
        const n = e.def.ripCost;
        G.pickups.spawn('shells', c, 4 * n, 6);
        G.pickups.spawn('cells', c, 3 * n, 6);
        G.pickups.spawn('rockets', c, 2 * n, 6);
        G.hitstop = 0.07;
        G.trauma = Math.min(1, G.trauma + 0.4);
        G.sfx.execute();
      }
    }

    if (a.t >= a.dur) {
      this.action = null;
      p.locked = false;
      if (a.type === 'exec') p.vel.set(0, 4, 0);
    }
  }

  melee() {
    this.meleeCD = 0.55;
    this.armT = this.armDur = PUNCH.time;
    this.armHit = PUNCH.hit;
    this.striking = true;
    G.player.show('punch');
    G.sfx.punch();
  }

  // The fist connects with whatever is in front of the player at that moment.
  strike() {
    this.aim();
    const e = G.enemies.findTarget(_o, _f, 2.6, 0.55);
    if (e) {
      const c = e.center(new THREE.Vector3());
      G.enemies.damage(e, 22, c, _v.copy(_f), { source: 'gun', push: 9 });
      G.trauma = Math.min(1, G.trauma + 0.15);
      G.hitstop = Math.max(G.hitstop, 0.04);
      G.hud.hitmarker(false);
    }
  }

  ember() {
    this.emberCD = EMBER_CD;
    G.player.show('ember');
    this.aim();
    const n = G.enemies.igniteCone(_o, _f, 10, 0.55);
    G.sfx.ember();
    G.trauma = Math.min(1, G.trauma + 0.2);
    const start = _c.copy(_o).addScaledVector(_f, 0.8).add(_v.set(0, -0.3, 0));
    for (let i = 0; i < 90; i++) {
      _v.copy(_f).add(new THREE.Vector3(rand(-0.45, 0.45), rand(-0.3, 0.35), rand(-0.45, 0.45))).normalize().multiplyScalar(rand(8, 18));
      G.fx.spark(start, _v, rand(0.35, 0.7), rand(0.1, 0.25), [0xff3a00, 0xff8a20, 0xffd060][i % 3], -3, 2.2);
    }
    G.fx.flash(start, 0xff6a10, 120, 0.3, 14);
    if (n === 0) G.hud.prompt('NO TARGETS IGNITED', '#f84', 0.8);
  }
}
