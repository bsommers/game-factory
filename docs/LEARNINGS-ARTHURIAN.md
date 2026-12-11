# Learnings from Arthurian (phase 0)

The reusable pieces are `templates/web-project/src/lib/stud-grid.js` and `tools/labeled-sheet.mjs`. The game-specific cast stays in the Arthurian repo.

- A stud brick is not a voxel. Routing a construction-toy pitch to `hires-voxel-open-world` drops the footprint and the quarter-turn yaw. Use `stud-open-world`.
- Do not ask an image model to typeset a contact sheet. `labeled-sheet.mjs` draws the captions. `tools/contact_sheet.sh` labels cells with filenames, which is the wrong tool when the caption is a name.
- Reference photos used as Meshy inputs stay gitignored. Record their sha256 in the asset library. Do not claim a public license for them.
- A gold recolor should be generated from the reference image, then checked against the helm, face, and pose before anything else is derived from it.
- `library audit --public` is supposed to fail while the license is `UNLICENSED`. Do not put that audit in the default verify gate.
- There is no `--genre stud-open-world` flag. Passing one is a `BAD_INPUT`. The lib is `--libs stud-grid`.
- A minifigure from a photo or a sentence is `tools/minifig.mjs`. Hands stay C-shaped. The prompt must not name a brand. The stored reference path is relative.
- Medieval music and a sword clash render offline with `tools/render-medieval-audio.mjs`. The theme id is `medieval`. Tag the cues `theme:medieval` in both the game library and `examples/medieval-audio`. Do not call Lyria for that bed.
