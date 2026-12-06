# Textures: fetch, weather, audit, photo to PBR

`textures.fetch`, `textures.variant`, `textures.audit`, `textures.from-image` (CLI, HTTP, MCP, import). Code: `factory-core/textures/`. Presets: `factory-core/textures/presets/*.json`. Skill: `skills/photoreal-textures.md` (extends `photoreal-pbr-levels`).

```
bin/factory call textures.fetch '{"preset":"victorian-london","res":"2k","out":"assets/textures"}'
bin/factory call textures.fetch '{"sets":[{"name":"setts","slugs":["square_cobblestone","ambientcg:PavingStones130"]}],"res":"1k","dryRun":true}'
bin/factory call textures.variant '{"set":"assets/textures/granite_setts","kinds":["wet","grime"]}'
bin/factory call textures.audit '{"manifest":"assets/textures/MANIFEST.json"}'
bin/factory call textures.from-image '{"image":"ref/wall.jpg","out":"assets/textures/wall_photo","size":1024}'
```

| Capability | Risk | Needs |
|---|---|---|
| `textures.fetch` | net | Node 22+, network to the known hosts |
| `textures.variant` | write | ImageMagick (`magick` 7 or `convert` 6; `$MAGICK` overrides) |
| `textures.audit` | read | nothing for PNG; ImageMagick to check JPEG normal maps |
| `textures.from-image` | exec | ImageMagick to decode/resize (a PNG already at the target size needs nothing) |

