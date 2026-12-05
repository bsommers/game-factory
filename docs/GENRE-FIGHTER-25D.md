# Genre: fighter-2.5d

```
factory new <dir> "<Title>" --web --genre fighter-2.5d [--solo] [--menu none]
cd <dir> && npm run verify          # lint, tests (incl. headless posed-body checks), lore, level validation, botplay >= 80 % per match, menu smoke
npm start                           # http://localhost:<port>/ ; ?autostart=1&bot=1&seed=2 lets the bot play
npm run models                      # rebuild the placeholder GLBs from assets/models/specs/*.json
```
The scaffold is a small PLAYABLE 2.5D one-on-one versus fighter: two rigged 3D fighters on one side-on plane (vendored three.js), best-of-three
rounds with a timer, six buttons, motion-input specials, a super meter, a CPU opponent, a two-match arcade ladder, a 2-player versus mode, a
title screen with an attract fight behind the menu, a result screen, a DOM HUD and procedural WebAudio hits. It applies the style preset
`fighter-2.5d` (`config/style.json`, see styles/presets/fighter-2.5d/THEMING.md) and the kits that preset requires (audio, fx). Skill:
`make-versus-fighter`. The fighters are original placeholder mannequins: replace them.

![Bot vs CPU, ?autostart=1&bot=1&seed=2](screens/genre-fighter-25d.png)

## What you get
| Path | Role |
| --- | --- |
| `src/lib/fighter2d.js` | the generic deterministic 60 Hz engine: motions, frame data, block/throw/combo/stun rules, rounds, snapshot, bus events (spec `spec/v4/fighter2d.md` in the factory) |
| `src/lib/fighter-cpu.js` | generic CPU opponent, levels 1..8 (+ `'bot'`), typed motions through the same parser as a human; `playCpuMatch`, `winMatrix` |
| `src/data/fighters-red.js`, `fighters-blue.js` | the two fighter defs. **Red**: rushdown, Charging Elbow `236K`, Hurricane Heel `214K`, invulnerable Rising Fist anti-air `623P`, super `236236P`. **Blue**: zoner, Spark Orb projectile `236P`, High Arc lob `214P`, Moon Flip charge anti-air `[2]8K`, Spark Storm super |
| `src/data/roster.js`, `stages.js`, `ladder.js` | `ROSTER` / `LOOKS` (name, accent and glow colours), the stage (`halfWidth`, `maxGap`, palette), the ladder |
| `src/levels/level01.json`, `level02.json`, `level.js` | one JSON per ladder match (`{id, title, p1, p2, stage, cpuLevel, rounds, roundTime}`, equal to `LADDER`), validated by `validateLevel` |
| `src/sim/game.js` | BOTPLAY wrapper: `createGame({seed, level, bus})` -> `update(dt, input)`, `snapshot()`, `clone()`, `t`, `ticks`, `score`, `outcome {win, reason}`; P2 = CPU unless `level.p2human` |
| `src/sim/autopilot.js` | `createBot({skill, seed}).decide(game)`: a `'bot'`-level CPU plus a clone look-ahead; skill 0 = a level-1 CPU (loses match 1) |
| `src/render/view.js` | `createView(canvas)`, `load({p1, p2, stage})`, `render(snapshot, events, dt)`, `resize(w, h)`: renderer, stage, fighters, camera, FX |
| `src/render/fighter-view.js` | one posed GLB: skeleton clone, poser, optional base clips, scaled to the sim collision height, facing, grounding, hit flash, `coreSpan()` |
| `src/render/pose/` | `bones.js`, `library.js`, `poser.js`: copied from the factory's `tools/web/3d/pose-lib` at scaffold time (rig-neutral poses for every `fighter2d` pose name) |
| `src/render/camera.js`, `separate.js`, `stage.js`, `fx.js` | side-on camera framing (pure `frameFighters`), visual body separation, procedural arena, sparks / projectiles / shake |
| `src/ui/hud.js`, `hud-format.js` | DOM HUD: health bars with a damage lag, names, timer, round pips, super meters, combo counter, queued announcer lines |
| `src/input/input.js` | P1 `WASD` + `U I O` / `J K L` (or arrows + `Z X C` / `V B N` when alone), P2 arrows + numpad, gamepads (standard mapping), touch adapter |
| `src/audio/sfx.js` | `FIGHT_SFX` recipes on the audio kit (hits by strength, block, whiff, projectile, KO, round/fight jingles) + `eventSound(ev)` |
| `src/main.js` | menu (Play, Levels = ladder matches, Options: Fighter / Mode / Difficulty), fixed-step loop, result screen, attract mode, `?autostart` params, `window.__game` |
| `assets/models/` | `red.glb`, `blue.glb` (~260 KB each), `manifest.json` (file, rig, forward, canonical bone map, clips, tint), `specs/*.json` (the procedural sources) |
| `vendor/three/` | three.js r187 (MIT, `LICENSE`): `build/three.module.js` + `three.core.js`, `GLTFLoader`, `SkeletonUtils`, `BufferGeometryUtils`; import map in `index.html` |
| `test/system/botplay-contract.test.mjs` | contract: levels = ladder, bot >= 80 % every match on medium and hard, novice loses, versus input, determinism + clone, tools, autostart |
| `test/render/view.test.mjs` + `pose-check.mjs` | three.js in Node (no WebGL): fighters drawn at collision height, feet on the floor, facing each other, poses move limbs, no body overlap over a bot match |
| `test/fighter/*.test.mjs` | roster validates, ids match LOOKS and the manifest, GLBs < 500 KB, every move pose exists, archetypes, HUD/announcer, key/pad/touch maps, every SFX renders |

