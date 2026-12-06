---
status: COMPLETE — backlog pick next
next: `git -C /datanapps/game-factory-wt-docs status -sb && git -C /datanapps/game-factory-wt-docs merge --ff-only origin/main`
depends: []
---

# Checkpoint — game-factory — 2026-12-05

**Status:** COMPLETE — needs a next goal (docs Pages / RN backlog)
**Branch:** `main` @ `e347b96` (= `origin/main`)
**Working tree:** clean except untracked `.tracker/`, `docs/checkpoints/`, `docs/history/` (+ this refresh)

## Done (with evidence)
- PR merge queue landed: #2 (JS scaffolder RN-10), #3 (test tiers), #4 (coverage lint), #15 (CI), #5 (`kits.add`), #6 (swarmify/solo), #7 (trust model), #14 (cheese perf/visual), #16 (brawler-2.5d). No open PRs.
- High-res voxel open-world style on main: `00f2872`.
- 2026-12-05: #19 CI green, #20 fighter-2.5d + remote builds (merge `087bdf5`), #21 Apache-2.0, #22 brawler loose ends, #23 genre-fighter-2.5d, #24/#25 find-chrome macOS/Windows, #26 flaky tests + Mams Club harvest: all merged. No open PRs.
- Last full run (merge tree, Linux build host): 456 tests, 444 pass, 11 skipped, 1 fail (hygiene test needs `.git`; not a code failure).
- Older baseline (2026-12-04): `npm test` → 322 pass, 0 fail, 1 skipped. Do not use bare `node --test test/` (MODULE_NOT_FOUND on this layout).
- Older multilang / wave logs archived: `docs/history/CHECKPOINT-2026-11-28.md` (RN-11 diet).

## In flight elsewhere
- Docs worktree `/datanapps/game-factory-wt-docs`, branch `docs/guides-pages`, **behind origin/main by 1**. Untracked drafts: `docs/ARCHITECTURE.md`, `docs/PURPOSE.md`. Prior ask (2026-12-03): user guides + logos + GitHub Pages + first `/release`.
- Stale worktrees: `wt-hygiene` (`ci/workflow`, behind), `wt-ss25d` (`feat/sidescroller-2.5d` — superseded by #16).
- 2026-12-05: deleted 15 merged local branches and 10 merged origin branches. Then removed worktrees wt-hygiene and wt-ss25d (its untracked logs moved to `/datanapps/game-factory-wt-ss25d-leftovers`) and deleted `ci/workflow` and `fix/flaky-tests` locally and on origin. Left: `chore/gantt-tracker` (unmerged) and `docs/guides-pages` (wt-docs). Active in other sessions: worktrees `wt-meshy-intake` (`feat/meshy-mcp-intake`) and `wt-mystery` (`feat/genre-mystery-action-3d`).

## Authorizations
- Push / PR / merge only on explicit request. PR merges use `GH_TOKEN="$(gh auth token --user bsommers)"`.

## Next steps (pick one)
1. Resume docs: ff-merge main in `wt-docs`, finish ARCHITECTURE/PURPOSE, Pages workflow, then PR + release.
2. Or backlog: RN-11 lint (CHECKPOINT ≤60 lines — this file), RN-12 clients-in-CI, RN-15 pin esbuild, RN-18 surface conformance, RN-10 remainder (`tools/*.sh` on Windows).

Resume check: `git status -sb && npm test 2>&1 | tail -8`
