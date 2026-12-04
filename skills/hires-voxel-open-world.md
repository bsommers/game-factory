---
name: hires-voxel-open-world
description: Build a Minecraft-like high-resolution voxel open world (small voxels, mine, craft, build) with the voxel-craft lib and the hires-voxel-open-world style.
triggers: [voxel, minecraft, mine, craft, build, sandbox, open world, blocks, 0.125]
needs: []
outputs: [src/lib/voxel-craft.js, config/style.json]
model: sonnet
cost: medium
capabilities: [styles.recommend, styles.apply]
---
# Hi-res voxel open world

## When to use
The idea is Minecraft-like: small voxels (0.125 m), a seeded chunked world, and a mine / craft / build loop.

## Steps
1. Style preset id: `hires-voxel-open-world` (`styles.apply {project, style:"hires-voxel-open-world"}`). Fallback tier: `top-down-arcade`.
2. Lib: `voxel-craft.js` (optional lib; add with `--libs voxel-craft`). Pure ESM, no DOM.
3. In the game, write an `ARCHITECTURE.md` with a "Voxel library" section that uses the same API: `BLOCKS`, `createWorld`, `getBlock`/`setBlock`, `columnHeight`, `tryMine`/`tryPlace`, `recipes`/`tryCraft`, `stampCost`/`tryStamp`. The reference is `microblocks/ARCHITECTURE.md`.
4. Put the session (player, physics, mine/place rays) in `src/sim/`; keep the lib free of game state.

## Gotchas
- Missing chunks are generated on read, never air holes.
- Placing needs a solid neighbour; mining stone, copper, coal and cheese needs a pick.
- Keep the world seeded so the bot and tests are deterministic.

## Verification
`node --test test/styles/` and `node --test templates/web-project/test/lib/voxel-craft.test.mjs`
