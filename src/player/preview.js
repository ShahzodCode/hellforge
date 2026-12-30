// Trying out the player model without a network: open the game with ?player.
// The arena stays free of enemies and three bots go through every move, each fed by the same snapshots a
// real player would send. V switches between your own eyes and views of your own model.
import * as THREE from 'three';
import { G, clamp } from '../core/state.js';
import { rayWorld } from '../world/collision.js';
import { Avatar, loadAvatars, snapshotOf } from './avatar.js';
import { myLook } from './look.js';

const GRAVITY = 28, HANG = 2.02;
const VIEWS = ['eyes', 'behind', 'front', 'side'];
const LEDGE = { y: 3.4, z: 21.5, x: 2.2, nx: 0, nz: -1 }; // the platform behind the player's start
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

const still = (x, y, z, yaw) => ({ x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, ground: true, dash: false, aim: false, gun: 'scattergun', act: [0, ''], dead: false, fell: false, climb: null });
const act = (s, name) => { s.act = [s.act[0] + 1, name]; };

// Runs rounds: forwards, sideways and backwards, jumping, dashing and firing
function runner() {
  const s = still(0, 0, 0, 0);
  let t = 0, a = 0, shot = 0;
  return (dt) => {
    t += dt;
    const r = 7.5, leg = Math.floor(t / 4) % 4, speed = s.dash ? 24 : 10;
    a += dt * speed / r;
    s.x = Math.cos(a) * r - 9; s.z = Math.sin(a) * r + 6;
    s.vx = -Math.sin(a) * speed; s.vz = Math.cos(a) * speed;
    const along = Math.atan2(-s.vx, -s.vz);
    s.yaw = along + [0, Math.PI / 2, Math.PI, -Math.PI / 2][leg];
    s.dash = leg === 0 && t % 4 > 3 && t % 4 < 3.22;
    if (s.ground && t % 2 > 1.2 && t % 2 < 1.25) { s.vy = 10.5; s.ground = false; }
    if (!s.ground) { s.vy -= GRAVITY * dt; s.y += s.vy * dt; if (s.y <= 0) { s.y = s.vy = 0; s.ground = true; } }
    if ((shot -= dt) <= 0) { shot = 0.95; act(s, 'shoot'); }
    return s;
  };
}

// Stands and shows every move of the hands, then dies and gets up again
function gunner() {
  const s = still(5, 0, 8, Math.PI * 1.1);
  const steps = [
    [0.8, () => act(s, 'shoot')], [1.0, () => act(s, 'shoot')], [1.0, () => act(s, 'punch')], [0.9, () => act(s, 'kick')], [0.7, () => { s.gun = 'pulse'; act(s, 'draw'); }],
    ...Array.from({ length: 12 }, () => [0.09, () => act(s, 'shoot')]), [0.6, () => act(s, 'refill')], [0.9, () => { s.aim = true; }],
    ...Array.from({ length: 4 }, () => [0.35, () => act(s, 'snipe')]), [0.5, () => { s.aim = false; }], [0.5, () => { s.pitch = 0.8; }], [0.8, () => { s.pitch = -0.7; }],
    [0.8, () => { s.pitch = 0; s.yaw += 1.6; }], [1.2, () => { s.yaw -= 1.6; }], [1.2, () => { s.gun = 'scattergun'; act(s, 'draw'); }],
    [0.8, () => act(s, 'saw')], [1.8, () => act(s, 'ember')], [0.8, (av) => av.hurt(1)], [0.7, () => { s.fell = !s.fell; s.dead = true; }], [3, () => { s.dead = false; }],
  ];
  let i = 0, wait = steps[0][0];
  return (dt, av) => {
    while ((wait -= dt) <= 0) { steps[i][1](av); i = (i + 1) % steps.length; wait += steps[i][0]; }
    return s;
  };
}

