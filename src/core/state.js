// Shared game context. Systems are attached in main.js and referenced lazily at update time.
export const G = {
  state: 'menu', // menu | ready (reset, waiting for pointer lock) | playing | paused | dead | won
  time: 0,
  trauma: 0,     // screen shake amount (0..1+)
  hitstop: 0,    // seconds of near-frozen time remaining
  net: null,     // the co-op session, see net/coop.js; null when playing alone
  others: [],    // other players taking part in the fight, usable like G.player by enemies
  avatars: [],   // other players, see player/avatar.js
  view: null,    // the camera the picture is drawn from (the player's own, except in ?player)
  kick: 0,       // camera pitch kick from recoil (visual only)
};

// Everyone enemies can go for, and this player's number (0 alone or as the host)
export const team = () => (G.others.length ? [G.player, ...G.others] : [G.player]);
export const myId = () => G.net?.id ?? 0;

export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
