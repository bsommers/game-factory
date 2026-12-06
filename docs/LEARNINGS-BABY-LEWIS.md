# Learnings: baby-lewis (Fog & Gaslight)

Third-person Victorian London 1854 action mystery on Godot 4.7. Written 2026-12-06 after wave 1 and the first look round. Updated at the end of every phase.

## Preferences that became rules
- **Asset ladder.** (1) code recipe with params and seed, (2) CC0 asset moved by code, (3) LLM-authored recipe or data, (4) generator service (Meshy and similar). Use the first rung that passes the rubric. Rung 3 and 4 outputs carry provenance and are frozen as files. Deterministic output is the default.
- **Existing art is the spec.** Concept frames, bibles and reviews are reference for recipes and screenshot QA. Do not regenerate what exists.
- **Characters first, key props second, scenery third.** A rigged, animated, shader-correct character is the riskiest item, so it gates the rest.
- **Credits and quota are gated.** Every paid call is confirmed first. Plans state a credit budget, and the balance is checked before each wave.
- **Model routing.** Sonnet for creative and code, Haiku for batches, Opus only with `[allow-expensive-model]`. Fable was unavailable (out of credits) so creative moved to Sonnet.
- **Music by hand when no API exists.** Prefer the owner's Google Flow Music plan with agent-written prompts and scripted intake over a third-party wrapper that needs session credentials.

## What worked
- Data contracts first (mystery, dialog, district, props, look schemas) with headless validators and simulators. Case 1 was checked solvable before any art existed.
- Disjoint file ownership per subagent plus worktrees. Seven parallel builds merged with only generated-file overlap.
- Running Godot tests on a remote Linux box through a single script (`tools/run_tests.sh`) with subfolder runners wired in.
- Meshy MCP security: key in a mode-600 file parsed (never sourced), host pinned by the launcher, `.env` refused in the output dir, local-scope registration with no `--env`, permission rules (free allow, paid ask, key read deny). Smoke test passed.
- Cheap concept previews: ten 16:9 mood frames cost 30 credits. Six passed the rubric first time. Garment-part wording ("short pelerine, split tails") produced the approved costume; adjective-only prompts drifted.
- A written rubric with weights, a pass bar and auto-fail list made reviews fast and comparable.

## What went wrong, and the fix
- Genre scaffold put the Godot project at the repo root, so `tools/run_tests.sh` failed silently. Fixed to a `game/` layout and verified in CI form.
- JSON floats vs int broke look glow levels. Cast on load; added a test.
- Server-side dotenv could redirect the Meshy host. Launcher pins the host.
- Fable agents hit usage limits and returned no files. Recovery: re-run on Sonnet. Lesson: keep creative tasks resumable and file-first so partial work survives.
- Plan underestimated animation: 8 clips per character versus about 45 for the lead. Budget animation from the clip table, not a flat number.
- Prop estimate used the expensive model throughout (about 3,000 credits for 64 props). Procedural recipes or the cheap model cut that by 40 to 100%.
- The image model ignores some instructions: black borders appeared in 2 of 4 re-rolls despite "no border", and hat types were not followed. Crop in post and avoid relying on hat style.
- First look-dev renders missed the target (weak lamp halos, flat walls, grey water, grid-dot artefact). Keep a gap list (G1 to G11) and score every render against it.
- Overlapping generated files across parallel PRs (skills index, clients, risk lists) need regeneration after the first merge. Plan merge order, or generate those files only on main.

## Costs observed (Meshy)
- Balance start 936. Ten text-to-image previews at 3 credits. Four re-rolls at 3. No 3D spent yet.
- Prices (from the tool guide, checked 2026-10-12): image-to-3D smart topology plus texture 15, 7.1 plus texture 30, preview-only text-to-3D 5 or 20, refine 10, remesh 5, rig 5, animation preset 3, text-to-motion 3 or 10, image 3 to 9.

## Reusable options to carry into future games
| Option | Notes |
|---|---|
| MPFB2 (MakeHuman for Blender) headless | Parametric rigged humans from JSON plus seed. GPLv3 code, CC0 bundled assets. Verify export licence per release. |
| Garment recipes in Blender Python | Offset body shell, pattern trim, thicken, weight transfer, extra bone chains for spring bones. |
| Humanoid clip retargeting | One skeleton, Godot `SkeletonProfileHumanoid` BoneMap, CC0 packs first, Meshy presets for gaps. |
| Procedural prop recipes | Lathe, sweep, array and bevel recipes with seeded wear. Meshy only for irregular heroes. |
| Procedural audio | Filtered-noise ambience, seeded foley variation (sox, ffmpeg), generative MIDI score rendered with timidity or FluidSynth, text-driven dialog blips. |
| Flow Music (Lyria 3.5) | Owner's AI Ultra plan; no public API. Manual generation, scripted intake. Check commercial terms and snapshot them. |
| Lyria 3 via Gemini API | Official, scriptable, per-request fee, separate from plan. Use only if automation is wanted. |
| Gemini image models via `agy` or `gemini` | Nano Banana for concept art outside Meshy credits. Entitlement unverified. |
| Review rubric and review files | Weighted score, pass bar, auto-fail, at most five ranked fixes. |
| Provenance record | tool, model, prompt, seed, date, licence, plan terms snapshot, `ai-generated` flag. |

## Candidate factory work (backlog)
`chars.procedural`, `chars.garment`, `props.procedural`, `anim.retarget-check`, `audio.synth`, `audio.score`, `audio.foley-vary`, `audio.intake` (normalise, loop check, stems), `assets.provenance`, `art.gemini-concept`, a Fable tier in style-schema roles, a configurable doctor wrapper path, `factory new` handling for Godot genres, and a refresh of the stale image-to-3D price in the generation lib. Suggested route hints: asset ladder and cost tiers in `guide.route`.

## Open questions we will answer with data
1. Does a procedural MPFB2 Clara beat a Meshy image-to-3D Clara on the rubric? (A/B in phase P1d.)
2. Can CC0 animation packs cover at least 80% of the clip table?
3. Are Flow Music commercial terms sufficient for a shipped game?
4. How much of the 64-prop list can be rung 1 recipes at rubric 75 or more?
