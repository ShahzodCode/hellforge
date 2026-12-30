// A player as the others see them: the whole marine with every move, driven by a small snapshot.
//
//   await loadAvatars();                                 // once, before the first one is made
//   const a = new Avatar(scene, { color, look });  // look: see look.js. color: a teammate's, for stripes and edge
//   a.apply(snapshot);  a.update(dt);                    // apply whenever one arrives, update every frame
//   a.dispose();
//
// snapshotOf(player) makes the snapshot: plain numbers and strings, ready for JSON.
//   x y z  vx vy vz  yaw pitch     feet position, velocity, view direction
//   ground dash aim gun dead fell  on the ground, dashing, aiming, weapon name, dead, hit from behind
//   act [n, name]                  the latest one-off move; n goes up by one each time, so it is
//                                  played once even if a message gets lost (names: ACTS below)
//   climb null | { x, y, z, nx, nz, hold }   the edge held (x z on the wall's face, y its top), the way
//                                  the wall faces, and whether the player just hangs there
//
// The file comes from scripts/blender/build_marine.py (job rig_export). Its clips form two layers, legs and upper body,
// that play at the same time; hanging, climbing, the chainsaw and deaths use the whole body.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G, clamp, damp } from '../core/state.js';
import { loadGLTF } from '../core/assets.js';
import { level } from '../core/quality.js';
import { addLods, addModelLods, simpleShadow, simpleBeyond } from '../core/lod.js';
import { DEFS, ORDER } from '../weapons/defs.js';
import { loadGun, buildFlash } from '../weapons/models.js';
import { tidyLook, PAINT, GLOW, FINISH } from './look.js';

const URL = 'assets/models/player/marine_player.glb';
const LOWER = ['hips', 'spine1', 'spine2', 'thigh', 'shin', 'foot', 'toe'];
const LEGS = ['stand', 'run_f', 'run_b', 'run_l', 'run_r', 'air_up', 'air_down', 'dash', 'land'];
const WHOLE = ['hang', 'climb', 'saw', 'death', 'death_front'];
const RUNS = ['run_f', 'run_b', 'run_l', 'run_r'];

// One-off moves: the clip ({gun} is filled in), its speed, and seconds until the hold pose returns
const ACTS = {
  shoot: { clip: '{gun}_shoot' }, kick: { clip: 'shotgun_kick' }, snipe: { clip: 'plasma_snipe' }, refill: { clip: 'plasma_refill' }, draw: { clip: '{gun}_draw' },
  punch: { clip: 'punch', rate: 3 }, exec: { clip: 'punch', rate: 1.4 }, saw: { clip: 'saw', rate: 2 }, ember: {},
};
const FIRES = new Set(['shoot', 'snipe', 'kick']);
const HANG_H = 2.02;     // edge above the feet in the hang clip ...
const WALL = 0.44;       // ... and wall ahead of the feet, as in slayer_player_clips.py
const TWIST = 0.75;      // how far the upper body turns before the feet follow
const SNAP = 4;          // metres; a longer step than this is a teleport
const FLIP = new THREE.Quaternion(0, 1, 0, 0); // the file faces +Z, guns point along -Z
const UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 2.6); // room for every pose

