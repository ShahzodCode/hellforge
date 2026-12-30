// Co-op for up to four players. One of them, the host, runs the fight: waves, where enemies appear, what they do and
// their health. Every player runs their own movement, weapons and pickups, and decides whether an attack hit them,
// so dodging always feels right however slow the connection is.
//
// Everyone sends one message 15 times a second:
//   { t: 's', r: run, n: number, p: player snapshot or null, e: events, w: the fight (host only, see world.js) }
// Events are arrays, first the kind, then:
//   from guests to the host   d id amount x y z dx dy dz source push   hits on an enemy, added up
//                             g id   takes hold of it (execution, ripper)     k id how   finished it that way
//                             i id id ...   set on fire
//   from the host to guests   k id how player   died        c id cue   see CUES in enemies.js
//                             f x y z vx vy vz   fireball    o x y z radius damage   shockwave
//                             h player damage x y z nx nz push lift   an attack that should hit that player
//   from anyone               b x y z radius   explosion     r player   helped them up
// Rarer messages: { t: 'go', r } starts a run, { t: 'end', ... } ends it with the results.
import * as THREE from 'three';
import { G, clamp, rand } from '../core/state.js';
import { rayWorld } from '../world/collision.js';
import { Avatar, loadAvatars, snapshotOf } from '../player/avatar.js';
import { dropClimb } from '../player/climb.js';
import { DEFS } from '../weapons/defs.js';
import { strikePlayer } from '../enemies/brute.js';
import { packEnemies, followEnemies } from './world.js';

export const COLORS = [0x5f9f3a, 0xd2452a, 0x3f86d8, 0xe0a92c]; // by player number
const START_X = [-1.2, 1.2, -3.6, 3.6]; // side by side at the start, by player number
const EVERY = 1 / 15;
const SILENT = 6;        // seconds without a message until a player no longer takes part
const HOST_LOST = 15;    // ... and until guests give up on the host
const HELP = { reach: 2.8, time: 2.5, health: 50 };
const DODGED = 4.5;      // metres; whoever is farther from the attacker than this got away in time
const SOURCES = ['gun', 'explosion'];
const SHOT = { // how other players' shots look: rays drawn, spread, colour, width
  scattergun: [4, 0.075, 0xffc080, 0.025, 'shotgun'], harrow: [6, 0.095, 0xffc080, 0.025, 'harrow'],
  pulse: [1, 0.012, 0xb89aff, 0.022, 'rifle'], lance: [1, 0, 0x58d8ff, 0.12, 'lance'],
};

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const cm = (v) => Math.round(v * 100) / 100;
const xyz = (v) => [cm(v.x), cm(v.y), cm(v.z)];
const sane = (list) => list.every((v) => typeof v !== 'number' || Number.isFinite(v));

// Another player. Enemies treat it like G.player: same fields, but being hurt is sent to them.
class Mate {
  constructor(net, { id, name }) {
    Object.assign(this, { net, id, name, color: COLORS[id], remote: true, inFight: false, dead: false, grounded: true, invuln: 0, quiet: 0, health: 100, seq: 0, helping: -1, shots: 0, helpedT: 0 });
    this.pos = new THREE.Vector3(0, 0, 18);
    this.vel = new THREE.Vector3();
    this.state = null;
    this.avatar = null;
    loadAvatars().then(() => {
      if (this.gone) return;
      this.avatar = new Avatar(G.scene, { name, color: this.color });
      this.avatar.root.visible = false;
      G.renderer.compileAsync(this.avatar.root, G.camera, G.scene).catch(() => {}); // shaders ready before the first look
    }).catch((err) => console.warn('[coop] player model failed to load', err));
  }

  chest(out) { return out.set(this.pos.x, this.pos.y + 1.1, this.pos.z); }

  damage(amount, from) { this.net.tell('h', this.id, amount, ...xyz(from), 0, 0, 0, 0); }

  struck(amount, from, nx, nz, push, lift) { this.net.tell('h', this.id, amount, ...xyz(from), cm(nx), cm(nz), push, lift); }

