// The viewmodel render pass: its own scene, camera, lights and reflection environment.
// Drawn after the world with a cleared depth buffer, so guns never clip into walls.
import * as THREE from 'three';
import { level } from '../core/quality.js';

const FOV = 58; // default; the player's 'Weapon field of view' setting overrides it

// Reflection studio in the arena's palette: dark warm shell, a big overhead softbox, cool strips
// on the left for rim highlights and an ember glow from below. Crisp-edged panels are what make
// the metal read as machined rather than flat grey.
function buildEnvironment(renderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0.10, 0.085, 0.08);
  const panel = (w, h, color, power, pos) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })
    );
    mesh.position.set(...pos);
    mesh.lookAt(0, 0, 0);
    env.add(mesh);
  };
  panel(9, 5, 0xfff2e2, 5, [1, 7, 1]);       // key softbox
  panel(14, 3, 0xdfe6f2, 1.1, [0, 4, -9]);   // sky band ahead
  panel(1.4, 10, 0xc4d8f5, 4, [-8, 1.5, 2]); // cool rim strips
  panel(0.7, 10, 0xc4d8f5, 3, [-7, 1, -4]);
  panel(3, 6, 0xffd9b0, 1.8, [8, 2, 3]);
  panel(16, 16, 0xff6a24, 0.5, [0, -7, 0]);  // lava bounce
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(env, 0.015);
  pmrem.dispose();
  env.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  return texture;
}

export function buildViewmodelStage(renderer, aspect) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, aspect, 0.01, 10);
  scene.add(camera);

  if (level().flat) scene.add(new THREE.HemisphereLight(0xd8dcea, 0x7a5038, 2.4)); // diffuse materials: no reflections to build
  else scene.environment = buildEnvironment(renderer);
  scene.environmentIntensity = 1.25;

  const light = (color, intensity, x, y, z) => {
    const l = new THREE.DirectionalLight(color, intensity);
    l.position.set(x, y, z);
    scene.add(l);
  };
  light(0xfff0dc, 2.6, 1.2, 3, 1.6);    // key: the arena sun
  light(0xa9c6f5, 1.6, -3, 1.2, -1.5);  // cool rim
  light(0xff8a48, 0.7, -0.5, -2, 1);    // warm fill off the lava
  return { scene, camera };
}