const V = () => new THREE.Vector3();
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _n = V(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _r = new THREE.Quaternion();
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const unease = (y) => 0.5 - Math.sin(Math.asin(1 - 2 * clamp(y, 0, 1)) / 3);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------- Shared by all avatars
let kit = null, loading = null;

export function loadAvatars() {
  return loading ??= loadGLTF(URL).then((gltf) => {
    // The file has every mask piece; an avatar gets the body, and a head put together from its look
    const pieces = {}, all = [];
    let bandLift = null;
    gltf.scene.traverse((o) => { if (o.isMesh) all.push(o); if (o.userData.bandLift) bandLift = JSON.parse(o.userData.bandLift); });
    for (const o of all) {
      const part = o.name.replace(/_\d+$/, ''); // a mesh with two materials comes as name_1 and name_2
      if (part === 'body') continue;
      (pieces[part] ??= []).push(o);
      o.removeFromParent();
    }
    const cell = addModelLods(gltf.scene, level().flat ? 0.018 : 0.011, 0.02, (m) => m.material.name === 'marine_eyes');
    // Tracks that never change anything are left out: only a few bones move, the rest just turn
    const clips = {};
    for (const clip of gltf.animations) {
      const lower = LEGS.includes(clip.name), whole = WHOLE.includes(clip.name);
      const tracks = clip.tracks.filter((t) => {
        const [bone, what] = t.name.split('.');
        if (what === 'scale' || (what === 'position' && !['hips', 'gun', 'part'].includes(bone))) return false;
        return whole || LOWER.includes(bone.replace(/_[lr]$/, '')) === lower;
      });
      clips[clip.name] = new THREE.AnimationClip(clip.name, clip.duration, tracks);
    }
    kit = { scene: gltf.scene, clips, flash: buildFlash(), pieces, bandLift, cell };
  });
}

// The helmet with the chosen mask pieces as one shape: { suit, eyes }. Made once per combination
const heads = new Map();
function headShape({ mouth, eyes, band }) {
  const key = `${mouth} ${eyes} ${band}`;
  if (!heads.has(key)) {
    const suit = [], glow = [];
    for (const name of ['helmet', 'mask', `mouth_${mouth}`, `eyes_${eyes}`, `band_${band}`]) {
      for (const m of kit.pieces[name]) {
        const lift = name.startsWith('band') ? kit.bandLift[eyes][band] : 0; // clear of tall eyes
        (m.material.name === 'marine_eyes' ? glow : suit).push(lift ? m.geometry.clone().translate(0, lift, 0) : m.geometry);
      }
    }
    const shape = { suit: mergeGeometries(suit), eyes: mergeGeometries(glow) };
    addLods(shape.suit, kit.cell, 0.02);
    heads.set(key, shape);
  }
  return heads.get(key);
}

// The textures hold dirt, bare metal and cloth but no paint. Their alpha says how much paint shows (KEEP in
// marine_rig.py), and each corner knows which of the look's five paints it takes, so any colour gets the same wear.
function paintable(mat, uniforms) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute float _slot;
        uniform vec3 uPaints[5];
        uniform vec2 uFinishes[5];
        varying vec3 vPaint;
        varying vec2 vFinish;`)
      .replace('#include <uv_vertex>', /* glsl */`#include <uv_vertex>
        int slot = int(_slot + 0.5);
        vPaint = uPaints[slot];
        vFinish = uFinishes[slot];`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uEdge, uHurt;\nvarying vec3 vPaint;\nvarying vec2 vFinish;')
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        float painted = clamp((1.0 - diffuseColor.a) / 0.75, 0.0, 1.0);
        diffuseColor.rgb += vPaint * painted;
        diffuseColor.a = 1.0;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor += (vFinish.y - 0.58) * painted;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor += (vFinish.x - 0.1) * painted;')
      // A thin edge of the player's colour keeps players apart from the rocks behind them
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        totalEmissiveRadiance += uHurt + uEdge * edge * edge * edge * edge * 0.4;`);
  };
  mat.customProgramCacheKey = () => 'player-suit';
}

