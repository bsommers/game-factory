# Stud open world

Construction-toy action plus stud-grid building. A part occupies a footprint of studs and a height in plates. It is not `voxel-craft`: voxels are one id per cell, and a 2x4 brick is not a voxel.

This is not a `factory new --genre` overlay. There is no playable starter yet. Opt in with `--libs stud-grid`. The skill is `stud-open-world`.

## Rules

- Stud pitch is 0.20 m (`STUD_PITCH_UM = 200000`). Brick height is 6/5 of the pitch. A plate is 1/3 of a brick.
- Yaw is 0, 90, 180, or 270. 90 and 270 swap width and depth.
- `place` returns a new `Set` of `"x,y,z"` keys or throws `StudError`. The previous set stays unchanged.
- Parts shipped in the lib: `plate-1x1`, `brick-1x1`, `brick-2x4`. Add a part by extending `PARTS` and the test, not by inventing a second grid.

## Audio

Theme `medieval` (`styles/themes/medieval.theme.json`). Two cues, both tagged `theme:medieval`:

| Cue | Kind | Recipe | Shared library id | Arthurian id |
|---|---|---|---|---|
| medieval bed | music loop, D dorian, 92 bpm | `MEDIEVAL_BED` | `medieval.bed` | `arthurian.medieval-bed` |
| sword clash | one-shot hit | `COMBAT_SFX['sword-clash']` | `medieval.sword-clash` | `arthurian.sword-clash` |

Soundtrack map in `medieval.js`: menu and play use the bed; a sword hit uses the clash. The shared copies live in `examples/medieval-audio`. Render with `node tools/register-medieval-library.mjs`.

## What Arthurian added

Arthurian is the reference project. Its hero is a golden recolor of a local reference photo that stays gitignored. The cast sheet is drawn by `tools/labeled-sheet.mjs` so the captions stay exact. A picture or a sentence becomes a minifigure spec through `tools/minifig.mjs` (skill `minifig-character`). The medieval bed and sword clash render with `tools/render-medieval-audio.mjs` (skill `medieval-bed-and-clash`). Meshy and Lyria stay later, and only after a person approves the spend.

## Verify

```sh
node --test templates/web-project/test/lib/stud-grid.test.mjs
node --test test/labeled-sheet.test.mjs
node --test test/minifig.test.mjs
node --test test/medieval-audio.test.mjs
```
