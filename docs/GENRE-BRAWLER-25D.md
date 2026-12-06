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

## Responsive fit (`src/ui/fit.js`)
The overlay's `index.html` / `style.css` / `main.js` fit any screen: `viewport-fit=cover`, no zoom, no rubber-band scroll, no long-press menus. `fitCanvas({vw, vh, dpr, style, integer, logical, pixel})` (pure) returns the largest 16:9 CSS size inside the visual viewport (the caller subtracts the safe-area insets; `installResponsive` does it from the stage padding), plus the DPR backing store capped at 3840x2160. `style: 'pixel16'` (or `integer: true`) snaps to an integer multiple of the 384x216 buffer when that fills >= 90 % of the fractional fit, so nearest-neighbour stays crisp. `menuFit(frameW, frameH)` returns `{scale, left, top}` for a menu laid out at 1280x720 units (scale = frame / 1280x720 clamped to 1x..3.2x, centred in the frame); `startmenu.js` applies it as a CSS `transform` on `#startmenu` (origin 0 0, positioned at the canvas rect) on open, `gamefit` and `resize`, and sets `--menu-w` / `--menu-h` so the panel's max size and its internal scroll stay inside small frames, so there is no CSS `zoom`. (`menuFit({vw, vh, natW, natH, ...})` keeps the older measured-size shrink-to-fit form.) `touchPlacement` decides gutter vs overlay, `rotateHintVisible` the portrait-phone hint.
`installResponsive({canvas, stage, getStyle, onFit})` is the only DOM part: resize / orientationchange / visualViewport through one rAF, fullscreen (`F`, `#fs-btn`, webkit fallback), the portrait hint (`#rotate-hint`, "Play anyway"), body classes `touch-mode` / `touch-gutter` / `touch-gutter-left`, vars `--gutter-l` / `--gutter-r`, and a `gamefit` event on `window`. Logical size stays 1280x720: `renderer.setBacking(fit.backW, fit.backH)` resizes the backing store and every draw runs under `ctx.setTransform(backW/1280, 0, 0, backH/720, 0, 0)`, so draw code keeps logical units. Tests: `test/web-fit.test.mjs` (factory).

## Touch controls (`src/ui/touch.js`)
`createTouch(canvas, {buttons, radius, showButtons, zone})` keeps its old API. New: the buttons are always created but only shown after a touch (or on a coarse pointer); a keyboard or a real mouse hides them again. They are thumb-sized (52-88 px, primary biggest) and inside the safe area. When a letterbox side gutter is >= 90 CSS px they form one opaque column in the right gutter (`layoutTouchButtons`, button 0 at the bottom) and a `MOVE` zone covers the left gutter if it is wide enough too; otherwise they float over the playfield at 0.55 opacity in a corner thumb cluster. `buttons[0]` is the primary action.

## Boss camera (`bossCameraStep`, `bossKeepInFrame` in `brawler25d.js`)
Opt-in, pure, deterministic. While the camera is locked, `bossCameraStep(cam, {heroX, bossX, entered}, dt, {range = 260, speed = 260})` slides the locked window right of `lockLo` toward the hero/boss midpoint (smoothed, never past `cam.maxX`; a boss still walking in pulls the view toward the entrance; no boss recentres). `bossKeepInFrame(cam, x, {margin = 110})` keeps a boss inside the frame; skip it while the boss is entering. The genre's `sim/game.js` (`stepBossFrame`) wires both for any foe with `boss: true`; remove that call to turn it off. State is `cam.bossOff` (clones fine). Tests: `test/brawler-boss-camera.test.mjs`.

