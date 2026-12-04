# Theming Hi-res Voxel Open World

Minecraft-like third-person sandbox with tiny 0.125 m voxels: mine, craft and place blocks in a seeded chunked world, drawn by a Canvas2D software voxel renderer.

Apply a theme with `styles.apply` (theme.json mixin). Guidance for this style:

- Colours come from `BLOCK_COLOR` in `voxel-craft.js`; a theme remaps those ids and the sky/fog, and keeps three shade steps per block for face lighting.
- Keep neighbouring block colours distinct in luminance so edges read at 320x180.
- HUD: hotbar along the bottom, crafting list on a workbench, 5x7 face.
- Music: calm, slow pulse; the surface and the caves can use different moods.
- Characters stay readable at 0.125 m voxels: a 1 m cat is 8 voxels tall, so give each a strong silhouette colour.

Limits: view radius of a few hundred voxels at 60 fps on mid tier.

Pitfalls: chunk generation hitches (generate on read, cap per frame); floating placement (require a solid neighbour); tunnelling through thin voxels at 0.125 m (sub-step physics).
