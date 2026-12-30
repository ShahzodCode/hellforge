// This player's own marine, dressed in their look (look.js). It stands on the title screen, comes closer while it is
// being customised, and casts the player's shadow during play, where the first-person arms are the visible part.
import * as THREE from 'three';
import { G, clamp, damp } from '../core/state.js';
import { level } from '../core/quality.js';
import { shadowOnly } from '../core/lod.js';
import { Avatar, loadAvatars, snapshotOf } from './avatar.js';
import { DEFAULT_LOOK, myLook } from './look.js';

const SPOT = { x: 3.5, z: 13, yaw: -2.75 }; // where it stands in the arena: in the sun, the middle of the arena behind it
const FOV = 32;
// Camera distance in metres, the height it looks at, and how far the marine turns to the side
const VIEWS = { menu: [4.9, 0.98, 0.4], bust: [2.9, 1.38, 0.3], face: [1.8, 1.66, 0.3], body: [4.8, 0.98, 0.3] };
const _at = new THREE.Vector3(), _back = new THREE.Vector3(), _right = new THREE.Vector3();

export class Figure {
  constructor(scene) {
    this.avatar = null;
    this.hidden = null;       // mesh -> what it looked like, while only its shadow shows
    this.ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.dist = VIEWS.menu[0]; this.high = VIEWS.menu[1]; this.side = 0;
    this.spin = 0; this.turned = VIEWS.menu[2];
    this.foot = { pos: new THREE.Vector3(SPOT.x, 0, SPOT.z), def: { half: 0.42 }, shown: 1 };
    this.t = 0; this.nextMove = 5; this.acts = 0;
    this.ready = loadAvatars().then(() => {
      this.avatar = new Avatar(scene, { look: myLook(), self: true, near: level().flat ? 3 : 20 });
      this.avatar.root.visible = false;
      this.dress();
    }).catch((err) => console.warn('[player] figure failed to load', err));
  }

  // In a lobby everyone wears the standard suit and is told apart by the colour of the stripes
  dress() { this.avatar?.wear(G.net ? DEFAULT_LOOK : myLook(), G.net ? G.net.color : null); }

  setShadowOnly(on) {
    const a = this.avatar, parts = Object.keys(a.guns).length + (a.saw ? 1 : 0); // guns arrive one by one
    if (on === !!this.hidden && (!on || parts === this.parts)) return;
    this.parts = parts;
    if (on) {
      this.hidden ??= new Map();
      a.root.traverse((o) => {
        if (!o.isMesh || this.hidden.has(o)) return;
        this.hidden.set(o, [o.material, o.onBeforeRender, o.onAfterRender]);
        o.material = this.ghost;
        shadowOnly(o);
      });
    } else {
      for (const [o, [material, before, after]] of this.hidden) Object.assign(o, { material, onBeforeRender: before, onAfterRender: after });
      this.hidden = null;
    }
  }

  // During play
  follow(dt) {
    const a = this.avatar;
    if (!a) return;
    a.root.visible = G.renderer.shadowMap.enabled; // no shadow, nothing to pose
    if (!a.root.visible) return;
    this.setShadowOnly(true);
    a.apply(snapshotOf(), false);
    a.update(dt);
    a.flash.visible = false;
  }

  hide() { if (this.avatar) this.avatar.root.visible = false; }

  // On the title screen. `view` is one of VIEWS, `side` where the figure stands: -1 left edge, 0 middle, 1 right edge
  pose(camera, dt, view, side) {
    this.t += dt;
    const [dist, high, turn] = VIEWS[view], narrow = Math.max(1, 0.95 / camera.aspect);
    this.dist = damp(this.dist, dist * narrow, 5, dt);
    // In narrow windows the buttons are below, so the marine stands in the upper half
    this.high = damp(this.high, high - (innerWidth > 820 ? 0 : 0.5 * Math.tan(FOV * Math.PI / 360) * this.dist), 5, dt);
    this.side = damp(this.side, side, 6, dt);
    this.turned = damp(this.turned, this.spin + turn, 12, dt);
    if (camera.fov !== FOV) { camera.fov = FOV; camera.updateProjectionMatrix(); }
    const sway = Math.sin(this.t * 0.25) * 0.05;
    _back.set(-Math.sin(SPOT.yaw + sway), 0, -Math.cos(SPOT.yaw + sway));
    _right.set(-_back.z, 0, _back.x).negate();
    const half = Math.tan(FOV * Math.PI / 360) * camera.aspect * this.dist;
    _at.set(SPOT.x, this.high, SPOT.z).addScaledVector(_right, -this.side * half);
    camera.position.copy(_at).addScaledVector(_back, this.dist);
    camera.position.y += this.dist * 0.045;
    camera.lookAt(_at);
    camera.updateMatrixWorld();

    const a = this.avatar;
    if (!a) return;
    this.setShadowOnly(false);
    a.root.visible = true;
    G.enemies.blobs.update([this.foot]); // stands in for the shadow where those are off
    if (this.t > this.nextMove) { this.nextMove = this.t + 9; this.acts++; } // works the gun now and then
    const yaw = SPOT.yaw + this.turned;
    a.yaw = yaw;
    a.apply({ x: SPOT.x, y: 0, z: SPOT.z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, ground: true, dash: false, aim: false, gun: 'scattergun', act: [this.acts, 'draw'], dead: false, fell: false, climb: null }, false);
    a.update(dt);
    a.flash.visible = false;
  }

  turn(radians) { this.spin += clamp(radians, -1, 1); }
  face() { this.spin = Math.round(this.spin / (Math.PI * 2)) * Math.PI * 2; } // the short way back to the front
}
