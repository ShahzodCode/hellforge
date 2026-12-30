// The player character: first-person arms that hold and work the guns, and the whole body, which
// stands on the title screen and casts the player's shadow during play.
//
// Files come from scripts/blender/build_slayer.py. Clips are named <gun>_<action>. Both skeletons
// carry two prop bones: `gun` (where the gun's centre is) and `part` (the forend or magazine the
// left hand moves), so gun parts follow exactly the motion the hands were animated to.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { G } from '../core/state.js';
import { loadGLTF } from '../core/assets.js';
import { DEFS, ORDER } from '../weapons/defs.js';
import { loadGun } from '../weapons/models.js';
import { level } from '../core/quality.js';
import { addModelLods, simpleShadow, simpleBeyond, shadowOnly } from '../core/lod.js';
import { texturesOf, discard } from '../core/textures-memory.js';

const ARMS_URL = 'assets/models/player/slayer_arms.glb';
const BODY_URL = 'assets/models/player/slayer_body.glb';
const ONCE = /_(fire|reload)$/;
const SAW_CLIP_RATE = 2; // clip seconds per game second, SAW_SLOW in scripts/blender/slayer_clips.py

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();

// Clip playback plus the prop bones, shared by arms and body.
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

// Whole character with a gun in the hands.
export class Body {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);
    this.puppet = null;
    this.guns = {};
    this.shadowOnly = null;
    // Writes no pixels: only the shadow pass sees it
    this.ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    // MICROWAVE goes without: 70,000 triangles for the title screen are too much for those PCs
    this.ready = level().flat ? Promise.resolve() : loadGLTF(BODY_URL).then((gltf) => {
      this.puppet = new Puppet(gltf);
      addModelLods(this.puppet.model, 0.012);
      this.root.add(this.puppet.model);
      this.register(this.puppet.model);
      return Promise.all(ORDER.map((k) => loadGun(k).then((built) => {
        this.guns[k] = built;
        this.root.add(built.group);
        this.register(built.group);
        this.shadowOnly = null;
      })));
    }).catch((err) => console.warn('[player] body failed to load', err));
  }

  register(root) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.userData.look = o.material;
      simpleShadow(o);
    });
  }

  setShadowOnly(on) {
    if (this.shadowOnly === on) return;
    this.shadowOnly = on;
    this.root.traverse((o) => { if (o.isMesh && o.userData.look) o.material = on ? this.ghost : o.userData.look; });
    if (!on) return;
    this.root.traverse((o) => { if (o.isMesh) shadowOnly(o); });
    // The title screen never comes back, so its 40-odd textures can go: about 200 MB
    if (!this.puppet) return;
    discard(texturesOf({ traverse: (fn) => this.puppet.model.traverse((o) => { if (o.isMesh && o.userData.look !== this.ghost) fn({ isMesh: true, material: o.userData.look }); }) }));
    this.puppet.model.traverse((o) => { if (o.isMesh) { o.userData.look.dispose(); o.userData.look = this.ghost; } });
  }

  play(weapon, action) { this.puppet?.play(`${DEFS[weapon].clips}_${action}`); }

  // `speed` is ground speed in m/s; 0 stands still.
  update(dt, weapon, speed = 0) {
    if (!this.puppet) return;
    this.root.visible = true;
    const run = speed > 1.5;
    this.puppet.advance(dt, `${DEFS[weapon].clips}_${run ? 'run' : 'idle'}`, run ? Math.min(1.4, speed / 7) : 1, 0.15);
    this.root.updateMatrixWorld(true);
    for (const k of ORDER) if (this.guns[k]) this.guns[k].group.visible = k === weapon;
    const held = this.guns[weapon];
    if (!held) return;
    // Put the gun where its bone is
    const { gun, part } = this.puppet;
    _m.copy(this.root.matrixWorld).invert();
    held.group.position.copy(gun.getWorldPosition(_a).applyMatrix4(_m));
    held.group.quaternion.copy(this.root.quaternion).invert().multiply(gun.getWorldQuaternion(_q)).multiply(this.puppet.gunRest)
      .multiply(FLIP);
    _b.copy(part.getWorldPosition(_b).applyMatrix4(_m)).sub(held.group.position);
    held.setPart(_b.applyQuaternion(_q.copy(held.group.quaternion).invert()));
  }
}
const FLIP = new THREE.Quaternion(0, 1, 0, 0); // half turn: files face +Z, guns point along -Z

// Follows the player during play: shadow only, the first-person arms are the visible part.
export function followPlayer(body, dt) {
  const p = G.player;
  body.setShadowOnly(true);
  if (!G.renderer.shadowMap.enabled) { body.root.visible = false; return; } // no shadow, nothing to pose
  body.root.position.copy(p.pos);
  body.root.rotation.y = p.yaw + Math.PI;
  body.update(dt, G.weapons.current, p.grounded ? p.speedH : 0);
}

// Title screen: stands at the player's start facing the camera, and pumps the shotgun now and then.
let titleT = 0, nextPump = 4;
export function poseOnTitle(body, camera, dt) {
  titleT += dt;
  const p = G.player.pos, a = 0.35 + Math.sin(titleT * 0.18) * 0.22;
  camera.position.set(p.x + Math.sin(a) * 3.1, p.y + 1.35, p.z - Math.cos(a) * 3.1);
  // Aim to the character's side so he clears the panel in the middle
  const side = camera.aspect * 1.6;
  camera.lookAt(p.x + Math.cos(a) * side, p.y + 1.15, p.z + Math.sin(a) * side);
  body.setShadowOnly(false);
  body.root.position.copy(p);
  body.root.rotation.y = Math.PI;
  if (titleT > nextPump) { nextPump = titleT + 7; body.play('scattergun', 'fire'); }
  body.update(dt, 'scattergun');
}
