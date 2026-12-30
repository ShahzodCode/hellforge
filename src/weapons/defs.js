// Weapon tuning. Add a new weapon here, give it a model in models.js and a fire branch in weapons.js.
//
// `view` places the gun in camera space (units: roughly metres, -z is forward):
//   pos / rot   hip pose of the gun's centre; rot is [pitch, yaw, roll] in radians, +yaw turns the
//               barrel toward the crosshair
//   aim         { pos, rot } pose while aiming (RMB): precision zoom, or the scattergun's sticky-bomb mod
//   reload      { pos, rot } pose while the left hand swaps the magazine
//   wide        extra x per unit of aspect ratio above 16:9, so ultrawide keeps the same framing
//
// `feel` tunes recoil: back / pitch / roll are impulses into a spring with `stiffness` and `damping`.
//
// `model` (optional) swaps the procedural viewmodel for a glTF file once it loads:
//   url     file under assets/
//   forward local axis the barrel points along in the file ('+x', '-x', '+z', '-z')
//   length  barrel-to-stock length in viewmodel units
//   hide    material names to hide (alternate attachments baked into the file)
//   muzzle  [x, y, z] muzzle position as a fraction of the model's bounds (0..1 per axis, z=0 is the front)
//   slide   part that moves when firing: connected pieces of `material` lying within from..to along
//           the barrel axis (file units), pushed back by up to `travel`
//   mag     detachable magazine the left hand swaps: like `slide`, plus a [lo, hi] height range (file y)
//   look    grading per material name, `all` applies to every one (see SpecGlossMaterial.setLook)
//   glow    emissive accents: color, and [idle, firing] power
//   lamp    [x, y, z] of the accent light, as fractions of the bounds
// Weapons without `model` are built in code, in forge.js.
//
// Optional rules: `cost` ammo per shot (1), `fade` metres over which damage drops after `falloff` (30),
// `pump` the left hand works the forend after a shot, `zoom` RMB aims, `hint` what RMB does, shown the
// first time the weapon is drawn in a run.
// `clips` is the prefix of the hand animations in assets/models/player/ (see player/character.js).
export const DEFS = {
  scattergun: {
    name: 'SCATTERGUN', clips: 'shotgun', pump: true, hint: 'STICKY BOMB (HOLD)', ammo: 'shells', interval: 0.85, pellets: 12, dmg: 7.5, spread: 0.075, range: 60, falloff: 12,
    view: { pos: [0.13, -0.2, -0.58], rot: [0.075, 0.03, -0.1], wide: 0.04, aim: { pos: [0.085, -0.19, -0.3], rot: [0.05, 0.02, -0.04] } },
    feel: { back: 3.4, pitch: 4.8, roll: 1.4, stiffness: 190, damping: 17 },
    flash: { color: 0xffb060, size: 0.42 },
    model: {
      url: 'assets/models/weapons/combat_shotgun.glb', forward: '+x', length: 1.0,
      hide: ['combatshotgun_poprocket', 'combatshotgun_poprocket_ammo', 'combatshotgun_tripleburst', 'combatshotgun_tripleburst_ammo'],
      muzzle: [0.5, 0.85, 0],
      slide: { material: 'combatshotgun_barrel', from: 13, to: 31, travel: 7 },
      look: {
        all: { alphaIsRoughness: true, clean: 0.8, rough: [0.12, 0.72], paint: [0.3, 0.27, 0.25], metal: [0.5, 0.46, 0.43], contrast: 1.35 },
        combatshotgun_barrel: { heatRect: [0.735, 0.09, 0.785, 0.76] },
      },
      glow: { color: 0xff6a18, power: [1.6, 14] },
      lamp: [0.5, 0.7, 0.25],
    },
  },
  pulse: {
    name: 'PULSE RIFLE', clips: 'plasma', zoom: true, hint: 'PRECISION AIM (HOLD)', ammo: 'cells', interval: 0.09, dmg: 10, spread: 0.012, range: 120, falloff: 40,
    precision: { interval: 0.3, dmg: 34, cost: 3 },
    view: { pos: [0.15, -0.21, -0.66], rot: [0.075, 0.03, -0.1], wide: 0.04, aim: { pos: [0, -0.262, -0.42], rot: [0.02, 0, 0] },
      reload: { pos: [0.14, 0.02, -0.8], rot: [0.55, 0.8, -0.2] } },
    feel: { back: 0.75, pitch: 0.7, roll: 0.5, stiffness: 520, damping: 34 },
    flash: { color: 0xb48cff, size: 0.46 },
    model: {
      url: 'assets/models/weapons/plasma_rifle.glb', forward: '+x', length: 0.95,
      hide: ['plasma_mod_01', 'plasma_mod_01_glass', 'plasma_mod_02', 'plasma_mod_02_glass'],
      muzzle: [0.5, 0.665, 0],
      slide: { material: 'plasma_base', from: 73.5, to: 95, travel: 2.2 },
      mag: { material: 'plasma_base', from: 2, to: 25, height: [3.3, 16] },
      look: { all: { clean: 0.8, rough: [0.12, 0.75], paint: [0.42, 0.4, 0.42], metal: [0.52, 0.5, 0.54], contrast: 1.25 } },
      glow: { color: 0x9a5cff, power: [2.2, 9] },
      lamp: [0.1, 0.66, 0.62],
    },
  },
  // Twin barrels: huge up close, weak past a few steps, and a harpoon that drags you to the target
  harrow: {
    name: 'HARROW', clips: 'shotgun', pump: true, hint: 'HARPOON',
    ammo: 'shells', cost: 2, interval: 1.45, pellets: 20, dmg: 8.5, spread: 0.095, range: 60, falloff: 8, fade: 24,
    hook: { range: 26, min: 4, cone: 0.9965, fly: 0.09, speed: 27, time: 1.4, stop: 1.9, cooldown: 6 },
    view: { pos: [0.13, -0.2, -0.54], rot: [0.075, 0.03, -0.1], wide: 0.04 },
    feel: { back: 4.6, pitch: 6.4, roll: 2, stiffness: 150, damping: 15 },
    flash: { color: 0xffb648, size: 0.56 },
  },
  // Slow shells that burst: for groups. Close blasts hurt and throw the player too
  siege: {
    name: 'SIEGE LAUNCHER', clips: 'shotgun', hint: 'BURST SHELLS EARLY',
    ammo: 'rockets', interval: 1.0, dmg: 35, shell: { speed: 42, life: 4, radius: 4.5, splash: 80, self: 22 },
    view: { pos: [0.14, -0.23, -0.56], rot: [0.075, 0.03, -0.08], wide: 0.04 },
    feel: { back: 3.6, pitch: 5, roll: 1, stiffness: 150, damping: 17 },
    flash: { color: 0xff7a30, size: 0.5 },
  },
  // One slow, exact shot that goes through everything in line; drinks the pulse rifle's cells
  lance: {
    name: 'RAIL LANCE', clips: 'plasma', zoom: true, hint: 'AIM (HOLD)',
    ammo: 'cells', cost: 20, interval: 1.3, dmg: 130, pierce: 0.85, range: 120, falloff: 120,
    view: { pos: [0.15, -0.21, -0.66], rot: [0.075, 0.03, -0.1], wide: 0.04, aim: { pos: [0.075, -0.2, -0.5], rot: [0.02, 0.01, -0.03] } },
    feel: { back: 3.2, pitch: 4.4, roll: 0.8, stiffness: 170, damping: 18 },
    flash: { color: 0x9df0ff, size: 0.5 },
  },
};
export const ORDER = ['scattergun', 'pulse', 'harrow', 'siege', 'lance']; // keys 1 to 5
export const STICKY_CD = 4.5;
// A gun keeps recovering while it is put away. The next one may fire after this many seconds at most, so
// switching is worth it but never adds up to several guns firing at full rate.
export const SWITCH_GAP = 0.75;
