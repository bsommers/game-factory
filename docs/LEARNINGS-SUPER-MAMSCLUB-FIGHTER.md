# Learnings: super-mamsclub-fighter (2.5D versus fighter, new genre)

A browser versus fighter (three.js, 12 rigged characters from sibling games, deterministic 60 Hz sim, CPU levels 1-8, arcade ladder)
built in one session by a contract-first swarm, then captured into the factory as the `fighter-2.5d` genre (`fighter2d` + `fighter-cpu`
libs, `fighter.validate` / `fighter.simulate`, `tools/web/3d/pose-lib`, style preset, skill `make-versus-fighter`).
Format: **what happened -> why -> fix / rule**.

## Scaffolding and factory CLI
- **`factory new <dir> --web --with "kits=all,libs=3d"` failed** -> `--with` was split on whitespace only, so `kits=all,libs=3d` became the
  kit name `all,libs=3d` (BAD_INPUT: unknown kit). The game worked around it with `--with kits=all --libs 3d`.
  **Fixed:** `--with` now takes several keys separated by `,`, `;` or spaces (`kits=all,libs=3d`, `kits=a;libs=b`, `kits=a libs=b`), a comma
  continues the current key, repeated `--with` flags accumulate, and unknown keys are BAD_INPUT before anything is created
  (`parseWith` in `factory-core/webtools/modules.mjs`, tests in `test/kits-add.test.mjs`).
- **`factory anim.inspect --file <glb>` failed** with `unknown option --file` -> the capability's path input is named `input` (as for
  most factory capabilities), and paths resolve against `--project` (default: the current dir). **Rule:** `factory anim.inspect --input <glb>`
  (or the path as the first positional argument); same for `anim.merge`. The router and genre skills now say so.

## Assets
- **Meshy exports one animation clip per file** (Walking.glb, Running.glb, air_squat.glb sharing one rig) -> a character arrived as 3-4
  files. **Fix:** group files that share a skeleton (`anim.inspect` joint lists) and merge clips into one GLB with `anim.merge` before
  shipping; record clip names in the asset manifest.
- **45 MB Meshy GLBs** (4K embedded textures) -> too heavy for Pages and slow to load. **Fix:** `tools/3d/glb-shrink-textures.mjs` (<= 1024 px)
  gets each to a few MB with the rig and clips untouched; budget < 6 MB per fighter.
- **Missing characters** were built from procedural character specs into skinned GLBs with the canonical bone set
  (`tools/web/3d/build-character-glb.mjs`), so every model shares one bone map.

## Poses across rigs
- **Per-rig euler tables do not transfer.** Mixamo, Blender rigify/Meshy, custom quadruped-ish and part-pivot (no skin) rigs all have
  different bone axes, rolls and rest poses (T vs A), so a keyframe written as local euler angles for one rig breaks the next.
- **What worked: rig-neutral measurement.** Measure each rig once in bind pose (character frame from left/right landmarks, bone tips,
  hinge directions, shin:thigh ratio, sole height), author poses once in a semantic character frame (`x` swings the tip forward, `z`
  outward), then *aim* each bone at the desired direction. One pose library drives all 12 fighters. Lifted as `tools/web/3d/pose-lib/`.
- **A gallery page beats playing the game for pose QA**: `?char=&pose=&t=` renders one frozen frame; a contact sheet of every pose per rig
  shows inverted knees and floating feet at once. Generic version: `tools/3d/pose-lib/gallery.html?src=<glb>&pose=<name>&t=0.45`.

## Sim and balance
- **Contract first made the sim reusable**: the engine was written as a game-agnostic `src/lib/fighter2d.js` (no game names) from day one,
  so lifting it was a copy. The CPU imported the game roster; lifting it meant one parameter (`roster`) and a WeakMap cache keyed by def.
- **The CPU types motions through the same parser as a human**, so it exercises the real input path; botplay (a level-8 CPU) proves every
  ladder match is winnable and a CPU-vs-CPU matrix (`fighter-balance`, `fighter.simulate`) flags pairings beyond 75/25.
- **Frame data is generated, never hand-written** (`tools/fighter-frame-data.mjs --check` in verify): advantage = stun - active - recovery.
- Hitbox reach vs hurtbox widths decides whether pokes ever connect; check a scripted duel before tuning damage.

## Swarm
- **A contract-first parallel swarm of 5 agents worked** (sim, assets, view, shell, infra) with disjoint file ownership fixed in
  ARCHITECTURE.md (roster ids, fighter def, snapshot, bus events, asset manifest, view API). Integration needed only an import lint.
- Agents never commit; the orchestrator commits each stream as one logical commit.
- Heavy gates ran on a remote Linux builder through the factory's remote runner (`remote.doctor`, `remote.run`); host names stay in the
  untracked hosts file.
