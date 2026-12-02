#!/usr/bin/env node
// Parse GLB files with three's GLTFLoader in Node (proves an exported file loads in the engine). Prints mesh/tri counts per file.
//   node --import ./tools/3d/three-node-loader.mjs tools/3d/glb-roundtrip-check.mjs a.glb [b.glb ...]   exit 1 on any failure
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
let bad = 0;
for (const f of process.argv.slice(2)) {
  const b = fs.readFileSync(f), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  try {
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
    let meshes = 0, tris = 0; gltf.scene.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; } });
    console.log(`ok   ${f}  meshes=${meshes} tris=${tris}`);
  } catch (e) { bad++; console.log(`FAIL ${f}  ${e.message || e}`); }
}
process.exit(bad ? 1 : 0);