export class Avatar {
  // `self` is this player's own figure: on the title screen, and as a shadow. `near`: metres at full detail
  constructor(scene, { color = null, look = null, self = false, near = level().flat ? 0 : level().lite ? 4 : level().rich ? 12 : 8 } = {}) {
    this.scene = scene;
    this.self = self;
    if (!self) G.avatars.push(this);
    this.root = new THREE.Group();
    this.model = SkeletonUtils.clone(kit.scene);
    this.root.add(this.model);
    scene.add(this.root);

    // ---- Look
    this.uniforms = {
      uPaints: { value: Array.from({ length: 5 }, () => new THREE.Color()) }, uFinishes: { value: Array.from({ length: 5 }, () => new THREE.Vector2()) },
      uEdge: { value: new THREE.Color() }, uHurt: { value: new THREE.Color(0, 0, 0) },
    };
    this.mats = [];
    this.skeletons = new Set();
    this.bones = {};
    this.root.updateMatrixWorld(true);
    const body = [];
    this.model.traverse((o) => { if (o.isBone) this.bones[o.name] = o; else if (o.isMesh) body.push(o); });
    this.look = tidyLook(look);
    const shape = headShape(this.look), own = (from, paint) => {
      const m = from.clone();
      m.alphaTest = 0; m.transparent = false;
      if (paint) paintable(m, this.uniforms);
      this.mats.push(m);
      return m;
    };
    this.glow = own(kit.pieces.eyes_recluse.find((m) => m.material.name === 'marine_eyes').material, false);
    const add = (geo, mat) => {
      const m = new THREE.SkinnedMesh(geo, mat), like = body[0];
      m.position.copy(like.position); m.quaternion.copy(like.quaternion); m.scale.copy(like.scale);
      like.parent.add(m);
      m.bind(like.skeleton, like.bindMatrix);
      return m;
    };
    this.head = add(shape.suit, own(kit.pieces.helmet[0].material, true));
    this.eyes = add(shape.eyes, this.glow);
    for (const o of body) o.material = o.material.name === 'marine_eyes' ? this.glow : own(o.material, true);
    this.root.updateMatrixWorld(true);
    for (const o of [...body, this.head, this.eyes]) {
      o.castShadow = o.receiveShadow = true;
      simpleShadow(o);
      simpleBeyond(o, near);
      o.boundingSphere = BOUNDS.clone().applyMatrix4(_mat.copy(o.matrixWorld).invert());
      this.skeletons.add(o.skeleton);
    }
    this.wear(look, color);
    this.top = 2.1; // where the name goes, see ui/coop-ui.js

    // ---- Things in the hands ride on the `gun` bone; `part` is the pump or magazine, relative to it
    const { gun, part } = this.bones;
    this.grip = new THREE.Group();
    this.gunTurn = gun.getWorldQuaternion(new THREE.Quaternion());
    this.grip.quaternion.copy(this.gunTurn).invert().multiply(FLIP);
    this.partRest = part.position.clone();
    gun.add(this.grip);
    this.guns = {};
    for (const k of ORDER) {
      loadGun(k, (model) => { if (!this.gone) this.own(model); }).then((built) => {
        if (this.gone) return;
        this.guns[k] = built;
        built.group.traverse((o) => {
          if (!o.isMesh || !o.visible) return;
          o.castShadow = o.receiveShadow = true;
          o.frustumCulled = true;
          simpleShadow(o);
          simpleBeyond(o, level().lite ? 0 : 5);
        });
        built.group.visible = false;
        this.grip.add(built.group);
      }).catch((err) => console.warn('[avatar] gun failed to load', err));
    }
    this.flash = new THREE.Group();
    const spark = new THREE.Mesh(kit.flash.group.children[0].geometry, kit.flash.mat.clone());
    this.flash.add(spark);
    this.mats.push(spark.material);
    this.flash.visible = false;
    scene.add(this.flash);
    this.saw = null;

    // ---- Moves. Times and weights are set by hand each frame, the mixer only blends.
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    this.weights = {};
    for (const n in kit.clips) {
      const a = this.actions[n] = this.mixer.clipAction(kit.clips[n]);
      a.play();
      a.paused = true;
      a.setEffectiveWeight(0);
      this.weights[n] = 0;
    }
    this.arms = ['l', 'r'].map((s) => ({ upper: this.bones[`upperarm_${s}`], fore: this.bones[`forearm_${s}`], hand: this.bones[`hand_${s}`] }));

    this.state = null;
    this.to = V();            // where the snapshots say the player is
    this.clock = Math.random() * 4;
    this.phase = 0;           // of the run cycle, 0..1
    this.act = null;          // the one-off move playing: { clip, whole, t, rate, dur }
    this.lastAct = null;
    this.whole = null;        // whole-body clip and how much it covers the layers
    this.cover = 0;
    this.turn = 0;            // how far the body's facing trails the view
    this.landed = 0; this.fall = 0;
    this.pitch = 0;
    this.flinch = this.flinchV = 0;
    this.flashT = 0;
    this.deadT = 0;
    this.edge = null;
  }

  get pos() { return this.root.position; }
  // For the contact shadow, see fx/blobs.js
  get blob() { return this.root.visible && this.state && !this.state.dead ? 0.42 : 0; }

