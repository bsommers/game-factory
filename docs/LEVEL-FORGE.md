# Level forge

Makes and checks levels for any 2D side-view game. A person, a model or a seeded generator writes a level; the same code decides whether it is playable; a person approves it. Skill: `skills/level-forge.md`. Code: `factory-core/level-forge/`, tool `tools/level-forge.mjs`, capabilities `levelforge.*`.

    node tools/level-forge.mjs kit --project GAME
    node tools/level-forge.mjs check --project GAME --file levels/one.json
    node tools/level-forge.mjs finish --project GAME --file draft.json
    node tools/level-forge.mjs seed --project GAME --seed 12 --count 5 --option mood=calm
    node tools/level-forge.mjs new --project GAME --brief "a short cave with two bats"   # spends Claude usage
    node tools/level-forge.mjs approve --project GAME --file levels/drafts/x.json --by "<name>"

The capabilities do the same; `levelforge.new` needs `yes: true`. All files must be inside the project. The adapter is the game's code and runs in a child process with no shell, so use it only on a project you trust. `levelforge.new` has risk `net` and the others `exec`; `new` runs the adapter too, so a server policy that allows `net` but not `exec` still lets it run game code.

## Adapter

One module in the game, `tools/level-forge.adapter.mjs` by default, whose default export is a plain object. It never imports the factory. World units are pixels, y grows down, a position is the feet centre.

| Field | Meaning |
|---|---|
| `name` | The game, for the drafting prompt |
| `schema` | The full level format: `type`, `enum`, `pattern`, lengths, `minimum`, `maximum`, `items`, `prefixItems`, `required`, `properties`. Unknown properties are refused |
| `tile` | Backdrop width, if levels repeat one; omit otherwise |
| `physics` | `{ run, jumpV, gravity, step }`, the values the sim uses |
| `rules` | Limits: `slope`, `edge`, `inset`, `platform`, `margin`, `halo`, `quiet`, `together`, `near`, `longDanger`, `ladder` (default 2). `off: [codes]` turns rules off |
| `words` | `{ foe, foes }` for messages |
| `view(def)` | The neutral shape, below |
| `issues(def)` | Optional extra rules: `[{ level: 'error'\|'warn', code, x?, msg }]` |
| `kit` | Optional: `{ entries, tied, free, field, repeat, features, props: { field, read }, mirror, adjust }` |
| `play` | `{ dt, seeds, limit, players, start }` |
| `generate` | Optional seeded mode: `{ draft(seed, options), options: { name: [values] }, tries }` |
| `handbook()` | The game's parts in words; the enabled rules are added for you |
| `drafts`, `approved` | Folders inside the project (default `levels/drafts`, `levels`) |
| `draftSchema`, `complete(draft, origin)` | Only for games without a kit |

`view(def)` returns `{ width, ground, platforms, ladders, foes, dangers, standing, weak, setPiece, written }`: `ground` is a list of polylines, `platforms` `{x0,x1,y}`, `ladders` `{x,top,bottom}`, `foes` `{x}`, `dangers` `{kind,x0,x1,grounded?}`, `standing` `{what,x}`, `weak` (weaker jumps) `{x0,x1,strength,what?}`. `written` is `{ ground, spans: [{what,x0,x1}] }` as the author wrote them, before tiling, so ordering mistakes are named once.

Kit: `entries[key]` is `{ max?, tied: {...}, open?: [[x0,x1]], <feature>: false }`. `field` (default `bg`) picks the entry, `repeat` (default `tiles`) counts tiles. Fields in `tied` come from the art; a draft sets only `free` ones.

Play: `players` is `{ name: { required?, why?, ... } }`; at least one is required. `start(def, player, seed)` returns `{ step() }`, and each step advances `dt` seconds and returns `{ x, lost, ko, end }`: `end` is `null` while running, `'done'` on reaching the goal, any other word for leaving wrongly. A required player that fails is an error, any other a warning.

## Rule codes

`shape`, `unknown-backdrop`, `off-the-art`, `repeats-too-much`, `no-<feature>-here`, `covers-the-art`, `ground-order`, `too-steep`, `backwards`, `no-ground-at-edge`, `open-seam`, `outside`, `in-the-air`, `loose-ladder`, `tiny-slab`, `sealed-floor`, `jump-too-far`, `no-way-back`, `no-quiet-start`, `no-quiet-end`, `crowded`, `no-rest`, `too-hard`, `knocked-out`, `stuck`.

The checker cannot tell whether a level looks good or is fun. A person judges that.

## The model

`new` runs `claude -p` with no tools, safe mode, an empty temporary directory, an allowlisted environment (no API keys), a budget and timeout per call, and at most 6 tries. Anything unclear is a failure. `FORGE_CLAUDE` names another binary.
