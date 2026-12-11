---
name: labeled-cast-sheet
description: Assemble a contact sheet of existing images with exact captions drawn by ImageMagick, from a JSON manifest.
triggers: [labeled sheet, cast sheet, concept plate sheet, labeled-sheet, exact captions]
needs: [tools/labeled-sheet.mjs, ImageMagick]
outputs: [contact-sheet.png]
model: haiku
cost: low
capabilities: []
---
# Labeled cast sheet

## When to use
You already have the images and the captions must be specific words. Sprite sheets and GLB pose sheets stay on `sprite-sheets-from-vectors-and-models`. Filename labels stay on `tools/contact_sheet.sh`.

## Steps
1. Write a manifest: `{ "title", "columns", "cells": [{ "src", "label" }] }`. `src` may be relative to the manifest file.
2. Run `node tools/labeled-sheet.mjs manifest.json out.png`.
3. Read the PNG and check every caption against the manifest. Fix the manifest, not the image model, if a word is wrong.

## Gotchas
- ImageMagick must be on `PATH` as `magick`.
- The title and labels are drawn by this tool. Do not bake words into the source plates.
- A sheet that includes unpublished reference photos is not a public asset.

## Verification
`node --test test/labeled-sheet.test.mjs`
