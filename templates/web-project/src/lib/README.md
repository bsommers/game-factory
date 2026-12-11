# src/lib: reusable gameplay engines

Zero-dependency, Node-safe, deterministic modules extracted from PawFall (`factory new --web` copies this folder to `src/lib/`). Tests live in `test/lib/`, examples in `src/lib/examples/`. Import files directly or via `index.js`. None of them uses `Math.random`; a unit test enforces it.

Conventions: y grows DOWN, a body or entity position is its FEET centre, time is seconds, the game steps at a fixed dt (PawFall: 1/60), and input is `{dx, dy, jumpPressed}` (up is negative dy).

## platformer-physics.js
Fixed-step kinematics for strip/tile platformers. `makeConfig({gravity, jumpV, runSpeed, airSpeed, climbSpeed, hitW, hitH, grabR, edgeL, edgeR, stride, emit})`, `makeBody(x, y)`, `stepBody(body, input, dt, world, cfg)`.
- World data: `{groundY, t, pits:[{x0,x1,kind,deadly?,drop?}], platforms:[{id,x,y,w,dx?,dy?}], ladders:[{x,top,bottom,w?}], ropes:[pendulum(...)], bounds}`. The game rebuilds it per screen/level (a second floor = a second world object; swap `groundY` on the `climbEnd` event).
- Modes: ground, air, climb, swing, dead. Events to `cfg.emit(name, body, extra)`: jump, land, hardland, death, drop, grab, release, climb, climbEnd.
- Helpers: `pendulum({px,py,len,amp,period})` (tip + tip velocity), `movingPlatform({x0,y0,x1,y1,w,speed})` (carries riders), `jumpRange(cfg)`/`jumpHeight(cfg)` (feed fairness predicates), `edgeTransition(body, idx, count, cfg)` with `cfg.stride` a number or `fn(body)` (PawFall: tunnel = 3 screens).

## hazard-kit.js
`createRegistry().register(kind, {init,update,onTouch?}, defaults)`, `reg.spawn(kind, props, g)`, `reg.update(ents, dt, g)`, `resolveContacts(reg, player, ents, {hitW,hitH,pointsPenalty}, g)` returning `{type:'kill'|'points'|'collect'|custom}` results (the game applies them), `solidTopUnder` / `solidTopCarrying` for stand-on hazards. `g` is a small facade `{spawn, rng, emit, time}`.
Patterns: `patroller`, `roller` (wrap + optional hop), `stationary`, `cycler` (open = lethal, closed = solid top; stagger with `st.phase`), `spawner`, `tauntingBoss`.

## world-gen.js
`generateWorld(rules)` builds a circular world from a declarative table: seeded block deck (slots shuffled per block, fixed slots, gentle first slot), difficulty ramp `t` (0 at start .. 1 opposite), per-slot `place` rules (weighted kinds with `minT`/`perT`, chance ramps, static vs rolling) and `build(def, ctx)` escape hatch, spacing constraints, collectible placement round the circle with tiers by distance rank. `validateWorld(world, {crossable, collectibleReachable, checks, maxHardRun, isHard})` is the fairness validator: you supply the reachability predicate (built from `jumpRange`), it checks spacing, clearances and circular difficulty runs and returns `{ok, failures}`. `isDeterministic(rules)` guards seed purity. Example table: `examples/jungle-rules.mjs`.

## autopilot-kit.js
Game-agnostic bot parts: `trajectory` (step cloned hazards ahead), `searchMacros` (robust macro-plan search), `makeWatchdog`, `humanize` (skill < 1 late take-offs), `createAutopilot({decide, progressKey, time, skill})`. The game supplies `decide(g)` and its own state mirror; PawFall's full bot (`src/sim/autopilot.js`) is the specimen and was left in place because it mirrors PawFall's player rules.

Run the tests: `node --test test/lib/*.test.mjs`. Example: `node src/lib/examples/hazards-and-physics.mjs`.

