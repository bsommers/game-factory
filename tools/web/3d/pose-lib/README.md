# pose: rig-neutral procedural humanoid poses for three.js

Renderer-generic (no game names). Lifted from the factory's `fighter-2.5d` reference game into game-factory `tools/web/3d/pose-lib/`
(copied into every `--web` game as `tools/3d/pose-lib/`). Zero dependencies except `three` (only `poser.js` and `gallery.js` import it).
Tests: factory `test/pose-lib.test.mjs`. The move vocabulary matches `src/lib/fighter2d.js` `POSES` + `BASE_ANIMS`.

| file | three.js? | what |
|---|---|---|
| `bones.js` | no | canonical bone set, `resolveBoneMap(nodes, manifestBones, {parts})` for Mixamo, Blender rigify/Meshy, custom (quadruped-ish `FrontL_Upper`, `HindUpper.L`) and part rigs |
| `library.js` | no | `POSES` (every base anim + move pose), `samplePose(name, t01)`, `blendSamples`, `plantFeet`, `mirrorSample` |
| `poser.js` | yes | `createPoser(root, {bones, forward, rig})` -> `SkinnedPoser` or `PartPoser` with `resetToBind()`, `apply(sample)`, `lowest(space, mode)` |
| `gallery.html` / `gallery.js` | yes | any GLB in any pose: `?src=<glb>&pose=<name>&t=0.45[&bones=<json>][&yaw=30]`; sets `window.__ready` for `tools/shot.mjs` |

## Canonical bones
`hips spine chest neck head lUpperArm lForearm lHand rUpperArm rForearm rHand lThigh lShin lFoot rThigh rShin rFoot tail`.
Resolution order: manifest `bones` (raw or three-sanitized names, string or array) > limb names (side token + base word) > chain
fallbacks (forearm = child of upper arm ...) > structure (hips = common ancestor of the thighs, chest = of the upper arms, spine =
the bone between them, neck/head = the non-arm chain above the chest). Part rigs resolve by name only.

## Angle convention (character frame: +Z forward, +Y up, +X the character's LEFT)
A pose key is `{ t01: { bone: [x, y, z] degrees, root?: [fwd, up, side] (fractions of height), plant?: 'both'|'l'|'r'|null } }`.
Bones missing from a key take the pose's `base` (usually `STANCE`). Keys are eased (smoothstep) between neighbours.
- `x` swings the segment's tip **forward**: arms/thighs raise forward, spine/neck/head bend forward. Forearm `+x` bends the elbow,
  shin `-x` bends the knee (relative to the parent segment). Foot `+x` points the toes down.
- `z` swings the tip **outward** (left bones to the character's left, right bones to the right; spine/neck/head lean left).
- `y` twists about the segment's own axis (torso/head `+y` turns toward the character's left).
- `hips` rotates the whole body about the hips: `x` pitch forward, `y` yaw left, `z` roll left.
Arms ride the chest, legs ride the hips, forearms/shins/hands ride their parent; feet stay level with the hips unless rotated.

## How poses become bone rotations (why it works across rigs)
`SkinnedPoser.capture()` measures the rig once in bind pose: the character frame from left/right landmarks (thighs, else arms),
each bone's tip (next canonical bone, else its longest child: `HeadTop_End`, toe, finger root), the shin:thigh ratio, the sole
height, and each limb's hinge direction in bone-local space (elbow flexes toward +F, knee toward -F). Each frame:
1. `resetToBind()` (then optionally an `AnimationMixer` drives the base: walk/run/idle/win clips, root motion stripped);
2. `apply(sample)`: compose rotations down the canonical chain in the character frame, turn every desired segment direction into
   world space, and **aim** each bone at it (shortest arc from the current base, plus a two-vector alignment on upper arms/thighs so
   elbows and knees bend in their natural plane). Local rotations are never authored, so T-pose, A-pose, rigify roll or custom axes
   do not matter. Per-group `weights` (hips, spine, head, arms, legs, tail) blend the result over a clip base;
3. `lowest(space, 'feet'|'body')` lets the caller put the feet (or the lying body) on y = 0. `plantFeet` bends the longer leg so both
   planted feet reach the floor.
`PartPoser` (no skin): mapped meshes are re-parented under pivots (limbs at the top of their bbox, head at its bottom, the body at the
hips); unmapped meshes follow the part they overlap most. A limb part points along the sum of its chain segments (upper + lower).

## Use
```js
import { createPoser } from '../tools/3d/pose-lib/poser.js';   // or copy pose-lib into src/render/pose/
import { samplePose } from '../tools/3d/pose-lib/library.js';
const poser = createPoser(gltfScene, { bones: manifest.bones, forward: '+Z' });
// per frame
poser.resetToBind(); mixer?.update(dt);
poser.apply(samplePose('uppercut', animFrame / animLen));
holder.position.y -= poser.lowest(group, 'feet');
```
## Gallery (QA and docs screenshots)
A gallery page is the cheapest pose QA: one URL per (character, pose, t) renders a frozen frame, so a contact sheet of every pose for every
rig shows broken elbows, inverted knees or floating feet at a glance, long before a match is playable. Generic version here:
```sh
node tools/serve.mjs &   # then, per pose:
node tools/shot.mjs --url "/tools/3d/pose-lib/gallery.html?src=assets/models/hero.glb&pose=uppercut&t=0.45" \
  --wait-for "window.__ready === true" --eval 'window.__error || "ok"' --out out/poses/hero-uppercut.png
```
Loop over `window.__poses` (every pose name) and every model, then `tools/contact_sheet.sh` the PNGs. A game-specific gallery can wrap
its own view (stage, lighting, two fighters, `mode=fight`) the same way: query params in, `window.__ready` out.
