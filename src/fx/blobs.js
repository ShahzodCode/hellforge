// Soft dark patches under enemies and other players. They stand in for real shadows when those are off, so it stays
// readable where something stands or how high it has jumped. One draw call for all of them.
import * as THREE from 'three';
import { G } from '../core/state.js';
import { rayWorld } from '../world/collision.js';

const MAX = 24, FADE = 7; // metres above the ground at which the patch is gone
const DOWN = new THREE.Vector3(0, -1, 0), _p = new THREE.Vector3(), _m = new THREE.Matrix4();

export class Blobs {
  constructor(scene) {
    const n = 32, data = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) {
      const d = Math.min(1, Math.hypot((i % n) - 15.5, Math.floor(i / n) - 15.5) / 15.5);
      data[i * 4 + 3] = 170 * (1 - d * d) ** 1.5;
    }
    const map = new THREE.DataTexture(data, n, n);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  update(enemies) {
    let n = 0;
    const put = (pos, half) => {
      if (n === MAX || !half) return;
      _p.copy(pos).y += 0.3;
      const drop = Math.max(0, rayWorld(_p, DOWN, 60) - 0.3), k = 1 - drop / FADE;
      if (k <= 0) return;
      const s = half * 4 * k;
      this.mesh.setMatrixAt(n++, _m.makeScale(s, 1, s).setPosition(pos.x, pos.y - drop + 0.03, pos.z));
    };
    if (!G.renderer.shadowMap.enabled) {
      for (const e of enemies) put(e.pos, e.dead ? 0 : e.def.half * e.shown);
      for (const a of G.avatars) put(a.pos, a.blob);
    }
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
  }
}
