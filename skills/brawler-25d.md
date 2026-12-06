---
name: brawler-25d
description: Build a side-scrolling 2.5D beat-em-up (lane/depth brawler) from the brawler-2.5d genre overlay and the brawler25d, view25d, vec-toon and biped-rig libs: sim, bot, waves, camera lock, renderer, levels, tuning, pixel16.
triggers: [brawler, beat em up, beat-em-up, side scroller, sidescroller, side-scrolling, 2.5d, double dragon, streets of rage, final fight, lane combat, wave fight, brawler-2.5d]
needs: [src/lib/brawler25d.js, src/lib/view25d.js, tools/botplay.mjs]
outputs: [a playable brawler game, docs/GENRE.md]
model: sonnet
cost: medium
capabilities: [project.new, styles.apply]
kits: [art, character, audio, fx]
---
# Brawler 2.5D (genre brawler-2.5d)

## Steps
1. Scaffold: `factory new <dir> "<Title>" --web --genre brawler-2.5d` (add `--solo` for one author). It copies the overlay (sim, bot, renderer, one level), the libs `brawler25d view25d vec-toon biped-rig`, and applies the `toon-2.5d-brawler` style. `cd <dir> && npm run verify` must pass before you change anything.
2. Read `docs/GENRE.md` in the game (the contracts) and the header of `src/lib/brawler25d.js` (the engine API).
3. Make it yours in this order, running `npm run verify` after each: foes (`FOES` in `src/core/defs.js`, a `LOOKS` entry, `spawns` type) -> hero feel (`TUNING.hero`) -> level JSON (waves, props, pickups) -> characters (replace `drawBiped` per id; keep `bipedPose` names) -> stage art (parallax with `screenXAt`) -> more levels (each is a JSON; botplay discovers it) -> audio on bus events -> pixel16 art if wanted.
4. Tune with `node tools/botplay.mjs --level <id> --seeds 1,2,3,4,5` (skill 1 >= 80 %, skill 0 must lose) and `node tools/balance.mjs`; keep each level under about 150 s of the 180 s bot limit.
5. Look at it: `node tools/shot.mjs --url "/index.html?autostart=1&bot=1&seed=2" --out out/shots/a.png --wait 7000 --gpu swiftshader --strict` (and `&style=pixel16`). Use `tools/vector-sheet.mjs` for a contact sheet of all characters.
6. Ship-quality extras (all in the scaffold): `src/ui/fit.js` + `touch.js` make it fit phones to 4K (safe area, DPR backing store, gutter touch controls, portrait hint; the renderer's `setBacking` keeps logical units); `bossCameraStep` / `bossKeepInFrame` in `brawler25d` frame boss fights (already wired for `boss: true` foes; `bossHomeStep` steps a pinned boss back from 80% to 70% of the frame and `bossStandoffX`/`bossStandoffDx` give the bot a standoff spot on the screen-centre side of the boss, wire them yourself; pixel styles may need a per-boss draw scale so small sprites still read as bosses); `node tools/web/relabel-art.mjs spec.json` repaints brand marks in reference art with your own lettering (deterministic, needs ImageMagick) instead of blurring them; `node tools/record-demo.mjs --segments "<level>:<style>:<s>[@start],..." --jobs 4 --out out/demo.mp4` records a demo reel (`@start` skips lead-ins, `--level-param` names the URL param); `tools/model-to-sheet.mjs --supersample 2 --stamps stamps.json` renders crisp sheets with pixel-snapped lettering.

## Gotchas
- The renderer and the bot read only `snapshot()`; add fields there, never reach into sim state. Pick one channel for effects (bus events OR snapshot fx), not both, or effects double.
- Level `length` must be >= last wave `at` + 1280 or the last wave never triggers (camera max = length - 1280).
- Edge-detect the attack button; the sim buffers 0.18 s. The bot alternates press and release each call.
- Camera follow needs a speed limit after unlock or it snaps. Keep world positions untouched when scaling characters (`ACTOR_SCALE` is render-only).
- Wrap each draw in try/catch so one broken character does not kill the frame; test with a mock-context Proxy.
- Level files changed? Re-run any generated index step the game has; keep `DEFAULT_LEVEL` in `sim/game.js` equal to `level01.json` (a test checks it).

## Verification
`npm run verify` in the game (lint:imports, tests, level validation, botplay on every level, menu smoke); a screenshot of toon and pixel16; `docs/LEARNINGS-CLUBPHARMACY.md` for the traps already paid for.