### Boss polish: no edge-pinning, a standoff for the bot, per-style draw scale
Pure helpers in `brawler25d.js` (options objects, no sim state), harvested from the shipped game:
- `bossHomeStep(cam, {x, retreat}, dt, {speed, edgeFrac = BOSS_EDGE_FRAC 0.8, homeFrac = BOSS_HOME_FRAC 0.7})` -> `{x, retreat, moving}`. `bossKeepInFrame` clamps at about 80 % of the frame, which left a knocked-back boss visibly stuck on that line. Once a boss reaches it, `retreat` latches and the boss walks back toward 70 % at its own speed (skip its attack logic while `moving`), then unlatches. Call it after the keep-in-frame clamp, for `boss: true` foes only.
- `bossStandoffX(cam, bossX, reach, {factor = 0.8})` and `bossStandoffDx(heroX, bossX, spotX, {tol, ramp, nudge})`: in a locked boss fight the autopilot should stand on the screen-centre side of the boss at `reach * factor` and ramp toward that spot, not walk past it (a hero behind the boss shoves it into the edge, and the retreat then fights the bot). Use them in the bot's approach branch when `foe.boss && cam.locked`; keep the normal approach otherwise.
- Wired in the overlay: `sim/game.js` `stepBossFrame` runs `bossHomeStep` after `bossKeepInFrame` (state: `boss.retreat`), and `sim/autopilot.js` uses `bossStandoffX`/`bossStandoffDx` when the target is a boss and the camera is locked. Tests: `test/brawler-boss-standoff.test.mjs` (lib) and `test/sim/boss-standoff.test.mjs` (genre sim, runs in the scaffolded game).
- Idea, not implemented in the scaffold: a per-style boss draw scale. Pixel styles draw from small shared sprites, so a boss can read as a big thug. Keep a table such as `PIX_BOSS_SCALE = {<bossId>: 1.6}` in the renderer and multiply the depth scale by it for `a.boss` actors in the pixel path only (the shipped game used 1.6 for a 39 px boss and 1.25 for a vehicle-cage boss). Toon art needs none. Check hit boxes and the frame margin still match what is drawn.

## Demo video (`tools/record-demo.mjs`)
`node tools/record-demo.mjs --segments "<level>:<style>:<seconds>[@start],..." --out out/demo.mp4 [--jobs 4] [--webm] [--poster out/poster.png] [--title-card "Title"] [--level-param level] [--style-param style]` drives headless Chrome (CDP screencast) through the `?autostart=1&bot=1` smoke URL, resamples to constant fps and crossfades the segments with ffmpeg. Level and style ids are free-form and travel as the query params named by `--level-param` / `--style-param` (`-` omits one). Capture is realtime, so `@start` waits for the game's own clock (`window.__game.t`) before recording and `--jobs N` runs segments in parallel, each in its own Chrome. Temp files live under the project's `out/`, never `/tmp`. Needs Chrome and ffmpeg. Verified end to end on a fresh scaffold (Chromium + ffmpeg, `--segments "level01:toon:4,level01:pixel16:4@2" --jobs 2` takes about 8 s and prints per-segment frame counts); the opt-in test is `RECORD_DEMO_E2E=1 node --test test/record-demo.test.mjs`.

## Crisp small details in sprite sheets (`tools/model-to-sheet.mjs`)
`--supersample 2` renders each frame at 2x and smooth-halves it (clean edges). `--stamps stamps.json` post-stamps pixel-snapped bitmaps (badge lettering, eyes, logos) on the final sheet pixels after that downscale, so they are never resampled: `[{"x":10,"y":40,"px":1,"at":"frame"|"anchor","poses":["idle"],"frames":[0],"pal":{"#":"#ffffff"},"rows":["#.#","###"]}]`. Letters need to be at least 6 sheet px tall to read. Pure logic: `parseStamps` / `stampBitmaps`; tests in `test/sheet-bitmap-mask.test.mjs`.

## Art pipeline
Reference renders that carry someone else's brand marks: do not blur them, relabel them with `node tools/web/relabel-art.mjs spec.json` (see docs/FACTORY-TOOLS.md).

Gallery/QA: `node tools/vector-sheet.mjs --module src/render/renderer.js` style tooling renders any `CHARS` module (`{id, height, width, draw(ctx, a)}`) to pose sheets and a contact sheet; models via `tools/model-to-sheet.mjs` (skill `sprite-sheets-from-vectors-and-models`). Look at a contact sheet before individual sheets. Heavy runs: `tools/remote/rexec.sh` (docs/REMOTE.md).
