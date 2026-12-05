---
name: verify-web-build
description: Verify a web build with the web.* capabilities: validate levels, run the bot, build a sheet, serve it, and run the repo checks.
triggers: [verify, playtest, balance, botplay, validate level, level check, sprite sheet, smoke, check imports]
needs: [a --web scaffold, Node 22+]
outputs: [out/botplay.json, out/sheet.png]
model: sonnet
cost: low
capabilities: [web.verify, web.botplay, web.validate-level, web.sheet, web.serve, project.run, remote.run, remote.doctor]
---
# Verify a web build

## When to use
After any change to levels, sim or art in a `--web` project, and before a build or release.

## Steps
1. `web.validate-level {project}` checks every level file against the level contract.
2. `web.botplay {project}` runs the bot over seeds and reports clear rates; a novice bot clearing like the expert means untested difficulty.
3. `web.sheet {project}` builds the sprite sheet when art changed.
4. `web.serve {project}` serves the game locally for a manual look.
5. `web.verify {project}` runs the whole gate; `project.run {project, task}` runs the project's own `test`, `build` or `check-imports`.
6. Heavy runs (verify, screenshot sweeps, packaging) can go to a build host: `remote.doctor {}`, then `remote.run {project, hosts, command, fetch}` (docs/REMOTE-BUILDS.md).

## Gotchas
- `project.run` executes the project's scripts, so only run it on projects you trust.
- `remote.run` executes a command on another machine; hosts come only from the untracked `~/.config/game-factory/hosts.json`.
- Never weaken a gate to get green; fix the level or the sim.
- Load level data with static imports, not `fetch(new URL(..., import.meta.url))`; that breaks in the single-file build.

## Verification
`web.verify` returns `ok: true`, and `web.botplay` meets the clear-rate bar in the project's `docs/BOTPLAY.md`.