## Contracts to keep
- **Snapshot** (`fighter2d` + the wrapper): `{t, ticks, phase, round, timer, wins, hitstop, fighters[{id, x, y, face, vx, vy, hp, maxHp, meter, stun,
  combo, state, anim, animFrame, animLen, blocking, crouching, airborne, invuln, flash}], projectiles[{owner, x, y, face, kind, age}], outcome, level,
  stage, player{x, y, hp}}`. The view, HUD and bot read only this. Units: 1 = 1 cm, 60 frames per second, y up.
- **Bus events** (`EVENTS` in `src/core/defs.js`): roundStart, fight, hit `{attacker, defender, x, y, damage, blocked, strength, combo}`, whiff, special,
  super, projectile, throw, tech, jump, land, knockdown, dizzy, ko, timeUp, roundEnd, matchEnd. `main.js` queues them per frame for FX, HUD and audio.
- **Pose names**: a move's `pose` must be in `fighter2d` `POSES` and in `src/render/pose/library.js` (a test checks both).
- **Draw at the collision height**: each model is scaled to `pushbox.h / 100` m and the posed bodies are kept apart by `separateFighters` (visual
  only). Skip either and fighters look the wrong size for their hitboxes or sink into each other; `test/render/view.test.mjs` guards it.
- **The sim stays pure**: no DOM, three.js, `Date` or `Math.random` in `src/sim`, `src/data`, `src/lib`. The CPU types motions; never inject moves.
- **Smoke**: `?autostart=1&seed=N&bot=1[&level=level02][&p1=blue][&diff=hard][&versus=1]`; `window.__game = {seed, t, ticks, outcome, viewReady, snapshot()}`.
  Screenshot: `node tools/shot.mjs --url "/index.html?autostart=1&bot=1&seed=2" --wait-for "window.__game.ticks > 600 && window.__game.viewReady" --out out/fight.png`.

## Add a fighter
1. Copy `src/data/fighters-blue.js` to `fighters-<id>.js`; change `id`, `name`, `style` (`rushdown|zoner|grappler|charge|aerial|...`, biases the CPU),
   the knobs (`health`, `walkF`, `jumpV`, `pushbox.h` = drawn height) and the moves. Keep move ids unique (`<id>.<move>`).