  take(s) {
    if (!DEFS[s.gun] || !sane([s.x, s.y, s.z, s.vx, s.vy, s.vz, s.yaw, s.pitch])) return;
    if (!this.inFight) { this.inFight = true; this.shots = s.act[0]; this.net.recount(); }
    this.state = s;
    this.pos.set(s.x, s.y, s.z);
    this.vel.set(s.vx, s.vy, s.vz);
    this.grounded = s.ground;
    // Just helped up from here: they hear of it a moment later, until then their messages still say dead
    if (!s.dead) this.helpedT = 0;
    const dead = s.dead && this.helpedT <= 0;
    if (dead && !this.dead) this.net.fellDown(this);
    this.dead = dead;
    this.health = s.hp;
    this.helping = s.help ?? -1;
    this.avatar?.apply(s);
    if (s.act[0] !== this.shots) { this.shots = s.act[0]; this.net.showMove(this, s.act[1]); }
  }

  update(dt) {
    this.quiet += dt;
    this.helpedT -= dt;
    if (!this.inFight) return;
    if (this.quiet > SILENT) { this.stepOut(); return; }
    const s = this.state;
    if (this.quiet > 0.4) s.vx = s.vy = s.vz = 0;
    this.vel.set(s.vx, s.vy, s.vz);
    this.pos.x += s.vx * dt;
    this.pos.z += s.vz * dt;
    if (!s.ground) this.pos.y += s.vy * dt;
    if (!this.avatar) return;
    if (!this.avatar.state) this.avatar.apply(s);
    // Players can walk through each other: no looking at a model from inside
    this.avatar.root.visible = Math.hypot(this.avatar.pos.x - G.camera.position.x, this.avatar.pos.z - G.camera.position.z) > 0.6 || Math.abs(this.avatar.pos.y - G.player.pos.y) > 2;
    this.avatar.update(dt);
    if (this.avatar.tag) this.avatar.tag.material.depthTest = !this.dead; // the fallen can be found through walls
  }

  stepOut() {
    this.inFight = false;
    if (this.avatar) { this.avatar.root.visible = this.avatar.flash.visible = false; }
    this.net.recount();
  }

  leave() { this.gone = true; this.stepOut(); this.avatar?.dispose(); this.avatar = null; }
}

export class Coop {
  // `on`: { begin(), end(results), closed(reason), changed() }
  constructor(link, on) {
    Object.assign(this, { link, on, id: link.hello.id, name: link.hello.name, color: COLORS[link.hello.id], running: false, run: 0 });
    this.host = this.id === 0;
    this.guest = !this.host;
    this.mates = new Map();
    this.shells = [];
    for (const p of link.hello.players) this.mates.set(p.id, new Mate(this, p));
    this.clear();
    link.onNews = (n) => this.news(n);
    link.onMessage = (from, m) => {
      const mate = this.mates.get(from);
      if (!mate) return;
      try { this.read(mate, m); } catch (err) { console.warn('[coop] bad message', err); }
    };
    link.onClose = () => on.closed('The connection was lost.');
  }

  get players() { return [this, ...this.mates.values()].sort((a, b) => a.id - b.id); }
  get invite() {
    const local = /^(localhost|127\.|\[::1\])/.test(location.host);
    return `${local && this.link.hello.home ? this.link.hello.home : location.origin}/?room=${this.link.code}`;
  }

  clear() {
    this.out = [];               // events for the next message
    this.hits = new Map();       // ... and hits, added up per enemy
    this.sent = [];              // damage the host hasn't confirmed: { n, id, amount }
    this.n = 0;                  // number of the last message sent
    this.acked = 0;              // guests: the last of them the host has read
    this.fallen = new Map();     // guests: enemy id -> when it died here
    this.clock = 0;
    this.sendT = 0;
    this.helpT = 0;
    this.helping = null;
    this.allDownT = 0;
    this.tally = {};
    for (const s of this.shells) G.scene.remove(s.mesh);
    this.shells = [];
    for (const m of this.mates.values()) { m.seq = 0; m.dead = false; m.quiet = 0; if (m.inFight) m.stepOut(); }
    this.recount();
  }

  recount() { G.others = this.mates ? [...this.mates.values()].filter((m) => m.inFight) : []; }

  // ---------- Room
  news(n) {
    if (n.t === 'join') {
      this.mates.set(n.id, new Mate(this, n));
      if (this.host && this.running) this.link.send({ t: 'go', r: this.run }, n.id);
    } else if (n.t === 'left') {
      const m = this.mates.get(n.id);
      if (m?.inFight) G.hud.banner(`${m.name} LEFT`, 2);
      m?.leave();
      this.mates.delete(n.id);
      this.recount();
    } else if (n.t === 'closed') { this.on.closed('The host has left, so the room is closed.'); return; }
    this.on.changed();
  }

