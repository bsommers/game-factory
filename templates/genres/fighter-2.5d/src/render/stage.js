// Procedural stage: a gradient sky dome, a floor with a ring, back pillars with lamps, a light rig (hemisphere + shadowed key + rim).
// buildStage(def) -> { group, background, fog, key, update(dt, t) }. def = a row of src/data/stages.js (palette + halfWidth in cm).
// Add a look: give the stage new palette values, or branch on def.id here and add your own meshes (keep them behind z = -1).
import * as THREE from 'three';

function skyTexture(stops) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  stops.forEach((col, i) => gr.addColorStop(i / Math.max(1, stops.length - 1), col));
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildStage(def) {
  const group = new THREE.Group(); group.name = 'stage_' + def.id;
  const hw = (def.halfWidth ?? 700) / 100;
  // sky: a big inward-facing cylinder behind the fight plane
  const skyMap = skyTexture(def.sky ?? ['#202840', '#405080', '#a0b0d0']);
  const sky = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 30, 32, 1, true, Math.PI * 0.5, Math.PI),
    new THREE.MeshBasicMaterial({ map: skyMap, color: skyMap ? 0xffffff : new THREE.Color(def.sky?.[1] ?? '#405080'), side: THREE.BackSide, fog: false }));
  sky.position.set(0, 10, 0); group.add(sky);
  // floor + ring + walls markers
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 40), new THREE.MeshStandardMaterial({ color: def.floor ?? '#444', roughness: 0.85 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; group.add(floor);
  const ring = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.6, 0.06, 3.2), new THREE.MeshStandardMaterial({ color: def.ring ?? '#ccc', roughness: 0.6 }));
  ring.position.set(0, 0.03, -0.2); ring.receiveShadow = true; group.add(ring);
  const lineM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 });
  for (const z of [-1.7, 1.3]) { const l = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.6, 0.065, 0.05), lineM); l.position.set(0, 0.035, z); group.add(l); }
  for (const s of [-1, 1]) { // corner posts at the walls
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.3, 12), new THREE.MeshStandardMaterial({ color: def.pillars ?? '#333', roughness: 0.4, metalness: 0.4 }));
    post.position.set(s * (hw + 0.3), 0.65, -1.6); post.castShadow = true; group.add(post);
  }
  // back pillars with glowing lamps
  const lampM = new THREE.MeshStandardMaterial({ color: def.lights ?? '#fff', emissive: def.lights ?? '#fff', emissiveIntensity: 1.6 });
  const pillarM = new THREE.MeshStandardMaterial({ color: def.pillars ?? '#333', roughness: 0.7 });
  for (let i = -5; i <= 5; i++) {
    const x = i * 2.6, z = -6 - (i % 2 ? 1.2 : 0), h = 3.2 + ((i * 7) % 3) * 0.6;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, h, 0.7), pillarM); p.position.set(x, h / 2, z); p.receiveShadow = true; group.add(p);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), lampM); lamp.position.set(x, h + 0.3, z); group.add(lamp);
  }
  // light rig
  group.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a2a30, 1.1));
  const key = new THREE.DirectionalLight(0xfff0dd, 2.6);
  key.position.set(3, 8, 6); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 6, bottom: -2, near: 1, far: 30 });
  group.add(key, key.target);
  const rim = new THREE.DirectionalLight(def.lights ?? '#ffd59a', 1.4); rim.position.set(-4, 4, -6); group.add(rim);
  return {
    id: def.id, group, key,
    background: new THREE.Color(def.sky?.[0] ?? '#202530'),
    fog: { color: new THREE.Color(def.sky?.[0] ?? '#202530'), near: 18, far: 45 },
    update(dt, t) { lampM.emissiveIntensity = 1.4 + 0.3 * Math.sin(t * 2); },
  };
}
