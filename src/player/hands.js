// Free hands: the first-person arms posed by code instead of by a baked clip.
//
// Use this whenever the hands have to touch something in the arena (climbing, levers, grabbing an
// enemy). It works on its own copy of the slayer_arms.glb skeleton, so it never disturbs the hands
// that hold the guns, and it draws in the arena itself, so hands and world line up and overlap properly.
//
// Per hand and frame, say where the palm is, which way the fingers point, which way the palm faces and
// how far each finger bends; the arm follows by inverse kinematics:
//   hands.place('r', grip, shoulder, pole);
//   grip = { at, f, n, curl }   vectors in world space; curl is one of CURLS or a mix of them
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { G, clamp } from '../core/state.js';
import { loadGLTF } from '../core/assets.js';

const ARMS_URL = 'assets/models/player/slayer_arms.glb';
const FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb'];
const MAX_STRETCH = 1.4; // the arm may lengthen this much before the shoulder has to follow

const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();

// Degrees at the three joints of every finger, added to the model's relaxed hand. More = more bent.
const same = (a, b, c, thumb) => ({ index: [a, b, c], middle: [a, b, c], ring: [a, b, c], pinky: [a, b, c], thumb });
export const CURLS = {
  relaxed: same(6, 14, 8, [0, 6, 6]),
  open: { index: [-13, -8, -5], middle: [-15, -8, -5], ring: [-15, -10, -5], pinky: [-15, -10, -5], thumb: [-26, -18, -8] },
  hook: { index: [16, 34, 24], middle: [18, 36, 26], ring: [18, 38, 26], pinky: [16, 38, 26], thumb: [4, 6, 8] },
  fist: same(72, 88, 45, [24, 30, 35]),
};

export const newGrip = () => ({ at: V(), f: V(), n: V(), curl: {} });

// out = a mixed with b by w (0..1)
export function mixGrip(out, a, b, w) {
  out.at.lerpVectors(a.at, b.at, w);
  out.f.lerpVectors(a.f, b.f, w).normalize();
  out.n.lerpVectors(a.n, b.n, w).normalize();
  const c = {};
  for (const k of FINGERS) c[k] = a.curl[k].map((x, i) => x + (b.curl[k][i] - x) * w);
  out.curl = c;
  return out;
}

const _m = new THREE.Matrix4(), _x = V(), _y = V(), _z = V(), _q = Q(), _s = V();

