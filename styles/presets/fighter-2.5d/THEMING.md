# Theming 2.5D versus fighter

Rigged 3D characters on a single side-on plane (vendored three.js), DOM HUD on top, the deterministic `fighter2d` engine underneath.

Apply a theme with `styles.apply` (theme.json mixin). Guidance for this style:

- One accent colour per fighter: health-bar trim, select-screen tile, hit sparks of their hits. Keep P1/P2 sides readable (warm vs cool).
- Stages: one strong silhouette behind the fight plane, low-contrast crowd, a floor that reads depth (tiles or planks); nothing bright at
  fighter height that could hide a hitbox read.
- HUD: health bars with a delayed red drain, round pips, a big timer, super meter, combo counter, announcer text. Original lines only.
- Sound: hits by strength (light/medium/heavy/super), distinct block sound, short stingers for round start, KO and time up.
- Title / attract: CPU vs CPU on a random stage behind the logo.

Limits: two fighters, one plane, about 400k triangles, one shadow-casting light; WebGL2.

Pitfalls: per-rig euler tables (use `tools/3d/pose-lib`), huge GLB textures (shrink before Pages), clips split across files (merge),
a camera that loses a fighter at max distance (clamp the gap in the sim with `stage.maxGap`).
