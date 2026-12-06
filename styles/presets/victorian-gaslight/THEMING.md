# Theming Victorian Gaslight

Photoreal PBR night streets lit like a painting in Godot 4.7: volumetric fog with lamp halos, soft warm bloom, AgX tonemap, wet reflective cobbles, and a light anime clarity on characters (soft skin ramp, rim light, no outlines).

Apply with `styles.apply` (writes `config/style.json`); the Godot side reads `data/look/victorian-gaslight.json` (look/v1) through `scripts/look/look_apply.gd`. Guidance:

- The fog does half the composition: place lamps so halos layer 3-4 planes deep, and pool fog in courts with `FogVolume`s.
- Keep shadows blue-grey (`#1B2430`), never black; warm highlights (`#FFB45A`).
- Characters read by rim light and colour against the fog (a teal coat against warm lamps), not by outlines.
- Meshy prompts end with the shared look suffix in `art.settings.meshyLookSuffix`.
- Swap looks by swapping the look JSON (a `noir-rain` or `steampunk-brass` variant), not by editing scenes.

Limits: desktop GPU with Vulkan; about 12 shadowed gas lamps per view; volumetric fog length 64 m.

Pitfalls: volumetric fog is expensive; AgX can read flat at night (compare with ACES); glow on Additive blows out lamps; SDFGI leaks light indoors; headless Godot without a GPU cannot render fog.

Reference rules: mood and colour only (public-domain paintings, 1850s photographs, anime film backgrounds). Never reproduce a single image.