  // Puts on a look. A teammate's `color` replaces the stripes, so everyone can be told apart
  wear(look, color = null) {
    this.look = look = tidyLook(look);
    const u = this.uniforms, stripes = color === null ? null : new THREE.Color(color).multiplyScalar(0.94);
    [look.armorColor, look.stripesColor, look.maskColor, look.mouthColor, look.bandColor].forEach((c, i) => {
      const steel = c === 'steel' && !(i === 1 && stripes);
      if (i === 1 && stripes) u.uPaints.value[i].copy(stripes); else u.uPaints.value[i].fromArray(PAINT[c]);
      u.uFinishes.value[i].fromArray(steel ? FINISH.steel : FINISH.paint);
    });
    u.uEdge.value.copy(u.uPaints.value[1]);
    this.glow.color.fromArray(GLOW[look.eyesColor]);
    this.glow.emissive.copy(this.glow.color);
    const shape = headShape(look);
    this.head.geometry = shape.suit;
    this.eyes.geometry = shape.eyes;
  }

  // Takes a new snapshot. `smooth` glides to it, which hides the gaps between network messages.
  apply(s, smooth = true) {
    const first = !this.state;
    if (!first && this.state.dead && !s.dead) { this.act = null; this.cover = 0; this.deadT = 0; }
    this.state = s;
    this.to.set(s.x, s.y, s.z);
    this.smooth = smooth && !first && this.to.distanceTo(this.pos) < SNAP;
    if (!this.smooth) this.pos.copy(this.to);
    if (first) this.yaw = s.yaw;
    const [n, name] = s.act || [0, ''];
    if (n !== this.lastAct && !first && n) this.perform(name);
    this.lastAct = n;
  }

  // Plays a one-off move now
  perform(name) {
    const m = ACTS[name];
    if (!m) return;
    if (name === 'ember') { this.flinchV -= 5; return; }
    const clip = m.clip.replace('{gun}', DEFS[this.state.gun].clips), a = this.actions[clip];
    if (!a) return;
    if (this.act && this.act.clip !== clip) this.weights[this.act.clip] *= 0.999;
    this.act = { clip, name, whole: WHOLE.includes(clip), t: 0, rate: m.rate || 1, dur: a.getClip().duration };
    if (FIRES.has(name)) this.flashT = 0.055;
  }

  // Shows a hit. `push` > 0: from the front
  hurt(push = 1) {
    this.flinchV -= 7 * Math.sign(push);
    this.uniforms.uHurt.value.setRGB(0.5, 0.06, 0.02);
  }

  // World position of the gun's muzzle, for tracers
  muzzle(out) {
    const g = this.guns[this.state?.gun];
    return g ? g.muzzle.getWorldPosition(out) : out.copy(this.pos).addScaledVector(UP, 1.3);
  }

  update(dt) {
    const s = this.state;
    if (!s) return;
    this.clock += dt;

    // ---- Where the body is
    if (this.smooth) {
      this.to.x += s.vx * dt; this.to.y += s.ground ? 0 : s.vy * dt; this.to.z += s.vz * dt; // carry on until the next one
      this.pos.lerp(this.to, 1 - Math.exp(-18 * dt));
    }
    const c = s.climb;
    if (c) {
      this.edge = c;
      this.yaw += wrap(Math.atan2(c.nx, c.nz) - this.yaw) * (1 - Math.exp(-20 * dt));
    } else if (!s.dead) {
      // Standing still, the feet stay put until the upper body has turned far enough, then step round
      const off = wrap(s.yaw - this.yaw), speed = Math.hypot(s.vx, s.vz);
      if (speed > 1 || !s.ground || this.act?.whole) this.yaw += off * (1 - Math.exp(-16 * dt));
      else {
        if (Math.abs(off) > TWIST) this.stepping = true;
        if (Math.abs(off) < 0.06) this.stepping = false;
        const rest = Math.abs(off) - TWIST; // never wind up further than that
        this.yaw += rest > 0 ? Math.sign(off) * rest : 0;
        if (this.stepping) this.yaw += clamp(wrap(s.yaw - this.yaw), -5 * dt, 5 * dt);
      }
      if (speed > 1) this.stepping = false;
    }
    this.turn = c || s.dead ? 0 : wrap(s.yaw - this.yaw);
    this.root.rotation.y = this.yaw + Math.PI;

    this.pickClips(dt, s);
    this.mixer.update(0);
    this.bend(dt, s);
    this.holdThings(dt, s);
    if (this.cover > 0.01 && (this.whole === 'climb' || this.whole === 'hang')) this.reachEdge();

    const hurt = this.uniforms.uHurt.value;
    hurt.multiplyScalar(Math.exp(-12 * dt));
    this.top = damp(this.top, s.dead ? 0.9 : c ? 2.4 : 2.1, 8, dt);
  }

