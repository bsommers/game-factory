#!/usr/bin/env node
// Export the game's procedural characters/props (src/render/creatures) to static GLB files for the asset library.
//   node --import ./tools/3d/three-node-loader.mjs tools/export-creatures.mjs [outDir=out/creatures]
// Builders must be pure (no renderer/scene/DOM). Writes <id>.glb + manifest.json {id,file,name,desc,bbox}.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { groupToGLB } from './3d/group-to-glb.mjs';
import { buildFox } from '../src/render/creatures/fox.js';
import { buildRaccoon } from '../src/render/creatures/raccoon.js';
import { buildFerret } from '../src/render/creatures/ferret.js';
import { buildCarrot, buildCone } from '../src/render/creatures/props.js';

const out = process.argv[2] || 'out/creatures';
fs.mkdirSync(out, { recursive: true });
const items = [
  ['fox', 'The Fox', 'Evil cartoon fox: orange fur sheen, white tail tip, amber eyes', buildFox],
  ['parkway-raccoon', 'Parkway Raccoon', 'Chubby raccoon in a hi-vis vest with a bandit mask', buildRaccoon],
  ['fencing-ferret', 'Fencing Ferret', 'Fencing ferret with mask and foil', buildFerret],
  ['carrot-good', 'Good carrot', 'Orange carrot with a leafy top', () => buildCarrot('good')],
  ['carrot-radioactive', 'Radioactive carrot', 'Sickly green glowing carrot (emissive)', () => buildCarrot('radioactive')],
  ['carrot-golden', 'Golden carrot', 'Metallic gold quest carrot', () => buildCarrot('golden')],
  ['traffic-cone', 'Traffic cone', "the raccoon gang's thrown traffic cone", buildCone],
];
const manifest = [];
for (const [id, name, desc, build] of items) {
  const g = build(); g.traverse((o) => { if (o.isLight || o.isPoints || o.isSprite) o.visible = false; });
  const glb = groupToGLB(g, { name });
  fs.writeFileSync(path.join(out, id + '.glb'), glb);
  const box = new THREE.Box3().setFromObject(g);
  manifest.push({ id, file: id + '.glb', name, desc, bytes: glb.length, bbox: [box.min.toArray(), box.max.toArray()].map((v) => v.map((x) => +x.toFixed(3))) });
  console.log(id.padEnd(20), glb.length, 'bytes');
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
