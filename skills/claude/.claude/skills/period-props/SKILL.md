---
name: period-props
description: Dress a period setting with props from a props/v1 catalogue: write entries with prompts and a shared look suffix, keep class budgets, plan Meshy batches and review imports on a contact sheet. Use when: props, period props, victorian props, set dressing, clutter, prop catalogue.
---

# period-props

## When to use
A game needs many believable props (street furniture, interiors, clutter, clue items) and you want one list that drives generation, budgets and review.

## Steps
1. Start from `examples/baby-lewis/props.catalog.json` or an empty `{"schema":"props/v1","props":[]}` at `assets/props/catalog.json`; set the catalogue-level `style_suffix` (the look suffix) and `negative` once.
2. Add one entry per prop: `class` (hero, standard or clutter), `district`, `source`/`method`, a concrete `prompt` (material, era, wear), `targetTris`, `texRes`, `realHeightM`, `collision`, `status: "planned"`. Give heroes a `concept` image and `method: "image-to-3d"`.
3. `props.validate {catalog}` until clean: budgets, unique ids, prompt length.
4. `props.plan {catalog, district, maxCredits}` per district; read the credit total before anyone approves spending.
5. Run the batch (skill meshy-mcp-batch), then `props.ingest {catalog, dir, batch, plan}`.
6. `props.sheet {catalog}`; reject weak props by setting `status: "planned"` and writing why in `notes`, then re-plan only those ids.

## Gotchas
- `realHeightM` is the vertical extent: a coin or a hatpin lying flat is a few millimetres.
- Keep clutter under 1,500 triangles and 512 px; anything seen close up (clue items) still stays small but gets a precise prompt.
- Wording such as "modern", brand names or "low poly" in prompts drifts the look; the suffix carries the style, the prompt carries the object.
- Decals and posters are `source: "procedural"`, `method: "decal"`; they are never batched.

## Verification
`props.validate` ok with zero warnings, every imported entry has `provenance` and `asset.tris` within its class, and the contact sheet has been reviewed.

Suggested model: sonnet (cost medium). Factory capabilities: props.validate, props.plan, props.ingest, props.sheet.
