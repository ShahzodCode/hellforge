// Everything monsters attack with, ready for any of them to use: things they throw, claw marks, shockwaves, and
// patches left on the ground. How it works for a new monster:
//
//   const a = G.enemies.attacks;
//   a.hold('fire', pos, 0.6)     a shot growing in the hand; call it every frame of the wind-up, size 0 to 1
//   a.cast('fire', from, player) throws it at a player (and tells the other computers in co-op)
//   a.slash(e)                   claw marks in front of enemy `e`, in its SLASH colour
//   a.rings.spawn(pos, r, dmg)   a shockwave along the ground, to be jumped over
//   a.patch(kind, pos, r, time)  'scorch' or 'pool' on the ground
//
// The host decides when an attack happens. Every player sees the same one and decides alone whether they were hit.
// All shots are drawn together in three draw calls, and claw marks and patches in one each.
import * as THREE from 'three';
import { G, rand, clamp, team, myId } from '../core/state.js';
import { rayWorld, pointInSolid } from '../world/collision.js';
import { dropClimb } from '../player/climb.js';

// Colours go from the middle outward. `r` is the size in metres, `tail` how long the flames trail behind, in sizes.
// `gravity` makes it fly in an arc, `turn` lets it follow its target (radians a second), `pool` is what it leaves.
export const SHOTS = {
  fire: { hot: 0xffe9a0, main: 0xff5408, dark: 0x3a0a02, r: 0.3, tail: 4.6, speed: 19, dmg: 16, life: 4, pitch: 1 },
  acid: { hot: 0xeeffb0, main: 0x62e012, dark: 0x0c2a04, r: 0.25, tail: 3, speed: 16, dmg: 10, life: 5, gravity: 13, pitch: 0.7, pool: { r: 1.7, time: 5, dmg: 6 } },
  hex: { hot: 0xf4d8ff, main: 0x9a2cff, dark: 0x16032e, r: 0.34, tail: 3.6, speed: 9.5, dmg: 20, life: 7, turn: 1.1, pitch: 1.6 },
  brimstone: { hot: 0xfff6b0, main: 0xf2b005, dark: 0x2a1c02, r: 0.4, tail: 3.2, speed: 13, dmg: 18, life: 6, turn: 0.4, pitch: 0.55, pool: { r: 1.4, time: 3, dmg: 4 } },
};
const SLASH = { husk: 0xffb29a, spitter: 0xff7a2a, other: 0xffffff };
const PATCHES = { scorch: 0, pool: 1 };
const KINDS = Object.keys(SHOTS);
const REACH = 0.85;       // metres from the middle of a player's chest that count as a hit
const HELD = -1;          // seed of a shot that is still in a hand
const SLASH_TIME = 0.26;
const RING_SPEED = 15;
const RING_CLEAR = 0.8;   // feet higher than this above the ring pass over it
const MAX = { shots: 48, slashes: 10, patches: 20 };

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3(), _s = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const Z = new THREE.Vector3(0, 0, 1), DOWN = new THREE.Vector3(0, -1, 0);
const cm = (v) => Math.round(v * 100) / 100;

