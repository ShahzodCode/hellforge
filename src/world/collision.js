// Collision and spatial queries: AABB solids, the radial arena wall, lava regions.
export const ARENA_R = 46;
export const boxes = [];      // { min: Vector3, max: Vector3 }
export const lavaPools = [];  // { minX, maxX, minZ, maxZ, cx, cz }

function sweepAxis(pos, half, h, axis, delta) {
  if (delta === 0) return false;
  pos[axis] += delta;
  let hit = false;
  for (const b of boxes) {
    if (pos.x + half <= b.min.x || pos.x - half >= b.max.x || pos.z + half <= b.min.z || pos.z - half >= b.max.z ||
        pos.y + h <= b.min.y || pos.y >= b.max.y) continue;
    hit = true;
    if (axis === 'y') pos.y = delta < 0 ? b.max.y : b.min.y - h;
    else if (axis === 'x') pos.x = delta > 0 ? b.min.x - half : b.max.x + half;
    else pos.z = delta > 0 ? b.min.z - half : b.max.z + half;
  }
  return hit;
}

// Moves an upright box body (pos = feet center) through the world. Mutates pos & vel.
export function moveBody(pos, vel, dt, half, height) {
  const res = { grounded: false, hitWall: false, hitCeil: false };
  const maxV = Math.max(Math.abs(vel.x), Math.abs(vel.y), Math.abs(vel.z));
  const steps = Math.max(1, Math.ceil((maxV * dt) / 0.3));
  const sdt = dt / steps;
  for (let i = 0; i < steps; i++) {
    if (sweepAxis(pos, half, height, 'x', vel.x * sdt)) { vel.x = 0; res.hitWall = true; }
    if (sweepAxis(pos, half, height, 'z', vel.z * sdt)) { vel.z = 0; res.hitWall = true; }
    const dy = vel.y * sdt;
    if (sweepAxis(pos, half, height, 'y', dy)) {
      if (dy < 0) res.grounded = true; else res.hitCeil = true;
      vel.y = 0;
    }
    if (pos.y <= 0) { pos.y = 0; if (vel.y < 0) vel.y = 0; res.grounded = true; }
  }
  const r = Math.hypot(pos.x, pos.z), lim = ARENA_R - half - 0.3;
  if (r > lim) {
    const nx = pos.x / r, nz = pos.z / r;
    pos.x = nx * lim; pos.z = nz * lim;
    const vn = vel.x * nx + vel.z * nz;
    if (vn > 0) { vel.x -= vn * nx; vel.z -= vn * nz; }
    res.hitWall = true;
  }
  return res;
}

function rayBox(o, d, b) {
  let tmin = 0, tmax = Infinity;
  for (const a of ['x', 'y', 'z']) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < b.min[a] || o[a] > b.max[a]) return null;
    } else {
      let t1 = (b.min[a] - o[a]) / d[a], t2 = (b.max[a] - o[a]) / d[a];
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}

// Distance along a normalized ray to the first solid surface (floor, boxes, outer wall).
export function rayWorld(o, d, maxD) {
  let best = maxD;
  if (d.y < 0) { const t = -o.y / d.y; if (t >= 0 && t < best) best = t; }
  for (const b of boxes) { const t = rayBox(o, d, b); if (t !== null && t < best) best = t; }
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-9) {
    const bq = 2 * (o.x * d.x + o.z * d.z), c = o.x * o.x + o.z * o.z - ARENA_R * ARENA_R;
    const disc = bq * bq - 4 * a * c;
    if (disc >= 0) { const t = (-bq + Math.sqrt(disc)) / (2 * a); if (t > 0 && t < best) best = t; }
  }
  return best;
}

export function inLava(x, z) {
  for (const l of lavaPools) if (x > l.minX && x < l.maxX && z > l.minZ && z < l.maxZ) return true;
  return false;
}

export function pointInSolid(p) {
  if (p.y < 0) return true;
  for (const b of boxes) if (p.x > b.min.x && p.x < b.max.x && p.y > b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z) return true;
  return Math.hypot(p.x, p.z) > ARENA_R;
}
