---
name: medieval-bed-and-clash
description: Render a deterministic medieval music bed and a sword-clash hit with audio-kit. No network and no API key.
triggers: [medieval music, sword clash, sword clashing, medieval bed, dorian loop]
needs: [templates/web-project/src/kits/audio-kit]
outputs: [medieval-bed.wav, sword-clash.wav]
model: haiku
cost: low
capabilities: []
---
# Medieval bed and sword clash

## When to use
A construction-toy medieval game needs a music loop and a sword hit, and nobody has approved a paid music API.

## Steps
1. Recipes live in `templates/web-project/src/kits/audio-kit/medieval.js`: `MEDIEVAL_BED` and `COMBAT_SFX['sword-clash']`.
2. Render with `node tools/render-medieval-audio.mjs --out <dir>`.
3. Tag both cues `theme:medieval`. The shared library is `examples/medieval-audio` (`node tools/register-medieval-library.mjs`): `medieval.bed`, `medieval.sword-clash`, and `medieval.style`. A game library keeps its own ids and the same tag.
4. Paid Lyria or Flow tracks, if wanted later, go through `audio-build-subsys` and stay out of this tool.

## Gotchas
- The bed is a synth loop, not a recording of a real ensemble.
- Do not drop the wavs into a public library until the license is set. Default game libraries are `UNLICENSED`.
- Bars must stay 16 steps. `parseBar` throws otherwise.

## Verification
`node --test test/medieval-audio.test.mjs`
