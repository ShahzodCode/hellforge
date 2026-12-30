// Ledge climbing: finds a platform edge within reach, carries the player over it, and works both hands.
// The hands hook the edge, turn onto the balls of the palms as the head clears it, press down and let go.
import * as THREE from 'three';
import { G, clamp, damp } from '../core/state.js';
import { ARENA_R, boxes } from '../world/collision.js';
import { Hands, CURLS, newGrip, mixGrip } from './hands.js';

const REACH_UP = 2.25;     // highest edge above the feet that the hands can catch
const MIN_AIR = 0.35;      // lowest edge worth a climb while in the air ...
const MIN_GROUND = 0.6;    // ... and when walking into it
const REACH_FWD = 0.4;     // gap to the wall that still counts as within reach in the air
const PUSH_TIME = 0.1;     // seconds of walking into a platform before climbing it
const FACING = 0.6;        // how squarely the player must face the wall (cosine)
const RUN_OUT = 5.5;       // speed over the top when forward is held
const REGRAB = 0.45;       // seconds before the next climb after letting go

const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
// From a to b over `dur` seconds, leaving at speed va and arriving at speed vb
const glide = (a, b, va, vb, u, dur) => {
  const u2 = u * u, u3 = u2 * u;
  return a * (2 * u3 - 3 * u2 + 1) + va * dur * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3) + vb * dur * (u3 - u2);
};

function free(x, y, z, half, height) {
  if (Math.hypot(x, z) > ARENA_R - half - 0.3) return false;
  const e = 0.01;
  return !boxes.some((b) => x + half > b.min.x + e && x - half < b.max.x - e && z + half > b.min.z + e && z - half < b.max.z - e
    && y + height > b.min.y + e && y < b.max.y - e);
}

// The best platform edge ahead: facing it, top within reach, room to stand on it and to rise past it
function findLedge(p, dir, half, height, minRise, reach) {
  let best = null;
  for (const b of boxes) {
    const top = b.max.y, rise = top - p.pos.y;
    if (rise < minRise || rise > REACH_UP) continue;
    for (const ax of ['x', 'z']) {
      if (Math.abs(dir[ax]) < FACING) continue;
      const out = -Math.sign(dir[ax]); // the side of the box the player is on
      const side = ax === 'x' ? 'z' : 'x';
      const face = out > 0 ? b.max[ax] : b.min[ax];
      const gap = (p.pos[ax] - face) * out - half;
      if (gap < -half || gap > reach) continue;
      // Hands and feet stay clear of the platform's corners
      const inset = Math.min(0.42, (b.max[side] - b.min[side]) / 2);
      const s = clamp(p.pos[side], b.min[side] + inset, b.max[side] - inset);
      if (Math.abs(s - p.pos[side]) > 0.6) continue;
      const at = (d) => { const o = V(); o[ax] = face + out * d; o[side] = s; return o; }; // d metres out from the face
      const wall = at(half + 0.03), stand = at(-half - 0.12);
      if (!free(stand.x, top, stand.z, half, height)) continue;
      if (!free(wall.x, p.pos.y + 0.05, wall.z, half, rise + height)) continue;
      if (!best || gap < best.gap) {
        const n = V(); n[ax] = out;
        best = { gap, rise, top, wall, stand: stand.setY(top), edge: at(0).setY(top), n };
      }
    }
  }
  return best;
}

// Called after the player has moved. Starts a climb when one is wanted and possible.
export function tryClimb(p, dt, dir, wantsForward, half, height, gravity) {
  p.climbWait = Math.max(0, p.climbWait - dt);
  if (!wantsForward || p.climbWait > 0 || p.locked || p.dead || G.abilities.busy || G.abilities.armT > 0) { p.climbPush = 0; return; }
  let ledge;
  if (p.grounded) {
    ledge = findLedge(p, dir, half, height, MIN_GROUND, 0.05);
    p.climbPush = ledge ? p.climbPush + dt : 0;
    if (p.climbPush < PUSH_TIME) return;
  } else {
    p.climbPush = 0;
    ledge = findLedge(p, dir, half, height, MIN_AIR, REACH_FWD);
    // A jump that clears the edge by itself needs no hands
    if (!ledge || (p.vel.y > 0 && p.pos.y + p.vel.y ** 2 / (2 * gravity) > ledge.top + 0.1)) return;
  }
  p.climb = {
    ...ledge, t: 0, dur: 0.44 + 0.15 * ledge.rise, from: p.pos.clone(),
    vx: p.vel.x, vz: p.vel.z, vy: clamp(p.vel.y, -4, 2.5), jump: false, pulled: false,
  };
  p.climbPush = 0;
  p.dashTime = 0;
  G.sfx.climbGrab();
}

