// First-person arms that hold and work the guns. The player's whole figure is in figure.js.
//
// The file comes from scripts/blender/build_slayer.py. Clips are named <gun>_<action>. The skeleton
// carries two prop bones: `gun` (where the gun's centre is) and `part` (the forend or magazine the
// left hand moves), so gun parts follow exactly the motion the hands were animated to.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadGLTF } from '../core/assets.js';
import { DEFS } from '../weapons/defs.js';
import { level } from '../core/quality.js';
import { addModelLods, simpleBeyond } from '../core/lod.js';

const ARMS_URL = 'assets/models/player/slayer_arms.glb';
const ONCE = /_(fire|reload)$/;
const SAW_CLIP_RATE = 2; // clip seconds per game second, SAW_SLOW in scripts/blender/slayer_clips.py

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();

// Clip playback plus the prop bones.
class Puppet {
  constructor(gltf) {
    this.model = gltf.scene;
    this.model.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
    this.gun = this.model.getObjectByName('gun');
    this.part = this.model.getObjectByName('part');
    this.model.updateMatrixWorld(true);
    // Gun axes in the bind pose, to read the bone's motion as a plain gun transform
    this.gunRest = this.gun.getWorldQuaternion(new THREE.Quaternion()).invert();
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const clip of gltf.animations) {
      const a = this.actions[clip.name] = this.mixer.clipAction(clip);
      if (ONCE.test(clip.name)) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
    }
    this.current = null;
    this.left = 0; // seconds until the current one-shot hands back to the loop
  }

  play(name, fade = 0.08, speed = 1) {
    const a = this.actions[name];
    if (!a) return 0;
    const once = ONCE.test(name);
    if (a === this.current && !once) { a.timeScale = speed; return 0; }
    const from = this.current;
    a.reset().setEffectiveWeight(1).setEffectiveTimeScale(speed).play();
    if (from && from !== a) { if (fade > 0) from.crossFadeTo(a, fade, false); else from.stop(); }
    this.current = a;
    this.left = once ? a.getClip().duration / speed : 0;
    return this.left;
  }

  // Holds a clip at an exact moment, for moves timed by the game rather than by the clip.
  poseAt(name, time) {
    const a = this.actions[name];
    if (a !== this.current) {
      this.current?.stop();
      a.reset().play();
      a.paused = true;
      this.current = a;
    }
    a.time = Math.min(time, a.getClip().duration - 1e-4);
    this.mixer.update(0);
  }

  // Moves the clip on; `loop` is what plays whenever no one-shot is running.
  advance(dt, loop, speed = 1, fade = 0.1) {
    this.left = Math.max(0, this.left - dt);
    if (this.left <= 0) this.play(loop, fade, speed);
    this.mixer.update(dt);
  }
}

// First-person arms. One pair lives inside the weapon rig, so recoil, sway and bob carry the hands
// along; a second one, in `moveRoot`, throws punches and holds the chainsaw while the gun is away.
export class Arms {
  constructor(rig, moveRoot) {
    this.puppet = this.mover = null;
    this.offset = new THREE.Vector3(); // moving part, in gun space (barrel along -Z)
    this.loaded = loadGLTF(ARMS_URL).then((gltf) => {
      this.mover = new Puppet({ scene: cloneSkinned(gltf.scene), animations: gltf.animations });
      this.puppet = new Puppet(gltf);
      addModelLods(gltf.scene, 0.008);
      if (level().flat) for (const p of [this.puppet, this.mover]) p.model.traverse((o) => { if (o.isMesh) simpleBeyond(o, 0); });
      for (const p of [this.puppet, this.mover]) p.model.rotation.y = Math.PI; // the file faces +Z, guns point along -Z
      this.mover.model.visible = false;
      rig.add(this.puppet.model);
      moveRoot.add(this.mover.model);
    }).catch((err) => console.warn(`[player] ${ARMS_URL} failed to load, guns float without hands`, err));
  }

  get ready() { return !!this.puppet; }

  play(weapon, action, fade) { return this.puppet ? this.puppet.play(`${DEFS[weapon].clips}_${action}`, fade) : 0; }

  // Right-hand punch. k: 0..1 up to the blow, 1..2 follow-through.
  punch(k) { this.mover?.poseAt('hand_punch', k); }

  // Both hands on the chainsaw, `t` seconds into the move; also places the saw between them.
  saw(t, object) {
    if (!this.mover) return;
    this.mover.poseAt('hand_saw', t * SAW_CLIP_RATE);
    const { model, gun, gunRest } = this.mover;
    model.updateMatrixWorld(true);
    object.position.copy(model.parent.worldToLocal(gun.getWorldPosition(_a)));
    object.quaternion.copy(gun.getWorldQuaternion(_q)).multiply(gunRest).multiply(FLIP);
  }

  showMover(on) { if (this.mover) this.mover.model.visible = on; }

  // Cuts straight to a weapon's idle, for switching guns while they are off screen
  snap(weapon) { this.puppet?.play(`${DEFS[weapon].clips}_idle`, 0); }

  update(dt, weapon) {
    if (!this.puppet) return null;
    const { model, gun, part } = this.puppet;
    this.puppet.advance(dt, `${DEFS[weapon].clips}_idle`);
    model.updateMatrixWorld(true);
    _m.copy(model.parent.matrixWorld).invert();
    this.offset.copy(part.getWorldPosition(_a).applyMatrix4(_m)).sub(gun.getWorldPosition(_b).applyMatrix4(_m));
    return this.offset;
  }
}

const FLIP = new THREE.Quaternion(0, 1, 0, 0); // half turn: files face +Z, guns point along -Z
