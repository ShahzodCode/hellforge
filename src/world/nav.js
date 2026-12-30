// Finding the way on foot. A grid of one-metre cells knows where a body can stand, and a distance field
// spreads from each player through the open ones, so enemies walk around walls, ruins and lava.
// Nothing here depends on the quality level: every machine gets the same answers.
import { ARENA_R, boxes, lavaPools } from './collision.js';

const N = Math.ceil(ARENA_R) * 2, HALF = N / 2, FAR = 1e6;
const BODY = 0.95;        // room for the widest enemy (half its width)
const HEAD = 3;           // anything whose underside is higher can be walked beneath
const STEP = [[1, 0, 5], [-1, 0, 5], [0, 1, 5], [0, -1, 5], [1, 1, 7], [1, -1, 7], [-1, 1, 7], [-1, -1, 7]]; // cost: 5 a metre

const open = new Uint8Array(N * N);
let fields = new Map();    // player -> { d: distances, from: their cell, wait }
const cells = [];         // indices of all open cells
let builtFor = -1;

const cell = (x, z) => {
  const i = Math.floor(x + HALF), j = Math.floor(z + HALF);
  return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
};
const midX = (c) => (c % N) - HALF + 0.5, midZ = (c) => Math.floor(c / N) - HALF + 0.5;

function build() {
  builtFor = boxes.length;
  cells.length = 0;
  for (let c = 0; c < N * N; c++) {
    const x = midX(c), z = midZ(c);
    const shut = Math.hypot(x, z) > ARENA_R - BODY - 0.4
      || boxes.some((b) => b.min.y < HEAD && b.max.y > 0.3 && x > b.min.x - BODY && x < b.max.x + BODY && z > b.min.z - BODY && z < b.max.z + BODY)
      || lavaPools.some((l) => x > l.minX - 0.6 && x < l.maxX + 0.6 && z > l.minZ - 0.6 && z < l.maxZ + 0.6);
    open[c] = shut ? 0 : 1;
    if (!shut) cells.push(c);
  }
}

// Open cells closest to a point that may itself be on top of something
function seeds(start) {
  if (open[start]) return [start];
  const seen = new Set([start]), found = [];
  let edge = [start];
  for (let ring = 0, last = 12; ring < last && edge.length; ring++) {
    const next = [];
    for (const c of edge) for (const [dx, dz] of STEP) {
      const i = (c % N) + dx, j = Math.floor(c / N) + dz, n = j * N + i;
      if (i < 0 || j < 0 || i >= N || j >= N || seen.has(n)) continue;
      seen.add(n);
      if (open[n]) { found.push(n); last = Math.min(last, ring + 2); } else next.push(n);
    }
    edge = next;
  }
  return found;
}

function spread(field, start) {
  field.fill(FAR);
  const buckets = Array.from({ length: 8 }, () => []); // costs are at most 7, so eight queues in a circle do
  let left = 0;
  for (const c of seeds(start)) { field[c] = 0; buckets[0].push(c); left++; }
  for (let d = 0; left > 0; d++) {
    const q = buckets[d % 8];
    for (let k = 0; k < q.length; k++) {
      const c = q[k];
      left--;
      if (field[c] !== d) continue;
      for (const [dx, dz, cost] of STEP) {
        const n = c + dz * N + dx;
        if (!open[n] || field[n] <= d + cost) continue;
        if (dx && dz && !(open[c + dx] && open[c + dz * N])) continue; // no cutting corners
        field[n] = d + cost;
        buckets[(d + cost) % 8].push(n);
        left++;
      }
    }
    q.length = 0;
  }
}

// Once a frame: follows the players, each at most five times a second
export function updateNav(dt, players) {
  if (builtFor !== boxes.length) { build(); fields.clear(); }
  if (fields.size !== players.length || players.some((p) => !fields.has(p))) {
    fields = new Map(players.map((p, i) => [p, fields.get(p) || { d: new Int32Array(N * N).fill(FAR), from: -1, wait: i * 0.05 }]));
  }
  for (const [p, f] of fields) {
    f.wait -= dt;
    const c = cell(p.pos.x, p.pos.z);
    if (c < 0 || c === f.from || (f.from >= 0 && f.wait > 0)) continue;
    f.from = c;
    f.wait = 0.2;
    spread(f.d, c);
  }
}

function clearWalk(x0, z0, x1, z1) {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.45);
  for (let i = 1; i <= n; i++) if (!open[cell(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n)]) return false;
  return true;
}

// The next point to walk to, or null when that player can be walked at directly (or can't be reached)
export function wayTo(pos, player) {
  const field = fields.get(player)?.d;
  if (!field || clearWalk(pos.x, pos.z, player.pos.x, player.pos.z)) return null;
  let c = cell(pos.x, pos.z), best = c < 0 ? FAR : field[c];
  if (best === FAR) { // squeezed against a wall: start from the best cell beside it
    const at = c;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const n = at + dz * N + dx;
      if (field[n] < best) { best = field[n]; c = n; }
    }
    return best === FAR ? null : { x: midX(c), z: midZ(c) };
  }
  let goal = -1;
  for (let k = 0; k < 14 && field[c] > 0; k++) {
    let next = -1, low = field[c];
    for (const [dx, dz] of STEP) {
      const n = c + dz * N + dx;
      if (field[n] < low && !(dx && dz && !(open[c + dx] && open[c + dz * N]))) { low = field[n]; next = n; }
    }
    if (next < 0) break;
    c = next;
    if (goal >= 0 && !clearWalk(pos.x, pos.z, midX(c), midZ(c))) break;
    goal = c;
  }
  return goal < 0 ? null : { x: midX(goal), z: midZ(goal) };
}

// Metres on foot from here to a player
export function walkDistance(pos, player) {
  const c = cell(pos.x, pos.z), d = c < 0 ? FAR : fields.get(player)?.d[c] ?? FAR;
  return d === FAR ? Infinity : d / 5;
}

// A random open spot between `min` and `max` metres from the nearest player, from which they can be reached.
// `taken(x, z)` may refuse spots, for example ones next to another enemy.
export function openSpot(players, min, max, taken = () => false) {
  if (builtFor !== boxes.length) build();
  let best = null, off = Infinity;
  for (let k = 0; k < 90; k++) {
    const c = cells[Math.floor(Math.random() * cells.length)], x = midX(c), z = midZ(c);
    let d = Infinity, nearest = null;
    for (const p of players) { const to = Math.hypot(p.pos.x - x, p.pos.z - z); if (to < d) { d = to; nearest = p; } }
    const f = fields.get(nearest);
    if (d < min * 0.8 || taken(x, z) || (f && f.from >= 0 && f.d[c] > max * 5 * 1.8)) continue;
    const miss = d < min ? min - d : d > max ? d - max : 0;
    if (!miss) return { x, z };
    if (miss < off) { off = miss; best = { x, z }; }
  }
  if (best) return best;
  const c = cells[Math.floor(Math.random() * cells.length)];
  return { x: midX(c), z: midZ(c) };
}
