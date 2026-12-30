// Procedural low-poly enemy rigs. Each builder returns { root, hips, torso, head, arms, legs }.
import * as THREE from 'three';
import { surfaceMaterial } from '../core/quality.js';

const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffdd44, toneMapped: false });

export function skin(color) {
  return surfaceMaterial({ color, roughness: 0.8, flatShading: true, emissive: 0x000000 });
}
function part(geo, mat, x, y, z, parent) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function limb(parent, x, y, z) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  parent.add(pivot);
  return pivot;
}
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);

// Husk: hunched, gaunt fodder with long reaching arms.
export function buildHusk(mat) {
  const root = new THREE.Group();
  const hips = limb(root, 0, 0.95, 0);
  const torso = limb(hips, 0, 0, 0);
  torso.rotation.x = 0.35;
  part(B(0.68, 0.75, 0.42), mat, 0, 0.38, 0, torso);
  part(B(0.5, 0.14, 0.3), mat, 0, 0.82, 0.02, torso);
  const head = limb(torso, 0, 0.82, 0.16);
  part(B(0.4, 0.38, 0.42), mat, 0, 0.1, 0.05, head);
  part(B(0.3, 0.1, 0.26), mat, 0, -0.13, 0.12, head);
  part(B(0.08, 0.05, 0.03), eyeMat, -0.1, 0.13, 0.27, head);
  part(B(0.08, 0.05, 0.03), eyeMat, 0.1, 0.13, 0.27, head);
  const arms = [];
  for (const s of [-1, 1]) {
    const a = limb(torso, s * 0.44, 0.66, 0.02);
    part(B(0.15, 0.72, 0.15), mat, 0, -0.36, 0, a);
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.28, 4), mat);
    claw.position.set(0, -0.82, 0);
    claw.rotation.x = Math.PI;
    a.add(claw);
    a.rotation.x = -0.9;
    arms.push(a);
  }
  const legs = [];
  for (const s of [-1, 1]) {
    const l = limb(hips, s * 0.18, 0, 0);
    part(B(0.2, 0.95, 0.22), mat, 0, -0.47, 0, l);
    legs.push(l);
  }
  return { root, hips, torso, head, arms, legs };
}

// Spitter: a tall, plated caster with spines and glowing palms.
export function buildSpitter(mat, handMat) {
  const root = new THREE.Group();
  const hips = limb(root, 0, 1.15, 0);
  const torso = limb(hips, 0, 0, 0);
  torso.rotation.x = 0.15;
  part(B(1.0, 0.95, 0.62), mat, 0, 0.45, 0, torso);
  part(B(1.2, 0.3, 0.7), mat, 0, 0.95, 0, torso);
  for (let i = 0; i < 4; i++) {
    const spine = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.55, 4), mat);
    spine.position.set((i - 1.5) * 0.26, 1.15, -0.25);
    spine.rotation.x = -0.6;
    spine.castShadow = true;
    torso.add(spine);
  }
  const head = limb(torso, 0, 1.12, 0.12);
  part(B(0.46, 0.4, 0.46), mat, 0, 0.12, 0.05, head);
  part(B(0.32, 0.08, 0.04), eyeMat, 0, 0.16, 0.29, head);
  for (const s of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.5, 4), mat);
    horn.position.set(s * 0.22, 0.42, 0);
    horn.rotation.z = -s * 0.5;
    head.add(horn);
  }
  const arms = [];
  for (const s of [-1, 1]) {
    const a = limb(torso, s * 0.66, 0.85, 0);
    part(B(0.22, 0.95, 0.22), mat, 0, -0.47, 0, a);
    part(new THREE.IcosahedronGeometry(0.16, 0), handMat, 0, -1.0, 0, a);
    a.rotation.x = -0.4;
    arms.push(a);
  }
  const legs = [];
  for (const s of [-1, 1]) {
    const l = limb(hips, s * 0.26, 0, 0);
    part(B(0.28, 1.15, 0.3), mat, 0, -0.57, 0, l);
    legs.push(l);
  }
  return { root, hips, torso, head, arms, legs };
}
