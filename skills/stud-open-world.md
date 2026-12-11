---
name: stud-open-world
description: Build a construction-toy open world on a stud grid, where bricks have a footprint and quarter-turn yaw. Not the voxel-craft Minecraft loop.
triggers: [stud grid, stud-open-world, construction-toy, lego-style, minifigure, brick footprint, plate height]
needs: []
outputs: [src/lib/stud-grid.js]
model: sonnet
cost: medium
capabilities: []
---
# Stud open world

## When to use
The pitch is construction-toy action plus building: parts have a stud footprint and a plate height. If the pitch is "one voxel id per cell", use `hires-voxel-open-world` instead.

## Steps
1. There is no `--genre stud-open-world`. Add the lib with `--libs stud-grid`, or copy `templates/web-project/src/lib/stud-grid.js`.
2. Keep `STUD_PITCH_UM` at 200000 unless the game's contract says otherwise. Brick height is 6/5 of the pitch. A plate is 1/3 of a brick. Yaw is 0, 90, 180, or 270.
3. Store occupancy as a set of `"x,y,z"` keys from `place`. Do not mutate the set you were given.
4. Cast sheets of existing images go through `node tools/labeled-sheet.mjs manifest.json out.png` (skill `labeled-cast-sheet`). Do not ask an image model to draw the captions.
5. Reference photos stay in `input/` and out of git. Mesh and music calls wait until a person approves the spend.

## Gotchas
- `factory new --genre stud-open-world` throws `BAD_INPUT`. The playable Godot starter does not exist yet.
- A 2x4 at yaw 90 is not the same cells as yaw 0. Tests must cover both.
- Do not reuse `voxel-craft` block ids for stud parts.

## Verification
`node --test templates/web-project/test/lib/stud-grid.test.mjs`
