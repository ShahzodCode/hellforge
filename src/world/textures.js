// Procedural arena textures. Each recipe is a small shader rendered once at load and read back into
// ordinary mipmapped textures: colour, normal, and a packed map (R occlusion, G roughness, B metalness).
import * as THREE from 'three';
import { settings } from '../core/settings.js';
import { level } from '../core/quality.js';
import { releaseWhenUploaded } from '../core/textures-memory.js';

const NOISE = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform int uOut;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h22(vec2 p) { return vec2(h21(p), h21(p + 17.7)); }
// Every function takes a period in cells, so results tile over uv 0..1
float vn(vec2 uv, vec2 per) {
  vec2 p = uv * per, i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = h21(mod(i, per)), b = h21(mod(i + vec2(1, 0), per));
  float c = h21(mod(i + vec2(0, 1), per)), d = h21(mod(i + vec2(1, 1), per));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 uv, vec2 per, int oct) {
  float s = 0.0, a = 0.5, t = 0.0;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; s += a * vn(uv + float(i) * 0.37, per); t += a; a *= 0.5; per *= 2.0; }
  return s / t;
}
// x: distance to the nearest cell border, y: random id of the cell
vec2 cells(vec2 uv, vec2 per) {
  vec2 p = uv * per, n = floor(p), f = fract(p), mr = vec2(0), mg = vec2(0);
  float md = 9.0, id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(i, j), r = g + h22(mod(n + g, per)) - f;
    float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; id = h21(mod(n + g, per) + 3.1); }
  }
  md = 9.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 g = mg + vec2(i, j), r = g + h22(mod(n + g, per)) - f;
    if (dot(mr - r, mr - r) > 1e-5) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  return vec2(md, id);
}
vec2 warp(vec2 uv, float per, float amt) {
  return uv + (vec2(fbm(uv, vec2(per), 4), fbm(uv + 0.51, vec2(per), 4)) - 0.5) * amt;
}
`;

// A recipe defines height(uv) and surface(uv, h, out color, out rough, out metal).
const SURFACE_MAIN = /* glsl */`
uniform float uTexel, uBump;
void main() {
  float h = height(vUv);
  if (uOut == 1) {
    float dx = height(vUv + vec2(uTexel, 0)) - height(vUv - vec2(uTexel, 0));
    float dy = height(vUv + vec2(0, uTexel)) - height(vUv - vec2(0, uTexel));
    gl_FragColor = vec4(normalize(vec3(-dx * uBump, -dy * uBump, 1.0)) * 0.5 + 0.5, 1.0);
    return;
  }
  vec3 col; float rough, metal;
  surface(vUv, h, col, rough, metal);
  if (uOut == 0) gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  else gl_FragColor = vec4(smoothstep(-0.05, 0.5, h), clamp(rough, 0.05, 1.0), metal, 1.0);
}
`;

const RECIPES = {
  // Worn paving stone: soft undulation, pitting, hairline fractures
  stone: /* glsl */`
    float crack(vec2 uv) {
      float e = cells(warp(uv, 6.0, 0.10), vec2(4.0)).x;
      return (1.0 - smoothstep(0.0, 0.022, e)) * smoothstep(0.45, 0.62, fbm(uv, vec2(3.0), 3));
    }
    float height(vec2 uv) {
      float pits = smoothstep(0.56, 0.78, fbm(uv, vec2(64.0), 3)) * smoothstep(0.4, 0.6, fbm(uv, vec2(8.0), 3));
      return 0.32 + 0.42 * fbm(uv, vec2(5.0), 7) + 0.10 * fbm(uv, vec2(60.0), 3) - 0.10 * pits - 0.38 * crack(uv);
    }
    void surface(vec2 uv, float h, out vec3 col, out float rough, out float metal) {
      float big = fbm(uv + 0.2, vec2(3.0), 5), grain = fbm(uv, vec2(120.0), 2);
      col = mix(vec3(0.075, 0.062, 0.056), vec3(0.235, 0.19, 0.16), smoothstep(0.3, 0.75, h));
      col = mix(col, vec3(0.19, 0.115, 0.08), smoothstep(0.5, 0.7, big) * 0.55);
      col *= 0.78 + 0.44 * grain;
      col *= 1.0 - 0.75 * crack(uv);
      rough = 0.93 - 0.28 * smoothstep(0.5, 0.75, h) + 0.1 * (grain - 0.5);
      metal = 0.0;
    }`,
  // Cliff rock: horizontal strata broken by angular fractures
  rock: /* glsl */`
    float height(vec2 uv) {
      vec2 w = warp(uv, 4.0, 0.14);
      // Ledges: each bed steps out, then undercuts
      float bed = fbm(w, vec2(2.0, 9.0), 3) * 7.0, st = fract(bed);
      float ledge = smoothstep(0.0, 0.75, st) * (1.0 - smoothstep(0.86, 1.0, st));
      float ridge = 1.0 - abs(2.0 * fbm(w + 0.3, vec2(7.0, 5.0), 6) - 1.0);
      vec2 c = cells(warp(uv, 6.0, 0.16), vec2(5.0, 3.0));
      float split = (1.0 - smoothstep(0.0, 0.03, c.x)) * smoothstep(0.5, 0.62, fbm(uv + 0.7, vec2(4.0), 3));
      return 0.06 + 0.22 * ledge + 0.07 * c.y + 0.34 * ridge + 0.26 * fbm(uv, vec2(20.0), 6) - 0.3 * split;
    }
    void surface(vec2 uv, float h, out vec3 col, out float rough, out float metal) {
      float band = fbm(warp(uv, 4.0, 0.16), vec2(2.0, 11.0), 3), dust = fbm(uv + 0.4, vec2(5.0), 5);
      col = mix(vec3(0.045, 0.037, 0.035), vec3(0.21, 0.158, 0.128), smoothstep(0.25, 0.8, h));
      col = mix(col, vec3(0.22, 0.095, 0.05), smoothstep(0.5, 0.68, band) * 0.5);
      col = mix(col, vec3(0.27, 0.225, 0.18), smoothstep(0.55, 0.75, dust) * 0.35);
      col *= 0.8 + 0.4 * fbm(uv, vec2(90.0), 2);
      rough = 0.95 - 0.15 * smoothstep(0.6, 0.85, h);
      metal = 0.0;
    }`,
  // Forged iron plates: 2x2 staggered panels per tile, rivets, scratches, rust in the recesses
  iron: /* glsl */`
    vec4 panel(vec2 uv) { // xy: position inside the panel, z: edge distance, w: id
      vec2 p = uv * 2.0; p.x += 0.5 * mod(floor(p.y), 2.0);
      vec2 f = fract(p), e = min(f, 1.0 - f);
      return vec4(f, min(e.x, e.y), h21(mod(floor(p), 2.0)));
    }
    float rivet(vec2 f) { vec2 c = min(f, 1.0 - f) - 0.09; return 1.0 - smoothstep(0.018, 0.034, length(c)); }
    float scratch(vec2 uv) {
      float a = smoothstep(0.86, 0.93, vn(uv + vn(uv, vec2(4.0)) * 0.03, vec2(9.0, 150.0)));
      return a * smoothstep(0.5, 0.65, fbm(uv, vec2(5.0), 3));
    }
    float height(vec2 uv) {
      vec4 p = panel(uv);
      float plate = smoothstep(0.008, 0.032, p.z);
      return 0.12 + 0.5 * plate + 0.2 * rivet(p.xy) + 0.13 * fbm(uv, vec2(9.0), 6) - 0.05 * scratch(uv);
    }
    void surface(vec2 uv, float h, out vec3 col, out float rough, out float metal) {
      vec4 p = panel(uv);
      float n = fbm(uv, vec2(6.0), 6), seam = 1.0 - smoothstep(0.0, 0.09, p.z);
      float rust = smoothstep(0.56, 0.72, n + seam * 0.16);
      float s = scratch(uv);
      col = vec3(0.30, 0.285, 0.275) * (0.72 + 0.4 * p.w) * (0.75 + 0.5 * n);
      col = mix(col, vec3(0.62, 0.59, 0.56), max(s, rivet(p.xy) * 0.35));
      col = mix(col, mix(vec3(0.16, 0.06, 0.025), vec3(0.42, 0.17, 0.06), fbm(uv, vec2(40.0), 3)), rust * 0.85);
      col *= 0.35 + 0.65 * smoothstep(0.004, 0.03, p.z);
      rough = mix(0.36 + 0.28 * n, 0.92, rust) - 0.1 * s;
      metal = 1.0 - 0.9 * rust;
    }`,
  // Hand-forged iron: hammer facets, fine scratches, soot in the hollows
  forged: /* glsl */`
    float scr(vec2 uv) {
      return smoothstep(0.80, 0.92, vn(uv + vn(uv, vec2(5.0)) * 0.05, vec2(120.0, 7.0))) + smoothstep(0.84, 0.94, vn(uv.yx, vec2(150.0, 6.0)));
    }
    float height(vec2 uv) {
      vec2 c = cells(warp(uv, 6.0, 0.05), vec2(11.0));
      return 0.32 + 0.09 * smoothstep(0.0, 0.4, c.x) + 0.02 * c.y + 0.3 * fbm(uv, vec2(7.0), 5) - 0.03 * scr(uv);
    }
    void surface(vec2 uv, float h, out vec3 col, out float rough, out float metal) {
      float n = fbm(uv + 0.3, vec2(5.0), 6), s = clamp(scr(uv), 0.0, 1.0), soot = smoothstep(0.52, 0.7, n);
      col = mix(vec3(0.38, 0.365, 0.36), vec3(0.52, 0.50, 0.485), smoothstep(0.42, 0.62, h));
      col = mix(col, vec3(0.20, 0.175, 0.16), soot * 0.6);
      col = mix(col, vec3(0.75, 0.72, 0.68), s * 0.4);
      rough = 0.40 + 0.22 * n + 0.2 * soot - 0.1 * s;
      metal = 1.0 - 0.45 * soot;
    }`,
  // Worn enamel over iron: chipped along scratches and edges of the wear, greasy in the lows
  paint: /* glsl */`
    float chip(vec2 uv) {
      float n = fbm(warp(uv, 9.0, 0.04), vec2(9.0), 6), s = vn(uv + vn(uv, vec2(4.0)) * 0.04, vec2(90.0, 5.0));
      return smoothstep(0.635, 0.655, n + 0.13 * smoothstep(0.72, 0.95, s) + 0.10 * (fbm(uv, vec2(40.0), 3) - 0.5));
    }
    float height(vec2 uv) { return 0.5 + 0.05 * fbm(uv, vec2(30.0), 3) - 0.16 * chip(uv); }
    void surface(vec2 uv, float h, out vec3 col, out float rough, out float metal) {
      float c = chip(uv), g = fbm(uv + 0.6, vec2(4.0), 6), grime = smoothstep(0.40, 0.66, g);
      col = mix(vec3(0.62, 0.37, 0.055), vec3(0.45, 0.25, 0.04), fbm(uv + 0.2, vec2(12.0), 4));
      col = mix(col, vec3(0.10, 0.07, 0.045), grime * 0.75);
      col = mix(col, vec3(0.25, 0.22, 0.20), c);
      rough = mix(0.38 + 0.35 * grime, 0.45, c);
      metal = 0.9 * c;
    }`,
  // Ground steel with dried blood
  blade: /* glsl */`
    float height(vec2 uv) { return 0.5 + 0.05 * vn(uv, vec2(5.0, 160.0)) + 0.03 * vn(uv, vec2(150.0, 9.0)); }
    void surface(vec2 uv, float h, out vec3 col, out float rough, out float metal) {
      float n = fbm(uv, vec2(6.0), 6), dirt = smoothstep(0.45, 0.75, n);
      float pool = fbm(warp(uv + 0.37, 7.0, 0.09), vec2(7.0), 6);
      float blood = smoothstep(0.60, 0.63, pool);
      blood = max(blood, smoothstep(0.70, 0.76, vn(uv + 0.1, vec2(46.0))) * smoothstep(0.46, 0.58, pool)); // spatter around the pools
      col = mix(vec3(0.60, 0.59, 0.58), vec3(0.27, 0.25, 0.24), dirt) * (0.85 + 0.25 * vn(uv, vec2(5.0, 160.0)));
      col = mix(col, vec3(0.13, 0.010, 0.008), blood);
      rough = mix(0.32 + 0.25 * dirt, 0.42, blood);
      metal = 1.0 - blood;
    }`,
  // Scorched hide: pebbled grain and creases
  hide: /* glsl */`
    float height(vec2 uv) {
      float grain = smoothstep(0.0, 0.35, cells(uv, vec2(34.0)).x);
      float crease = 1.0 - abs(2.0 * fbm(uv, vec2(5.0, 9.0), 4) - 1.0);
      return 0.3 + 0.16 * grain + 0.2 * fbm(uv, vec2(8.0), 5) - 0.16 * smoothstep(0.9, 1.0, crease);
    }
    void surface(vec2 uv, float h, out vec3 col, out float rough, out float metal) {
      col = mix(vec3(0.035, 0.026, 0.022), vec3(0.17, 0.12, 0.09), smoothstep(0.3, 0.6, h));
      rough = 0.88 - 0.25 * smoothstep(0.45, 0.6, h); metal = 0.0;
    }`,
  // Old bone: lengthwise fibres and stained hollows
  bone: /* glsl */`
    float height(vec2 uv) {
      float fibre = fbm(warp(uv, 3.0, 0.05), vec2(26.0, 3.0), 4);
      return 0.35 + 0.35 * fibre + 0.2 * fbm(uv, vec2(6.0), 5) - 0.3 * smoothstep(0.62, 0.75, vn(uv, vec2(18.0)));
    }
    void surface(vec2 uv, float h, out vec3 col, out float rough, out float metal) {
      col = mix(vec3(0.24, 0.15, 0.09), vec3(0.76, 0.66, 0.50), smoothstep(0.3, 0.68, h));
      rough = 0.75 - 0.2 * smoothstep(0.5, 0.8, h); metal = 0.0;
    }`,
};

// R: soft noise, G: crust plates (0 at the molten joints), B: fine noise. Drives the lava and glow shaders.
const LAVA_MASK = /* glsl */`
void main() {
  float e = cells(warp(vUv, 5.0, 0.12), vec2(6.0)).x;
  gl_FragColor = vec4(fbm(vUv, vec2(4.0), 6), smoothstep(0.0, 0.32, e), fbm(vUv + 0.3, vec2(24.0), 4), 1.0);
}`;

// Burning sky, bright at the horizon and blood red overhead, as an equirectangular image in SphereGeometry's UV layout
const SKY = /* glsl */`
uniform vec3 uSun;
void main() {
  float ph = vUv.x * 6.2831853, th = (1.0 - vUv.y) * 3.14159265;
  vec3 d = vec3(-cos(ph) * sin(th), cos(th), sin(ph) * sin(th));
  float up = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
  vec3 c = mix(vec3(1.00, 0.25, 0.045), vec3(0.72, 0.055, 0.022), smoothstep(0.0, 0.36, up));
  c = mix(c, vec3(0.46, 0.018, 0.016), smoothstep(0.2, 0.95, up));
  c += vec3(1.0, 0.34, 0.08) * (0.30 * pow(s, 6.0) + 0.55 * pow(s, 60.0));
  // Smoke banks drifting on a plane overhead
  vec2 q = d.xz / (up + 0.22);
  vec2 w = q + (vec2(fbm(q * 0.05 + 0.3, vec2(64.0), 4), fbm(q * 0.05 + 0.8, vec2(64.0), 4)) - 0.5) * 1.3;
  float n = fbm(w * 0.02 + 0.5, vec2(64.0), 7);
  float lit = fbm((w + uSun.xz * 0.35) * 0.02 + 0.5, vec2(64.0), 7);
  float cover = smoothstep(0.43, 0.62, n) * smoothstep(0.015, 0.16, up);
  vec3 cloud = mix(vec3(0.13, 0.022, 0.018), vec3(0.82, 0.15, 0.05), clamp(0.36 + (n - lit) * 4.0 + 0.4 * pow(s, 4.0), 0.0, 1.0));
  // Fire glowing through cracks in the smoke
  float vein = 1.0 - abs(2.0 * fbm(w * 0.045 + 0.2, vec2(64.0), 6) - 1.0);
  cloud += vec3(1.0, 0.30, 0.04) * (0.25 * smoothstep(0.80, 1.0, vein) + 0.75 * smoothstep(0.94, 1.0, vein));
  c = mix(c, cloud, cover * 0.85);
  c += vec3(3.0, 2.0, 1.0) * smoothstep(0.9992, 0.9997, s) * (1.0 - cover);
  gl_FragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

export function bakeTextures(renderer, sunDir) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const scene = new THREE.Scene();
  scene.add(quad);
  quad.frustumCulled = false;
  const cam = new THREE.Camera();
  const aniso = Math.min(settings.get('video.anisotropy'), renderer.capabilities.getMaxAnisotropy());

  function bake(body, w, h, { out = 0, srgb = false, bump = 0 } = {}) {
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    const mat = new THREE.ShaderMaterial({
      uniforms: { uOut: { value: out }, uTexel: { value: 1 / w }, uBump: { value: bump }, uSun: { value: sunDir } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: NOISE + body, depthTest: false, depthWrite: false,
    });
    quad.material = mat;
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    const data = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, data);
    renderer.setRenderTarget(null);
    rt.dispose();
    mat.dispose();
    const tex = new THREE.DataTexture(data, w, h);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    return tex;
  }

  // Only the maps the quality level uses; `view` sets are for things held in front of the camera
  const q = level(), shrink = q.textures / 1024;
  const set = (name, full, bump, view = false) => {
    const src = RECIPES[name] + SURFACE_MAIN, size = full * shrink;
    const out = { map: bake(src, size, size, { srgb: true }) };
    if (!q.flat) out.normalMap = bake(src, size, size, { out: 1, bump: bump * shrink }); // wider texels span more height
    if (view ? !q.flat : !q.lite) out.aoMap = out.roughnessMap = out.metalnessMap = bake(src, size, size, { out: 2 });
    return out;
  };
  const skyW = q.textures < 1024 ? 1024 : 2048;
  const result = {
    stone: set('stone', 1024, 14), rock: set('rock', 1024, 16), iron: set('iron', 1024, 9), bone: set('bone', 512, 8),
    forged: set('forged', 512, 7, true), hide: set('hide', 512, 5, true), paint: set('paint', 512, 6, true), blade: set('blade', 512, 4, true),
    lava: bake(LAVA_MASK, q.flat ? 256 : 512, q.flat ? 256 : 512), sky: bake(SKY, skyW, skyW / 2, { srgb: true }),
  };
  result.sky.wrapT = THREE.ClampToEdgeWrapping;
  quad.geometry.dispose();
  const all = [result.lava, result.sky];
  for (const s of Object.values(result)) if (s.map) all.push(...Object.values(s));
  releaseWhenUploaded(new Set(all));
  return result;
}
