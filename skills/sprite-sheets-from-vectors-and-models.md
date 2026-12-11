---
name: sprite-sheets-from-vectors-and-models
description: Render vector (Canvas2D) CHARS modules or GLB models to sprite sheets plus JSON in the sprite-override format, and contact sheets for art QA.
triggers: [vector sheet, contact sheet, glb to sprite, model to sprite, render 3d to 2d, sprite override, bake sprites, vector-sheet, model-to-sheet]
needs: [tools/vector-sheet.mjs, tools/model-to-sheet.mjs, tools/shot.mjs]
outputs: [<id>.sheet.png, <id>.sheet.json, contact.png]
model: haiku
cost: low
capabilities: []
kits: []
---
# Sprite sheets from vectors and models

## Steps
1. Vector characters: a module exporting `CHARS = [{id, name, height, width, draw(ctx, a)}]` (`a = {pose, phase, t, face, flash, variant, hp01}`; draw facing right, feet at 0,0, up is -y). Run `node tools/vector-sheet.mjs --module src/art/chars/heroes.js --out out/sheets [--poses idle,walk,...] [--poses-module src/art/biped.js] [--frames 8] [--fps 12] [--scale 2] [--ids ned,pete]`.
2. Default poses are the 16 brawler poses (idle, walk, attack1-3, jump, jumpAttack, hurt, down, getup, ko, special, throw, taunt, calm, enter); pass `--poses-module` to read a game's own `POSES`.
3. Output per character: `<id>.sheet.png` (one row per pose, N frames sampling phase 0..1, transparent) and `<id>.sheet.json` `{frameW, frameH, anchorX, anchorY, poses:{<pose>:{row, frames, fps}}}`; plus `contact.png` (every character, idle). Look at the contact sheet first, then single sheets.
4. 3D models: `node tools/model-to-sheet.mjs --model assets/ned.glb --out out/sheets --map idle=Idle,walk=Walk,attack1=Punch --frames 8 [--frame-height 256] [--yaw 180]`. Same JSON format; orthographic side camera along +x, so a model facing +z (glTF default) faces screen-right; use `--yaw` if yours faces elsewhere. Without `--map` each clip becomes a pose named after it; with no clips one `idle` rest-pose row is rendered.
5. Install the result as the sprite override: copy to `assets/chars/<id>/sheet.png` + `sheet.json`; the renderer draws these frames instead of the vector `draw`.
6. Heavy runs on a build host: `tools/remote/rexec.sh --slot art -- node tools/vector-sheet.mjs ... --out out/sheets` (outputs under `out/` come back).

## Gotchas
- The module is served from its repo root (nearest `package.json` upward) so its relative imports resolve; a module outside any project is served from its own folder.
- Empty or stub `CHARS` is not an error: nothing is written, exit 0. A `draw` that throws is reported per character/pose and exit is 1 (the sheet is still written).
- Frame size derives from `height`/`width` (width x1.8 or height x1.15, height x1.4), feet on a fixed ground line; set `--frame WxH` if a weapon or tail is clipped. Keep `height` honest.
- `model-to-sheet` needs three.js vendored at `<game>/vendor/three` (or `--vendor` / `THREE_VENDOR`); never a CDN. Scale is fixed over the whole sheet (union bounding box), so poses do not pulse in size. Root motion is ignored.
- Default GPU is `--gpu swiftshader`, which is fine for Canvas2D and small WebGL renders; `--timeout` raises the 120 s cap for large GLBs.
- A grid of images that already exist, with captions that must be exact words, is `node tools/labeled-sheet.mjs` (skill `labeled-cast-sheet`), not this renderer.

## Verification
`node --test test/sprite-sheets.test.mjs` (factory). Per game: PNG width = frames x frameW and height = poses x frameH; the JSON parses and every pose row is inside the image; look at `contact.png` once.