  leave() {
    this.link.leave();
    this.running = false;
    for (const m of this.mates.values()) m.leave();
    this.mates.clear();
    for (const s of this.shells) G.scene.remove(s.mesh);
    this.shells = [];
    G.others = [];
  }

  start() { // host
    this.link.send({ t: 'go', r: ++this.run });
    this.begin();
  }

  begin() {
    this.running = true;
    this.clear();
    this.on.begin();
    G.player.pos.x = START_X[this.id];
  }

  finish(won) { // host
    if (!this.running) return;
    this.flush();
    const d = G.director;
    const results = { t: 'end', won, label: d.label, time: d.elapsed, players: this.players.filter((p) => this.tally[p.id] || p === this || p.inFight).map((p) => ({ name: p.name, kills: 0, execs: 0, rips: 0, downs: 0, ...this.tally[p.id] })) };
    this.link.send(results);
    this.running = false;
    this.on.end(results);
  }

  count(id, what) { const t = this.tally[id] ||= { kills: 0, execs: 0, rips: 0, downs: 0 }; t[what]++; }

  // ---------- Sending
  tell(...event) { if (this.running) this.out.push(event); }

  // Guests: a hit that was already shown here
  hit(e, amount, point, dir, { source, push = 0 }) {
    const key = `${e.id}${source}`, was = this.hits.get(key);
    if (was) { was[2] += amount; was[10] = Math.max(was[10], push); }
    else this.hits.set(key, ['d', e.id, amount, ...xyz(point), ...xyz(dir), Math.max(0, SOURCES.indexOf(source)), push]);
    this.sent.push({ n: this.n + 1, id: e.id, amount });
  }

  uncounted(id) { return this.sent.reduce((sum, s) => sum + (s.id === id ? s.amount : 0), 0); }

  // Called for every enemy that dies here
  fell(e, how, by) {
    if (!this.running) return;
    this.fallen.set(e.id, this.clock);
    if (this.host) this.tell('k', e.id, how, by);
    else if (how !== 'normal' && by === this.id) this.tell('k', e.id, how);
  }

  flush() {
    const p = G.player, here = G.state !== 'ready' && G.state !== 'menu';
    const me = here ? { ...snapshotOf(p), hp: Math.ceil(p.health), ...(this.helping ? { help: this.helping.id } : {}) } : null;
    for (const h of this.hits.values()) { h[2] = Math.ceil(h[2] * 100) / 100; this.out.push(h); } // never less than was shown here
    const m = { t: 's', r: this.run, n: ++this.n, p: me, e: this.out };
    if (this.host) m.w = { e: packEnemies(), d: G.director.pack(), a: Object.fromEntries([...this.mates.values()].map((q) => [q.id, q.seq])) };
    this.link.send(m);
    this.out = [];
    this.hits.clear();
  }

  // ---------- Receiving
  read(mate, m) {
    if (m.t === 'go' && mate.id === 0) { this.run = m.r; this.begin(); return; }
    if (m.t === 'end' && mate.id === 0) { if (this.running) { this.running = false; this.on.end(m); } return; }
    if (m.t !== 's' || !this.running || m.r !== this.run) return;
    mate.quiet = 0;
    mate.seq = m.n;
    if (m.p) mate.take(m.p);
    for (const e of m.e) {
      if (!sane(e)) continue;
      if (this.host) this.fromGuest(mate, e); else if (mate.id === 0) this.fromHost(e);
      if (e[0] === 'b') this.showBlast(mate, _a.set(e[1], e[2], e[3]), e[4]);
      if (e[0] === 'r' && e[1] === this.id && G.player.dead) this.getUp(`${mate.name} HELPED YOU UP`);
    }
    if (m.w && mate.id === 0) {
      this.acked = m.w.a[this.id] ?? 0;
      for (const s of this.sent) if (s.n <= this.acked) { const e = G.enemies.find(s.id); if (e) e.counted = (e.counted || 0) + s.amount; }
      this.sent = this.sent.filter((s) => s.n > this.acked);
      followEnemies(m.w.e, this);
      G.director.follow(m.w.d);
    }
  }

