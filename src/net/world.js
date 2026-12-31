// The fight as numbers: the host packs all enemies and the state of the waves, the guests' copies follow it.
// Every message holds everything, so somebody who joins late needs nothing special.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { ENTRANCE } from '../enemies/defs.js';

const TYPES = ['husk', 'spitter', 'brute', 'bellows'];
const STATES = ['spawn', 'active', 'stagger', 'held'];
const MOVES = ['walk', 'slam', 'recover', 'brace', 'charge', 'crouch', 'leap', 'stunned'];
const FORGET = 2;    // seconds until an enemy that only died here is believed to be alive after all
const JUMP = 4;      // metres; a longer step than this isn't smoothed
const _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

const cm = (v) => Math.round(v * 100) / 100, dm = (v) => Math.round(v * 10) / 10;

export const packEnemies = () => G.enemies.list.filter((e) => !e.dead).map((e) => [
  e.id, TYPES.indexOf(e.type), cm(e.pos.x), cm(e.pos.y), cm(e.pos.z), dm(e.vel.x), dm(e.vel.y), dm(e.vel.z), cm(e.facing),
  STATES.indexOf(e.state), Math.ceil(e.hp), MOVES.indexOf(e.move), cm(e.state === 'spawn' ? e.t : Math.max(0, e.moveT)), e.burnT > 0 ? 1 : 0, e.state === 'held' ? e.holder : -1,
]);

// Guests: brings the copies in line with the host's enemies
export function followEnemies(rows, net) {
  const here = new Map(G.enemies.list.map((e) => [e.id, e])), seen = new Set();
  for (const r of rows) {
    const id = r[0], spawning = STATES[r[9]] === 'spawn';
    seen.add(id);
    let e = here.get(id);
    if (!e) {
      if (net.clock - (net.fallen.get(id) ?? -FORGET) < FORGET) continue; // killed here, the host is about to hear of it
      e = G.enemies.spawn(TYPES[r[1]], _v.set(r[2], r[3], r[4]), { id, t: spawning ? r[12] : ENTRANCE });
      e.facing = e.mesh.rotation.y = r[8];
      e.to = e.pos.clone();
      e.toVel = new THREE.Vector3();
      e.known = r[10];
    }
    if (!e.dead) take(e, r, net);
  }
  for (const e of here.values()) if (!e.dead && !seen.has(e.id)) G.enemies.vanish(e);
}

function take(e, r, net) {
  const state = STATES[r[9]], hp = r[10];
  e.to.set(r[2], r[3], r[4]);
  e.toVel.set(r[5], r[6], r[7]);
  e.quiet = 0;
  e.facing = r[8];

  // Somebody else was faster, or it died: the host has the last word on who holds an enemy
  if (e.mine && net.acked >= e.grabbedIn && r[14] !== net.id) { e.mine = false; G.abilities.lose(e); }
  if (!e.mine && state !== e.state) {
    if (state === 'stagger') G.enemies.slump(e);
    if (e.state === 'spawn') { e.t = Math.max(e.t, ENTRANCE); G.enemies.arrive(e); }
    e.state = state;
  }
  e.holder = r[14];
  e.move = MOVES[r[11]];
  if (state !== 'spawn') e.moveT = r[12];
  if (r[13]) e.burnT = 1; else if (net.acked >= (e.litIn || 0)) e.burnT = 0;

  // Own hits the host hasn't counted yet are taken off here; what is left over was somebody else's doing
  const lost = e.known - hp - (e.counted || 0);
  e.known = hp;
  e.counted = 0;
  e.hp = hp - net.uncounted(e.id);
  if (lost > 3) { e.flash = 0.06; if (!e.def.molten && !r[13]) G.fx.blood(e.center(_v), _up, 3); }
}

// Guests, every frame: glides towards where the host has it, carrying on at the last known speed in between
export function followHost(e, dt) {
  e.attackT = Math.max(0, e.attackT - dt);
  e.meleeT = Math.max(0, e.meleeT - dt);
  e.moveT -= dt;
  if (!e.to || e.mine) { e.vel.set(0, 0, 0); return; }
  e.quiet += dt;
  if (e.quiet > 0.35) e.toVel.set(0, 0, 0);
  e.to.addScaledVector(e.toVel, dt);
  if (e.to.distanceTo(e.pos) > JUMP) e.pos.copy(e.to); else e.pos.lerp(e.to, 1 - Math.exp(-16 * dt));
  e.vel.copy(e.toVel);
  e.grounded = !e.def.fly && Math.abs(e.vel.y) < 0.5;
}