export function dropClimb(p) {
  if (!p.climb) return;
  p.climb = null;
  p.climbWait = REGRAB;
}

// Moves the player along the climb. The view stays free; pulling back lets go.
export function updateClimb(p, dt, input, half, height) {
  const c = p.climb;
  c.t += dt;
  const u = Math.min(1, c.t / c.dur), OVER = 0.42; // part of the climb spent going up before going over
  if (input.hit('jump')) c.jump = true;
  if (input.held('back') && !input.held('forward') && u < 0.6) {
    dropClimb(p);
    p.vel.set(c.n.x * 2, 0, c.n.z * 2);
    return false;
  }
  if (!c.pulled && u > 0.3) { c.pulled = true; G.sfx.climbPull(); }

  const run = input.held('forward') ? RUN_OUT : 1.5;
  const was = p.pos.clone();
  p.pos.y = glide(c.from.y, c.top, c.vy, 0, u, c.dur);
  if (u < OVER) {
    const k = u / OVER, d = OVER * c.dur;
    p.pos.x = glide(c.from.x, c.wall.x, clamp(c.vx, -4, 4), 0, k, d);
    p.pos.z = glide(c.from.z, c.wall.z, clamp(c.vz, -4, 4), 0, k, d);
    // Never into the wall while carrying speed; from under an overhang, swing out around its edge first
    const out = (p.pos.x - c.edge.x) * c.n.x + (p.pos.z - c.edge.z) * c.n.z;
    const min = half - Math.max(0, -c.gap) * (1 - smooth(u / 0.16));
    if (out < min) p.pos.addScaledVector(c.n, min - out);
  } else {
    const k = (u - OVER) / (1 - OVER), d = (1 - OVER) * c.dur;
    p.pos.x = glide(c.wall.x, c.stand.x, 0, -c.n.x * run, k, d);
    p.pos.z = glide(c.wall.z, c.stand.z, 0, -c.n.z * run, k, d);
  }
  if (dt > 0) p.vel.subVectors(p.pos, was).divideScalar(dt); // for the gun's sway and the sound of the wind
  p.grounded = false;
  if (u < 1) return false;

  p.pos.copy(c.stand);
  p.vel.set(-c.n.x * run, 0, -c.n.z * run);
  p.climb = null;
  p.grounded = true;
  p.coyote = 0.1;
  p.jumps = 1;
  p.landPush = 0.06;
  G.sfx.land(0.15);
  return c.jump;
}

// Tilts the view to follow the hands: slightly up to the edge, then down as the head comes over it.
// Only the camera leans, and it eases back before the climb ends.
export function climbView(p, dt) {
  const c = p.climb;
  let want = 0;
  if (c) {
    const u = c.t / c.dur, out = (p.pos.x - c.edge.x) * c.n.x + (p.pos.z - c.edge.z) * c.n.z;
    const down = Math.atan2(p.pos.y + p.eye - c.top, Math.max(0.35, out + 0.1)); // angle to the hands
    want = clamp(0.4 - down, -0.62, 0.12) * (1 - smooth((u - 0.6) / 0.25));
  }
  p.viewPitch = damp(p.viewPitch, want, 17, dt);
}

// ---------- Hands
const REACH_T = 0.09, LEAVE_T = 0.2; // seconds
const ARM = 0.76;                    // the hands push off once the arms are this long
const APART = 0.32;                  // metres from the middle to each hand
const TOE_OUT = 0.42;                // how far the fingers point outwards; straight ahead looks pinched in perspective

