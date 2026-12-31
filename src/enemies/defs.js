// Enemy tuning. Hit spheres are relative to the feet; `head: true` takes bonus damage.
// `hurry` is how much faster than `speed` it walks when left far behind (0.6), `mass` divides knockback, `healthDrop` is the number of health pickups from an execution, and
// `fly` lets it float: how high above the ground it stays at least, and how far above a player's feet it likes to be.
// `choke` puts it straight into the execute state when a sticky bomb goes off while stuck to it, for that many seconds.
// `procedural` marks enemies built in code, with no .glb to load.
// Seconds from the first flame until an enemy can move, attack and be hurt. One number for every quality level:
// players on different ones may share a fight. What it looks like is up to fx/entrance.js.
export const ENTRANCE = 1.1;

export const DEFS = {
  husk: {
    hp: 60, speed: 2.6, hurry: 0.35, half: 0.4, height: 1.9, mass: 1, healthDrop: 5, staggerAt: 0.35, ripCost: 1, gib: 0x7a5a44, score: 100,
    spheres: [{ y: 0.5, r: 0.35 }, { y: 1.2, r: 0.5 }, { y: 1.78, r: 0.28, head: true }],
  },
  spitter: {
    hp: 180, speed: 3.8, half: 0.6, height: 2.3, mass: 1, healthDrop: 7, staggerAt: 0.3, ripCost: 2, gib: 0x6a2a30, score: 250,
    spheres: [{ y: 0.55, r: 0.45 }, { y: 1.3, r: 0.68 }, { y: 1.9, r: 0.34, head: true }],
  },
  // Floats. Too tough to shoot down quickly, but one sticky bomb leaves it open to an execution. Attacks: aiBellows in enemies.js
  bellows: {
    hp: 220, speed: 4.4, half: 0.72, height: 2.4, mass: 2.5, healthDrop: 10, staggerAt: 0.25, ripCost: 2, gib: 0x4a4e52, score: 400,
    fly: { low: 0.9, above: 1.5 }, choke: 5,
    spheres: [{ y: 1.55, r: 0.8 }, { y: 1.1, r: 0.55 }, { y: 1.34, r: 0.42, head: true }],
  },
  // Attack ranges, damage and timing are at the top of brute.js
  brute: {
    hp: 520, speed: 4.2, half: 0.9, height: 3, mass: 6, healthDrop: 14, staggerAt: 0.22, ripCost: 3, gib: 0x4a403c, score: 600,
    procedural: true, molten: true,
    spheres: [{ y: 0.7, r: 0.6 }, { y: 1.95, r: 1.0 }, { y: 2.7, r: 0.38, head: true }],
  },
};
