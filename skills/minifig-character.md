---
name: minifig-character
description: Turn a picture or a text description into a construction-toy minifigure spec and an image prompt with locked anatomy.
triggers: [minifig, minifigure, lego-style character, character from text, c-shaped hands, construction-toy character]
needs: [tools/minifig.mjs]
outputs: [spec.json, prompt.txt]
model: sonnet
cost: low
capabilities: []
---
# Minifig character

## When to use
The character should look like the Arthurian reference photos: a construction-toy minifigure, not a voxel person and not a realistic knight. Use this before any image or mesh call.

## Steps
1. From text: `node tools/minifig.mjs from-text --text "<description>" --out <dir>`.
2. From a picture: Read the image, then `node tools/minifig.mjs from-image --image <file> --out <dir> --notes "<what changes>"`. Add `--preset good-knight`, `bad-knight`, or `villager` when it matches one of those three.
3. Read `spec.json`. If a trait is wrong, edit it, keep `traits.hands` as `c-shaped`, and run `node tools/minifig.mjs validate <dir>/spec.json`.
4. A concept picture, when the user asked for one, uses `prompt.txt` and the reference image. Do not put a brand name in the prompt.
5. A mesh is a later Meshy step. Do not spend credits unless the user said to.

## Gotchas
- "Golden knight" recolors the good-knight preset. It does not invent a new helmet.
- The tool never calls an image or mesh API.
- Reference photos stay gitignored. The spec stores a hash and a path.

## Verification
`node --test test/minifig.test.mjs`
