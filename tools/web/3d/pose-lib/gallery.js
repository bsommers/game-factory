// Generic pose gallery for pose-lib: any humanoid GLB in any pose (QA screenshots, docs, rig checks).
//   tools/3d/pose-lib/gallery.html?src=assets/models/hero.glb&pose=uppercut[&t=0.45][&bones=<url of {canonical: nodeName}>]
//     [&forward=+Z][&rig=parts][&yaw=30][&zoom=1]       src / bones are relative to the game root. No t = loop the pose.
// Sets window.__ready = true after the first posed frame (window.__error on failure), so tools/shot.mjs can capture it:
//   node tools/shot.mjs --url "/tools/3d/pose-lib/gallery.html?src=...&pose=jab&t=0.5" --wait-for "window.__ready === true" --out out/jab.png
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createPoser } from './poser.js';
import { POSE_NAMES, samplePose } from './library.js';

const q = new URLSearchParams(location.search), ROOT = '../../../';
const pose = q.get('pose') || 'idle', freeze = q.has('t') ? Number(q.get('t')) : null;
const yaw = Number(q.get('yaw') || 30) * Math.PI / 180, zoom = Number(q.get('zoom') || 1);
const hud = document.getElementById('hud'), canvas = document.getElementById('c');
window.__ready = false; window.__poses = POSE_NAMES;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x15171c);
scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(2, 4, 3); scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(1.5, 48), new THREE.MeshStandardMaterial({ color: 0x2a2f3a })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
const fit = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', fit); fit();

try {
  const src = q.get('src'); if (!src) throw new Error('pass ?src=<glb path relative to the game root>');
  const bones = q.get('bones') ? await (await fetch(ROOT + q.get('bones'))).json() : null;
  const gltf = await new GLTFLoader().loadAsync(ROOT + src);
  const model = gltf.scene, holder = new THREE.Group(); holder.add(model); scene.add(holder);
  const box = new THREE.Box3().setFromObject(model), h = box.max.y - box.min.y || 1;
  model.scale.setScalar(1.7 / h); // normalise to 1.7 m so every rig frames the same
  const poser = createPoser(model, { bones, forward: q.get('forward') || '+Z', rig: q.get('rig') || undefined });
  holder.rotation.y = yaw;
  camera.position.set(0, 1.0, 5.2 / zoom); camera.lookAt(0, 0.85, 0);
  let t0 = performance.now();
  const frame = () => {
    const t01 = freeze ?? (((performance.now() - t0) / 1000) % 1.2) / 1.2;
    poser.resetToBind();
    const s = samplePose(pose, t01); poser.apply(s);
    holder.position.y = 0; scene.updateMatrixWorld(true);
    holder.position.y = s.ground ? -poser.lowest(scene, s.ground) : 0.4; // grounded poses touch y = 0; air poses float
    renderer.render(scene, camera);
    hud.textContent = `${src}  pose=${pose}  t=${t01.toFixed(2)}  rig=${poser.kind}  (${POSE_NAMES.length} poses)`;
    if (!window.__ready) window.__ready = true;
    if (freeze == null) requestAnimationFrame(frame);
  };
  frame();
} catch (e) { hud.textContent = 'gallery: ' + e.message; window.__error = String(e.message); }
