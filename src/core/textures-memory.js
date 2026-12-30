// Keeps texture memory down. The browser holds a decoded copy of every picture in main memory even after
// the graphics card has its own; those copies are dropped here once they have been uploaded.
import * as THREE from 'three';

const pending = new Map(); // image source -> textures that use it
let timer = null, renderer = null;

export const MAP_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'];

export function texturesOf(root) {
  const found = new Set();
  root.traverse((o) => {
    if (o.isMesh) for (const m of [].concat(o.material)) for (const k of MAP_KEYS) if (m[k]) found.add(m[k]);
  });
  return found;
}

function drop(source) {
  const image = source.data;
  if (!image) return;
  source.data = { width: image.width, height: image.height, data: null };
  image.close?.();
}

const uploaded = (t) => renderer.properties.has(t) && renderer.properties.get(t).__version === t.version;

function sweep() {
  for (const [source, textures] of pending) {
    if (![...textures].every(uploaded)) continue;
    drop(source);
    pending.delete(source);
  }
  if (!pending.size) { clearInterval(timer); timer = null; }
}

export function initTextureMemory(r) {
  renderer = r;
  // Without the copies the pictures can't be restored after a graphics driver reset, so start afresh
  r.domElement.addEventListener('webglcontextrestored', () => location.reload());
}

// These textures are never changed after loading: free their main-memory copies when possible
export function releaseWhenUploaded(textures) {
  for (const t of textures) {
    if (!pending.has(t.source)) pending.set(t.source, new Set());
    pending.get(t.source).add(t);
  }
  timer ||= setInterval(sweep, 2500);
}

// Frees textures completely, for good
export function discard(textures) {
  for (const t of textures) {
    pending.delete(t.source);
    t.dispose();
    drop(t.source);
  }
}

// Shrinks pictures larger than `max` pixels a side before they are uploaded
export async function limitSize(textures, max) {
  const sources = new Set([...textures].map((t) => t.source));
  await Promise.all([...sources].map(async (s) => {
    const img = s.data, k = img ? max / Math.max(img.width, img.height) : 1;
    if (k >= 1) return;
    s.data = await createImageBitmap(img, { resizeWidth: Math.round(img.width * k), resizeHeight: Math.round(img.height * k),
      resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    img.close?.();
  }));
}

// Changes the filtering of a texture in place. three.js would upload the whole picture again.
export function setAnisotropy(t, value) {
  if (t.anisotropy === value) return;
  t.anisotropy = value;
  if (!uploaded(t)) return; // read when it uploads
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_texture_filter_anisotropic');
  const handle = renderer.properties.get(t).__webglTexture;
  if (!ext || !handle || t.minFilter !== THREE.LinearMipmapLinearFilter) return;
  renderer.state.bindTexture(gl.TEXTURE_2D, handle);
  gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, value);
}