// ---------- Looks. `iMain` is a colour plus a random number that makes each copy move differently
const VERT = (body) => /* glsl */`
attribute vec4 iMain; attribute vec3 iHot; attribute vec3 iDark;
uniform float uTime;
varying vec2 vUv; varying vec4 vMain; varying vec3 vHot, vDark; varying float vFace;
void main() {
  vUv = uv; vMain = iMain; vHot = iHot; vDark = iDark;
  vec3 p = position;
  ${body}
  vec4 at = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
  vFace = abs(dot(n, normalize(at.xyz)));
  gl_Position = projectionMatrix * at;
}`;
const FRAG = (body) => /* glsl */`
uniform float uTime; uniform sampler2D uMask;
varying vec2 vUv; varying vec4 vMain; varying vec3 vHot, vDark; varying float vFace;
void main() {
  vec3 c; float a = 1.0;
  ${body}
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

// A lump of slag with bright cracks
const CORE = [VERT(/* glsl */`
  p *= 1.0 + 0.2 * sin(p.x * 5.0 + iMain.a * 20.0) * sin(p.y * 6.0 + 1.0) + 0.1 * sin(p.z * 9.0 + iMain.a * 7.0);`), FRAG(/* glsl */`
  vec4 n = texture2D(uMask, vUv * vec2(0.9, 0.45) + vMain.a * 0.37 + uTime * vec2(0.02, 0.05));
  float crack = 1.0 - smoothstep(0.03, 0.17, abs(n.r - 0.5)), heat = clamp(crack + (n.b - 0.45) * 0.9, 0.0, 1.0);
  c = mix(vDark, vMain.rgb, smoothstep(0.05, 0.45, heat));
  c = mix(c, vHot, smoothstep(0.6, 1.1, heat));
  c = mix(vMain.rgb * 1.2, c, smoothstep(0.1, 0.5, vFace));`)];
// The fire around it, always facing the camera: ragged tongues licking outward over a soft glow
const CORONA = [VERT(''), FRAG(/* glsl */`
  vec2 q = (vUv - 0.5) * 2.0; float d = length(q); vec2 way = q / max(d, 0.001);
  vec4 n = texture2D(uMask, way * 0.33 + vec2(vMain.a, vMain.a * 1.7) - way * uTime * 0.02 + d * 0.12 - uTime * 0.23);
  float reach = 0.27 + (n.r * 0.6 + n.b * 0.4 - 0.36) * 0.75 + max(0.0, way.y) * 0.07;
  float fire = smoothstep(reach, reach - 0.16, d), glow = pow(max(0.0, 1.0 - d), 3.0);
  c = vMain.rgb * (fire * 1.1 + glow * 0.55) + vHot * smoothstep(reach - 0.08, reach - 0.26, d) * 0.5;`)];
// Flames streaming back from it. uv.y runs from the front (0) to the tip of the tail (1)
const FLAME = [VERT(/* glsl */`
  float back = uv.y * uv.y;
  p.x += sin(uTime * 17.0 + iMain.a * 9.0 + uv.y * 5.0) * 0.16 * back;
  p.y += cos(uTime * 14.0 + iMain.a * 5.0 + uv.y * 6.0) * 0.16 * back;`), FRAG(/* glsl */`
  vec4 n = texture2D(uMask, vec2(vUv.x * 0.5 + vMain.a, vUv.y * 0.42 - uTime * 0.9 + vMain.a * 0.7));
  float f = n.r * 0.65 + n.b * 0.35, solid = 1.0 - vUv.y;
  float body = solid * 1.05 + (f - 0.5) * 1.5;
  float soft = smoothstep(0.05, 0.75, vFace);
  a = smoothstep(0.28, 0.62, body) * soft * smoothstep(0.0, 0.12, solid) * smoothstep(0.12, 0.4, vUv.y); // open in front: the core shows
  c = mix(vMain.rgb * 0.6, vMain.rgb, smoothstep(0.35, 0.7, body));
  c = mix(c, vHot, smoothstep(0.78, 1.25, body * (0.6 + 0.4 * vFace)));`)];
// Three claw marks drawn across the air. The random number is how far the swing has come, 0 to 1
const CLAWS = [VERT(''), FRAG(/* glsl */`
  float head = vMain.a * 1.9, behind = head - vUv.x;
  float edge = 1.0 - abs(vUv.y * 2.0 - 1.0);
  a = step(0.0, behind) * smoothstep(0.95, 0.0, behind) * smoothstep(0.0, 0.5, edge) * smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
  c = mix(vMain.rgb, vHot, smoothstep(0.35, 0.0, behind) * edge);`)];
// Burnt ground whose cracks cool down, or a bubbling pool. iHot.x: time gone by, 0 to 1; iHot.y: 0 burnt, 1 pool
const GROUND = [VERT(''), FRAG(/* glsl */`
  vec2 q = vUv * 2.0 - 1.0; float d = length(q), age = vHot.x;
  vec4 n = texture2D(uMask, q * 0.22 + vMain.a);
  vec4 w = texture2D(uMask, q * 0.3 + vMain.a + uTime * vec2(0.05, 0.03));
  float rim = 1.0 - smoothstep(0.55, 0.95, d + (n.r - 0.5) * 0.7);
  if (vHot.y < 0.5) {
    float crack = smoothstep(0.35, 0.05, n.g) + smoothstep(0.55, 0.75, n.r) * 0.5;
    float heat = max(0.0, 1.0 - age * 3.0) * (1.0 - d);
    c = mix(vDark * 0.2, vMain.rgb * 1.4, clamp(crack * heat * 1.6, 0.0, 1.0));
    a = rim * 0.78 * smoothstep(1.0, 0.6, age);
  } else {
    float b = smoothstep(0.52, 0.62, w.r) + smoothstep(0.6, 0.7, w.b) * 0.6;
    c = mix(vMain.rgb * 0.35, vMain.rgb, clamp(b + smoothstep(0.35, 0.0, rim) * 0.7, 0.0, 1.0));
    a = smoothstep(0.0, 0.25, rim) * 0.85 * smoothstep(0.0, 0.05, age) * smoothstep(1.0, 0.85, age);
  }`)];

// Many copies of one shape, filled anew every frame
class Copies {
  constructor(scene, max, geo, [vertexShader, fragmentShader], uniforms, opts = {}) {
    this.max = max;
    for (const [name, size] of [['iMain', 4], ['iHot', 3], ['iDark', 3]]) geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(max * size), size).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, ...opts }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.sent = [this.mesh.instanceMatrix, geo.attributes.iMain, geo.attributes.iHot, geo.attributes.iDark];
  }
  begin() { this.mesh.count = 0; }
  add(matrix, main, seed, hot, dark) {
    const i = this.mesh.count, [, m, h, d] = this.sent;
    if (i >= this.max) return;
    this.mesh.setMatrixAt(i, matrix);
    m.setXYZW(i, main.r, main.g, main.b, seed);
    h.setXYZ(i, hot.r ?? hot.x, hot.g ?? hot.y, hot.b ?? hot.z);
    d.setXYZ(i, dark.r, dark.g, dark.b);
    this.mesh.count++;
  }
  end() {
    const n = this.mesh.count;
    this.mesh.visible = n > 0;
    if (n) for (const a of this.sent) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
}

// A drop shape along +Z: round in front, `tail` sizes long behind
function dropGeo(tail) {
  const line = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, front = t < 0.25;
    const z = front ? Math.cos(t / 0.25 * Math.PI / 2) : -(t - 0.25) / 0.75 * (tail - 1);
    line.push(new THREE.Vector2(Math.max(0.001, front ? Math.sin(t / 0.25 * Math.PI / 2) : (1 - ((t - 0.25) / 0.75) ** 1.4)), z));
  }
  return new THREE.LatheGeometry(line, 12).rotateX(Math.PI / 2);
}
function clawGeo() {
  const N = 14, pos = [], uv = [], normal = [], index = [];
  [[0.2, 0.96], [0, 1.05], [-0.2, 0.98]].forEach(([y, r], k) => {
    for (let i = 0; i <= N; i++) {
      const t = i / N, a = (t - 0.5) * 2.1, wide = 0.075 * Math.sin(t * Math.PI) + 0.004;
      for (const s of [0, 1]) { pos.push(Math.sin(a) * r, y + (s - 0.5) * 2 * wide, Math.cos(a) * r); uv.push(t, s); normal.push(0, 1, 0); }
      if (i < N) { const o = k * (N + 1) * 2 + i * 2; index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  return g;
}

export class Attacks {
  constructor(scene) {
    const uniforms = { uTime: { value: 0 }, uMask: { value: G.world.textures.lava } }, see = { transparent: true, depthWrite: false, side: THREE.DoubleSide };
    this.time = uniforms.uTime;
    this.cores = new Copies(scene, MAX.shots, new THREE.IcosahedronGeometry(1, 2), CORE, uniforms);
    this.flames = new Copies(scene, MAX.shots, dropGeo(4), FLAME, uniforms, see);
    this.claws = new Copies(scene, MAX.slashes, clawGeo(), CLAWS, uniforms, { ...see, blending: THREE.AdditiveBlending });
    this.ground = new Copies(scene, MAX.patches, new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), GROUND, uniforms, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.coronas = new Copies(scene, MAX.shots, new THREE.PlaneGeometry(1, 1), CORONA, uniforms, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.all = [this.cores, this.coronas, this.flames, this.claws, this.ground];
    this.rings = new Rings(scene);
    this.look = {};
    for (const k in SHOTS) this.look[k] = Object.fromEntries(['hot', 'main', 'dark'].map((c) => [c, new THREE.Color(SHOTS[k][c])]));
    this.white = new THREE.Color(0xfff4e6);
    this.shots = [];
    this.held = [];
    this.slashes = [];
    this.patches = [];
    // Drawn once out of sight, so the first real attack doesn't have to wait for its shaders
    _m.makeTranslation(0, -60, 0);
    for (const c of this.all) { c.add(_m, this.white, 0, this.white, this.white); c.end(); }
  }

  hold(kind, pos, size) { this.held.push({ kind, pos: pos.clone(), size }); }

  // Throws a shot from `from` at player `p`, a little ahead of where they are running
  cast(kind, from, p) {
    const s = SHOTS[kind], to = p.chest(new THREE.Vector3()), time = from.distanceTo(to) / s.speed;
    to.addScaledVector(p.vel, time * 0.6);
    const vel = to.sub(from).divideScalar(Math.max(0.05, to.length() / s.speed));
    if (s.gravity) vel.y += s.gravity * time / 2;
    const at = p === G.player ? myId() : p.id;
    this.shoot(kind, from, vel, at);
    if (G.net?.host) G.net.tell('f', ...[...from.toArray(), ...vel.toArray()].map(cm), KINDS.indexOf(kind), at);
  }

  // `kind` is a name, or its number when it comes from another computer
  shoot(kind, from, vel, target = -1) {
    kind = KINDS[kind] ?? kind;
    const s = SHOTS[kind];
    if (!s) return;
    this.shots.push({ kind, s, pos: from.clone(), vel: vel.clone(), life: s.life, target, seed: Math.random(), spin: rand(0, 6), age: 0, sound: G.sfx.fireball(from, s.pitch) });
    G.sfx.spit(from, s.pitch);
    this.puff(from, this.look[kind], 6, 3);
  }

  slash(e) {
    if (this.slashes.length >= MAX.slashes) this.slashes.shift();
    this.slashes.push({ e, t: 0, color: new THREE.Color(SLASH[e.type] ?? SLASH.other), tilt: rand(0.25, 0.7) * (Math.random() < 0.5 ? -1 : 1), size: e.def.half * 1.4 + 1, high: e.def.height * 0.62, flip: Math.random() < 0.5 });
  }

  patch(kind, pos, r, time, look = 'fire', dmg = 0) {
    if (this.patches.length >= MAX.patches) this.patches.shift();
    this.patches.push({ kind: PATCHES[kind], look: this.look[look], pos: pos.clone(), r, time, t: 0, dmg, tick: 0, seed: Math.random(), turn: rand(0, 6) });
  }

  puff(pos, look, count, speed) { G.fx.burst(pos, count, [look.main.getHex(), look.hot.getHex(), look.dark.getHex()], speed, 0.5, 0.13, 5); }

  update(dt) {
    this.time.value = (this.time.value + dt) % 1000;
    for (const c of this.all) c.begin();
    this.updateShots(dt);
    for (const h of this.held) this.drawShot(h.kind, h.pos, SHOTS[h.kind].r * h.size, null, HELD, G.time * 7);
    this.held.length = 0;
    this.updateSlashes(dt);
    this.updatePatches(dt);
    this.rings.update(dt);
    for (const c of this.all) c.end();
  }

  updateShots(dt) {
    const everyone = team();
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const f = this.shots[i], s = f.s;
      f.life -= dt;
      f.age += dt;
      if (s.gravity) f.vel.y -= s.gravity * dt;
      const prey = s.turn && f.age > 0.25 && everyone.find((p) => (p === G.player ? myId() : p.id) === f.target && !p.dead);
      if (prey) { // bends towards its target, never faster than `turn`
        const speed = f.vel.length();
        prey.chest(_c).sub(f.pos).normalize();
        _d.copy(f.vel).divideScalar(speed);
        const angle = _d.angleTo(_c);
        if (angle > 1e-3) f.vel.copy(_d.lerp(_c, Math.min(1, s.turn * dt / angle)).normalize().multiplyScalar(speed));
      }
      f.pos.addScaledVector(f.vel, dt);
      f.sound.move(f.pos);
      const struck = everyone.find((p) => !p.dead && p.chest(_c).distanceTo(f.pos) < REACH);
      if (struck || f.life <= 0 || pointInSolid(f.pos)) { this.shots.splice(i, 1); this.burst(f, struck); continue; }
      const look = this.look[f.kind];
      if (Math.random() < dt * 34) G.fx.spark(f.pos, _a.copy(f.vel).multiplyScalar(0.12).add(_b.set(rand(-1.2, 1.2), rand(-0.6, 1.6), rand(-1.2, 1.2))), rand(0.3, 0.6), rand(0.05, 0.12), (Math.random() < 0.6 ? look.main : look.hot).getHex(), s.gravity ? 9 : -2, 1.5);
      this.drawShot(f.kind, f.pos, s.r * Math.min(1, 0.5 + f.age * 5), f.vel, f.seed, f.spin + f.age * 7);
    }
  }

  drawShot(kind, pos, r, vel, seed, spin) {
    const l = this.look[kind];
    this.cores.add(_m.compose(pos, _q.setFromEuler(_e.set(spin, spin * 0.7, 0)), _s.setScalar(r * 0.62)), l.main, seed, l.hot, l.dark);
    // In the hand the flames stand up, in flight they stream behind
    if (vel) _q.setFromUnitVectors(Z, _d.copy(vel).normalize()); else _q.setFromUnitVectors(Z, DOWN);
    const long = vel ? SHOTS[kind].tail / 4 * Math.min(1, vel.length() / 12) : 0.55;
    this.flames.add(_m.compose(pos, _q, _s.set(r, r, r * long)), l.main, seed, l.hot, l.dark);
    this.coronas.add(_m.compose(pos, G.camera.quaternion, _s.setScalar(r * 6)), l.main, seed, l.hot, l.dark);
  }

  burst(f, struck) {
    const s = f.s, l = this.look[f.kind];
    f.sound.stop();
    if (struck === G.player) struck.damage(s.dmg, f.pos);
    this.puff(f.pos, l, 26, 7);
    G.fx.wave(f.pos, 1.5, l.main.getHex(), 0.22);
    G.fx.flash(f.pos, l.main.getHex(), 45, 0.18);
    G.sfx.splash(f.pos, s.pitch);
    // Leaves its mark on ground close by
    _a.copy(f.pos).addScaledVector(f.vel, -0.03).setY(Math.max(f.pos.y, 0) + 0.35);
    const drop = rayWorld(_a, DOWN, 3), reach = s.pool ? 3 : 1.1;
    if (drop >= reach || pointInSolid(_a)) return;
    _a.y -= drop - 0.02;
    if (s.pool) this.patch('pool', _a, s.pool.r, s.pool.time, f.kind, s.pool.dmg); else this.patch('scorch', _a, 1, 7, f.kind);
  }

  updateSlashes(dt) {
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.t += dt;
      if (s.t >= SLASH_TIME) { this.slashes.splice(i, 1); continue; }
      _q.setFromEuler(_e.set(0.12, s.e.mesh.rotation.y, s.tilt, 'YXZ'));
      _a.set(s.e.pos.x, s.e.pos.y + s.high, s.e.pos.z);
      this.claws.add(_m.compose(_a, _q, _s.set(s.flip ? -s.size : s.size, s.size, s.size)), s.color, s.t / SLASH_TIME, this.white, s.color);
    }
  }

  updatePatches(dt) {
    const p = G.player;
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const g = this.patches[i];
      g.t += dt;
      if (g.t >= g.time) { this.patches.splice(i, 1); continue; }
      this.ground.add(_m.compose(g.pos, _q.setFromEuler(_e.set(0, g.turn, 0)), _s.setScalar(g.r)), g.look.main, g.seed, _b.set(g.t / g.time, g.kind, 0), g.look.dark);
      if (!g.dmg || p.dead) continue;
      g.tick -= dt;
      if (g.tick <= 0 && p.grounded && Math.abs(p.pos.y - g.pos.y) < 0.6 && Math.hypot(p.pos.x - g.pos.x, p.pos.z - g.pos.z) < g.r) { g.tick = 0.5; p.damage(g.dmg, g.pos); }
    }
  }

  clear() {
    for (const f of this.shots) f.sound.stop();
    this.shots = [];
    this.slashes = [];
    this.patches = [];
    this.held.length = 0;
    this.rings.clear();
    for (const c of this.all) { c.begin(); c.end(); }
  }
}

export function shake(pos, amount) {
  const near = 1 - clamp(pos.distanceTo(G.player.pos) / 22, 0, 1);
  G.trauma = Math.min(1, G.trauma + amount * near);
}

// Hurts a player and throws them back. For another player, their own computer does it
export function strikePlayer(p, dmg, from, nx, nz, push, lift) {
  if (p.remote) { p.struck(dmg, from, nx, nz, push, lift); return; }
  if (p.dead || p.invuln > 0) return;
  p.damage(dmg, from);
  p.dashTime = 0;
  dropClimb(p); // knocked off the ledge
  p.vel.set(nx * push, lift, nz * push);
  p.grounded = false;
}

// ---------- Shockwaves ----------
// Rings that spread along the ground, for every player to dodge on their own screen. Being airborne when one passes avoids it, and so does cover.
export class Rings {
  constructor(scene) {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true).translate(0, 0.5, 0);
    const y = geo.attributes.position, col = new Float32Array(y.count * 3);
    for (let i = 0; i < y.count; i++) col.fill(y.getY(i) > 0.5 ? 0 : 1, i * 3, i * 3 + 3); // fades out at the top
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.pool = [];
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff7a20, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, r: 0, max: 1, dmg: 0, hit: false, live: false });
    }
    this.idx = 0;
  }

  spawn(pos, radius, dmg) {
    if (G.net?.host) G.net.tell('o', ...pos.toArray().map(cm), radius, dmg);
    const w = this.pool[this.idx++ % this.pool.length];
    w.mesh.position.copy(pos);
    w.mesh.position.y += 0.05;
    Object.assign(w, { r: 0, max: radius, dmg, hit: false, live: true });
    G.fx.burst(_a.copy(pos).setY(pos.y + 0.2), 45, [0xffc060, 0xff6a10, 0x6a5a50], 9, 0.6, 0.16, 12, { up: 1 });
    G.fx.flash(_a.setY(pos.y + 0.8), 0xff7a20, 90, 0.2);
    G.sfx.slam(pos);
    shake(pos, 0.55);
  }

  update(dt) {
    const p = G.player;
    for (const w of this.pool) {
      if (!w.live) continue;
      const prev = w.r, at = w.mesh.position;
      w.r += RING_SPEED * dt;
      if (w.r >= w.max) { w.live = w.mesh.visible = false; continue; }
      const k = 1 - w.r / w.max;
      w.mesh.visible = true;
      w.mesh.scale.set(w.r, 0.35 + k * 0.75, w.r);
      w.mesh.material.opacity = Math.min(1, k * 1.6);
      if (w.hit || p.dead) continue;
      const dx = p.pos.x - at.x, dz = p.pos.z - at.z, d = Math.hypot(dx, dz), dy = p.pos.y - at.y;
      if (d > w.r || d < prev - 0.5 || dy > RING_CLEAR || dy < -1.5) continue;
      w.hit = true;
      _a.copy(at).setY(at.y + 0.6);
      _d.set(dx, 0, dz).normalize();
      if (d > 0.1 && rayWorld(_a, _d, d) < d - 0.4) continue; // behind cover
      strikePlayer(p, w.dmg, at, _d.x, _d.z, 9, 6);
    }
  }

  clear() { for (const w of this.pool) w.live = w.mesh.visible = false; }
}