// Jumps to the ledge, hangs there, pulls up, walks about on top and drops down
function climber() {
  const s = still(LEDGE.x, 0, LEDGE.z - 3.2, Math.PI);
  const edge = { x: LEDGE.x, y: LEDGE.y, z: LEDGE.z, nx: LEDGE.nx, nz: LEDGE.nz, hold: true };
  const lerp = (a, b, k) => a + (b - a) * k;
  const wall = LEDGE.z - 0.44, low = LEDGE.y - HANG, up = 0.75;
  let t = 0;
  return (dt) => {
    t = (t + dt) % 13;
    const z = s.z, y = s.y;
    s.climb = null; s.ground = true; s.yaw = Math.PI;
    if (t < 1) { s.z = LEDGE.z - 3.2; s.y = 0; }
    else if (t < 1.4) { const k = (t - 1) / 0.4; s.z = lerp(LEDGE.z - 3.2, wall, k); s.y = low * (1.6 * k - 0.6 * k * k); s.ground = false; }
    else if (t < 7) {
      s.climb = edge; edge.hold = true; s.z = wall; s.y = low;
      s.yaw = Math.PI + Math.sin(t * 1.3) * 0.9; // looks around
    } else if (t < 7 + up) {
      const u = (t - 7) / up;
      s.climb = edge; edge.hold = false;
      s.y = lerp(low, LEDGE.y, smooth(u)); s.z = lerp(wall, LEDGE.z + 0.5, smooth((u - 0.42) / 0.58));
    } else if (t < 9) { s.y = LEDGE.y; s.z = LEDGE.z + 0.5 + Math.min(1, (t - 7 - up) / 0.4) * 1.6; }
    else if (t < 9.8) { s.yaw = 0; s.z = lerp(LEDGE.z + 2.1, LEDGE.z - 0.5, (t - 9) / 0.8); }
    else if (t < 10.35) { const k = (t - 9.8) / 0.55; s.yaw = 0; s.ground = false; s.z = lerp(LEDGE.z - 0.5, LEDGE.z - 3.2, k); s.y = LEDGE.y * (1 - k * k); }
    else { s.yaw = t < 11.6 ? 0 : Math.PI; s.y = 0; s.z = LEDGE.z - 3.2; }
    s.vz = dt > 0 ? clamp((s.z - z) / dt, -12, 12) : 0;
    s.vy = dt > 0 ? clamp((s.y - y) / dt, -20, 12) : 0;
    return s;
  };
}

export class Preview {
  constructor(scene) {
    this.view = 0;
    this.camera = new THREE.PerspectiveCamera(65, 1, 0.05, 300);
    this.bots = [];
    this.me = null;
    loadAvatars().then(() => {
      for (const [color, make] of [[0xd2452a, runner], [0x3f86d8, gunner], [0xe0a92c, climber]]) {
        this.bots.push({ avatar: new Avatar(scene, { color }), step: make() });
      }
      this.me = new Avatar(scene, { look: myLook() });
    }).catch((err) => console.warn('[preview] player model failed to load', err));
    addEventListener('keydown', (e) => { if (e.code === 'KeyV' && !e.repeat && G.state === 'playing') this.view = (this.view + 1) % VIEWS.length; });
    const help = document.createElement('div');
    help.id = 'previewHelp';
    help.textContent = 'PLAYER MODEL PREVIEW · V: see yourself';
    document.getElementById('hud').append(help);
  }

  get outside() { return this.view > 0 && !!this.me; }

  update(dt) {
    for (const b of this.bots) { b.avatar.apply(b.step(dt, b.avatar), false); b.avatar.update(dt); }
    if (!this.me) return;
    this.me.apply(snapshotOf(), false);
    this.me.update(dt);
    this.me.root.visible = this.outside;
    if (!this.outside) { this.me.flash.visible = false; return; }
    const p = G.player, cam = this.camera, side = VIEWS[this.view];
    const at = new THREE.Vector3(p.pos.x, p.pos.y + 1.45, p.pos.z), back = new THREE.Vector3(0, 0, 1);
    back.applyEuler(new THREE.Euler(p.pitch * (side === 'behind' ? 1 : 0), p.yaw + { behind: 0, front: Math.PI, side: Math.PI / 2 }[side], 0, 'YXZ'));
    if (side === 'behind') at.add(new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw)).multiplyScalar(0.55));
    const far = Math.max(0.6, rayWorld(at, back, 3.4) - 0.25);
    cam.position.copy(at).addScaledVector(back, Math.min(3.2, far));
    cam.lookAt(at);
    cam.aspect = G.camera.aspect;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
