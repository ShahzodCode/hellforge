// Animated molten surfaces: lava pools and halo, glowing joints under the paving, and glow cards.
import * as THREE from 'three';

const FOG_VERT = 'vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n';
const VERT = `varying vec2 vUv; varying vec3 vWorld;\n#include <common>\n#include <fog_pars_vertex>\nvoid main() { ${FOG_VERT} }`;
const TAIL = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <fog_fragment>\n';
const HEAD = 'uniform float uTime; uniform sampler2D uMask; varying vec2 vUv; varying vec3 vWorld;\n#include <common>\n#include <fog_pars_fragment>\n';

function molten(mask, body, uniforms = {}, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: { value: 0 }, uMask: { value: mask }, ...uniforms },
    vertexShader: VERT, fragmentShader: `${HEAD}${body}`, fog: true, ...opts,
  });
}

// UVs are in metres. Cooling plates drift over a bright melt.
export const lavaMaterial = (mask) => molten(mask, /* glsl */`
void main() {
  vec2 p = vUv * 0.16;
  vec4 a = texture2D(uMask, p * 0.6 + uTime * vec2(0.006, 0.004));
  vec2 q = p + (a.rb - 0.5) * 0.22;
  vec4 m = texture2D(uMask, q + uTime * vec2(0.010, -0.007));
  float fine = texture2D(uMask, q * 2.3 - uTime * 0.012).b;
  float crust = m.g * smoothstep(0.22, 0.46, a.r + (fine - 0.5) * 0.35);
  float heat = clamp(1.0 - crust * 1.15 + (fine - 0.5) * 0.4, 0.0, 1.0) * (0.92 + 0.08 * sin(uTime * 2.1 + a.r * 9.0));
  vec3 c = mix(vec3(0.035, 0.012, 0.008), vec3(0.80, 0.07, 0.006), smoothstep(0.06, 0.55, heat));
  c = mix(c, vec3(1.9, 0.48, 0.05), smoothstep(0.55, 1.0, heat));
  gl_FragColor = vec4(c, 1.0);
  ${TAIL}
}`);

// Seen only through the gaps in the paving: hot near the pools, dead black elsewhere.
export const jointMaterial = (mask, pools) => molten(mask, /* glsl */`
uniform vec2 uPools[${pools.length}];
void main() {
  float near = 1e3;
  for (int i = 0; i < ${pools.length}; i++) near = min(near, distance(vWorld.xz, uPools[i]));
  float n = texture2D(uMask, vWorld.xz * 0.035).r;
  float glow = smoothstep(9.5, 3.0, near) + smoothstep(0.54, 0.64, n) * 0.8;
  glow *= 0.75 + 0.35 * sin(uTime * 1.3 + n * 30.0);
  gl_FragColor = vec4(vec3(0.012, 0.009, 0.008) + vec3(1.25, 0.20, 0.022) * max(glow, 0.0), 1.0);
  ${TAIL}
}`, { uPools: { value: pools } });

// Soft additive light card (heat haze over pools, lantern halos)
export function glowMaterial(color, opacity) {
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.min(1, Math.hypot(x - 31.5, y - 31.5) / 31.5), i = (y * n + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255 * Math.pow(1 - d, 2.2);
    data[i + 3] = 255;
  }
  const map = new THREE.DataTexture(data, n, n);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.SpriteMaterial({ map, color, opacity, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
}