  // Chooses the clips of both layers and how much of each
  pickClips(dt, s) {
    const w = this.weights, near = (n, to, rate) => { w[n] = damp(w[n], to, rate, dt); };
    const fz = -Math.sin(this.yaw) * s.vx - Math.cos(this.yaw) * s.vz, left = -Math.cos(this.yaw) * s.vx + Math.sin(this.yaw) * s.vz;
    const speed = Math.hypot(fz, left);

    // ---- Legs
    const air = !s.ground && !s.climb, dash = s.dash && speed > 1;
    let run = air || dash ? 0 : ease(speed / 3.5);
    if (this.stepping && !air) run = 0.3;
    const sum = Math.abs(fz) + Math.abs(left) || 1;
    const share = this.stepping ? { run_f: 1 } : { run_f: Math.max(0, fz) / sum, run_b: Math.max(0, -fz) / sum, run_l: Math.max(0, left) / sum, run_r: Math.max(0, -left) / sum };
    for (const n of RUNS) near(n, run * (share[n] || 0), 16);
    const up = ease((s.vy + 4) / 9);
    near('air_up', air && !dash ? up : 0, 13);
    near('air_down', air && !dash ? 1 - up : 0, 13);
    // Dashing sideways or back leans less into it
    near('dash', dash ? 0.45 + 0.55 * Math.max(0, fz / speed) : 0, 24);
    if (dash) near(fz >= 0 ? 'air_down' : 'run_b', 0.55 * (1 - Math.max(0, fz / speed)), 24);
    near('stand', dash || air ? 0 : 1 - run, 16);
    // Landing: a dip that depends on how hard it was
    if (air) this.fall = Math.min(this.fall, s.vy); else if (this.fall < 0) { this.landed = clamp((-this.fall - 3) / 16, 0, 0.9); this.fall = 0; }
    this.landed = Math.max(0, this.landed - dt * 3.2);
    this.phase = (this.phase + dt * (this.stepping ? 1.9 : 0.9 + 1.45 * clamp(speed / 11, 0, 1.2))) % 1;

    // ---- Upper body
    const act = this.act;
    if (act) {
      act.t += dt * act.rate;
      if (act.t >= act.dur - (act.whole ? 0.12 : 0.06) * act.rate) this.act = null;
    }
    const gun = DEFS[s.gun].clips, hold = s.aim && gun === 'plasma' ? 'plasma_aim' : `${gun}_hold`;
    const top = this.act && !this.act.whole ? this.act.clip : hold;

    // ---- Whole body
    if (s.dead) { this.deadT += dt; this.whole = s.fell ? 'death_front' : 'death'; } else if (s.climb) this.whole = s.climb.hold ? 'hang' : 'climb'; else if (this.act?.whole) this.whole = this.act.clip;
    const on = s.dead || s.climb || this.act?.whole;
    this.cover = damp(this.cover, on ? 1 : 0, on ? 26 : 11, dt);
    if (this.cover < 0.004 && !on) { this.cover = 0; this.whole = null; }

    // ---- Hand it to the mixer: each layer's weights add up to one
    const legs = LEGS.reduce((q, n) => q + (n === 'land' ? 0 : w[n]), 0) || 1, dip = Math.sin(Math.min(1, this.landed) * Math.PI / 2);
    for (const n in this.actions) {
      const a = this.actions[n];
      let k;
      if (LEGS.includes(n)) k = (n === 'land' ? dip : w[n] / legs * (1 - dip)) * (1 - this.cover);
      else if (WHOLE.includes(n)) { near(n, n === this.whole ? 1 : 0, 20); k = 0; }
      else { near(n, n === top ? 1 : 0, this.act?.name === 'draw' ? 60 : 26); k = 0; }
      a.setEffectiveWeight(k > 1e-3 ? k : 0);
      a.time = RUNS.includes(n) ? this.phase * a.getClip().duration : this.clock % a.getClip().duration;
    }
    const spread = (names, total) => {
      const all = names.reduce((q, n) => q + w[n], 0) || 1;
      for (const n of names) this.actions[n].setEffectiveWeight(total * w[n] / all > 1e-3 ? total * w[n] / all : 0);
    };
    spread(UPPER ??= Object.keys(this.actions).filter((n) => !LEGS.includes(n) && !WHOLE.includes(n)), 1 - this.cover);
    spread(WHOLE, this.cover);
    if (act) this.actions[act.clip].time = Math.min(act.t, act.dur - 1e-3);
    // The climb clip runs by height, so it fits ledges of any height
    if (this.edge) this.actions.climb.time = clamp(unease(1 - (this.edge.y - this.pos.y) / HANG_H), 0, 0.999) * this.actions.climb.getClip().duration;
    for (const n of ['death', 'death_front']) this.actions[n].time = Math.min(this.deadT, this.actions[n].getClip().duration - 1e-3);
  }