## collision3d.js / bvh.js (3D)
Y-UP, right-handed (unlike the y-down 2D libs), Float64, flat typed arrays, deterministic. Specs and vectors: `spec/v3/collision3d.md`, `spec/v3/bvh.md`, `spec/v3/vectors/`.
- `collision3d`: `vec3`, primitives (`aabb`, `sphere`, `capsule`, `obb`/`obbFromQuat`, `plane`), overlap + contact `{normal, depth}` (`sphereSphere`, `sphereAABB`, `aabbAABB`, `obbOBB`, `capsuleCapsule`, `capsuleTriangle`, ...), rays (`raySphere/AABB/OBB/Capsule/Plane`, Moller-Trumbore `rayTriangle`), closest points, `sweepSphere`/`sweepCapsule` against a flat triangle soup (9 numbers per tri), and a kinematic capsule controller: `createCharacter({pos, radius, height, stepHeight})` then `moveAndSlide(ch, vel, dt, world)` (slopes, steps, ground snap; pos = feet centre).
- `bvh`: `buildTriangles(tris)` / `buildAABBs(boxes)` (SAH-binned, stable ties), `raycast`/`rayAny`, `queryAABB`/`querySphere` (ascending original indices), `refit` for moving geometry, `serialize`/`deserialize` (the GPU upload buffer), `asWorld(bvh)` to feed sweeps and the controller with a BVH broad phase.

## mesh.js / mesh-io.js (3D models for print, Blender, engines)
Deterministic, browser-safe. Mesh = `{positions, indices, normals?, uvs?, colors?, materials?, faceMaterial?}`, mm, Z up. `mesh.js`: primitives (box, sphere, icosphere, cylinder, cone, capsule, torus, plane/grid, lathe, extrude with holes, heightmap), ops (transform, merge, mirror, weld, normals, scaleToHeight, fitToBed, addPlinth...) and `validate` (watertight/2-manifold, orientation, shells, volume). No boolean ops. `mesh-io.js`: read/write OBJ+MTL, STL (binary/ascii), PLY, GLB/glTF, 3MF (own STORE zip + CRC32) with units/up-axis options; `writeMesh/readMesh` dispatch. Factory side: `docs/MODELS.md`, `models.*` capabilities. Tests: `test/lib/mesh.test.mjs`.

## gltf-anim.js (animated .glb)
Browser-safe. `parseAnimGLB(bytes)` -> `{nodes, meshes, skins, animations, materials, images, warnings}`; `AnimPlayer` (play/setState/crossfade/update, `skinned()` CPU skinning, `jointMatrices()` for GPU), lower-level `poseAt`, `worldMatrices`, `jointMatrices`, `skinPrimitive`, `posedBounds`, `guessStates`, `mergeAnimGLB(base, [{data, name, prefix?, clips?, rename?}])`. glTF = metres, Y up. Draco/meshopt rejected with `UnsupportedError`. Factory side: `anim.inspect|import|merge|sample`, skill `animated-models`.

## brawler25d.js / view25d.js / vec-toon.js / biped-rig.js (2.5D beat-'em-up)
Extracted from a shipped 13-level brawler (Mams Club). Opt in with `libs=brawler25d,view25d,vec-toon,biped-rig`, or scaffold `--genre brawler-2.5d`, which also adds a playable overlay (docs/GENRE-BRAWLER-25D.md). World: x along the level, z = depth lane (0 back .. zMax front), y = height above the floor (up is +). Time in seconds.
- `brawler25d` boss camera (opt-in, pure): `bossCameraStep(cam, {heroX, bossX, entered}, dt, {range, speed})` slides the LOCKED window toward the hero/boss midpoint (smoothed, up to `range` px, clamped to `cam.maxX`; call it right after `cameraFollow`), `bossKeepInFrame(cam, x, {margin})` keeps a boss inside the frame (skip while it enters), `BOSS_CAM` defaults. State lives in `cam.bossOff`. The brawler genre sim wires it for foes with `boss: true`.
- `brawler25d`: generic engine kit. Seeded rng on a clonable `{s}`, actors (`makeActor`, `setState`, `stepKinematics`), depth-tolerant hit boxes (`hitsTarget`, `inRadius`, `separate`), attack tokens + surround slots (`tokensCreate`, `assignSurround`), camera with lock zones and GO (`cameraCreate/Follow/Lock/Unlock`), wave director (`waveCreate/Trigger/Due/Cleared`), dialogue queue, projectiles (boomerang via `turn`), props, pickups, hazards. Whole state survives `structuredClone` so a bot can look ahead. No game names inside.
- `view25d`: the one projection: `VIEW`, `depthScale(z)`, `floorY(z)`, `project(x,y,z,camX) -> {sx,sy,s}`, `screenXAt` (parallax), `unprojectFloor` (touch/QA). Renderer and stage art both use it.
- `vec-toon`: Canvas2D toon helpers (`shape`, `ellipse`, `circle`, `poly`, `rrect`, `limb`, `chain` two-bone IK-free chain, `shade`, `softShadow`, `osc/ease/lerp/clamp`) with one outline (`INK`, `LINE`).
- `biped-rig`: `bipedPose(pose, phase, t)` joint angles for 16 shared poses (`POSES`: idle walk attack1-3 jump jumpAttack hurt down getup ko special throw taunt calm enter). Feed into `vec-toon.chain()`.