  fromGuest(mate, [kind, id, ...v]) {
    if (kind === 'i') { for (const n of [id, ...v]) { const e = G.enemies.find(n); if (e && e.state !== 'spawn') G.enemies.ignite(e, mate.id); } return; }
    const e = G.enemies.find(id);
    if (!e) return;
    if (kind === 'd') {
      const [amount, x, y, z, dx, dy, dz, source, push] = v;
      G.enemies.damage(e, clamp(amount, 0, 3000), _a.set(x, y, z), _b.set(dx, dy, dz), { source: SOURCES[source], by: mate.id, push: clamp(push, 0, 20) });
      if (SOURCES[source] === 'explosion' && !e.dead && e.state !== 'held') e.vel.y += 4 / e.def.mass;
    } else if (kind === 'g') { if (e.state === 'active' || e.state === 'stagger') G.enemies.hold(e, mate.id); }
    else if (kind === 'k' && e.state === 'held' && e.holder === mate.id) G.enemies.kill(e, v[0] === 'rip' ? 'rip' : 'exec', mate.id);
  }

  fromHost([kind, ...v]) {
    const en = G.enemies;
    if (kind === 'k') {
      const e = en.find(v[0]);
      if (!e) return;
      if (e.mine && v[2] !== this.id) G.abilities.lose(e);
      en.kill(e, v[1], v[2]);
    } else if (kind === 'c') { const e = en.find(v[0]); if (e) en.cue(e, v[1]); }
    else if (kind === 'f') en.addFireball(new THREE.Vector3(v[0], v[1], v[2]), new THREE.Vector3(v[3], v[4], v[5]));
    else if (kind === 'o') en.rings.spawn(_a.set(v[0], v[1], v[2]), v[3], v[4]);
    else if (kind === 'h' && v[0] === this.id) {
      const [, dmg, x, y, z, nx, nz, push, lift] = v, p = G.player;
      _a.set(x, y, z);
      if (G.state === 'ready' || _a.distanceTo(p.pos) > DODGED) return;
      if (push) strikePlayer(p, dmg, _a, nx, nz, push, lift); else p.damage(dmg, _a);
    }
  }

  // ---------- What other players do, as seen from here
  showMove(mate, name) {
    const s = mate.state, d = DEFS[s.gun], up = Math.cos(s.pitch);
    const dir = new THREE.Vector3(-Math.sin(s.yaw) * up, Math.sin(s.pitch), -Math.cos(s.yaw) * up), eye = new THREE.Vector3(s.x, s.y + 1.65, s.z);
    if (name === 'ember') {
      for (let i = 0; i < 30; i++) G.fx.spark(eye, _a.copy(dir).add(_b.set(rand(-0.45, 0.45), rand(-0.3, 0.35), rand(-0.45, 0.45))).normalize().multiplyScalar(rand(8, 18)), rand(0.35, 0.7), rand(0.1, 0.25), [0xff3a00, 0xff8a20, 0xffd060][i % 3], -3, 2.2);
      G.sfx.at(mate.pos, () => G.sfx.ember());
      return;
    }
    if (name !== 'shoot' && name !== 'snipe') return;
    const muzzle = mate.avatar?.state ? mate.avatar.muzzle(new THREE.Vector3()) : eye.clone().addScaledVector(dir, 0.7);
    if (d.shell) {
      const mesh = new THREE.Mesh(G.weapons.shellGeo, G.weapons.shellMat);
      mesh.position.copy(muzzle);
      mesh.quaternion.setFromUnitVectors(_a.set(0, 0, 1), dir);
      G.scene.add(mesh);
      this.shells.push({ mesh, dir, by: mate.id, age: 0 });
      G.sfx.at(mate.pos, () => G.sfx.siege());
      return;
    }
    const [rays, spread, color, width, sound] = SHOT[s.gun], fine = s.gun === 'pulse' && name === 'snipe';
    for (let i = 0; i < rays; i++) {
      _b.copy(dir).add(_c.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(spread * 0.7)).normalize();
      const wall = rayWorld(eye, _b, d.range), hit = d.pierce ? null : G.enemies.raycast(eye, _b, wall);
      const end = _a.copy(eye).addScaledVector(_b, hit ? hit.t : wall);
      if (!hit && wall < d.range) G.fx.impact(end);
      G.fx.tracer(muzzle, end, color, fine ? 0.06 : width, fine ? 0.18 : d.pierce ? 0.28 : undefined);
    }
    if (sound !== 'rifle' || !G.sfx.throttle(`mate${mate.id}`, 130)) G.sfx.at(mate.pos, () => G.sfx[fine ? 'precision' : sound]());
  }

