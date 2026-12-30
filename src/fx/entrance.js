// How enemies arrive. WHEN is decided by ENTRANCE in enemies/defs.js and is the same for everyone; this file only
// decides what it looks like. With full materials the body burns into being inside a column of fire; the lower
// levels let it climb out of glowing ground, which costs next to nothing.
import * as THREE from 'three';
import { G, rand, clamp } from '../core/state.js';
import { ENTRANCE } from '../enemies/defs.js';
import { level } from '../core/quality.js';
import { glowMaterial } from '../world/molten.js';

const POOL = 12;          // more arrivals than this at once reuse the oldest fire
const AFTER = 0.45;       // seconds the fire takes to die down once the enemy moves
const FIRE = [0xff5a00, 0xffa030, 0xffd060];
const _p = new THREE.Vector3(), _v = new THREE.Vector3();
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// 0 to 1: how much of the body is there
export const arrived = (t) => smooth((t / ENTRANCE - 0.16) / 0.76);

// Makes a material burn in from the feet up. `burn` = { uBurn, uFoot, uTall } uniforms; uBurn at 2 is a whole body.
export const newBurn = () => ({ uBurn: { value: 2 }, uFoot: { value: 0 }, uTall: { value: 2 } });
export function burnIn(shader, burn) {
  Object.assign(shader.uniforms, burn);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vBurnAt;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvBurnAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
uniform float uBurn, uFoot, uTall;
varying vec3 vBurnAt;
float burnHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float burnNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(burnHash(i), burnHash(i + vec3(1,0,0)), f.x), mix(burnHash(i + vec3(0,1,0)), burnHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(burnHash(i + vec3(0,0,1)), burnHash(i + vec3(1,0,1)), f.x), mix(burnHash(i + vec3(0,1,1)), burnHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (uBurn < 1.99) {
  float at = clamp((vBurnAt.y - uFoot) / uTall, 0.0, 1.0) * 0.55 + (burnNoise(vBurnAt * 5.0) * 0.65 + burnNoise(vBurnAt * 14.0) * 0.35) * 0.45;
  float ahead = uBurn * 1.3 - at;
  if (ahead < 0.0) discard;
  float edge = 1.0 - smoothstep(0.0, 0.16, ahead);
  totalEmissiveRadiance += mix(vec3(1.0, 0.13, 0.01), vec3(3.2, 1.5, 0.4), edge * edge) * edge * 1.6;
  diffuseColor.rgb *= mix(1.0, 0.12, 1.0 - smoothstep(0.05, 0.4, ahead));
}`);
}

const flameMaterial = (uniforms) => new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
uniform sampler2D uMask; uniform float uTime, uSeed, uPower; varying vec2 vUv;
void main() {
  float y = vUv.y, x = vUv.x * 2.0 - 1.0;
  float slow = texture2D(uMask, vec2(vUv.x * 0.35 + uSeed, y * 0.3 - uTime * 0.55)).r;
  float fast = texture2D(uMask, vec2(vUv.x * 0.8 - uSeed, y * 0.55 - uTime * 1.1)).b;
  x += (slow - 0.5) * 1.1 * y;
  float body = 1.0 - abs(x) / mix(0.78, 0.2, y);
  float heat = body * 1.25 + (slow + fast - 1.0) * 1.3 - y * 1.15 + (uPower - 1.0) * 1.5 + 0.25;
  heat *= smoothstep(0.0, 0.05, y) * smoothstep(1.0, 0.8, y) * smoothstep(1.0, 0.8, abs(vUv.x * 2.0 - 1.0));
  float a = smoothstep(0.05, 0.6, heat);
  vec3 c = mix(vec3(0.75, 0.07, 0.005), vec3(1.7, 0.55, 0.06), smoothstep(0.15, 0.7, heat));
  c = mix(c, vec3(2.0, 1.35, 0.55), smoothstep(0.75, 1.4, heat));
  gl_FragColor = vec4(c * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
});

export class Entrances {
  constructor(scene) {
    this.items = [];
    this.next = 0;
    const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const spot = glowMaterial(0xffffff, 1).map;
    for (let i = 0; i < POOL; i++) {
      const glow = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({ map: spot, color: 0xff5a14, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      glow.renderOrder = 7;
      const item = { glow, flame: null, e: null, t: 0 };
      if (!level().lite) {
        item.uniforms = { uMask: { value: G.world.textures.lava }, uTime: { value: 0 }, uSeed: { value: i * 0.37 }, uPower: { value: 0 } };
        item.flame = new THREE.Mesh(card, flameMaterial(item.uniforms));
        item.flame.renderOrder = 8;
        item.flame.frustumCulled = false;
        scene.add(item.flame);
      }
      scene.add(glow);
      glow.visible = false;
      if (item.flame) item.flame.visible = false;
      this.items.push(item);
    }
  }

  // Draws one of each far below the arena, so the first arrival doesn't wait for a shader
  warmUp(on) {
    const { glow, flame, e } = this.items[0];
    if (e) return;
    for (const m of [glow, flame]) if (m) { m.visible = on; m.frustumCulled = !on; m.position.y = -60; }
  }

  start(e) {
    const item = this.items[this.next++ % POOL];
    this.hide(item);
    Object.assign(item, { e, t: 0, half: e.def.half, tall: e.def.height, burst: false });
    item.glow.position.set(e.pos.x, e.pos.y + 0.05, e.pos.z);
    item.glow.visible = true;
    if (item.flame) {
      item.flame.position.set(e.pos.x, e.pos.y - 0.05, e.pos.z);
      item.flame.visible = true;
      G.fx.flash(_p.set(e.pos.x, e.pos.y + 1.1, e.pos.z), 0xff6a1a, 45, ENTRANCE + 0.2, 11);
    } else G.fx.rubble(e.pos, 7, e.def.half);
  }

  hide(item) {
    item.e = null;
    item.glow.visible = false;
    if (item.flame) item.flame.visible = false;
  }

  update(dt) {
    const eye = G.view?.position || G.camera.position;
    for (const it of this.items) {
      if (!it.e) continue;
      it.t += dt;
      if (it.t >= ENTRANCE + AFTER) { this.hide(it); continue; }
      const { glow, flame, half, tall } = it, at = glow.position;
      const power = smooth(it.t / (ENTRANCE * 0.25)) * (1 - smooth((it.t - ENTRANCE * 0.9) / (AFTER + ENTRANCE * 0.1)));
      glow.scale.setScalar(half * (flame ? 7 : 5.5) * (0.6 + 0.4 * power));
      glow.material.opacity = power * (0.8 + Math.random() * 0.15);
      if (flame) {
        it.uniforms.uTime.value = G.time;
        it.uniforms.uPower.value = power;
        flame.scale.set(half * 5 + 0.6, tall * 1.5, 1);
        flame.rotation.y = Math.atan2(eye.x - at.x, eye.z - at.z);
        // Tongues of fire around the body
        if (Math.random() < dt * 45 * power) {
          const a = rand(0, 6.28), r = half * rand(0.6, 1.5);
          G.fx.spark(_p.set(at.x + Math.cos(a) * r, at.y + rand(0, tall * 0.6), at.z + Math.sin(a) * r), _v.set(rand(-0.4, 0.4), rand(2, 4.5), rand(-0.4, 0.4)), rand(0.35, 0.7), rand(0.05, 0.12), FIRE[Math.floor(rand(0, 3))], -2, 1);
        }
      } else if (!it.burst && it.t > ENTRANCE * 0.45) { it.burst = true; G.fx.rubble(at, 6, half); }
    }
  }

  clear() { for (const it of this.items) this.hide(it); }
}
