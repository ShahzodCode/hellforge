import * as THREE from 'three';
import { G, clamp, damp } from '../core/state.js';
import { moveBody, inLava } from '../world/collision.js';
import { launchPads } from '../world/arena.js';
import { settings } from '../core/settings.js';
import { tryClimb, updateClimb, climbView } from './climb.js';

const SPEED = 11;
const GROUND_ACCEL = 85;
const AIR_ACCEL = 28;
const GRAVITY = 28;
const JUMP_V = 10.5;
const DOUBLE_JUMP_V = 10;
// A dash speeds up, peaks and eases out instead of switching speed in one frame
const DASH_PEAK = 38;
const DASH_EXIT = SPEED * 1.35; // momentum kept afterwards
const DASH_TIME = 0.22;
const DASH_RISE = 0.05;         // seconds to reach the peak
const DASH_FOV = 4;             // degrees of widening at full dash
const DASH_RECHARGE = 1.1;
const HALF = 0.38;
const HEIGHT = 1.8;
const SENS = 0.0022; // radians per mouse count at sensitivity 1

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _w = new THREE.Vector3();

// Metres covered `t` seconds into a dash entered at speed `v0`. Moving by the difference between two
// frames makes every dash equally long at any frame rate.
function dashDistance(t, v0) {
  const ease = (x) => x * x * x - (x * x * x * x) / 2; // integral of smoothstep
  const up = Math.min(t, DASH_RISE), fall = DASH_TIME - DASH_RISE, down = clamp(t - DASH_RISE, 0, fall);
  return v0 * up + (DASH_PEAK - v0) * DASH_RISE * ease(up / DASH_RISE)
    + DASH_PEAK * down - (DASH_PEAK - DASH_EXIT) * fall * ease(down / fall)
    + DASH_EXIT * Math.max(0, t - DASH_TIME);
}

export class Player {
  constructor() {
    this.pos = new THREE.Vector3(0, 0, 18);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.eye = 1.65;
    this.grounded = false;
    this.coyote = 0;
    this.jumps = 1;
    this.dashCharges = 2;
    this.dashRecharge = 0;
    this.dashTime = 0;  // seconds of dash left
    this.dashEntry = 0; // speed along the dash when it started
    this.dashDir = new THREE.Vector3();
    this.health = 100;
    this.armor = 50;
    this.maxHealth = 100;
    this.maxArmor = 100;
    this.ammo = { shells: 24, cells: 150, rockets: 6 };
    this.maxAmmo = { shells: 24, cells: 150, rockets: 10 };
    this.invuln = 0;
    this.dead = false;
    this.locked = false; // movement controlled by an ability (execution / ripper)
    this.bobT = 0;
    this.bobY = 0;
    this.landDip = 0;
    this.landPush = 0; // what landDip follows, so landings press down instead of snapping
    this.lavaTick = 0;
    this.fovKick = 0;
    this.pull = null;   // velocity the Harrow's harpoon drags the player at, see weapons.js
    this.climb = null;  // the ledge being climbed, see climb.js
    this.climbPush = 0; // seconds spent walking into a platform
    this.climbWait = 0; // seconds until the hands may grab again
    this.acts = 0;      // number and name of the latest one-off move, for the other players (avatar.js)
    this.act = '';
    this.hitFromBehind = false;
    this.safe = this.pos.clone(); // last firm ground, where a player who falls in lava ends up in co-op
    this.viewPitch = 0; // camera tilt while climbing; aim is not affected
  }

  // Tells the others about a move of the hands: shoot, kick, snipe, refill, draw, punch, exec, saw, ember
  show(act) { this.acts++; this.act = act; }

  get speedH() { return Math.hypot(this.vel.x, this.vel.z); }

  forward(out) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  look(input) {
    const zoomScale = 1 + (settings.get('controls.aimSensitivity') - 1) * G.weapons.zoom;
    const k = SENS * settings.get('controls.sensitivity') * zoomScale;
    const dy = settings.get('controls.invertY') ? -input.mouse.dy : input.mouse.dy;
    this.yaw -= input.mouse.dx * k;
    this.pitch = clamp(this.pitch - dy * k, -1.55, 1.55);
  }

