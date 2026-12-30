// Model loading. GLTFLoader plus a plugin for the legacy KHR_materials_pbrSpecularGlossiness
// extension (dropped from three.js core), which Sketchfab exports still use.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { settings } from './settings.js';
import { level, liteMaterial } from './quality.js';
import { MAP_KEYS, texturesOf, limitSize, releaseWhenUploaded, discard } from './textures-memory.js';

const SPEC_GLOSS = 'KHR_materials_pbrSpecularGlossiness';

const SG_PARS = /* glsl */`
uniform vec3 sgSpecular;
uniform float sgGloss;
uniform float sgInvert;
uniform float sgClean;
uniform vec2 sgRough;
uniform vec3 sgPaint;
uniform vec3 sgMetal;
uniform float sgContrast;
uniform vec4 sgHeatRect;
uniform vec3 sgHeat;

float sgLuma(vec3 c) { return sqrt(dot(c * c, vec3(0.299, 0.587, 0.114))); }

// Metalness that reproduces the given diffuse and specular strength in the metal/rough model
// (the Khronos reference conversion).
float sgMetalness(float diffuse, float specular, float oneMinusSpec) {
  if (specular < 0.04) return 0.0;
  float b = diffuse * oneMinusSpec / 0.96 + specular - 0.08;
  float d = max(b * b - 0.16 * (0.04 - specular), 0.0);
  return clamp((-b + sqrt(d)) / 0.08, 0.0, 1.0);
}
`;

// Replaces three's roughness and metalness lookups: both come from the one specGloss texture.
const SG_CONVERT = /* glsl */`
vec4 sgTexel = vec4(1.0);
vec3 sgSpec = sgSpecular;
float sgSmooth = sgGloss;
#ifdef USE_ROUGHNESSMAP
  sgTexel = texture2D(roughnessMap, vRoughnessMapUv);
  if (sgClean > 0.0) {
    // Drop bright scratches and specks: cap each texel at its blurred surroundings
    vec4 soft = texture2D(roughnessMap, vRoughnessMapUv, 3.0);
    sgTexel.rgb = mix(sgTexel.rgb, min(sgTexel.rgb, soft.rgb * 1.15), sgClean);
    sgTexel.a = mix(sgTexel.a, soft.a, sgClean * 0.6);
  }
  sgSpec *= sgTexel.rgb;
  sgSmooth *= mix(sgTexel.a, 1.0 - sgTexel.a, sgInvert);
#endif
#ifdef USE_MAP
  if (sgClean > 0.0) {
    vec3 softMap = texture2D(map, vMapUv, 3.0).rgb * diffuse;
    diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb, softMap * 1.2), sgClean);
  }
#endif
float sgOneMinus = 1.0 - max(max(sgSpec.r, sgSpec.g), sgSpec.b);
float metalnessFactor = sgMetalness(sgLuma(diffuseColor.rgb), sgLuma(sgSpec), sgOneMinus);
vec3 sgFromDiffuse = diffuseColor.rgb * sgOneMinus / 0.96 / max(1.0 - metalnessFactor, 1e-4);
vec3 sgFromSpec = max(sgSpec - 0.04 * (1.0 - metalnessFactor), 0.0) / max(metalnessFactor, 1e-4);
vec3 sgBase = clamp(mix(sgFromDiffuse, sgFromSpec, metalnessFactor * metalnessFactor), 0.0, 1.0);
sgBase *= pow(max(sgLuma(sgBase), 1e-4), sgContrast - 1.0) * mix(sgPaint, sgMetal, metalnessFactor);
diffuseColor.rgb = sgBase;
float roughnessFactor = mix(sgRough.x, sgRough.y, clamp(1.0 - sgSmooth, 0.0, 1.0));
`;

const SG_EMISSIVE = /* glsl */`
#include <emissivemap_fragment>
#ifdef USE_ROUGHNESSMAP
  if (sgHeatRect.z > 0.0) {
    // Vent slots are painted as holes in the texture: no specular at all, alpha pegged at 1
    vec2 q = step(sgHeatRect.xy, vRoughnessMapUv) * step(vRoughnessMapUv, sgHeatRect.zw);
    vec4 vent = texture2D(roughnessMap, vRoughnessMapUv);
    totalEmissiveRadiance += sgHeat * q.x * q.y * smoothstep(0.8, 0.95, vent.a) * (1.0 - smoothstep(0.01, 0.05, vent.g));
  }
#endif
`;

const vec = (v) => (v?.isColor || v?.isVector2 || v?.isVector3 || v?.isVector4 ? v.clone() : v);

// MeshStandardMaterial driven by a diffuse + specular/glossiness pair. `roughnessMap` holds the
// specGloss texture (rgb = sRGB specular, a = glossiness); the shader converts it per pixel.
// With default uniforms it is a plain conversion; setLook() adds art-directed grading.
export class SpecGlossMaterial extends THREE.MeshStandardMaterial {
  constructor(params) {
    super();
    this.sg = {
      sgSpecular: { value: new THREE.Color(1, 1, 1) },
      sgGloss: { value: 1 },
      sgInvert: { value: 0 },
      sgClean: { value: 0 },
      sgRough: { value: new THREE.Vector2(0.04, 1) },
      sgPaint: { value: new THREE.Color(1, 1, 1) },
      sgMetal: { value: new THREE.Color(1, 1, 1) },
      sgContrast: { value: 1 },
      sgHeatRect: { value: new THREE.Vector4() },
      sgHeat: { value: new THREE.Color(0, 0, 0) },
    };
    if (params) {
      const { specularFactor, glossinessFactor, ...rest } = params;
      if (specularFactor) this.sg.sgSpecular.value.copy(specularFactor);
      if (glossinessFactor !== undefined) this.sg.sgGloss.value = glossinessFactor;
      this.setValues(rest);
    }
  }

