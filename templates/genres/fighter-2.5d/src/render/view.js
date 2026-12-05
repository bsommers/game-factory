// The game view: three.js renderer, procedural stage, two posed GLB fighters, side-on camera rig, FX. Reads snapshots + bus events
// only and never touches the sim.
//   const view = createView(canvas);  await view.load({ p1, p2, stage });  view.render(snapshot, events, dt);  view.resize(w, h)
// Models come from assets/models/manifest.json: { <fighterId>: { file, rig, forward, bones: {canonical: nodeName}, clips, tint } }.
// Each fighter is drawn at its sim collision height (pushbox.h) so bodies and hitboxes share one scale, and separateFighters()
// keeps the posed bodies from interpenetrating (visual only).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FighterView } from './fighter-view.js';
import { createCameraRig, CAMERA_DEFAULTS } from './camera.js';
import { createFx } from './fx.js';
import { buildStage } from './stage.js';
import { separateFighters } from './separate.js';
import { ROSTER, LOOKS } from '../data/roster.js';
import { getStage } from '../data/stages.js';

const BASE_URL = new URL('../../', import.meta.url);           // the game root: manifest file paths are relative to it

export async function loadManifest(url = 'assets/models/manifest.json') {
  const r = await fetch(new URL(url, BASE_URL));
  if (!r.ok) throw new Error(`view: ${url} ${r.status}`);
  return r.json();
}

export function createView(canvas, { quality = 'med' } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', preserveDrawingBuffer: true });
  // pixel ratio stays 1: src/ui/fit.js already sizes the backing store for the device (resize(backW, backH))
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = quality !== 'low'; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA_DEFAULTS.fov, 16 / 9, 0.1, 200);
  scene.add(camera);
  const camRig = createCameraRig(camera);
  const loader = new GLTFLoader();
  const cache = new Map();
  let manifestP = null, fx = null, stage = null, fighters = [], halfWidth = 7, aspect = 16 / 9, time = 0, slow = 0;

  async function gltfFor(entry) {
    const url = new URL(entry.file, BASE_URL).href;
    if (!cache.has(url)) cache.set(url, loader.loadAsync(url));
    return cache.get(url);
  }

  const view = {
    renderer, scene, camera, camRig, get fighters() { return fighters; },
    /** Load both fighters (the same id twice is fine: each side clones its own skeleton) and the stage. */
    async load({ p1, p2, stage: stageId }) {
      manifestP ??= loadManifest();
      const man = await manifestP;
      const list = await Promise.all([p1, p2].map(async (id, side) => {
        const entry = man[id]; if (!entry) throw new Error(`view: no manifest entry for "${id}"`);
        const def = ROSTER[id];
        return new FighterView({ id, gltf: await gltfFor(entry), entry, height: (def?.pushbox?.h ?? 170) / 100, width: def?.pushbox?.w, side });
      }));
      for (const f of fighters) f.dispose();
      fighters = list; for (const f of list) scene.add(f.group);
      const sdef = getStage(stageId);
      if (stage) stage.group.removeFromParent();
      stage = buildStage(sdef); scene.add(stage.group);
      scene.background = stage.background; scene.fog = new THREE.Fog(stage.fog.color, stage.fog.near, stage.fog.far);
      halfWidth = sdef.halfWidth / 100;
      fx?.dispose(); fx = createFx(scene, { colors: [p1, p2].map((id) => LOOKS[id]?.glow ?? LOOKS[id]?.color ?? '#ffffff') });
      camRig.snap();
      return view;
    },
    /** Draw one frame from a snapshot and the bus events ({type, ...payload}) since the last frame. */
    render(snap, events = [], dt = 1 / 60) {
      dt = Math.min(0.1, Math.max(0, dt || 0));
      const fs = snap?.fighters ?? [];
      for (const ev of events) {
        fx?.event(ev, { fighters: fs, cam: camRig });
        if (ev.type === 'ko') slow = 1.4;
        if (ev.type === 'roundStart' || ev.type === 'fight') slow = 0;
      }
      slow = Math.max(0, slow - dt);
      const vdt = slow > 0 ? dt * 0.3 : dt;                        // KO slow motion (visual only)
      time += vdt;
      fighters.forEach((fv, i) => { if (fs[i]) fv.update(fs[i], vdt); });
      separateFighters(fighters, fs);
      fx?.update(vdt, snap);
      stage?.update(vdt, time);
      const xs = fs.length ? fs.map((f) => f.x / 100) : [-1.5, 1.5], ys = fs.length ? fs.map((f) => f.y / 100) : [0, 0];
      camRig.update({ xs, ys, halfWidth, aspect }, dt);
      renderer.render(scene, camera);
    },
    resize(w, h) {
      w = Math.max(1, w | 0); h = Math.max(1, h | 0);
      renderer.setSize(w, h, false); aspect = w / h; camera.aspect = aspect; camera.updateProjectionMatrix();
    },
    dispose() { for (const f of fighters) f.dispose(); fx?.dispose(); renderer.dispose(); },
  };
  view.resize(canvas.width || 960, canvas.height || 540);
  return view;
}