  update(dt, input) {
    if (this.dead) { if (G.net) this.lieDown(dt, input); return; }
    this.invuln = Math.max(0, this.invuln - dt);
    this.look(input);

    // Dash recharge (one charge at a time)
    if (this.dashCharges < 2) {
      this.dashRecharge += dt;
      if (this.dashRecharge >= DASH_RECHARGE) { this.dashCharges++; this.dashRecharge = 0; }
    }

    if (this.locked) {
      this.vel.set(0, 0, 0);
      this.dashTime = 0;
      this.fovKick = damp(this.fovKick, 0, 8, dt);
      return;
    }

    climbView(this, dt);
    if (this.climb) {
      this.dashTime = 0;
      this.lavaTick = 0;
      this.bobY = damp(this.bobY, 0, 12, dt);
      this.landPush = damp(this.landPush, 0, 9, dt);
      this.landDip = damp(this.landDip, this.landPush, 24, dt);
      this.fovKick = damp(this.fovKick, 0, 6, dt);
      this.roll = damp(this.roll, 0, 10, dt);
      if (updateClimb(this, dt, input, HALF, HEIGHT)) { // jump was pressed on the way up
        this.vel.y = JUMP_V; this.coyote = 0; this.grounded = false;
        G.sfx.jump(false);
      }
      return;
    }

    this.forward(_f);
    _r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const fx = (input.held('forward') ? 1 : 0) - (input.held('back') ? 1 : 0);
    const sx = (input.held('right') ? 1 : 0) - (input.held('left') ? 1 : 0);
    _w.set(0, 0, 0).addScaledVector(_f, fx).addScaledVector(_r, sx);
    const hasWish = _w.lengthSq() > 0;
    if (hasWish) _w.normalize();

    // ---- Dash
    if (input.hit('dash')) {
      if (this.dashCharges > 0 && this.dashTime <= 0) {
        this.dashCharges--;
        if (this.dashCharges === 1) this.dashRecharge = 0;
        this.dashTime = DASH_TIME;
        this.dashDir.copy(hasWish ? _w : _f);
        this.dashEntry = clamp(this.vel.x * this.dashDir.x + this.vel.z * this.dashDir.z, 0, DASH_EXIT);
        G.sfx.dash();
        G.fx.dashLines();
      }
    }

    const dashing = this.dashTime > 0;
    if (dashing) {
      const t = DASH_TIME - this.dashTime;
      const v = dt > 0 ? (dashDistance(t + dt, this.dashEntry) - dashDistance(t, this.dashEntry)) / dt : 0;
      this.dashTime -= dt;
      this.vel.x = this.dashDir.x * v;
      this.vel.z = this.dashDir.z * v;
      this.vel.y = Math.max(this.vel.y, 0) * Math.exp(-41 * dt);
    } else if (this.pull) {
      this.vel.lerp(this.pull, 1 - Math.exp(-16 * dt));
      this.grounded = false; // off the floor at once, so nothing on it drags or burns
    } else {
      // ---- Walk / air control
      const hs = this.speedH;
      if (this.grounded) {
        const tx = _w.x * SPEED, tz = _w.z * SPEED;
        const dx = tx - this.vel.x, dz = tz - this.vel.z;
        const dl = Math.hypot(dx, dz), step = GROUND_ACCEL * dt;
        if (dl <= step) { this.vel.x = tx; this.vel.z = tz; }
        else { this.vel.x += (dx / dl) * step; this.vel.z += (dz / dl) * step; }
      } else {
        if (hasWish) {
          this.vel.x += _w.x * AIR_ACCEL * dt;
          this.vel.z += _w.z * AIR_ACCEL * dt;
          const cap = Math.max(SPEED, hs);
          const ns = this.speedH;
          if (ns > cap) { this.vel.x *= cap / ns; this.vel.z *= cap / ns; }
        }
        // bleed off excess momentum slowly
        const ns = this.speedH;
        if (ns > SPEED) {
          const k = Math.max(SPEED, ns - 6 * dt) / ns;
          this.vel.x *= k; this.vel.z *= k;
        }
      }
      this.vel.y = Math.max(this.vel.y - GRAVITY * dt, -45);
    }

    // ---- Jump / double jump
    if (input.hit('jump')) {
      if (this.grounded || this.coyote > 0) {
        this.vel.y = JUMP_V; this.coyote = 0; this.grounded = false; this.jumps = 1;
        G.sfx.jump(false);
      } else if (this.jumps > 0) {
        this.vel.y = DOUBLE_JUMP_V; this.jumps--;
        G.sfx.jump(true);
        G.fx.burst(this.pos, 10, 0xffb070, 3, 0.35, 0.08, 0, { up: -1 });
      }
    }

    const prevVy = this.vel.y;
    const wasGrounded = this.grounded;
    const res = moveBody(this.pos, this.vel, dt, HALF, HEIGHT);
    this.grounded = res.grounded;
    if (this.grounded) { this.coyote = 0.1; this.jumps = 1; if (!inLava(this.pos.x, this.pos.z)) this.safe.copy(this.pos); }
    else this.coyote = Math.max(0, this.coyote - dt);

    if (this.grounded && !wasGrounded && prevVy < -6) {
      this.landPush = Math.min(0.42, -prevVy * 0.017);
      G.sfx.land(Math.min(1, -prevVy / 25));
    }

    // ---- Grab a ledge
    tryClimb(this, dt, _f, fx > 0, HALF, HEIGHT, GRAVITY);
    if (this.climb) return;

    // ---- Launch pads
    if (this.grounded) {
      for (const p of launchPads) {
        if (Math.hypot(this.pos.x - p.x, this.pos.z - p.z) < p.r && this.pos.y < 0.5) {
          this.vel.set(p.dir.x * 7, 22, p.dir.z * 7);
          this.grounded = false; this.jumps = 1;
          G.sfx.pad();
          G.fx.burst(new THREE.Vector3(p.x, 0.3, p.z), 30, 0x55ff99, 8, 0.6, 0.12, -4, { up: 1 });
        }
      }
    }

    // ---- Lava: damage and pop the player out
    if (this.pos.y < 0.1 && inLava(this.pos.x, this.pos.z)) {
      this.lavaTick -= dt;
      if (this.lavaTick <= 0) {
        this.lavaTick = 0.3;
        this.damage(8, null, true);
        this.vel.y = 9;
        G.fx.burst(this.pos, 20, 0xff6a00, 6, 0.6, 0.12, -6, { up: 1 });
      }
    } else this.lavaTick = 0;

    // ---- Camera feel
    const hs = this.speedH;
    // A dash is a glide: no footsteps, or the view would rattle at three times the walking rate
    if (this.grounded && hs > 1 && !dashing) this.bobT += dt * Math.min(hs, SPEED) * 0.85;
    const bobAmp = this.grounded && !dashing ? Math.min(1, hs / SPEED) * 0.045 : 0;
    this.bobY = damp(this.bobY, Math.sin(this.bobT * 2) * bobAmp * settings.get('gameplay.bob'), 20, dt);
    this.landPush = damp(this.landPush, 0, 9, dt);
    this.landDip = damp(this.landDip, this.landPush, 24, dt);
    // Widens with speed, always gradually: a sudden change looks like being thrown backwards
    const wide = dashing ? DASH_FOV : Math.min(3, Math.max(0, hs - SPEED) * 0.4);
    this.fovKick = damp(this.fovKick, wide, dashing ? 9 : 6, dt);
    const strafe = (input.held('right') ? 1 : 0) - (input.held('left') ? 1 : 0);
    this.roll = damp(this.roll, -strafe * 0.02 - (this.dashTime > 0 ? this.dashDir.dot(_r) * 0.05 : 0), 10, dt);
  }

