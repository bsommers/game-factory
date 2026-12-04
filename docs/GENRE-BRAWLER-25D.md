# Genre: brawler-2.5d

```
factory new <dir> "<Title>" --web --genre brawler-2.5d [--solo] [--menu none]
cd <dir> && npm run verify          # lint, tests, lore, level validation, botplay >= 80 %, menu smoke
npm start                           # http://localhost:<port>/ ; ?autostart=1&bot=1 lets the bot play, ?style=pixel16 the low-res path
```
The scaffold is a small PLAYABLE side-scrolling 2.5D beat-em-up: lane/depth movement, 3-hit combo, three waves (thugs, a brute, a boss) with a camera that locks per wave and shows GO, health pickups, breakable crates, HUD, start menu, a bot that clears the one level. It also applies the style preset `toon-2.5d-brawler` (`config/style.json`, see styles/presets/toon-2.5d-brawler/THEMING.md) and the kits that preset requires (art, character, audio, fx). Art is placeholder vector characters: replace it.

## What you get
| Path | Role |
| --- | --- |
| `src/lib/brawler25d.js` | the generic engine (rng, actors, hit boxes, attack tokens, surround slots, camera lock + GO, wave director, dialogue, projectiles, props, pickups, hazards). API in the file header and `src/lib/README.md` |
| `src/lib/view25d.js` | the ONE world to screen projection (`project`, `depthScale`, `floorY`, `screenXAt`, `unprojectFloor`) |
| `src/lib/vec-toon.js`, `src/lib/biped-rig.js` | toon Canvas2D helpers and a shared 16-pose humanoid rig (`bipedPose`) |
| `src/core/defs.js` | `DT`, `TUNING` (hero, foe AI, pickups), `FOES` table (hp, speed, dmg, score) |
| `src/sim/game.js` | the sim: `createGame({seed, level, bus})` -> `update(dt, {dx, dy, attack})`, `snapshot()`, `clone()`, `outcome` |
| `src/sim/autopilot.js` | `createBot({skill, seed}).decide(game)` from `snapshot()` only; skill 0 never fights (must lose), skill 1 clears |
| `src/levels/level01.json` | length, player start, props, pickups, `waves[{at, boss?, spawns[{type,count,side,delay,z?}]}]` (`at` = camera x trigger) |
| `src/render/renderer.js` | `createRenderer(canvas, {style})`, `drawBiped`, stage, HUD; every draw goes through `view25d` |
| `src/main.js` | fixed-step loop, keys (`e.code`), touch, menu, `?autostart&seed&bot&diff&style`, `window.__game` |
| `test/system/botplay-contract.test.mjs` | contract: level equals DEFAULT_LEVEL, determinism, bot clears every tier, novice does not, renderer draws, autostart |

## Contracts to keep
- **Snapshot**: `{t, level, cam{x,locked,go}, player{x,y,z,face,hp,maxHp,pose,phase,...}, foes[], props[], pickups[], score, combo, wave{i,total,active}, outcome, events}`. The renderer and the bot read ONLY this. Pose names are `POSES` of `biped-rig` (idle walk attack1-3 jump jumpAttack hurt down getup ko special throw taunt calm enter).
- **World**: x along the level, z = lane (0 back .. 300 front), y = height (up is +). Characters are drawn facing +x; the renderer mirrors for `face = -1`.
- **Events** on the bus: hit, ko, hurt, pickup, wave, win, lose (`EVENTS` in `defs.js`). Wire audio to these.
- **Data-driven**: new enemy = a row in `FOES` + a `LOOKS` entry (or your own drawing) + a `spawns` type. New level = a JSON in `src/levels/` (botplay and verify discover it); make `length` >= last wave `at` + 1280.

## Tuning loop
`node tools/botplay.mjs --level level01 --seeds 1,2,3,4,5 [--skill 0] [--diff hard]` and `node tools/balance.mjs --level level01 --skills 0,1 --seeds 1,2,3,4`. Targets: skill 1 >= 80 % on medium, skill 0 about 0 % (the level has teeth), level time under about 150 s of the 180 s bot limit. Difficulty is a hp/damage scale read from `level.difficulty` (`MODS` in `sim/game.js`).

## Growing it (what the shipped game added)
Jumps and aerial attacks (`y`, `vy`, `stepKinematics` gravity), grabs/throws, specials with a meter, assists (a second actor with a timed life), per-level stage art with parallax layers (`screenXAt`), boss patterns (charges lock the lane at windup start), dialogue/outro cutscenes (`dlg*`), difficulty and size transforms in `src/levels/`, an audio module driven by bus events, and hit-stop/shake/particles in the renderer. See docs/LEARNINGS-CLUBPHARMACY.md for what worked and the traps.

## pixel16
The renderer has a low-res path: `?style=pixel16` (or `createRenderer(canvas, {style: 'pixel16'})`) draws the same scene scaled by 0.3 into a 384x216 offscreen canvas and upscales it with `imageSmoothingEnabled = false`, so you get crisp nearest-neighbour pixels, with the sim, HUD logic and levels shared. It is a stand-in. For real 16-bit art: keep the 384x216 canvas, use `projectPx` (= projection x 0.3, rounded) and integer coordinates, quantise actor depth scale to 2 steps (0.85 back, 1 front), draw sprites at 1x from a limited palette (about 16 ramps x 6 shades), no gradients, arcs or anti-aliasing, 1 px outline, discrete animation frames (4-frame walk, 3-frame attacks, 2-frame idle). Keep `PCHARS`/`PSTAGE` in a separate `src/pixel/` tree and select it by the option, as the shipped game did.

## Art pipeline
Gallery/QA: `node tools/vector-sheet.mjs --module src/render/renderer.js` style tooling renders any `CHARS` module (`{id, height, width, draw(ctx, a)}`) to pose sheets and a contact sheet; models via `tools/model-to-sheet.mjs` (skill `sprite-sheets-from-vectors-and-models`). Look at a contact sheet before individual sheets. Heavy runs: `tools/remote/rexec.sh` (docs/REMOTE.md).