## textures.fetch
Input: `sets:[{name, slugs[], source}]` or `preset` (plus `only:[names]`), `res` (`1k|2k|4k|8k`, default 2k or the preset's), `out` (default `assets/textures`), `dryRun`, `force`.

- Slugs are tried in order. The first slug with albedo, normal (OpenGL) and roughness wins. AO and height are taken when present. A slug written `ambientcg:Bricks076C` or `polyhaven:brick_wall_10` overrides the set's `source`, so one set can fall back across sources.
- Layout: `<out>/<name>/<name>_{albedo,normal_gl,rough,ao,height}.<ext>`. Map sources: Poly Haven `Diffuse, nor_gl, Rough, AO, Displacement`; ambientCG `Color, NormalGL, Roughness, AmbientOcclusion, Displacement`, read from the zip in memory. DirectX normals are never fetched.
- Resolution: the requested one first, then lower, then higher, per map.
- `<out>/MANIFEST.json`: `license: CC0`; for each set `name, source, slug, sourceUrl, license, res, files[{map, file, url, bytes, sha256}]`, and `skipped[]` (slugs tried first and why). `failed[{name, tried[{source, slug, reason}]}]` lists sets where no slug worked. Entries are sorted, carry no timestamps, and are merged with an existing manifest, so you can fetch in several calls.
- Idempotent: a set already in the manifest at the same `res`, with every file on disk and matching its sha256, is reused without network. Use `force` to fetch it again.
- `dryRun` resolves slugs through the APIs and lists the planned downloads, but writes nothing. It cannot check Poly Haven md5s without downloading the files, so a slug can resolve in a dry run and still fail in the real run.
- Network: only `api.polyhaven.com`, `dl.polyhaven.org`, `ambientcg.com` and `acg-download.struffelproductions.com` (ambientCG's download CDN), over HTTPS. Redirects are followed by hand and each hop is checked against that list. Downloads are capped at 512 MB per file and 32 MB per JSON. Poly Haven md5s are verified. Zip entries are written only to fixed map names, never to the paths stored in the archive. Tests point the APIs at a 127.0.0.1 mock with `GF_TEXTURES_POLYHAVEN_API` / `GF_TEXTURES_AMBIENTCG_API`, and only loopback URLs are accepted there.
- Fails (`TASK_FAILED`) only when no set could be fetched. Partial failures stay in `failed[]` and `next`.

`tools/fetch_textures.mjs` (the older script, with `<biome>/<name>_{color,normal,rough}.jpg` naming and HDRI skies) still works unchanged. Use the capability for new work.

### Preset: victorian-london
`presets/victorian-london.json` has 12 sets: `london_stock_brick, red_brick, granite_setts, cobbles, flagstones, mud, wet_wood_planks, slate_roof, stucco, rusty_iron, tarred_canvas, tarred_rope`. Each set has 3 to 7 fallback slugs, which were checked against both APIs on 2026-12-05. Each set also lists the `variants` that suit it (for example soot, damp and grime on brick, or wet on setts). The game applies those; fetch only records them.

## textures.variant
Input: `set` (a directory holding `<name>_albedo.*`; `_color`, `_diffuse` and `_basecolor` are also accepted, plus optional `_rough`, `_ao` and `_height`), `name` (when the directory holds several sets), `kinds`, `out` (default `<set>/variants`), `params`, `overwrite`.

| Kind | Albedo | Roughness | Mask |
|---|---|---|---|
| `wet` | `pow` 1.25, x 0.78, saturation 112 % | x 0.45, floor 0.04 | none |
| `soot` | x (1 - 0.65 mask), saturation 85 % | unchanged | Per-column noise stretched down the tile into vertical streaks. It is multiplied by low-frequency blotch noise and a top-heavy gradient, because soot runs down from ledges and sills. |
| `damp` | x (1 - 0.45 mask), saturation 90 % | x (1 - 0.3 mask) | A gradient from the bottom edge up to `heightMeters` (1.0) of a tile `tileMeters` (2.0) high, with a noisy tide line |
| `grime` | x (1 - 0.55 mask), saturation 92 % | unchanged | (1 - AO)^1.6 x breakup noise. Without an AO map it uses inverted height, then inverted albedo luma, and warns. |

Outputs are `<out>/<name>_<kind>_{albedo,rough,mask}.png` plus `<out>/VARIANTS.json` (params, seed, sha256 and ImageMagick version for each variant). In Godot, blend base and variant by a global `wetness` uniform or a vertex-colour or decal mask. The `_mask.png` files double as detail and decal masks.

Determinism: every noise source is seeded (`params.seed`, default 1, offset per kind), and the PNGs are written with `-strip` and without date/time chunks. With the same inputs, params and ImageMagick build, the bytes are the same, and the tests check this. Across ImageMagick versions or quantum depths (Q8, Q16, HDRI), the noise and rounding can differ by a few levels, so pin the ImageMagick version where byte-equality matters, or compare the masks statistically.

## textures.audit
Input: `dir` or `manifest` (its folder), optional `budgets {targetSize 2048, maxSize 4096, requirePowerOfTwo true, requiredMaps [albedo, normal, rough], maxBytesPerSet 64 MB, normalMinConfidence 0.12}`.

Each image named `<set>_<map>.<ext>` is grouped into a set. Recognised map names: albedo, color, diffuse, diff, basecolor, normal_gl, nor_gl, normal, normal_dx, nor_dx, rough, roughness, ao, height, disp, displacement, mask, metal, metallic, metalness.

| Check | Level |
|---|---|
| Not a power of two | error (warn off with `requirePowerOfTwo:false`) |
| Larger than `maxSize` | error |
| Larger than `targetSize` | warn (allowed for hero surfaces) |
| Required map missing | error. Variant sets listed in a `VARIANTS.json` are exempt. |
| AO or height missing | info |
| Maps of one set differ in size | warn |
| Set larger than `maxBytesPerSet` | warn |
| No licence in any `MANIFEST.json` entry under the folder | error. Variants inherit their base set's licence. Sets from `from-image` get a warn asking you to record the source licence. |
| Normal map looks DirectX, or the name disagrees with the content | warn |
| Normal map blue mean below 0.6 | warn |

The audit fails with `TASK_FAILED` when there are errors. The report is in `error.details`.

### Normal convention heuristic
A normal map baked from a height field is curl-free. With image y pointing down, an OpenGL (+Y up) map gives a negative correlation between dR/dy and dG/dx, and a DirectX map gives a positive one. The audit reports `corr`, `confidence = |corr|` and a `guess`. On Poly Haven's `nor_gl`/`nor_dx` pairs for brick_wall_10, cobblestone_floor_01, rusty_metal_02 and wood_planks at 1k, it was right 8 out of 8 times, with |corr| from 0.16 (wood) to 0.81 (cobbles). Maps are downsampled to about 512 px first, which also sharpens the signal. Hand-painted or photo-derived maps can be weak, so a result below `normalMinConfidence` is reported as unclear, and a mismatch is never an error.

## textures.from-image (experimental)
Input: `image`, `out`, `name` (default: the file name), `size` (power of two, 64 to 4096, default 1024), `tileable` (default true), `blend` (0.5), `normalStrength` (2), `overwrite`.

1. ImageMagick centre-crops and resizes the image to `size x size`. An explicit coder prefix is taken from the extension, and there are pixel and memory limits.
2. Seamless tiling uses offset-and-blend, one axis at a time. The image is blended with a copy rolled by half a tile in x. The rolled copy, which is continuous across the wrap, owns the edges, and the original owns the centre column where the rolled copy has its seam. The same is then done in y. Expect some ghosting in the blend bands. Use `tileable:false` if the source already tiles.
3. Height is the normalised luma. `normal_gl` is a Sobel of the height with wrap-around (OpenGL). AO is the cavity left where the height is below its local mean. Roughness is `0.45 + 0.3 * (1 - height) + 0.25 * detail` (a heuristic).
4. The step writes `<name>_{albedo,normal_gl,rough,ao,height}.png` and `<name>_FROM-IMAGE.json`. The JSON records `seam.before` and `seam.after`: the wrap-edge difference relative to the interior neighbour difference, where about 1 means seamless.

Limits: luma-as-height inverts dark bumps. Lighting baked into the photo stays in the albedo, because there is no de-lighting. There is no metalness. Run it on the build host for 2k and 4k images, since the work is pure JS after decoding. Record the source image's licence in a `MANIFEST.json` entry before you publish.

## Budgets (Victorian look)
Tiling sets use 2k and hero ground uses 4k. Props use 1k to 2k. Ship them VRAM-compressed (BPTC/ASTC) through the Godot import settings. Keep source textures in the asset library, not in git.