export class ClimbHands {
  constructor(scene) {
    this.hands = new Hands(scene);
    this.c = null;     // the climb being shown; outlives the player's so the hands can leave the view
    this.away = 0;     // 0..1 how far the gun is lowered
    this.sides = ['l', 'r'].map((side) => ({ side, sx: side === 'r' ? 1 : -1, gone: 0, from: newGrip(), grip: newGrip(), hook: newGrip(), press: newGrip(), rest: newGrip(), landed: false, off: false }));
  }

  // After the weapons have been posed: hides the gun and puts the hands on the edge
  update(dt) {
    const p = G.player, cam = G.camera;
    if (p.climb && p.climb !== this.c) {
      this.c = p.climb;
      for (const s of this.sides) { s.gone = 0; s.landed = s.off = false; }
    }
    if (G.state === 'dead' || p.dead) this.c = null;
    const c = this.c, active = !!c && p.climb === c;
    this.away = damp(this.away, active && c.t / c.dur < 0.8 ? 1 : 0, active ? 30 : 13, dt);
    if (this.away > 0.002) G.weapons.rig.position.y -= this.away * 0.8;
    if (!c || !this.hands.ready) { this.hands.visible = false; return; }

    const into = V().copy(c.n).negate(), right = V().crossVectors(into, UP);
    const eye = cam.position, over = smooth((eye.y - c.top + 0.22) / 0.5); // 0 hooked, 1 pressing down
    const fwd = cam.getWorldDirection(V()).setY(0).normalize(), camRight = V().crossVectors(fwd, UP);
    let busy = false;
    for (const s of this.sides) {
      const lead = s.sx > 0 ? 0 : 0.03; // the right hand is a touch earlier
      const spot = V().copy(c.edge).addScaledVector(right, s.sx * APART);
      s.hook.at.copy(spot).addScaledVector(into, 0.012).addScaledVector(UP, -0.012);
      s.hook.f.copy(into).multiplyScalar(0.62).addScaledVector(UP, 0.78).addScaledVector(right, s.sx * TOE_OUT).normalize();
      s.hook.n.copy(into).multiplyScalar(0.78).addScaledVector(UP, -0.62);
      s.hook.curl = CURLS.hook;
      s.press.at.copy(spot).addScaledVector(into, 0.11).addScaledVector(UP, 0.01);
      s.press.f.copy(into).addScaledVector(right, s.sx * TOE_OUT).normalize();
      s.press.n.set(0, -1, 0);
      s.press.curl = CURLS.open;
      // Out of view, low beside the body
      s.rest.at.copy(eye).addScaledVector(camRight, s.sx * 0.3).addScaledVector(UP, -0.62).addScaledVector(fwd, 0.22);
      s.rest.f.copy(fwd).addScaledVector(UP, 0.5).addScaledVector(camRight, s.sx * TOE_OUT).normalize();
      s.rest.n.copy(camRight).multiplyScalar(-s.sx * 0.6).addScaledVector(fwd, 0.4).addScaledVector(UP, -0.5).normalize();
      s.rest.curl = CURLS.relaxed;

      mixGrip(s.grip, s.hook, s.press, over);
      const reach = smooth((c.t - lead) / REACH_T);
      if (reach < 1) mixGrip(s.grip, s.rest, s.grip, reach);
      else if (!s.landed) {
        s.landed = true;
        G.fx.burst(spot, 5, [0x9a8f8a, 0x6e625c], 1.6, 0.4, 0.035, 6, { up: 0.6 });
      }
      const shoulder = V().copy(eye).addScaledVector(right, s.sx * 0.24).addScaledVector(UP, -0.24 + 0.1 * over).addScaledVector(into, -0.06 - 0.12 * over);
      if (!active || (over === 1 && shoulder.distanceTo(s.press.at) > ARM + lead)) s.off = true;
      if (s.off) s.gone = Math.min(1, s.gone + dt / LEAVE_T);
      if (s.gone > 0) mixGrip(s.grip, s.grip, s.rest, smooth(s.gone));
      if (s.gone < 1) busy = true;

      const pole = V().copy(right).multiplyScalar(s.sx * 0.04).addScaledVector(UP, -0.75 * (1 - over)).addScaledVector(c.n, 0.25 + 0.65 * over);
      this.hands.place(s.side, s.grip, shoulder, pole);
    }
    this.hands.visible = busy;
    if (!busy && !active) this.c = null;
  }
}
