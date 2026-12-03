// Node loader hook: makes browser-style three.js imports work in Node scripts/tests, mirroring index.html's import map.
//   node --import ./tools/3d/three-node-loader.mjs my-script.mjs
// 'three' -> vendor/three/build/three.module.js ; 'three/addons/x' -> vendor/three/examples/jsm/x. Override root with THREE_VENDOR=<dir>.
import * as mod from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const vendor = process.env.THREE_VENDOR || path.resolve(here, '../../vendor/three');
const V = pathToFileURL(vendor).href;
const map = (spec) => spec === 'three' ? V + '/build/three.module.js' : spec.startsWith('three/addons/') ? V + '/examples/jsm/' + spec.slice(13) : null;
if (mod.registerHooks) {          // Node >= 22.15: synchronous in-thread hooks
  mod.registerHooks({ resolve(spec, ctx, next) { const url = map(spec); return url ? { url, shortCircuit: true } : next(spec, ctx); } });
} else {
  mod.register(new URL('data:text/javascript,' + encodeURIComponent(`const V=${JSON.stringify(V)};
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: V + '/build/three.module.js', shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: V + '/examples/jsm/' + spec.slice(13), shortCircuit: true };
  return next(spec, ctx);
}`)));
}
