---
name: mystery-case-design
description: Design and check a detective/mystery case graph (mystery/v1): clues, facts, deductions, accusations, clue spots and NPC dialogs, with two independent routes to every gating fact and a seeded solver bot.
triggers: [mystery case, case graph, detective case, investigation, clues, deduction, deduction board, accusation, casebook, soft-lock, whodunit, clue spot]
needs: [Node 22+]
outputs: [data/cases/*.json]
model: sonnet
cost: low
capabilities: [mystery.validate, mystery.simulate]
---
# mystery-case-design

## When to use
Design and check a detective/mystery case graph (mystery/v1): clues, facts, deductions, accusations, clue spots and NPC dialogs, with two independent routes to every gating fact and a seeded solver bot.

## Steps
1. List the truth, then the clues: each has one physical source (`spots.<id>.clues` or a dialog `reveals`), casebook `text` and a `tag` (who/what/where/when/how/why).
2. Mark the gating facts (in `gates` or accusation `requires`) and write two deductions for each from different clue sets (2-3 inputs each).
3. `mystery.validate {file, dialogFiles}`; fix `SINGLE_ROUTE`, `ORPHAN_CLUE`, `CYCLE`, `UNREACHABLE_ACCUSATION`; read `BOTTLENECK_CLUE` warnings.
4. `mystery.simulate {file, dialogFiles, seeds: 50}`; no soft-locks; check every dead end (spent item, closed branch) is survivable.

## Gotchas
- A second deduction that only adds a clue to the first is not a second route (superset). Routes must not be subsets of each other.
- Dialogs not passed in are taken on trust (`UNVERIFIED_SOURCE`); pass every dialog file before calling the case done.
- Item effects (`item:-coin`) are the usual cause of dead ends; the validator ignores removals, the simulator does not.

## Verification
mystery.validate ok with all dialogs supplied; mystery.simulate ok with solved == seeds and softLocks empty. Rules: docs/MYSTERY.md.
