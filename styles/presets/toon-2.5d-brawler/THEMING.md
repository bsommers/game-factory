# Theming Toon 2.5D Brawler

Cartoon vector beat-em-up: characters are Canvas2D paths drawn facing right with feet at the origin, placed in a lane world (x along the stage, z depth, y height) and scaled by depth.

Apply a theme with `styles.apply` (theme.json mixin). Guidance for this style:

- Per character: 4 to 6 colours plus one shade tone, a 3 px near-black outline, big readable silhouettes. Keep canonical character colours in a bible file and read them from there.
- Stage palettes: back layers desaturated and lighter, floor band mid-value, foreground silhouettes darkest, so actors always pop.
- Fonts: a chunky rounded face loaded as a local file (ship the licence); HUD in the same family.
- Music: brisk, swung brawler loops (120-150 bpm), a short stinger per wave clear, per-stage motif.
- Title: logo drop with a screen shake and a hero idling in the lane.

Limits: about 60 path ops per character per frame, several thousand paths per frame overall; no GPU shaders.

Pitfalls: sort by z then y; give hits a depth tolerance; lock and release the camera only on wave clear; no Math.random in the sim; cache stage strips; keep the sprite override hook so art can be swapped for sheets (`tools/vector-sheet.mjs`, `tools/model-to-sheet.mjs`).
