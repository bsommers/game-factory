---
name: factory-console
description: Inspect a game workspace and coordinate blocked stations using the shared Game Factory Console.
triggers: [factory console, factory coordinator, scan game repos, pipeline dashboard, FLX jobs, monitor builds]
needs: [Node 22+, Git]
outputs: [private workspace inventory, blocker report]
model: sonnet
cost: low
capabilities: [design.validate, swarm.status]
kits: []
---
# Review production

## Steps
1. Start at the handbook. Run `bin/gf scan --root WORKSPACE --json` locally. Add `--github` for an authorized cross-account comparison. Keep the output private.
2. Run `bin/gf jobs --project GAME` to inspect recent FLX events. For native logs use the game-factory-lines tracker, game-pipeline or audio-build adapter first. Validate its output with flx.
3. Use `bin/gf serve --project GAME` or `bin/gf tui --project GAME`. Match a blocked station to its task owner, required asset and affected scene. Propose the smallest unblock step and get approval before paid work.

4. For approved edits use `--control-file` outside the project. Restrict trusted workers with `--allow-job`, reopen stale plans and verify completion before retrying. See docs/CONSOLE.md.

For active work use `bgf PATH` or `bgf OWNER/REPO`. Check Assets and Pipeline, keep planning edits private and coordinate with the owner before publishing. Only validation is enabled by default.
Use Flow map to inspect requires, leadsTo and nextBeat edges. For work you own, run `bgf GAME --report task.id --state running` and report the actual outcome. Distinguish observer changes, dispatch results and self-reports. Never infer completion from a modified file.

## Gotchas
A missing remote can mean limited access. Ahead and behind counts reflect fetched refs. An absent event is unknown. Never publish private inventory in a public issue.

## Verification
Check the latest event for the same factory and station and inspect actual files. Report last observed state, missing evidence and next owner.
