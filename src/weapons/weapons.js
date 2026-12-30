import * as THREE from 'three';
import { G, rand, damp, clamp } from '../core/state.js';
import { rayWorld } from '../world/collision.js';
import { DEFS, ORDER, STICKY_CD, SWITCH_GAP } from './defs.js';
import { buildScattergun, buildPulse, buildFlash, fitModel } from './models.js';
import { buildSaw } from './gear.js';
import { buildForged, isForged } from './forge.js';
import { loadModel } from '../core/assets.js';
import { Arms } from '../player/character.js';
import { RIP } from '../player/abilities.js';
import { settings, keyName } from '../core/settings.js';

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _d = new THREE.Vector3();
const _o = new THREE.Vector3(), _hit = new THREE.Vector3(), _v = new THREE.Vector3(), _ndc = new THREE.Vector3();

const EQUIP_TIME = 0.34;  // visual raise; firing unlocks earlier, see SWITCH_LOCK
const SWITCH_LOCK = 0.18;
const FLASH_TIME = 0.055;
const RELOAD = { time: 0.76, out: 0.16, seat: 0.54 }; // pulse magazine swap on aiming; matches the plasma_reload clip
const PUMP_TRAVEL = 0.09;                       // metres the hand pulls the forend back
const PUMP = { start: 0.26, back: 0.12, forward: 0.16 }; // seconds after a scattergun shot

// Damped spring pulled toward zero; `kick` adds velocity. Substepped so low frame rates stay stable.
class Spring {
  constructor() { this.x = 0; this.v = 0; }
  kick(v) { this.v += v; }
  update(stiffness, damping, dt) {
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-stiffness * this.x - damping * this.v) * h;
      this.x += this.v * h;
    }
  }
}

const GUN_DROP = 0.06, GUN_RAISE = 0.11; // seconds to clear the view for a hand move, and to come back
const BURY = 1.12; // view depth at which the chainsaw's bar disappears into the target

const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const mix3 = (out, a, b, t) => out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);

