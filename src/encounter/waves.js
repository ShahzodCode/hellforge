// Wave definitions. `spawn` counts enemies per type (keys of enemies/defs.js), `cap` is the max number
// alive at once. Optional: `hint`, a tip shown when the wave starts, and `banner`, text to announce
// instead of the name.
export const WAVES = [
  { name: 'WAVE I', spawn: { husk: 7 }, cap: 7 },
  { name: 'WAVE II', spawn: { husk: 9, spitter: 2 }, cap: 8 },
  { name: 'WAVE III', spawn: { husk: 12, spitter: 4 }, cap: 10 },
  { name: 'WAVE IV', spawn: { husk: 8, spitter: 2, brute: 1 }, cap: 8, hint: 'JUMP OVER SHOCKWAVES' },
  { name: 'WAVE V', spawn: { husk: 16, spitter: 4, brute: 1, bellows: 1 }, cap: 11, hint: 'STICK A BOMB ON THE BELLOWS, THEN EXECUTE IT' },
  { name: 'WAVE VI', spawn: { husk: 14, spitter: 7, brute: 1, bellows: 2 }, cap: 12 },
  { name: 'WAVE VII', spawn: { husk: 22, spitter: 7, brute: 2, bellows: 2 }, cap: 13 },
  { name: 'WAVE VIII', banner: 'FINAL WAVE', spawn: { husk: 20, spitter: 9, brute: 3, bellows: 4 }, cap: 14 },
];

// Per-type limits on how many can be alive together, whatever the wave's cap
export const TYPE_CAP = { brute: 2, bellows: 2 };

// Co-op: more enemies in all, a few more at once, and each a little tougher. In sum nearly as much to beat per player.
export const teamScale = (players) => {
  const more = players - 1;
  return { count: 1 + 0.4 * more, cap: 2 * more, hp: 1 + 0.25 * more, typeCap: more >= 2 ? 1 : 0 };
};

// How far from the nearest player each type appears, in metres: [closest, farthest]
export const SPAWN_RANGE = { any: [11, 24], spitter: [14, 28], brute: [15, 28], bellows: [14, 28] };
