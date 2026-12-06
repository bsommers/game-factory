# Props catalogue (`props.*`)

A game's set dressing lives in one `props/v1` catalogue, by convention `assets/props/catalog.json`. Each entry describes one prop: its class budget, where it comes from, the Meshy prompt, its real height and where it is in the pipeline. Code: `factory-core/props/` (`lib.mjs` is pure; `mcp-output.mjs` reads the Meshy MCP output tree; `capabilities.mjs` registers the four capabilities). Schema: `spec/v4/schemas/prop-catalog.schema.json`.

The batch flow, with nothing spent until a person approves:

```
props.validate ─► props.plan (batch-<n>.json + credit estimate, no network)
                     │
                     ▼  an agent runs each step through the Meshy MCP tools (every spending call asks for approval)
              meshy_output/<folder>/model.glb
                     │
                     ▼
              props.ingest (scale, shrink textures, status + provenance written back) ─► props.sheet (contact sheet)
```

## Entry fields
| field | meaning |
|---|---|
| `id` | `^[a-z0-9][a-z0-9_]*$`, unique; also the GLB name (`assets/props/models/<id>.glb`) |
| `class` | `hero` (at most 15,000 tris, 2048 px), `standard` (5,000, 1024), `clutter` (1,500, 512, instanced) |
| `district` | one or more district ids; `props.plan --district` filters on it |
| `source`, `method` | `meshy` + `text-to-3d` or `image-to-3d`; `cc0` + `cc0-download`; `procedural` + `procedural` or `decal`; `manual`. Only `meshy` entries are batched |
| `concept` | project-relative concept image, required for `image-to-3d` |
| `prompt`, `negative`, `style_suffix` | the Meshy prompt. The text sent is `prompt, style_suffix. Avoid: negative`; the entry's own suffix/negative win over the catalogue-level `style_suffix`/`negative`. At most 800 characters in total |
| `targetTris`, `texRes`, `realHeightM` | remesh target, texture size after ingest, height in metres (the Y extent, so a coin lying flat is its thickness) |
| `collision` | `none`, `box`, `capsule`, `convex`, `trimesh`: a hint for the engine import |
| `status` | `planned` → `imported`, or `rejected` (say why in `notes`); `generating` is free for agents to set while a batch runs |
| `provenance`, `asset` | written by `props.ingest`; an `imported` entry without provenance fails validation |

## Capabilities
| capability | risk | what it does |
|---|---|---|
| `props.validate {catalog}` | read | schema, unique ids, class budgets, concept for image-to-3d, prompt length, provenance on imported entries; counts by class/status/source/district |
| `props.plan {catalog, district?, ids?, maxCredits, aiModel?, out?, dryRun?}` | write | picks `planned` Meshy entries (heroes first), writes `<out>/batch-<n>.json` (default next to the catalogue) with the ordered MCP steps per prop and the credit estimate; refuses with `BAD_INPUT` when the total with a 30% retry allowance is over `maxCredits` |
| `props.ingest {catalog, dir, plan, batch?, out?, visibility?, overwrite?, dryRun?}` | write | finds each prop's folder in `meshy_output/`, picks the resize output, bakes the scale to `realHeightM`, shrinks textures to `texRes` (ImageMagick; a warning when missing), writes `assets/props/models/<id>.glb`, sets `status`, `provenance` and `asset {file, bytes, sha256, tris, height, scale, bounds, textures}`. `plan` is your Meshy plan tier (sets the licence, as in `meshy.import`) |
| `props.sheet {catalog, dir?, out?, ids?, size?, columns?}` | exec | preview PNG per imported prop with the project's `tools/3d/glb-preview.mjs` (headless Chrome, vendored three.js), `index.html` grid and `sheet.png` (ImageMagick). Returns `skipped:true` with a reason when Chrome or the preview tools are missing |

## Batch steps and credits
Per prop (tool names of `@meshy-ai/meshy-mcp-server` 0.6.x; Claude Code shows them as `mcp__meshy__<tool>`):

| step | tool | key args | credits (latest / meshy-6-lite) |
|---|---|---|---|
| generate | `meshy_text_to_3d` | `prompt`, `ai_model` | 20 / 5 |
| generate (concept given) | `meshy_image_to_3d` | `file_path` (make it absolute), `should_texture`, `enable_pbr` | 30 / 15 (includes the texture) |
| refine (text only) | `meshy_text_to_3d_refine` | `preview_task_id`, `enable_pbr` | 10 / 10 |
| remesh | `meshy_remesh` | `target_polycount` = `targetTris`, `topology: triangle` | 5 |
| resize | `meshy_resize` | `resize_height` = `realHeightM`, `origin_at: bottom` | 1 |
| download | `meshy_download_model` | `task_id` = resize, `parent_task_id` = generate | 0 |

`image_to_3d` returns a textured model, so the refine step only follows `text_to_3d`. Both paths cost 36 credits per prop with the default model (21 with `meshy-6-lite`). The batch total is `base + ceil(base x 0.3)`. Prices come from the MCP server's tool descriptions; check docs.meshy.ai/api/pricing and `meshy_check_balance` before a big batch.

Step args hold `{{<step>.task_id}}` placeholders: the agent replaces them with the id the earlier step returned. After the download it records `results.<id> = {"rootTaskId": "...", "taskIds": {"resize": "..."}}` in the batch file. `props.ingest` matches folders by that root task id (the folder name ends in its first 8 characters), else by the exact prompt in `metadata.json`. Image-to-3D folders carry no prompt, so record their ids.

The resize output is saved as `model.glb` in the generate task's folder (the MCP server names a resize stage "model"). Download only that one, or `props.ingest` still prefers the resize task when the metadata lists it.

## Seed catalogue
`examples/baby-lewis/props.catalog.json` is the full slice list for the Victorian London mystery (65 entries: street, pub, print shop, riverfront and clue items; all `planned`). It lives under `examples/` because it is one game's content, not a template; copy it to a game's `assets/props/catalog.json` and edit. Planning all 64 Meshy entries is 2,304 credits, or 2,996 with the retry allowance, so run it by district.

## Gotchas
- Meshy keeps task outputs for about 3 days: download and ingest the same day.
- `props.ingest` reuses `factory-core/meshy/lib.mjs` (summary, scale baking) but not `meshy.import`: props are recorded in the catalogue, not in the animated-model manifest. Its `meshy_output` reader duplicates the safety rules of `meshy.mcp-intake`; see the note at the top of `factory-core/props/mcp-output.mjs`.
- Collision shapes are not generated; `collision` is a hint for the engine import.
- Ingest only shrinks textures; it does not grow them. A model still over its class budget after remeshing gets a warning, and `props.validate` warns about it too.