// Orientation whose Y axis is d and whose X axis is n made square to it
function frame(d, n, out = Q()) {
  _y.copy(d).normalize();
  _x.copy(n).addScaledVector(_y, -n.dot(_y)).normalize();
  _z.crossVectors(_x, _y);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

export class Hands {
  constructor(scene) {
    this.root = null;
    this.bones = {};
    loadGLTF(ARMS_URL).then((gltf) => this.build(gltf.scene, scene))
      .catch((err) => console.warn('[hands] arms failed to load, climbing shows no hands', err));
  }

  get ready() { return !!this.root; }
  set visible(on) {
    if (!this.root) return;
    if (this.warmup > 0 && !on) { this.warmup--; return; }
    this.root.visible = on;
  }

  build(source, scene) {
    const root = SkeletonUtils.clone(source);
    root.position.set(0, 0, 0); root.quaternion.identity(); root.scale.setScalar(1);
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      o.castShadow = false;       // the whole body already casts the player's shadow
      o.receiveShadow = true;
      o.material = o.material.clone(); // lit by the arena here, by the weapon stage over there
      if (o.isSkinnedMesh) o.skeleton.pose();
    });
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isBone) return;
      const b = this.bones[o.name] = {
        bone: o, parent: o.parent.isBone ? o.parent.name : null, local: o.position.clone(),
        pos0: o.getWorldPosition(V()), rot0: o.getWorldQuaternion(Q()), // at rest
        turn: Q(), pos: V(), rot: Q(),                                  // now; turn = rotation since rest
      };
      b.pos.copy(b.pos0); b.rot.copy(b.rot0);
    });
    this.sides = { l: this.measure('_l', 1), r: this.measure('_r', -1) };

    // Drawn for a few frames in the rest pose, out of sight inside the altar at the arena's centre:
    // the graphics card then has everything ready, and the first climb doesn't stutter
    this.warmup = 3;
    scene.add(root);
    G.renderer.compileAsync(root, G.camera, scene).catch(() => {});
    this.root = root;
  }

  // Rest directions of one arm: how the hand lies, and the axis each finger bends around
  measure(sfx, sx) {
    const at = (n) => this.bones[n + sfx].pos0;
    const along = (n) => V().set(0, 1, 0).applyQuaternion(this.bones[n + sfx].rot0); // bones run along their Y axis
    const wrist = at('hand'), f = along('hand');
    const p = V().crossVectors(f, V().subVectors(at('pinky1'), at('index1'))).normalize();
    if (p.x * sx > 0) p.negate(); // palms face the thighs at rest
    const axes = {};
    for (const g of FINGERS) {
      const tip = at(g + '3').clone().addScaledVector(along(g + '3'), 0.03);
      const d = V().subVectors(tip, at(g + '1')).normalize();
      const to = g === 'thumb' ? V().subVectors(at('middle1'), tip).addScaledVector(p, 0.02).normalize() : p;
      axes[g] = V().crossVectors(d, to).normalize();
    }
    const upper = V().subVectors(at('forearm'), at('upperarm')), fore = V().subVectors(wrist, at('forearm'));
    const bend = V().crossVectors(upper, fore).normalize();
    return {
      sfx, axes, a: upper.length(), b: fore.length(),
      palm: V().copy(f).multiplyScalar(0.075).addScaledVector(p, 0.026), // wrist to the middle of the palm
      hand: frame(f, p).invert(), upper: frame(upper, bend).invert(), fore: frame(fore, bend).invert(),
    };
  }

  // Turns a bone by `turn` from its rest orientation (world space), optionally moving it to `pos`
  put(name, turn, pos) {
    const b = this.bones[name], q = this.bones[b.parent];
    b.turn.copy(turn);
    b.rot.multiplyQuaternions(turn, b.rot0);
    _q.copy(q.rot).invert();
    b.bone.quaternion.multiplyQuaternions(_q, b.rot);
    if (pos) { b.pos.copy(pos); b.bone.position.subVectors(pos, q.pos).applyQuaternion(_q); }
    else { b.bone.position.copy(b.local); b.pos.copy(b.local).applyQuaternion(q.rot).add(q.pos); }
  }

  // side 'l' or 'r'; `shoulder` is where the arm starts, `pole` the way the elbow points
  place(side, grip, shoulder, pole) {
    if (!this.root) return;
    const h = this.sides[side], s = h.sfx;
    const R = frame(grip.f, grip.n).multiply(h.hand);
    const wrist = V().copy(h.palm).applyQuaternion(R).negate().add(grip.at);

    const S = V().copy(shoulder), u = V().subVectors(wrist, S);
    const far = u.length(), k = clamp(far / ((h.a + h.b) * 0.985), 1, MAX_STRETCH);
    const a = h.a * k, b = h.b * k, L = clamp(far, Math.abs(a - b) + 0.02, (a + b) * 0.985);
    u.normalize();
    if (far > L) S.copy(wrist).addScaledVector(u, -L);
    const out = V().copy(pole).addScaledVector(u, -pole.dot(u)).normalize();
    const ca = (a * a + L * L - b * b) / (2 * a * L);
    const elbow = V().copy(S).addScaledVector(u, a * ca).addScaledVector(out, a * Math.sqrt(Math.max(0, 1 - ca * ca)));
    const d1 = V().subVectors(elbow, S), d2 = V().subVectors(wrist, elbow);
    const bend = V().crossVectors(d1, d2).normalize();
    this.put('upperarm' + s, frame(d1, bend).multiply(h.upper), S);

    // The hand's roll is shared out along the forearm
    const F = frame(d2, bend).multiply(h.fore);
    d2.normalize();
    const q = Q().copy(F).invert().premultiply(R);
    let tw = 2 * Math.atan2(_s.set(q.x, q.y, q.z).dot(d2), q.w);
    tw = Math.atan2(Math.sin(tw), Math.cos(tw));
    this.put('forearm' + s, Q().setFromAxisAngle(d2, tw * 0.35).multiply(F), elbow);
    this.put('foretwist' + s, Q().setFromAxisAngle(d2, tw * 0.85).multiply(F), V().lerpVectors(elbow, wrist, 0.5));
    this.put('hand' + s, R, wrist);
    for (const g of FINGERS) {
      const turn = R.clone();
      for (let i = 0; i < 3; i++) {
        turn.multiply(q.setFromAxisAngle(h.axes[g], THREE.MathUtils.degToRad(grip.curl[g][i])));
        this.put(`${g}${i + 1}${s}`, turn);
      }
    }
  }
}