export class Weapons {
  constructor(vmScene) {
    // The gun and its flash; posed every frame in animate()
    this.rig = new THREE.Group();
    this.rig.rotation.order = 'YXZ';
    vmScene.add(this.rig);
    this.models = { scattergun: buildScattergun(), pulse: buildPulse() };
    for (const k of ORDER) if (isForged(k)) this.models[k] = buildForged(k);
    for (const k of ORDER) { this.models[k].group.visible = false; this.rig.add(this.models[k].group); }

    const flash = buildFlash();
    this.flash = flash.group;
    this.flashMat = flash.mat;
    this.rig.add(this.flash);
    this.flashT = 0;
    // Always in the scene (intensity 0 when idle) so firing never triggers a shader recompile
    this.muzzleLight = new THREE.PointLight(0xffffff, 0, 2.5, 2);
    this.lamp = new THREE.PointLight(0xffffff, 0, 0.8, 2);
    this.rig.add(this.muzzleLight, this.lamp);

    // The player's hands off the gun, and the chainsaw. Independent of the gun's motion.
    this.moves = new THREE.Group();
    vmScene.add(this.moves);
    this.saw = buildSaw();
    this.moves.add(this.saw.group);
    this.saw.group.visible = false;

    this.arms = new Arms(this.rig, this.moves);
    this.arms.loaded.then(() => this.warmUp(vmScene));
    this.stickies = [];
    this.shells = []; // Siege Launcher shells in flight
    // Molten line between the Harrow and whatever its harpoon hit, and the harpoon's head
    this.tether = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5),
      new THREE.MeshBasicMaterial({ color: 0xffa83a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.barb = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.4, 4).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }));
    this.tether.frustumCulled = false;
    this.tether.visible = this.barb.visible = false;
    G.scene.add(this.tether, this.barb);
    this.reset();
    this.shellGeo = new THREE.CapsuleGeometry(0.075, 0.2, 3, 8).rotateX(Math.PI / 2);
    this.shellMat = new THREE.MeshBasicMaterial({ color: 0xff8a4a, toneMapped: false });
    this.stickyMat = new THREE.MeshBasicMaterial({ color: 0xffdd33, toneMapped: false });
    this.stickyGeo = new THREE.IcosahedronGeometry(0.11, 0);

    // Swap in glTF viewmodels when they finish loading; procedural ones stay as the fallback
    for (const k of ORDER) {
      const cfg = DEFS[k].model;
      if (!cfg) continue;
      loadModel(cfg.url)
        .then((scene) => this.swapModel(k, fitModel(scene, cfg)))
        .catch((err) => console.warn(`[weapons] ${cfg.url} failed to load, keeping procedural model`, err));
    }
  }

  // Everything a run changes, back to its starting value. Loaded models and hands are kept.
  reset() {
    this.reloadT = -1;  // seconds into the magazine swap, -1 when not reloading
    this.reloadLift = 0;
    this.current = 'scattergun';
    this.last = 'pulse';
    for (const k of ORDER) this.models[k].group.visible = k === this.current;
    this.arms.snap(this.current);
    this.cooldown = 0;
    this.rest = {};    // seconds until each put-away gun has recovered
    this.hinted = new Set(); // guns whose RMB has been explained this run
    this.switchT = 0;
    this.queued = null; // gun to draw once the current switch is done
    this.recoil = 0;   // 0..1, read by the HUD to open the crosshair
    this.kickBack = new Spring();
    this.kickPitch = new Spring();
    this.kickRoll = new Spring();
    this.equipT = 0;   // seconds left of the raise
    this.sinceShot = 9;
    this.heat = 0;     // 0..1, brightens emissive accents after firing
    this.away = 0;     // 0..1, gun out of view while the right hand punches or holds the Ripper
    this.lean = 0;
    this.airDip = 0;
    this.zoom = 0;
    this.stickyCD = 0;
    for (const s of this.stickies) G.scene.remove(s.mesh);
    this.stickies = [];
    for (const s of this.shells) { s.sound.stop(); G.scene.remove(s.mesh); }
    this.shells = [];
    this.hook = null;  // the harpoon's flight and pull: { e, t, near, stuck }
    this.hookCD = 0;
    this.hookTarget = null;
    this.tether.visible = this.barb.visible = false;
    this.swayX = 0; this.swayY = 0;
    this.flashT = 0;
    this.mod = this.modAim = 0; // sticky-bomb mode: reticle morph and gun pull-in
    this.wasZoom = this.wasPunching = false;
    this.saw.group.visible = false;
    this.arms.showMover(false);
  }

  // Draws the saw and both pairs of arms once, out of view, while the title screen is up: shaders and
  // textures are then ready, and the first use doesn't stutter. The next frame clears the canvas.
  warmUp(vmScene) {
    const draw = (on) => { for (const k of ORDER) this.models[k].group.visible = on || k === this.current; this.saw.group.visible = on; this.arms.showMover(on); this.moves.position.y = on ? -60 : 0; };
    draw(true);
    const compiled = G.renderer.compileAsync(vmScene, G.vmCamera).catch((err) => console.warn('[weapons] shader warm-up failed', err));
    draw(false);
    compiled.then(() => {
      if (G.state !== 'menu') return; // already playing
      draw(true);
      G.renderer.render(vmScene, G.vmCamera);
      draw(false);
    });
  }

  swapModel(name, built) {
    const old = this.models[name];
    built.group.visible = old.group.visible;
    this.rig.remove(old.group);
    this.rig.add(built.group);
    this.models[name] = built;
  }

  get def() { return DEFS[this.current]; }

  equip(name) {
    this.queued = null;
    if (name === this.current) return;
    if (this.switchT > 0.05) { this.queued = name; return; } // pressed early: follows as soon as it can
    this.endHook();
    this.models[this.current].group.visible = false;
    this.rest[this.current] = Math.max(0, this.cooldown);
    this.last = this.current;
    this.current = name;
    this.models[name].group.visible = true;
    this.arms.snap(name);
    this.reloadT = -1;
    this.switchT = SWITCH_LOCK;
    this.equipT = EQUIP_TIME;
    this.sinceShot = 9;
    this.heat = 0;
    this.flashT = 0;
    this.cooldown = Math.max(Math.min(this.cooldown, SWITCH_GAP), this.rest[name] || 0, 0.12);
    G.player.show('draw');
    G.sfx.swap();
    if (this.def.hint && !this.hinted.has(name)) {
      this.hinted.add(name);
      G.hud.prompt(`[${keyName(settings.binding('mod'))}] ${this.def.hint}`, '#ffd9a0', 2.4);
    }
  }

  // Projects the viewmodel muzzle onto the main camera so tracers line up on screen.
  muzzleWorld(out) {
    this.models[this.current].muzzle.getWorldPosition(_ndc);
    _ndc.project(G.vmCamera);
    out.set(_ndc.x, _ndc.y, 0.5).unproject(G.camera).sub(G.camera.position).normalize();
    return out.multiplyScalar(0.9).add(G.camera.position);
  }

  // Feeds a shot into the recoil springs. `spread` (0..1) is how far the crosshair opens.
  addRecoil(spread, power = 1) {
    const f = this.def.feel;
    this.recoil = spread;
    this.kickBack.kick(f.back * power);
    this.kickPitch.kick(f.pitch * power);
    this.kickRoll.kick(rand(-1, 1) * f.roll * power);
  }

  aimBasis() {
    G.camera.getWorldDirection(_f);
    _r.set(1, 0, 0).applyQuaternion(G.camera.quaternion);
    _u.set(0, 1, 0).applyQuaternion(G.camera.quaternion);
    _o.copy(G.camera.position);
  }

  update(dt, input) {
    const p = G.player;
    this.cooldown -= dt;
    this.stickyCD = Math.max(0, this.stickyCD - dt);
    this.hookCD = Math.max(0, this.hookCD - dt);
    for (const k in this.rest) this.rest[k] -= dt;
    this.switchT = Math.max(0, this.switchT - dt);
    const busy = G.abilities.busy;
    const handsFull = busy || G.abilities.armT > 0; // the gun is down during a punch

    if (!p.dead && !busy) {
      ORDER.forEach((k, i) => { if (input.hit(`weapon${i + 1}`)) this.equip(k); });
      if (input.hit('lastWeapon')) this.equip(this.last);
      if (this.queued && this.switchT <= 0.05) this.equip(this.queued);
      if (input.mouse.wheel && settings.get('controls.wheelSwitch')) {
        const i = ORDER.indexOf(this.current);
        this.equip(ORDER[(i + input.mouse.wheel + ORDER.length) % ORDER.length]);
      }
    }

    const wantZoom = !!this.def.zoom && input.held('mod') && !handsFull && !p.dead;
    this.zoom = damp(this.zoom, wantZoom ? 1 : 0, 14, dt);
    // Taking aim swaps the magazine by hand; the rifle can't fire until the new one is seated
    if (wantZoom && !this.wasZoom && this.switchT <= 0 && this.current === 'pulse') this.startReload();
    if (!handsFull) this.wasZoom = wantZoom && this.switchT <= 0; // a punch doesn't cost another reload
    this.updateReload(dt, busy);

    // Scattergun mod: holding RMB readies the sticky bomb launcher; LMB launches while held
    this.modActive = this.current === 'scattergun' && input.held('mod') && !handsFull && !p.dead;
    this.mod = damp(this.mod || 0, this.modActive ? 1 : 0, 45, dt);        // reticle morph: near-instant
    this.modAim = damp(this.modAim || 0, this.modActive ? 1 : 0, 16, dt); // gun pulled in toward the eye

    if (!p.dead && !handsFull && this.switchT <= 0) {
      if (this.modActive) {
        if (input.hit('fire')) {
          if (this.stickyCD <= 0) this.throwSticky(); else G.sfx.empty();
        }
      } else if (input.held('fire') && this.cooldown <= 0 && !this.reloading) this.fire(wantZoom && this.current === 'pulse');
      if (input.hit('mod')) {
        if (this.current === 'siege') this.burstShells();
        if (this.current === 'harrow' && !this.hook) this.throwHook();
      }
    }

    this.updateHook(dt, input, handsFull);
    this.updateStickies(dt);
    this.updateShells(dt);
    this.animate(dt, input);
  }

  get reloading() { return this.reloadT >= 0 && this.reloadT < RELOAD.seat; }

  startReload() {
    if (!this.arms.ready || this.reloadT >= 0) return;
    this.reloadT = 0;
    this.arms.play('pulse', 'reload');
    G.player.show('refill');
  }

  updateReload(dt, busy) {
    if (this.reloadT < 0) return;
    const was = this.reloadT;
    this.reloadT += dt;
    const passed = (t) => was < t && this.reloadT >= t;
    if (passed(RELOAD.out)) G.sfx.magOut();
    if (passed(RELOAD.seat)) { G.sfx.magIn(); this.kickBack.kick(-0.5); this.kickPitch.kick(0.5); this.heat = 1; }
    if (busy || this.reloadT >= RELOAD.time) this.reloadT = -1;
  }

  canFire(name) { return G.player.ammo[DEFS[name].ammo] >= (DEFS[name].cost ?? 1); }

  fire(precise) {
    const p = G.player, d = this.def;
    const cost = precise ? d.precision.cost : d.cost ?? 1;
    if (p.ammo[d.ammo] < cost) {
      G.sfx.empty();
      this.cooldown = 0.25;
      const other = ORDER.find((k) => k !== this.current && this.canFire(k));
      if (other) this.equip(other);
      return;
    }
    p.ammo[d.ammo] -= cost;
    p.show(precise || d.pierce ? 'snipe' : 'shoot');
    this.aimBasis();
    const muzzle = this.muzzleWorld(new THREE.Vector3());

    if (d.pellets) {
      const twin = this.current === 'harrow';
      this.cooldown = d.interval;
      this.arms.play(this.current, 'fire', 0.03);
      for (let i = 0; i < d.pellets; i++) {
        const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * d.spread;
        _d.copy(_f).addScaledVector(_r, Math.cos(a) * r).addScaledVector(_u, Math.sin(a) * r).normalize();
        this.hitscan(_o, _d, d.dmg, d.range, d.falloff, i < 6 ? muzzle : null, 0xffc080, 0.025, undefined, d.fade);
      }
      this.addRecoil(1);
      G.kick += twin ? 0.075 : 0.05;
      G.trauma = Math.min(1, G.trauma + (twin ? 0.22 : 0.14));
      if (twin) G.sfx.harrow(); else G.sfx.shotgun();
      G.fx.flash(muzzle, 0xffa040, twin ? 90 : 60, 0.07);
    } else if (d.shell) {
      this.cooldown = d.interval;
      this.launch(muzzle);
      this.addRecoil(0.8);
      G.kick += 0.035;
      G.trauma = Math.min(1, G.trauma + 0.12);
      G.sfx.siege();
      G.fx.flash(muzzle, 0xff6a20, 60, 0.09);
    } else if (d.pierce) {
      this.cooldown = d.interval;
      this.lance(muzzle);
      this.addRecoil(1);
      G.kick += 0.045;
      G.trauma = Math.min(1, G.trauma + 0.16);
      G.sfx.lance();
      G.fx.flash(muzzle, 0x8fe8ff, 80, 0.12);
    } else if (precise) {
      this.cooldown = d.precision.interval;
      this.hitscan(_o, _f, d.precision.dmg, d.range, d.range, muzzle, 0xe4d8ff, 0.06, 0.18);
      this.addRecoil(0.9, 2.6);
      G.kick += 0.03;
      G.trauma = Math.min(1, G.trauma + 0.08);
      G.sfx.precision();
      G.fx.flash(muzzle, 0xb09aff, 50, 0.08);
    } else {
      this.cooldown = d.interval;
      const s = d.spread * (G.player.grounded ? 1 : 1.6);
      _d.copy(_f).addScaledVector(_r, rand(-s, s)).addScaledVector(_u, rand(-s, s)).normalize();
      this.hitscan(_o, _d, d.dmg, d.range, d.falloff, muzzle, 0xb89aff, 0.022);
      this.addRecoil(0.35, rand(0.8, 1.1));
      G.kick += 0.006;
      G.sfx.rifle();
      G.fx.flash(muzzle, 0x9a7aff, 25, 0.05);
    }
    this.sinceShot = 0;
    this.heat = Math.min(1, this.heat + (d.interval > 0.3 || precise ? 1 : 0.3));
    this.flashT = FLASH_TIME;
    this.flash.rotation.z = Math.random() * Math.PI;
    this.flash.scale.setScalar(d.flash.size * rand(0.85, 1.15) * (precise ? 1.4 : 1));
    this.flashMat.color.set(d.flash.color);
    this.muzzleLight.color.set(d.flash.color);
  }

  // Everything in line up to the first wall, each hit a little weaker than the one before
  lance(muzzle) {
    const d = this.def, wall = rayWorld(_o, _f, d.range), hits = G.enemies.raycastAll(_o, _f, wall);
    let dmg = d.dmg;
    for (const h of hits) {
      _hit.copy(_o).addScaledVector(_f, h.t);
      G.enemies.damage(h.enemy, dmg * (h.head ? 1.5 : 1), _hit, _f, { source: 'gun', head: h.head });
      dmg *= d.pierce;
    }
    if (hits.length) {
      const head = hits.some((h) => h.head);
      G.hud.hitmarker(head);
      G.sfx.hit(head);
    }
    _hit.copy(_o).addScaledVector(_f, wall);
    if (wall < d.range) { G.fx.impact(_hit); G.fx.burst(_hit, 14, [0xc8f6ff, 0x58d8ff], 6, 0.4, 0.07, 4); }
    G.fx.tracer(muzzle, _hit, 0x58d8ff, 0.12, 0.28);
    G.fx.tracer(muzzle, _hit, 0xf0fdff, 0.035, 0.4);
  }

  launch(muzzle) {
    const s = this.def.shell, mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    // Flies along the line of sight; the picture starts at the muzzle and joins it on the way
    const pos = _o.clone(), dir = _f.clone();
    mesh.quaternion.setFromUnitVectors(_v.set(0, 0, 1), dir);
    mesh.position.copy(muzzle);
    G.scene.add(mesh);
    this.shells.push({ mesh, pos, dir, off: muzzle.clone().sub(pos), age: 0, life: s.life, sound: G.sfx.fireball(muzzle) });
  }

  updateShells(dt) {
    const d = DEFS.siege, s = d.shell;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const q = this.shells[i], len = s.speed * dt;
      q.age += dt;
      const wall = rayWorld(q.pos, q.dir, len), he = G.enemies.raycast(q.pos, q.dir, wall + 0.15);
      let burst = q.age >= q.life;
      if (he) {
        q.pos.addScaledVector(q.dir, he.t);
        G.enemies.damage(he.enemy, d.dmg, q.pos, q.dir, { source: 'explosion' });
        G.hud.hitmarker(false);
        burst = true;
      } else if (wall < len) {
        q.pos.addScaledVector(q.dir, Math.max(0, wall - 0.1));
        burst = true;
      } else q.pos.addScaledVector(q.dir, len);
      if (burst) { this.endShell(i); continue; }
      q.mesh.position.copy(q.pos).addScaledVector(q.off, Math.exp(-q.age * 14));
      q.sound.move(q.mesh.position);
      G.fx.spark(q.mesh.position, _v.copy(q.dir).multiplyScalar(-4).add(_d.set(rand(-1, 1), rand(-1, 1), rand(-1, 1))), 0.4, rand(0.08, 0.17), Math.random() < 0.5 ? 0xff6a1a : 0x6a5550, -1, 2);
    }
  }

  endShell(i) {
    const q = this.shells[i], s = DEFS.siege.shell;
    this.shells.splice(i, 1);
    q.sound.stop();
    G.scene.remove(q.mesh);
    this.explode(q.pos, s.radius, s.splash, s.self);
  }

  burstShells() {
    if (!this.shells.length) { G.sfx.empty(); return; }
    while (this.shells.length) this.endShell(this.shells.length - 1);
  }

  // ---------- Harpoon
  // The enemy closest to the crosshair that the harpoon could reach right now
  findHookTarget() {
    const h = DEFS.harrow.hook;
    let best = null, bestDot = h.cone;
    this.aimBasis();
    for (const e of G.enemies.list) {
      if (e.dead || e.state === 'spawn' || e.state === 'held') continue;
      const dist = e.center(_v).sub(_o).length();
      if (dist > h.range || dist < h.min) continue;
      _v.divideScalar(dist);
      // Big or near enemies fill more of the view, so aiming anywhere at the body counts
      const dot = _v.dot(_f), wide = Math.min(h.cone, Math.cos(Math.atan2(e.def.half, dist)));
      if (dot < wide || (best && dot < bestDot) || rayWorld(_o, _v, dist) < dist - 0.6) continue;
      best = e; bestDot = dot;
    }
    return best;
  }

  throwHook() {
    if (this.hookCD > 0 || !this.hookTarget || G.player.climb) { G.sfx.empty(); return; }
    this.hook = { e: this.hookTarget, t: 0, near: Infinity, stuck: 0 };
    this.models.harrow.spike(false);
    this.kickBack.kick(1.6);
    this.kickPitch.kick(1.4);
    G.player.show('kick');
    G.sfx.harpoon();
  }

  updateHook(dt, input, handsFull) {
    const p = G.player, h = DEFS.harrow.hook;
    this.hookTarget = this.current === 'harrow' && !this.hook && !p.dead && !handsFull ? this.findHookTarget() : null;
    const k = this.hook;
    if (!k) return;
    // Anything else the player does lets go: jumping, dashing, climbing, an execution
    if (p.dead || handsFull || k.e.dead || k.e.state === 'held' || k.t > h.time || (k.t > h.fly && (p.dashTime > 0 || input.hit('jump')))) { this.endHook(); return; }
    k.t += dt;
    this.muzzleWorld(_hit);
    k.e.center(_v);
    const out = Math.min(1, k.t / h.fly);
    _v.lerpVectors(_hit, _v, out);
    this.tether.visible = this.barb.visible = true;
    this.tether.position.copy(_hit);
    this.tether.lookAt(_v);
    this.tether.scale.set(1, 1, Math.max(0.01, _hit.distanceTo(_v)));
    this.barb.position.copy(_v);
    this.barb.quaternion.copy(this.tether.quaternion);
    if (out < 1) return;
    if (!p.pull) { p.pull = new THREE.Vector3(); G.sfx.hooked(k.e.pos); G.trauma = Math.min(1, G.trauma + 0.12); }
    // Pulled to just off the ground beside the enemy, which also carries the player over lava
    p.pull.set(k.e.pos.x - p.pos.x, k.e.pos.y + 0.5 - p.pos.y, k.e.pos.z - p.pos.z);
    const dist = p.pull.length();
    if (Math.hypot(p.pull.x, p.pull.z) < h.stop + k.e.def.half && Math.abs(p.pull.y) < 2.5) { this.endHook(0.3); return; }
    // No headway for a moment means something is in between
    if (dist < k.near - 0.05) { k.near = dist; k.stuck = 0; } else if ((k.stuck += dt) > 0.2) { this.endHook(); return; }
    p.pull.multiplyScalar(h.speed / dist);
  }

  // Lets go of the enemy, keeping `keep` of the speed and never more than a dash would leave
  endHook(keep = 1) {
    if (!this.hook) return;
    const p = G.player;
    if (p.pull) {
      p.pull = null;
      const speed = p.speedH, k = Math.min(keep, 15 / Math.max(15, speed));
      p.vel.x *= k; p.vel.z *= k;
      p.vel.y = clamp(p.vel.y, -6, 10);
      p.jumps = 1;
    }
    this.hook = null;
    this.hookCD = DEFS.harrow.hook.cooldown;
    this.tether.visible = this.barb.visible = false;
    this.models.harrow.spike(true);
  }

  hitscan(o, d, dmg, range, falloffStart, muzzle, color, width, life, fade = 30) {
    const tw = rayWorld(o, d, range);
    const he = G.enemies.raycast(o, d, tw);
    let t = tw;
    if (he) {
      t = he.t;
      _hit.copy(o).addScaledVector(d, t);
      const fall = t > falloffStart ? clamp(1 - (t - falloffStart) / fade, 0.3, 1) : 1;
      G.enemies.damage(he.enemy, dmg * fall * (he.head ? 1.5 : 1), _hit, d, { source: 'gun', head: he.head });
      G.hud.hitmarker(he.head);
      G.sfx.hit(he.head);
    } else {
      _hit.copy(o).addScaledVector(d, t);
      if (tw < range) G.fx.impact(_hit);
    }
    if (muzzle) G.fx.tracer(muzzle, _hit, color, width, life);
  }

  throwSticky() {
    this.aimBasis();
    this.stickyCD = STICKY_CD;
    G.player.show('kick');
    const mesh = new THREE.Mesh(this.stickyGeo, this.stickyMat);
    const pos = _o.clone().addScaledVector(_f, 0.7).addScaledVector(_u, -0.15);
    const vel = _f.clone().multiplyScalar(34).add(new THREE.Vector3(0, 3, 0)).addScaledVector(G.player.vel, 0.4);
    mesh.position.copy(pos);
    G.scene.add(mesh);
    this.stickies.push({ mesh, pos, vel, enemy: null, off: new THREE.Vector3(), stuck: false, fuse: 2.5 });
    this.addRecoil(0.4, 0.35);
    G.sfx.sticky();
  }

  updateStickies(dt) {
    for (let i = this.stickies.length - 1; i >= 0; i--) {
      const s = this.stickies[i];
      if (s.enemy) {
        if (s.enemy.dead) s.enemy = null;
        else s.pos.copy(s.enemy.pos).add(s.off);
      } else if (!s.stuck) {
        s.vel.y -= 14 * dt;
        const len = s.vel.length() * dt;
        _d.copy(s.vel).normalize();
        const tw = rayWorld(s.pos, _d, len);
        const he = G.enemies.raycast(s.pos, _d, Math.min(len, tw) + 0.2);
        if (he) {
          s.enemy = he.enemy;
          s.pos.addScaledVector(_d, he.t);
          s.off.copy(s.pos).sub(he.enemy.pos);
          s.fuse = 0.8;
          G.sfx.stick(s.pos);
        } else if (tw < len) {
          s.pos.addScaledVector(_d, Math.max(0, tw - 0.08));
          s.stuck = true;
          s.fuse = 0.8;
          G.sfx.stick(s.pos);
        } else s.pos.addScaledVector(s.vel, dt);
      }
      s.fuse -= dt;
      s.mesh.position.copy(s.pos);
      s.mesh.scale.setScalar(1 + Math.max(0, Math.sin(G.time * 40)) * 0.5);
      if (s.fuse <= 0) {
        this.explode(s.pos);
        G.scene.remove(s.mesh);
        this.stickies.splice(i, 1);
      }
    }
  }

  // `self` is the most it can hurt the player, at the very centre
  explode(pos, R = 5, dmg = 110, self = 0) {
    G.fx.explosion(pos, R * 0.8);
    G.sfx.explode(pos);
    G.enemies.radiusDamage(pos, R, dmg);
    G.net?.tell('b', ...pos.toArray().map((v) => Math.round(v * 100) / 100), R);
    const p = G.player;
    p.chest(_v).sub(pos);
    const dist = _v.length();
    if (dist < R) {
      if (self) p.damage(self * (1 - dist / R), pos);
      // A strong knockback you can use as a bomb-jump
      const k = (1 - dist / R) * 17;
      _v.normalize();
      if (_v.y < 0.4) _v.y = 0.4;
      p.vel.addScaledVector(_v.normalize(), k);
      p.grounded = false;
    }
    G.trauma = Math.min(1, G.trauma + Math.max(0.1, 0.6 - dist * 0.03));
    G.hitstop = Math.max(G.hitstop, 0.04);
  }

  animate(dt, input) {
    const p = G.player, ab = G.abilities, d = this.def, view = d.view;
    const model = this.models[this.current];
    const aimT = Math.max(this.zoom, this.modAim || 0);
    const steady = 1 - aimT * 0.8; // aiming calms every secondary motion

    this.recoil = damp(this.recoil, 0, 12, dt);
    this.kickBack.update(d.feel.stiffness, d.feel.damping, dt);
    this.kickPitch.update(d.feel.stiffness, d.feel.damping, dt);
    this.kickRoll.update(d.feel.stiffness, d.feel.damping, dt);
    this.equipT = Math.max(0, this.equipT - dt);
    this.sinceShot += dt;
    this.heat = damp(this.heat, 0, 3.5, dt);
    // Hand moves: the gun snaps out of view, then straight back as the hand leaves
    const ripping = ab.action?.type === 'rip';
    const moveT = ripping ? ab.action.t : ab.armDur - ab.armT, moveDur = ripping ? ab.action.dur : ab.armDur;
    this.away = ripping || ab.armT > 0 ? smooth(moveT / GUN_DROP) * smooth((moveDur - moveT) / GUN_RAISE) : 0;

    // Sway lags behind the mouse; lean follows strafing
    this.swayX = damp(this.swayX, clamp(-input.mouse.dx * 0.0007, -0.04, 0.04), 9, dt);
    this.swayY = damp(this.swayY, clamp(input.mouse.dy * 0.0007, -0.03, 0.03), 9, dt);
    _r.set(1, 0, 0).applyQuaternion(G.camera.quaternion);
    this.lean = damp(this.lean, clamp((p.vel.x * _r.x + p.vel.z * _r.z) / 11, -1, 1), 8, dt);
    this.airDip = damp(this.airDip, p.grounded ? 0 : clamp(-p.vel.y * 0.003, -0.025, 0.03), 12, dt);

    const bob = (p.grounded ? Math.min(1, p.speedH / 11) : 0) * steady * settings.get('gameplay.bob');
    const idle = (1 - bob) * steady;
    const breathe = Math.sin(G.time * 1.7), drift = Math.sin(G.time * 0.9 + 1);
    const bx = Math.cos(p.bobT) * 0.011 * bob, by = Math.abs(Math.sin(p.bobT)) * 0.012 * bob;
    const sx = this.swayX * steady, sy = this.swayY * steady;

    // Ease-out raise from below, with the barrel swinging up into place
    const lower = Math.pow(this.equipT / EQUIP_TIME, 2);
    const drop = lower * 0.34;

    // Pump action: the gun dips and rolls while the forend cycles
    let slide = 0;
    if (d.pump) {
      const t = this.sinceShot - PUMP.start;
      slide = t < PUMP.back ? smooth(t / PUMP.back) : 1 - smooth((t - PUMP.back - 0.03) / PUMP.forward);
    } else {
      slide = Math.exp(-this.sinceShot * 26);
    }
    // With hands on the gun, their animation decides where the forend or magazine is
    const part = this.arms.update(dt, this.current);
    if (part && d.pump) slide = clamp(part.z / PUMP_TRAVEL, 0, 1);
    model.slide(slide);
    if (part) model.setPart(part);
    model.cycle?.(this.sinceShot, d.interval);
    // The rifle comes up and rolls over while the magazine is swapped, so the work is in view
    this.reloadLift = damp(this.reloadLift, this.reloadT >= 0 && this.reloadT < RELOAD.seat + 0.06 ? 1 : 0, 16, dt);
    const lift = this.reloadLift;
    const pump = d.pump ? slide : 0;

    if (view.aim) {
      mix3(_v, view.pos, view.aim.pos, aimT);
      mix3(_d, view.rot, view.aim.rot, aimT);
    } else {
      _v.fromArray(view.pos);
      _d.fromArray(view.rot);
    }
    if (view.reload && lift > 0.001) {
      mix3(_v, _v.toArray(), view.reload.pos, lift);
      mix3(_d, _d.toArray(), view.reload.rot, lift);
    }
    const wide = (G.vmCamera.aspect - 16 / 9) * view.wide * (1 - aimT);
    this.rig.position.set(
      _v.x + wide + bx + sx,
      _v.y - by + sy - drop - this.away * 0.8 - this.airDip - p.landDip * 0.13 * steady + breathe * 0.0022 * idle - pump * 0.008,
      _v.z + this.kickBack.x + pump * 0.012
    );
    this.rig.rotation.set(
      _d.x + this.kickPitch.x + sy * 0.8 - drop * 1.6 + breathe * 0.003 * idle - pump * 0.03,
      _d.y + sx * 1.6 + drift * 0.003 * idle,
      _d.z + this.kickRoll.x + sx * 1.8 - this.lean * 0.035 * steady + lower * 0.35 + pump * 0.045
    );

    // Muzzle flash and emissive accents
    this.flashT = Math.max(0, this.flashT - dt);
    const f = this.flashT / FLASH_TIME;
    this.flash.visible = f > 0;
    this.flashMat.opacity = f;
    this.flash.position.copy(model.muzzle.position);
    this.muzzleLight.position.copy(model.muzzle.position);
    this.muzzleLight.position.z -= 0.03;
    this.muzzleLight.intensity = f * 1.6;
    model.glow(clamp(this.heat + Math.sin(G.time * 3) * 0.02, 0, 1));
    this.lamp.intensity = model.lamp ? 0.03 + this.heat * 0.15 : 0;
    if (model.lamp) {
      this.lamp.position.copy(model.lamp);
      this.lamp.color.set(d.model?.glow.color ?? d.flash.color);
    }

    this.animateHands(dt);
  }

  // Punches (right hand) and the chainsaw (both hands), posed from the ability's own clock
  animateHands(dt) {
    const ab = G.abilities, ripping = ab.action?.type === 'rip';
    const punching = ab.armT > 0 && !ripping;
    if (punching && !this.wasPunching) { this.arms.snap(this.current); this.reloadT = -1; }
    this.wasPunching = punching;
    this.arms.showMover(punching || ripping);
    this.saw.group.visible = ripping;
    this.moves.position.set(0, 0, 0);
    if (punching) {
      const t = ab.armDur - ab.armT, hit = ab.armHit;
      this.arms.punch(t < hit ? (t / hit) ** 1.4 : 1 + (t - hit) / (ab.armDur - hit)); // speeds up into the blow
    }
    if (ripping) {
      const t = ab.action.t, cutting = t >= RIP.bite && t < RIP.tear;
      this.arms.saw(t, this.saw.group);
      // Engine shake; once the bar is stuck it bucks and labours
      const shake = cutting ? 0.0045 : 0.0018, buck = cutting ? Math.sin(t * 46) * 0.006 : 0;
      this.moves.position.set(rand(-shake, shake), rand(-shake, shake) + buck, buck * 1.5);
      this.saw.buryAt(cutting ? BURY : undefined);
      this.saw.run(this.saw.toothPitch * Math.min(0.45, dt * (cutting ? 17 : 27))); // under half a tooth a frame, or it seems to stand still
      this.saw.heat(cutting ? 1 : 0.3);
    }
  }

  ammoInfo() {
    const d = this.def;
    return { name: d.name, type: d.ammo, count: G.player.ammo[d.ammo] };
  }
}