  // Turns a bone by `turn`, given in the world's axes
  twist(bone, turn) {
    bone.parent.getWorldQuaternion(_p);
    bone.quaternion.premultiply(_r.copy(_p).invert().multiply(turn).multiply(_p));
  }

  // Aims the upper body where the player looks, on top of the clips
  bend(dt, s) {
    const free = s.dead ? 0 : 1 - this.cover, { spine1, spine2, chest, neck, head } = this.bones;
    this.pitch = damp(this.pitch, clamp(s.pitch, -1.2, 1.2), 30, dt);
    this.flinchV += (-160 * this.flinch - 16 * this.flinchV) * Math.min(dt, 0.033);
    this.flinch += this.flinchV * Math.min(dt, 0.033);
    const right = _a.set(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
    if (free > 0.01) for (const [bone, k, y] of [[spine1, 0.22, 0.4], [spine2, 0.33, 0.35], [chest, 0.45, 0.25]]) {
      _q.setFromAxisAngle(UP, this.turn * y * free).premultiply(_e2.setFromAxisAngle(right, this.pitch * k * free));
      this.twist(bone, _q);
    }
    if (Math.abs(this.flinch) > 0.002) {
      right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this.twist(chest, _q.setFromAxisAngle(right, -this.flinch * 0.6));
      this.twist(head, _q.setFromAxisAngle(right, -this.flinch * 0.5));
    }
    if (s.climb) { // looking around while the hands are busy
      const y = clamp(wrap(s.yaw - this.yaw), -1.1, 1.1) * 0.5;
      this.twist(neck, _q.setFromAxisAngle(UP, y * this.cover));
      this.twist(head, _q.setFromAxisAngle(UP, y * this.cover));
    }
  }

  holdThings(dt, s) {
    const sawing = this.act?.name === 'saw';
    for (const k of ORDER) if (this.guns[k]) this.guns[k].group.visible = k === s.gun && !sawing;
    const held = this.guns[s.gun];
    if (held && this.partRest) held.setPart(_a.copy(this.bones.part.position).sub(this.partRest).applyQuaternion(this.gunTurn).applyQuaternion(FLIP));
    if (sawing && !this.saw) this.saw = this.copySaw();
    if (this.saw) {
      this.saw.visible = sawing;
      if (sawing && !this.self) G.weapons.saw.run(dt * 9); // the chain's links are shared with the first-person saw
    }

    this.flashT = Math.max(0, this.flashT - dt);
    this.flash.visible = this.flashT > 0 && !!held;
    if (this.flash.visible) {
      this.root.updateMatrixWorld(true);
      const f = DEFS[s.gun].flash;
      this.flash.position.copy(this.muzzle(_a));
      this.flash.quaternion.copy(G.view.quaternion);
      this.flash.rotateZ(this.clock * 40);
      this.flash.scale.setScalar(f.size * 1.5);
      this.flash.children[0].material.color.set(f.color);
    }
    held?.glow(this.flashT > 0 ? 1 : 0.1);
  }

  // Gives a copied weapon its own materials, with the reflections that metal needs: the arena has none
  own(root) {
    const done = new Map();
    root.traverse((o) => {
      if (!o.isMesh) return;
      if (!done.has(o.material)) {
        const m = o.material.clone();
        m.clippingPlanes = null;
        if (o.material.sg && !m.sg) m.sg = { sgHeat: { value: new THREE.Color() } }; // lost by copying, see liteMaterial
        if (m.isMeshStandardMaterial) { m.envMap = G.vmScene.environment; m.envMapIntensity = 0.7; }
        done.set(o.material, m);
        this.mats.push(m);
      }
      o.material = done.get(o.material);
    });
  }

  copySaw() {
    const saw = G.weapons.saw.group.clone();
    this.own(saw);
    saw.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    G.weapons.saw.group.children.forEach((o, i) => { if (o.isInstancedMesh) saw.children[i].instanceMatrix = o.instanceMatrix; });
    saw.position.set(0, 0, 0); saw.quaternion.identity(); saw.scale.setScalar(1);
    this.grip.add(saw);
    return saw;
  }

  // Puts the hands exactly on the edge: the clip is made for one ledge, the arena's differ
  reachEdge() {
    const e = this.edge, hang = this.whole === 'hang';
    const u = hang ? 0 : unease(1 - (e.y - this.pos.y) / HANG_H);
    const k = this.cover * (1 - ease((u - 0.54) / 0.16));
    if (k < 0.01) return;
    const out = hang ? WALL - 0.03 : WALL - 0.94 * ease((u - 0.42) / 0.58), h = HANG_H * (1 - ease(u));
    _n.set(e.nx, 0, e.nz);
    // From the clip's edge to the real one
    _d.set(e.x, e.y, e.z).sub(_c.copy(this.pos).addScaledVector(_n, -out).addScaledVector(UP, h)).multiplyScalar(k);
    this.root.updateMatrixWorld(true);
    for (const { upper, fore, hand } of this.arms) {
      const S = upper.getWorldPosition(_a), W = hand.getWorldPosition(_b), E = fore.getWorldPosition(_c);
      const keep = hand.getWorldQuaternion(new THREE.Quaternion()), to = W.clone().add(_d);
      const a = E.distanceTo(S), b = W.distanceTo(E), far = clamp(to.distanceTo(S), Math.abs(a - b) + 0.02, (a + b) * 0.995);
      // Bend the elbow to the right length, swing the arm onto the target, then give the hand its own turn back
      const now = Math.acos(clamp((a * a + b * b - W.distanceToSquared(S)) / (2 * a * b), -1, 1));
      const want = Math.acos(clamp((a * a + b * b - far * far) / (2 * a * b), -1, 1));
      const axis = _e.crossVectors(V().subVectors(S, E), V().subVectors(W, E)).normalize();
      this.twist(fore, _q.setFromAxisAngle(axis, want - now));
      fore.updateMatrixWorld(true);
      hand.getWorldPosition(W);
      this.twist(upper, _q.setFromUnitVectors(W.sub(S).normalize(), to.sub(S).normalize()));
      upper.updateMatrixWorld(true);
      hand.parent.getWorldQuaternion(_p);
      hand.quaternion.copy(_p.invert().multiply(keep));
    }
  }

  dispose() {
    this.gone = true;
    if (G.avatars.includes(this)) G.avatars.splice(G.avatars.indexOf(this), 1);
    this.scene.remove(this.root, this.flash);
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    for (const m of this.mats) m.dispose();
    for (const s of this.skeletons) s.dispose();
  }
}
let UPPER = null;
const _mat = new THREE.Matrix4(), _e2 = new THREE.Quaternion();

// What others need to know about a player
export function snapshotOf(p = G.player) {
  const round = (v) => Math.round(v * 1000) / 1000, c = p.climb;
  return {
    x: round(p.pos.x), y: round(p.pos.y), z: round(p.pos.z), vx: round(p.vel.x), vy: round(p.vel.y), vz: round(p.vel.z),
    yaw: round(p.yaw), pitch: round(p.pitch), ground: p.grounded, dash: p.dashTime > 0, aim: G.weapons.zoom > 0.4, gun: G.weapons.current,
    act: [p.acts, p.act], dead: p.dead, fell: p.hitFromBehind,
    climb: c ? { x: round(c.edge.x), y: round(c.top), z: round(c.edge.z), nx: c.n.x, nz: c.n.z, hold: false } : null,
  };
}
