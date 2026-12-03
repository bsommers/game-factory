// Camera occlusion: keep the bunny visible in the forest. After the orbit rig places the camera, cast a ray from the player's head to
// the camera against occluder meshes (tree trunks/foliage, bushes, rocks); if something is in the way, pull the camera in front of it.
// The pulled-in fraction is smoothed (fast in, slow out) so the camera does not pop. Raycast every 2nd frame (InstancedMesh-aware).
import * as THREE from 'three';
const OCCLUDER = /Trunks|Foliage|Cones|bushes|rocks/;
export function createOcclusion(camera, worldGroup, { headHeight = 0.7, margin = 0.4 } = {}) {
  const occluders = []; worldGroup.traverse((o) => { if (o.isMesh && OCCLUDER.test(o.name)) occluders.push(o); });
  const ray = new THREE.Raycaster(), from = new THREE.Vector3(), dir = new THREE.Vector3();
  let frac = 1, target = 1, n = 0;
  return {
    occluders,
    update(dt, p) {
      from.set(p.x, p.h + headHeight, -p.y);
      dir.subVectors(camera.position, from); const dist = dir.length(); if (dist < 1e-3) return; dir.divideScalar(dist);
      if ((n++ & 1) === 0) {
        ray.set(from, dir); ray.far = dist; ray.near = 0.3;
        const hit = ray.intersectObjects(occluders, false)[0];
        target = hit ? Math.max(0.12, (hit.distance - margin) / dist) : 1;
      }
      frac += (target - frac) * Math.min(1, dt * (target < frac ? 14 : 2.5));
      if (frac < 0.999) camera.position.copy(from).addScaledVector(dir, dist * frac);
    },
  };
}
