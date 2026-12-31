// Skinned glTF enemies: loading, per-instance materials, and clip blending.
//
// Files live in assets/models/enemies/<type>.glb: metres, feet at y=0, facing +Z, with a `head`
// bone and (spitter) a `hand_r` bone. Clips: idle, run, attack, hit, stagger, death, plus optional
// strafe (toward the character's left), back, gallop (made for 1.5 times the speed), melee, hop_l and hop_r.
// Clips named run2, run3, death2 ... are variations: every body keeps one way of walking, and picks anew
// for everything else. Attack clips are timed so the hit/release lands exactly when the AI's wind-up timer
// ends (see enemies.js). A flyer's `head` bone lies in its mouth. The husk, spitter and bellows are built by scripts/blender/build_<type>.py.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadGLTF } from '../core/assets.js';
import { G } from '../core/state.js';
import { level } from '../core/quality.js';
import { burnIn, newBurn } from '../fx/entrance.js';
import { addModelLods, simpleShadow, simpleBeyond } from '../core/lod.js';

const LOOPS = new Set(['idle', 'run', 'strafe', 'back', 'gallop', 'stagger']);
const STEPS = new Set(['run', 'strafe', 'back', 'gallop']); // feet touch the ground twice in each
const HEAD_RISE = 0.1; // metres from the head joint to the middle of the skull
const DETAIL = 0.012; // of the body's height (2 cm); smaller detail is merged in shadows and at a distance
const BODY = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 2.6); // room for every pose
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const templates = {};
const spares = [];

export function preloadRigs(types) {
  for (const type of types) {
    loadGLTF(`assets/models/enemies/${type}.glb`)
      .then((gltf) => {
        addModelLods(gltf.scene, level().flat ? DETAIL * 1.8 : DETAIL);
        templates[type] = gltf;
        warmUp(gltf);
      })
      .catch((err) => console.warn(`[enemies] ${type}.glb failed to load, keeping procedural model`, err));
  }
}

// Compiles shaders and uploads textures while the title screen is up, so the first spawn doesn't
// stutter. The spare rig is never disposed: its materials keep the compiled programs alive.
function warmUp(gltf) {
  const rig = new Rig(gltf);
  for (const m of rig.mats) {
    for (const v of Object.values(m)) if (v && v.isTexture) G.renderer.initTexture(v);
  }
  rig.model.traverse((o) => { o.frustumCulled = false; });
  // Drawn for real (culling is off) under the arena, which also covers the shadow pass and buffers
  rig.root.position.y = -60;
  G.renderer.compileAsync(rig.root, G.camera, G.scene)
    .catch((err) => console.warn('[enemies] shader warm-up failed', err))
    .then(() => {
      G.scene.add(rig.root);
      setTimeout(() => G.scene.remove(rig.root), 500);
    });
  spares.push(rig);
}

// Adds a flat glow on top of the material. Emissive maps would mask a plain `emissive` flash.
function addTint(mat, tint, burn) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTint = tint;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTint;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uTint;');
    if (burn) burnIn(shader, burn);
  };
  mat.customProgramCacheKey = () => 'enemy-tint';
}

// Returns null until the model has loaded, so callers can fall back to the procedural rig.
export function createRig(type) {
  const gltf = templates[type];
  return gltf ? new Rig(gltf) : null;
}

