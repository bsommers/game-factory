---
status: COMPLETE — backlog pick next
next: `git -C /datanapps/game-factory-wt-docs status -sb && git -C /datanapps/game-factory-wt-docs merge --ff-only origin/main`
depends: []
---

# Checkpoint — game-factory — 2026-12-04

**Status:** COMPLETE — needs a next goal (docs Pages / RN backlog)
**Branch:** `main` @ `00f2872` (= `origin/main`)
**Working tree:** clean except untracked `docs/checkpoints/` (+ this refresh)

## Done (with evidence)
- PR merge queue landed: #2 (JS scaffolder RN-10), #3 (test tiers), #4 (coverage lint), #15 (CI), #5 (`kits.add`), #6 (swarmify/solo), #7 (trust model), #14 (cheese perf/visual), #16 (brawler-2.5d). No open PRs.
- High-res voxel open-world style on main: `00f2872`.
- Baseline: `npm test` → **322 pass, 0 fail, 1 skipped** (~11.5s). Do not use bare `node --test test/` (MODULE_NOT_FOUND on this layout).
- Older multilang / wave logs archived: `docs/history/CHECKPOINT-2026-11-28.md` (RN-11 diet).

## In flight elsewhere
- Docs worktree `/datanapps/game-factory-wt-docs`, branch `docs/guides-pages`, **behind origin/main by 1**. Untracked drafts: `docs/ARCHITECTURE.md`, `docs/PURPOSE.md`. Prior ask (2026-12-03): user guides + logos + GitHub Pages + first `/release`.
- Stale worktrees: `wt-hygiene` (`ci/workflow`, behind), `wt-ss25d` (`feat/sidescroller-2.5d` — superseded by #16).

## Authorizations
- Push / PR / merge only on explicit request. PR merges use `GH_TOKEN="$(gh auth token --user bsommers)"`.

## Next steps (pick one)
1. Resume docs: ff-merge main in `wt-docs`, finish ARCHITECTURE/PURPOSE, Pages workflow, then PR + release.
2. Or backlog: RN-11 lint (CHECKPOINT ≤60 lines — this file), RN-12 clients-in-CI, RN-15 pin esbuild, RN-18 surface conformance, RN-10 remainder (`tools/*.sh` on Windows).

Resume check: `git status -sb && npm test 2>&1 | tail -8`