2. Register it in `ROSTER` and `LOOKS` (`src/data/roster.js`).
3. Model: write `assets/models/specs/<id>.json` (spec format in `tools/3d/build-character-glb.mjs`; `"detail": 0.45` keeps it ~250 KB), run
   `npm run models <id>`, add the manifest entry (copy one; the procedural builder's bone names are fixed).
4. Gate: `npm test` (validation, pose names, manifest parity, size), `node tools/fighter-balance.mjs --roster src/data/roster.js --seeds 8 --strict`
   (no pairing beyond 75/25), `node tools/fighter-frame-data.mjs --roster src/data/roster.js --out docs/FRAME-DATA.md`.

## Add a move
Add a special `{command: '236K', move: {...}}` (commands: `236 214 623 41236 63214 22 [4]6 [2]8 236236` + `P|K|LP..HK`). Frame data in frames
(`startup`, `active`, `recovery`), `hitbox {x, y, w, h}` relative to the feet along the facing, `level`, `damage`, `chip`, `hitstun`, `blockstun`,
optional `motion [{from, to, vx, vy}]`, `invuln [from, to]`, `projectile {speed, life, w, h, y, kind}`, `knockdown`, `hits`. Pick a `pose` from the
vocabulary; the pose library animates it from `animFrame / animLen`. Check reach with `factory fighter.simulate {script}` before tuning damage.

## Add a stage
A row in `src/data/stages.js` (`halfWidth`, `maxGap`, palette) is enough for a recolour; for new geometry branch on `def.id` in
`src/render/stage.js` (keep props behind z = -1, the fight plane is z = 0). Reference a stage from a level JSON's `stage`.

## Add a ladder match
Append to `LADDER` in `src/data/ladder.js` and write the same object to `src/levels/level0N.json` (a test keeps them equal). `npm run verify`
validates and botplays every level; the bot must win >= 80 % of seeds.

## Real models (swap the mannequins)
Any rigged humanoid GLB works: Mixamo, Blender rigify, Meshy, custom, or a part-pivot model without a skin. Drop it in `assets/models/`, shrink
it (`node tools/3d/glb-shrink-textures.mjs`), inspect it (`factory anim.inspect --input <glb>`, `node tools/3d/glb-rig-map.mjs`) and point the
manifest entry at it:
```json
"red": { "file": "assets/models/hero.glb", "rig": "skinned", "forward": "+Z",
         "bones": { "hips": "mixamorig:Hips", "spine": "mixamorig:Spine", "chest": "mixamorig:Spine2", "neck": "mixamorig:Neck", "head": "mixamorig:Head",
                    "lUpperArm": "mixamorig:LeftArm", "lForearm": "mixamorig:LeftForeArm", "lHand": "mixamorig:LeftHand", "rUpperArm": "...",
                    "lThigh": "mixamorig:LeftUpLeg", "lShin": "mixamorig:LeftLeg", "lFoot": "mixamorig:LeftFoot", "rThigh": "..." },
         "clips": { "idle": "Idle", "walk": "Walking", "win": "Victory" }, "tint": "#c8352b" }
```
Canonical bones: `hips spine chest neck head lUpperArm lForearm lHand rUpperArm rForearm rHand lThigh lShin lFoot rThigh rShin rFoot [tail]`. Missing
entries are resolved by name and structure (`src/render/pose/bones.js`), so a partial map often suffices. `clips` are optional base layers under
the procedural poses (root motion is stripped). The view scales the model to `pushbox.h`, so keep the fighter def's height honest. Check every pose
on the new rig with `tools/3d/pose-lib/gallery.html?src=assets/models/hero.glb&pose=uppercut&t=0.45` and a contact sheet before a match, then
re-run `npm test` (the posed-body checks load every manifest model).

## Tuning loop
`node tools/botplay.mjs --level level01 --seeds 1,2,3,4,5 [--skill 0] [--diff hard]` (bot must clear, skill 0 should mostly lose), CPU strength per
match = `cpuLevel` + the menu difficulty shift (`DIFF_SHIFT` in `src/core/defs.js`), balance with `tools/fighter-balance.mjs` (the shipped pair is
50/50 at CPU level 6). Round length: `roundTime` in the level (60 s here, 99 is the genre default).

## Growing it (what the reference game added)
Character and stage select with 3D portraits, VS splash, more stages with crowds, training mode (dummy modes, infinite meter), CPU-vs-CPU attract
loop with random pairs, unlockable bosses, endings per fighter, bloom and quality tiers, a pose gallery page, frame-data docs in verify, GitHub
Pages build (`tools/build-pages.mjs`). See docs/LEARNINGS-SUPER-MAMSCLUB-FIGHTER.md and `examples/super-mamsclub-fighter/` in the factory.