  // look: { alphaIsRoughness, clean 0..1, rough [min, max], paint, metal (colors), contrast, heatRect [u0,v0,u1,v1] }
  setLook(look) {
    const s = this.sg;
    if (look.alphaIsRoughness !== undefined) s.sgInvert.value = look.alphaIsRoughness ? 1 : 0;
    if (look.clean !== undefined) s.sgClean.value = look.clean;
    if (look.rough) s.sgRough.value.fromArray(look.rough);
    if (look.paint) s.sgPaint.value.setRGB(...look.paint);
    if (look.metal) s.sgMetal.value.setRGB(...look.metal);
    if (look.contrast !== undefined) s.sgContrast.value = look.contrast;
    if (look.heatRect) s.sgHeatRect.value.fromArray(look.heatRect);
    return this;
  }

  onBeforeCompile(shader) {
    Object.assign(shader.uniforms, this.sg);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SG_PARS}`)
      .replace('#include <roughnessmap_fragment>', SG_CONVERT)
      .replace('#include <metalnessmap_fragment>', '')
      .replace('#include <emissivemap_fragment>', SG_EMISSIVE);
  }

  customProgramCacheKey() { return 'spec-gloss'; }

  copy(source) {
    super.copy(source);
    if (source.sg) for (const k in source.sg) this.sg[k].value = vec(source.sg[k].value);
    return this;
  }
}

class SpecGlossPlugin {
  constructor(parser) {
    this.parser = parser;
    this.name = SPEC_GLOSS;
  }

  ext(materialIndex) {
    return this.parser.json.materials[materialIndex]?.extensions?.[SPEC_GLOSS];
  }

  getMaterialType(materialIndex) {
    return this.ext(materialIndex) ? SpecGlossMaterial : null;
  }

  extendMaterialParams(materialIndex, params) {
    const ext = this.ext(materialIndex);
    if (!ext) return Promise.resolve();
    const pending = [];
    const f = ext.diffuseFactor || [1, 1, 1, 1];
    params.color = new THREE.Color().setRGB(f[0], f[1], f[2], THREE.LinearSRGBColorSpace);
    params.opacity = f[3];
    if (ext.diffuseTexture) pending.push(this.parser.assignTexture(params, 'map', ext.diffuseTexture, THREE.SRGBColorSpace));
    params.specularFactor = new THREE.Color().setRGB(...(ext.specularFactor || [1, 1, 1]), THREE.LinearSRGBColorSpace);
    params.glossinessFactor = ext.glossinessFactor ?? 1;
    if (ext.specularGlossinessTexture) {
      // sRGB decode applies to rgb only, so the glossiness in alpha stays linear
      pending.push(this.parser.assignTexture(params, 'roughnessMap', ext.specularGlossinessTexture, THREE.SRGBColorSpace));
    }
    return Promise.all(pending);
  }
}

const loader = new GLTFLoader();
loader.register((parser) => new SpecGlossPlugin(parser));

const cache = new Map();

function sharpen(gltf) {
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const mt of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const k of MAP_KEYS) {
        const aniso = settings.get('video.anisotropy'); // clamped to the GPU's limit by three.js
        if (mt[k] && mt[k].anisotropy !== aniso) { mt[k].anisotropy = aniso; mt[k].needsUpdate = true; }
      }
    }
  });
  return gltf;
}

// Fits a freshly loaded file to the quality level: simpler materials, smaller textures
async function fit(gltf, url) {
  const q = level(), all = texturesOf(gltf.scene);
  if (q.flat || (q.lite && url.includes('/enemies/'))) {
    const swapped = new Map();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (!swapped.has(o.material)) swapped.set(o.material, liteMaterial(o.material));
      o.material = swapped.get(o.material);
    });
  }
  const used = texturesOf(gltf.scene), sources = new Set([...used].map((t) => t.source));
  discard([...all].filter((t) => !sources.has(t.source)));
  await limitSize(used, q.textures);
  releaseWhenUploaded(used);
  return sharpen(gltf);
}

// Tries again a few times: a dropped connection would otherwise leave the simple stand-in models for good
function download(url, tries = 4) {
  return loader.loadAsync(url).catch((err) => {
    if (tries <= 1) throw err;
    return new Promise((done) => setTimeout(done, 1500)).then(() => download(url, tries - 1));
  });
}

// Resolves to the shared, cached glTF ({ scene, animations }). Clone before adding to a scene.
export function loadGLTF(url) {
  if (!cache.has(url)) cache.set(url, download(url).then((gltf) => fit(gltf, url)));
  return cache.get(url);
}

// Resolves to a fresh clone of the model's scene each call (static meshes only; skinned
// models need SkeletonUtils.clone, see src/enemies/rigged.js).
export function loadModel(url) {
  return loadGLTF(url).then((gltf) => gltf.scene.clone(true));
}