  // Co-op: down, but able to look around until somebody helps
  lieDown(dt, input) {
    this.look(input);
    this.vel.set(damp(this.vel.x, 0, 5, dt), Math.max(this.vel.y - GRAVITY * dt, -45), damp(this.vel.z, 0, 5, dt));
    this.grounded = moveBody(this.pos, this.vel, dt, HALF, HEIGHT).grounded;
    if (this.pos.y < 0.1 && inLava(this.pos.x, this.pos.z)) this.pos.copy(this.safe); // within reach of the others
    this.dashTime = 0;
  }

  getUp(health) {
    this.dead = this.locked = false;
    this.health = health;
    this.invuln = 2;
    this.vel.set(0, 0, 0);
  }

  damage(amount, fromPos, ignoreInvuln = false) {
    if (G.director.phase === 'done') return; // the run is already won
    if (G.state === 'ready') return; // co-op: not in the fight yet
    if (this.dead || (this.invuln > 0 && !ignoreInvuln)) return;
    let dmg = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, dmg * 0.6);
      this.armor -= absorbed;
      dmg -= absorbed;
    }
    this.health -= dmg;
    G.trauma = Math.min(1, G.trauma + 0.25 + amount * 0.01);
    G.sfx.hurt();
    let angle = null;
    if (fromPos) {
      const dx = fromPos.x - this.pos.x, dz = fromPos.z - this.pos.z;
      angle = Math.atan2(dx, -dz) + this.yaw; // relative to view, 0 = in front
    }
    this.hitFromBehind = angle !== null && Math.cos(angle) < 0;
    G.hud.hurt(amount, angle);
    if (this.health <= 0) {
      this.health = 0;
      this.dead = true;
      G.onDeath();
    }
  }

  // Returns true if the pickup was consumed.
  give(type, amount) {
    if (type === 'health') { if (this.health >= this.maxHealth) return false; this.health = Math.min(this.maxHealth, this.health + amount); }
    else if (type === 'armor') { if (this.armor >= this.maxArmor) return false; this.armor = Math.min(this.maxArmor, this.armor + amount); }
    else { if (this.ammo[type] >= this.maxAmmo[type]) return false; this.ammo[type] = Math.min(this.maxAmmo[type], this.ammo[type] + amount); }
    return true;
  }

  wants(type) {
    if (type === 'health') return this.health < this.maxHealth;
    if (type === 'armor') return this.armor < this.maxArmor;
    return this.ammo[type] < this.maxAmmo[type];
  }

  chest(out) { return out.set(this.pos.x, this.pos.y + 1.1, this.pos.z); }
}