## stud-grid.js (optional, opt in with `--libs stud-grid`)
Construction-toy occupancy, not voxels. Stud pitch 0.20 m, brick height 6/5 of that, plate height 1/3 of a brick. `PARTS`, `footprint`, `occupiedCells`, `canPlace`, `place`. Yaw is 0, 90, 180, or 270. A world is a `Set` of `"x,y,z"` cell keys. Overlap throws `StudError` and leaves the previous set unchanged. Doc: `docs/GENRE-STUD-OPEN-WORLD.md`. Tests: `test/lib/stud-grid.test.mjs`.

## voxel-craft.js (optional, opt in with `--libs voxel-craft`)
Pure ESM, no imports, no DOM. Seeded chunked voxel world (0.125 m voxels, 16x16x16 `Uint8Array` chunks generated on read): `BLOCKS`, `BLOCK_COLOR`, `createWorld`, `getBlock`/`setBlock`, `columnHeight`, `createInventory`, `tryMine`/`tryPlace` (`{ok, reason}`), `recipes`/`tryCraft`, `stampCost`/`tryStamp` (Microcenter and pizza-place buildings). Contract: `microblocks/ARCHITECTURE.md`, Voxel library. Preset: `hires-voxel-open-world`. Tests: `test/lib/voxel-craft.test.mjs`.

## fighter2d.js / fighter-cpu.js (versus fighter, opt in with `--libs fighter2d`, `3d` or `all`)
Deterministic 60 Hz one-on-one versus fighting engine (the `fighter-2.5d` genre core) and its CPU. Units cm and frames, x along the stage, **y up** (unlike the 2D platformer libs), feet origin; all state plain JSON.
- `fighter2d`: `createMatch({seed, fighters:[defA, defB], stage:{halfWidth, maxGap}, rounds, roundTime, introFrames, bus})` -> `{update(dt, [inA, inB]), snapshot(), clone(), t, ticks, outcome, state}`. Input per tick `{x, y /*+1 up*/, lp, mp, hp, lk, mk, hk}`; motions `236 214 623 41236 63214 22 [4]6 [2]8 236236` in numpad notation relative to facing; `parseMotion`, `parseCommand('236P')`, `validateFighterDef(def)`, `frameDataTable(def)` / `frameDataMarkdown(def)`, `POSES` (move pose vocabulary), `BASE_ANIMS`, `TUNE`.
- `fighter-cpu`: `createCpu({level: 1..8|'bot', seed, roster})` -> `{next(snapshot, me) -> input}` (types motions frame by frame, reaction delay `(9-level)*3`), `playCpuMatch({defs, seed, levels})`, `winMatrix(defs, {seeds, level})`. `roster` = `{id: def}` or `id => def`; optional `def.style` (`zoner`, `charge`, `grappler`, `aerial`, ...) biases its neutral game.
Contract and schema: factory `spec/v4/fighter2d.md`, `spec/v4/schemas/fighter2d.schema.json`; factory side `fighter.validate` / `fighter.simulate`, tools `tools/fighter-balance.mjs`, `tools/fighter-frame-data.mjs`, poses `tools/3d/pose-lib/`. Tests: `test/lib/fighter2d.test.mjs`, `test/lib/fighter-cpu.test.mjs`.