  showBlast(mate, at, radius) {
    let own = -1;
    this.shells.forEach((s, i) => { if (s.by === mate.id && (own < 0 || s.mesh.position.distanceTo(at) < this.shells[own].mesh.position.distanceTo(at))) own = i; });
    if (own >= 0) this.dropShell(own);
    G.fx.explosion(at, radius * 0.8);
    G.sfx.explode(at);
    G.trauma = Math.min(1, G.trauma + Math.max(0, 0.4 - at.distanceTo(G.player.pos) * 0.03));
  }

  dropShell(i) { G.scene.remove(this.shells[i].mesh); this.shells.splice(i, 1); }

  // ---------- Falling and getting up
  fellDown(mate) {
    G.hud.banner(`${mate.name} IS DOWN`, 2);
    if (this.host) this.count(mate.id, 'downs');
  }

  down() { // this player
    dropClimb(G.player);
    if (this.host) this.count(this.id, 'downs');
    G.hud.banner('YOU ARE DOWN', 2.5);
  }

  getUp(why) {
    G.player.getUp(HELP.health);
    G.hud.banner(why, 2);
  }

  waveOver() { if (G.player.dead) this.getUp('BACK ON YOUR FEET'); }

  // Text for the middle of the screen, or null
  prompt(key) {
    if (!this.running) return null;
    if (G.player.dead) {
      const by = G.others.find((m) => m.helping === this.id);
      return by ? { text: `${by.name} IS HELPING YOU UP`, color: '#5f8' } : { text: 'WAIT FOR HELP, OR FOR THE WAVE TO END', color: '#fb4' };
    }
    if (this.helping) return { text: `HELPING ${this.helping.name} UP  ${Math.min(99, Math.floor(this.helpT / HELP.time * 100))}%`, color: '#5f8' };
    const near = this.nearFallen();
    if (near) return { text: `HOLD [${key}] TO HELP ${near.name} UP`, color: '#5f8' };
    if (this.guest && this.mates.get(0)?.quiet > 2) return { text: 'WAITING FOR THE HOST', color: '#fb4' };
    return null;
  }

  nearFallen() {
    let best = null, near = HELP.reach;
    for (const m of G.others) { const d = m.dead ? m.pos.distanceTo(G.player.pos) : Infinity; if (d < near) { near = d; best = m; } }
    return best;
  }

  // ---------- Every step of the game
  update(dt, input) {
    for (const m of this.mates.values()) m.update(dt);
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i], len = DEFS.siege.shell.speed * dt;
      s.age += dt;
      if (s.age > DEFS.siege.shell.life || rayWorld(s.mesh.position, s.dir, len) < len) { this.dropShell(i); continue; }
      s.mesh.position.addScaledVector(s.dir, len);
      G.fx.spark(s.mesh.position, _a.copy(s.dir).multiplyScalar(-4), 0.4, rand(0.08, 0.17), 0xff6a1a, -1, 2);
    }
    if (!this.running) return;
    this.clock += dt;

    const p = G.player, near = !p.dead && !G.abilities.busy && input.held('revive') ? this.nearFallen() : null;
    if (near !== this.helping) { this.helping = near; this.helpT = 0; }
    if (near && (this.helpT += dt) >= HELP.time) {
      this.tell('r', near.id);
      near.dead = false;
      near.helpedT = 1.5;
      this.helping = null;
    }

    if (this.host) {
      const team = [p, ...G.others];
      this.allDownT = G.state !== 'ready' && team.every((q) => q.dead) ? this.allDownT + dt : 0;
      if (this.allDownT > 0.8) { this.finish(false); return; } // a moment, in case somebody was just helped up
    } else if (this.mates.get(0)?.quiet > HOST_LOST) { this.on.closed('The host stopped answering.'); return; }

    if ((this.sendT -= dt) <= 0) { this.sendT = Math.max(this.sendT + EVERY, 0); this.flush(); }
  }
}
