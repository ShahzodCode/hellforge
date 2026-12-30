// What the chosen quality means for things that are fixed once the game has loaded: how surfaces are
// shaded, how large textures are, and how many triangles models get. Settings that can change at any
// moment (resolution, shadows, particles ...) are handled in main.js and where they are used.
//
//   shading 'flat'      no real-time lights on the arena, plain diffuse everything (MICROWAVE)
//           'simple'    diffuse lighting with normal maps; guns keep full materials (LOW)
//           'full'      physically based materials with reflections (MEDIUM)
//           'rich'      the same plus light from the wall lanterns (HIGH)
import * as THREE from 'three';
import { settings } from './settings.js';

let boot = null;
// Read once, when the first thing is built; later changes apply after a reload
export function level() {
  if (!boot) {
    const shading = settings.get('video.shading'), textures = settings.get('video.textures');
    boot = {
      shading, textures, antialias: settings.get('video.antialias'),
      flat: shading === 'flat', lite: shading === 'flat' || shading === 'simple', rich: shading === 'rich',
      flashLights: { flat: 0, simple: 2 }[shading] ?? 5,
    };
  }
  return boot;
}
export const needsReload = () => !!boot && ['shading', 'textures', 'antialias'].some((k) => settings.get(`video.${k}`) !== boot[k]);

// Point lights that are off or out of range add nothing, yet three.js runs the full surface maths for
// each of them on every pixel. Skipping them gives the same picture for much less work.
export function skipDarkLights() {
  const C = THREE.ShaderChunk, from = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
  const a = C.lights_fragment_begin.indexOf(from), call = 'RE_Direct( directLight,';
  const b = C.lights_fragment_begin.indexOf(call, a);
  if (a < 0 || b < 0) return; // another three.js version: keep its own code
  C.lights_fragment_begin = `${C.lights_fragment_begin.slice(0, b)}if ( directLight.visible ) ${C.lights_fragment_begin.slice(b)}`;
}

const LAMBERT_KEYS = ['name', 'color', 'map', 'emissive', 'emissiveMap', 'emissiveIntensity', 'vertexColors', 'transparent', 'opacity',
  'alphaTest', 'side', 'flatShading', 'depthWrite', 'clippingPlanes', 'normalMap', 'normalScale'];

function lambert(from) {
  const p = {};
  for (const k of LAMBERT_KEYS) if (from[k] !== undefined && from[k] !== null) p[k] = from[k];
  if (level().flat) { delete p.normalMap; delete p.normalScale; }
  return new THREE.MeshLambertMaterial(p);
}

// Use instead of `new MeshStandardMaterial`. `view` marks things held in front of the camera, which
// keep the full material for one level longer.
export function surfaceMaterial(params, view = false) {
  return (view ? level().flat : level().lite) ? lambert(params) : new THREE.MeshStandardMaterial(params);
}

// Cheap stand-in for a material that came with a model
export function liteMaterial(mat) {
  if (!mat.isMeshStandardMaterial) return mat;
  const m = lambert(mat);
  if (mat.sg) { // a gun: see SpecGlossMaterial in assets.js, whose grading this approximates
    m.color.setScalar(0.85);
    m.sg = { sgHeat: { value: new THREE.Color() } };
  }
  return m;
}