class Rig {
  constructor(gltf) {
    this.root = new THREE.Group();
    this.model = SkeletonUtils.clone(gltf.scene);
    this.root.add(this.model);
    this.tint = { value: new THREE.Color(0, 0, 0) };
    this.burn = level().lite ? null : newBurn();
    this.mats = [];
    this.skeletons = new Set();
    const copies = new Map();
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      simpleShadow(o);
      simpleBeyond(o, level().lite ? 0 : level().rich ? 10 : 6.5); // from there on the difference is about a pixel
      if (!copies.has(o.material)) {
        const mat = o.material.clone();
        addTint(mat, this.tint, this.burn);
        copies.set(o.material, mat);
        this.mats.push(mat);
      }
      o.material = copies.get(o.material);
      if (o.skeleton) this.skeletons.add(o.skeleton);
    });
    // Bind-pose bounds don't follow the animation, so use one roomy sphere to skip bodies out of view
    this.root.updateMatrixWorld(true);
    this.model.traverse((o) => { if (o.isMesh) o.boundingSphere = BODY.clone().applyMatrix4(new THREE.Matrix4().copy(o.matrixWorld).invert()); });
    this.head = this.model.getObjectByName('head') || null;
    this.hand = this.model.getObjectByName('hand_r') || null;

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    this.kinds = {}; // the variations of each clip
    this.half = 0;
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      const kind = clip.name.replace(/\d+$/, '');
      if (!LOOPS.has(kind)) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
      this.actions[clip.name] = a;
      (this.kinds[kind] ||= []).push(a);
    }
    if (this.kinds.run) this.actions.run = pick(this.kinds.run); // its own way of walking
    this.current = null;
    this.base = null;
    this.baseT = 0;
    this.locked = 0; // seconds left on the current one-shot
    this.loop('idle');
    if (this.current) this.current.time = Math.random() * this.current.getClip().duration;
  }

  fadeTo(action, fade) {
    if (!action || action === this.current) return;
    action.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).play();
    if (this.current) this.current.crossFadeTo(action, fade, false);
    this.current = action;
  }

  // Looping clip. Ignored while a one-shot plays, and held briefly so it can't flicker.
  loop(name, speed = 1, fade = 0.18) {
    const a = this.actions[name] || this.actions.run || this.actions.idle;
    if (!a || this.locked > 0) return;
    if (this.current && a !== this.current && this.current === this.base && this.baseT < 0.2) return;
    if (a !== this.current) { this.fadeTo(a, fade); this.base = a; this.baseT = 0; }
    a.timeScale = speed;
  }

  // One-shot clip; returns its duration (0 if the file lacks it).
  once(name, fade = 0.08) {
    const a = this.kinds[name] && pick(this.kinds[name]);
    if (!a) return 0;
    if (a === this.current) a.reset().play(); else this.fadeTo(a, fade);
    this.locked = a.getClip().duration - 0.12; // start blending out just before the end
    return a.getClip().duration;
  }

  interrupt() { this.locked = 0; }

  // Picks locomotion from the velocity relative to where the body faces.
  locomote(vel, yaw, topSpeed) {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const fwd = vel.x * s + vel.z * c, left = vel.x * c - vel.z * s;
    const speed = Math.hypot(fwd, left);
    if (speed < 0.5) { this.loop('idle'); return; }
    const rate = Math.min(1.3, Math.max(0.45, speed / topSpeed));
    this.fast = this.actions.gallop && speed > topSpeed * (this.fast ? 1.1 : 1.3);
    if (this.fast) this.loop('gallop', Math.min(1.3, speed / topSpeed / 1.5));
    else if (this.actions.strafe && Math.abs(left) > Math.abs(fwd)) this.loop('strafe', left > 0 ? rate : -rate);
    else if (fwd < 0 && this.actions.back) this.loop('back', rate);
    else this.loop('run', fwd >= 0 ? rate : -rate);
  }

  // True on the frames in which a foot comes down
  stepped() {
    const a = this.current;
    if (!a || !STEPS.has(a.getClip().name.replace(/\d+$/, ''))) return false;
    const half = Math.floor(a.time / a.getClip().duration * 2), down = half !== this.half;
    this.half = half;
    return down;
  }

  update(dt) {
    this.locked = Math.max(0, this.locked - dt);
    this.baseT += dt;
    this.mixer.update(dt);
  }

  handWorld(out) {
    if (!this.hand) return null;
    this.root.updateWorldMatrix(true, true);
    return this.hand.getWorldPosition(out);
  }

  // Centre of the skull: the head bone starts at its base and runs up along local +Y.
  headWorld(out) {
    if (!this.head) return null;
    this.head.updateWorldMatrix(true, false);
    out.setFromMatrixColumn(this.head.matrixWorld, 1).setLength(HEAD_RISE);
    out.x += this.head.matrixWorld.elements[12];
    out.y += this.head.matrixWorld.elements[13];
    out.z += this.head.matrixWorld.elements[14];
    return out;
  }

  // Geometry and textures are shared with the template, so only free per-instance resources.
  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    for (const m of this.mats) m.dispose();
    for (const s of this.skeletons) s.dispose();
  }
}
