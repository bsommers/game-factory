# Changelog

## Unreleased
- `web.validate-level`, `web.botplay`, `web.sheet`, `web.verify`, `web.serve` capabilities (registry, HTTP, MCP, Go/Rust/Python clients).
- `--web` scaffolds ship generic `tools/validate-level.mjs`, `tools/botplay.mjs` and `scripts/verify.sh` (levels discovered from `src/levels/*.json`); package.json gains `verify` and `lint:imports`.
- `--web` scaffolds no longer include the 7 `test/lib` tests that read factory-root `spec/` or `test/helpers` (they failed outside the factory).
- `tools/web/sheet.mjs` creates nested output dirs; `tools/web/serve.mjs` honours `SERVE_HOST`.
- pixbuf-web library adapter: exports sibling resolution variants (`px16/x` -> `px32/x`, tagged `variant:px32`) and per-frame PNGs for animated items. Character descriptions come from lore when present.
- Game lore convention `lore/v1`: `src/lore/lore.json` (`world{title,tagline,setting,tone}` + `characters[]{id,name,role,description,art[]}`), data only. `--web` scaffolds ship a stub (world.title = project title), `tools/validate-lore.mjs` (shape, `art` names exist in `ART`, no double ownership, no orphaned chars-module sprite; lore is optional) and a `== lore ==` step in `scripts/verify.mjs`. The pixbuf-web adapter uses a character's description and adds tag `character:<id>` on the art it owns.
