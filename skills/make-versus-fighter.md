---
name: make-versus-fighter
description: Build a 2.5D one-on-one versus fighting game (rigged 3D characters on a side-on plane) on the deterministic fighter2d engine, with CPU opponents, rig-neutral procedural poses, frame-data docs and balance simulation.
triggers: [fighting game, versus fighter, vs fighter, 1v1 fighter, 2.5d fighter, street fighter like, special moves, frame data, combo, arcade fighter, fighter roster, versus mode]
needs: [Node 22+, rigged GLB characters (or the model builders), vendored three.js (shipped by --genre fighter-2.5d)]
outputs: [game repo with src/lib/fighter2d.js + fighter-cpu.js, roster defs, docs/FRAME-DATA.md, balance report, pose gallery shots]
model: sonnet
cost: high
capabilities: [fighter.validate, fighter.simulate, project.new, kits.add, styles.apply, anim.inspect, anim.merge]
kits: [audio-kit, fx-kit]
---
# make-versus-fighter

## When to use
A request for a fighting game: two characters, health bars, rounds and a timer, six buttons, motion-input specials (quarter circles,
dragon punch, charge), a super meter, CPU opponents and an arcade ladder. Reference game: `super-mamsclub-fighter` (`examples/super-mamsclub-fighter/`).
Run `game-router` first when the request also covers assets, repos and Pages; this skill is the genre-specific part.

## Steps
1. **Scaffold** a playable starter: `factory new <dir> "<Title>" --web --genre fighter-2.5d` (fighter2d + fighter-cpu, audio/fx kits, style
   `fighter-2.5d`, vendored three.js + import map, pose-lib in `src/render/pose/`, two procedural GLB mannequins, CPU, bot, 2-match ladder, HUD,
   versus mode). `cd <dir> && npm run verify`, then read the game's `docs/GENRE.md` (= factory docs/GENRE-FIGHTER-25D.md): it says how to add
   fighters, moves, stages and how to swap in real rigged GLBs via the manifest. Grow from there instead of from an empty scaffold.
   Without the overlay: `--with "kits=all,libs=3d"` (3d includes `fighter2d` + `fighter-cpu`) or `--with "kits=audio,fx;libs=fighter-cpu"`;
   existing game: `kits.add {project, libs:["fighter-cpu"]}`, `factory styles apply fighter-2.5d`, vendor three.js (`vendor/three`, import map).
2. **Contract first** (`ARCHITECTURE.md`): roster id table, units (cm, frames, y up), the fighter def shape (`spec/v4/fighter2d.md`,
   schema `spec/v4/schemas/fighter2d.schema.json`), the snapshot and bus events (copy them from the spec), the asset manifest
   (`{id: {file, rig, height, forward, bones:{canonical: nodeName}, clips}}`), the view API, shell screens, gates and disjoint ownership.
   Original content only: genre mechanics are fine, names, moves, characters and announcer lines of existing games are not.
3. **Roster data** (sim agent): one def per fighter in `src/data/roster.js` (a normals template with speed/reach/power knobs plus hand-tuned
   specials). Gate every edit with `factory fighter.validate --input <roster.json>` (or `validateFighterDef` in a unit test).
4. **Game wrapper**: `createMatch` from `src/lib/fighter2d.js`; P2 (and attract mode) from `createCpu({level, seed, roster: ROSTER})` in
   `src/lib/fighter-cpu.js`. Keep the factory BOTPLAY contract (`createGame({seed, level, bus})`) so `web.botplay` proves each ladder match
   is winnable by a level-8 CPU.
5. **Balance**: `node tools/fighter-balance.mjs --roster src/data/roster.js --seeds 8 --strict` (no pairing beyond 75/25), or
   `factory fighter.simulate {fighters:[...], seeds:8}` on JSON defs. Use `fighter.simulate {script:{A:[{at, to, input}]}}` for exact
   frame checks (a jab must connect at range X, a reversal must beat a meaty), and keep its hash as a regression gate.
6. **Frame data docs**: `node tools/fighter-frame-data.mjs --roster src/data/roster.js --out docs/FRAME-DATA.md`, and `--check` in verify.
7. **Assets**: inspect every GLB with `factory anim.inspect --input <glb>` (the flag is `--input`, not `--file`); merge
   one-clip-per-file Meshy exports that share a rig with `anim.merge`; shrink textures with `tools/3d/glb-shrink-textures.mjs` (45 MB -> a few MB);
   record the canonical bone map per model (`tools/3d/glb-rig-map.mjs` helps).
8. **View**: drive every move pose and base anim through `tools/3d/pose-lib` (`createPoser(root, {bones}) -> resetToBind -> apply(samplePose(anim,
   animFrame/animLen)) -> lowest()`), optionally over walk/idle clips. Shoot a contact sheet of every pose per rig with
   `tools/3d/pose-lib/gallery.html` before wiring the match.
9. **Shell**: title (attract = CPU vs CPU), mode select, character/stage select, VS splash, HUD, pause, results; keyboard for two players,
   gamepad and touch; procedural audio by hit strength.
10. **Ship**: `node tools/build-pages.mjs` assembles `docs/site` + the playable game under `/play/` for GitHub Pages (`ship-github-pages`).

## Gotchas
- Per-rig euler pose tables break on the next rig (Mixamo vs rigify vs custom vs part meshes). Measure the rig once and aim bones in a
  character frame (pose-lib); author poses once.
- The CPU must type specials as motions through the same parser as a human; never inject moves into the sim.
- The sim stays pure (no DOM, three.js, `Date`, `Math.random`); determinism + `clone()` is tested, botplay and balance depend on it.
- `stage.maxGap` keeps both fighters in camera; walls at `±halfWidth`.
- Hitbox reach vs hurtbox widths decides whether pokes ever connect: check with a scripted `fighter.simulate` before tuning damage.

## Verification
`fighter.validate` passes for the roster; the game's unit tests (engine, CPU determinism, manifest/roster id parity) pass; balance shows no
pairing beyond 75/25; botplay clears every ladder match at >= 80 % of seeds; `docs/FRAME-DATA.md` is current; a headless screenshot shows
a fight frame with both models loaded and the pose contact sheet has no broken limbs.
