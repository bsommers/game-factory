# super-mamsclub-fighter (reference game for the `fighter-2.5d` genre)

A 2.5D one-on-one versus fighting game in the browser: rigged 3D GLB characters on a single side-on plane (vendored three.js r187), a
12-fighter roster drawn from the sibling games' casts, CPU levels 1-8, an arcade ladder, versus and training modes, procedural audio.
The game lives next to the factory as `../super-mamsclub-fighter` (its contract is `ARCHITECTURE.md`; asset library
`../super-mamsclub-fighter-assets`). It was scaffolded with `factory new --web` (kits=all, libs=3d) and built by a contract-first swarm.

What the factory took from it (all generic, no game names):

| Factory piece | From the game |
|---|---|
| `templates/web-project/src/lib/fighter2d.js` (+ `test/lib/fighter2d.test.mjs`) | `src/lib/fighter2d.js`: the engine (motions, frame data, block/throw/combo rules, rounds, snapshot, events) |
| `templates/web-project/src/lib/fighter-cpu.js` | `src/sim/cpu.js`, parameterized by a `roster` of fighter defs instead of importing the game's roster |
| `tools/web/3d/pose-lib/` (games: `tools/3d/pose-lib/`) | `src/render/pose/` rig-neutral procedural humanoid poses + a generic gallery page |
| `tools/web/build-pages.mjs`, `tools/web/fighter-balance.mjs`, `tools/web/fighter-frame-data.mjs` | `tools/build-pages.mjs`, `tools/sim-balance.mjs`, `tools/frame-data.mjs` (roster module path as an argument) |
| `spec/v4/fighter2d.md`, `spec/v4/schemas/fighter2d.schema.json`, `fighter.validate`, `fighter.simulate` | ARCHITECTURE.md §4 (engine contract) |
| `styles/presets/fighter-2.5d/`, `skills/make-versus-fighter.md` | the build's camera, render, swarm shape, gates and pitfalls |
| `docs/LEARNINGS-SUPER-MAMSCLUB-FIGHTER.md` | what went wrong and how it was fixed |

## Sample fighter def
`sample-fighter.json` is a generic fighter in the shape the game's `src/data/roster.js` builds (engine keys plus presentation keys the
engine ignores). It is not one of the game's characters.

```sh
bin/factory fighter.validate --input examples/super-mamsclub-fighter/sample-fighter.json
bin/factory call fighter.simulate '{"fighters":["examples/super-mamsclub-fighter/sample-fighter.json","spec/v4/examples/fighter2d/zoner.json"],"seeds":4}'
node tools/web/fighter-frame-data.mjs --roster examples/super-mamsclub-fighter/sample-fighter.json --out out/FRAME-DATA.md
```

In the game itself (roster as a JS module):
```sh
node tools/fighter-balance.mjs --roster src/data/roster.js --seeds 8 --strict
node tools/fighter-frame-data.mjs --roster src/data/roster.js --out docs/FRAME-DATA.md --check
```
