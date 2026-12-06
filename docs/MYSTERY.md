# Mystery case graphs (`mystery/v1`)

`factory-core/mystery/` checks investigation cases for the `mystery-action-3d` genre: a case is a graph of clues, facts, deductions and accusations, placed in locations and NPC dialogs. Two capabilities, both `read` risk:

| Capability | What it does |
|---|---|
| `mystery.validate {case \| file, dialogs?, dialogFiles?, project?}` | Schema, references, no deduction cycles, every clue has a source, every gating fact has at least 2 independent routes, every accusation is reachable. Returns `errors`, `warnings` and a `report` (routes per gating fact, clue sources, reachable sets). |
| `mystery.simulate {case \| file, dialogs?, dialogFiles?, seeds?, maxSteps?, focus?, talkRepeats?, full?}` | A seeded bot plays the case. Reports solved runs, min/max/mean steps to solve, dead ends, soft-locks and timeouts, plus a determinism hash. |

Schema: `spec/v4/schemas/mystery-case.schema.json`. Example: `spec/v4/examples/mystery/water-is-clean.json` with `okafor_interview.dialog.json`.

```sh
bin/factory call mystery.validate '{"file":"data/cases/case01.json","dialogFiles":["data/dialog/okafor_interview.dialog.json"]}' --json
bin/factory call mystery.simulate '{"file":"data/cases/case01.json","seeds":50}' --json
```

## The case shape

```json
{
  "schema": "mystery/v1", "id": "case01", "title": "...", "start": "golden_square",
  "composure": { "start": 5 },
  "locations": { "golden_square": { "name": "Golden Square", "start": true } },
  "npcs":      { "okafor": { "name": "Mrs Okafor", "location": "broad_street_pub", "dialog": "okafor_interview" } },
  "items":     { "coin": { "name": "A shilling", "initial": 1 } },
  "spots":     { "golden_square_cup": { "location": "golden_square", "clues": ["metal_cup"] } },
  "clues":     { "metal_cup": { "name": "Metallic smell on his cup", "text": "...", "tag": "how", "source": "spot:golden_square_cup" } },
  "facts":     { "not_cholera": { "name": "Poisoned, not cholera" }, "has_coin": { "name": "...", "initial": true } },
  "deductions":  [ { "id": "d_not_cholera", "requires": ["clue:no_pump_water", "clue:metal_cup", "clue:quick_death"], "yields": "fact:not_cholera" } ],
  "accusations": [ { "id": "accuse_slade", "suspect": "slade", "requires": ["fact:not_cholera", "fact:motive"], "correct": true } ],
  "gates": { "locations": { "riverfront": ["fact:wharf_known"] }, "npcs": { "finn": ["item:coin"] } }
}
```

- References are `kind:id` strings: `clue:`, `fact:`, `item:`, `flag:`; a leading `!` negates in conditions. Deductions and accusations require only `clue:` and `fact:` refs; gates and spot `requires` may also use `item:` and `flag:`.
- `clues`, `facts`, `items`, `locations`, `npcs` and `spots` are maps keyed by id. `deductions` and `accusations` are arrays with `id`.
- `source` on a clue is `spot:<id>` or `dialog:<id>`, or an array of both. A spot's `clues` list and a clue's `spot:` source are merged.
- An NPC's `dialog` names the dialog/v1 file(s) the NPC runs. A dialog that is not supplied to the call is modelled as "talking to the NPC yields the clues whose source names that dialog".

### Compatibility with the genre demo case

The field names are the ones in `templates/genres/mystery-action-3d/data/cases/demo_case.json` (`clues`/`facts` maps with `name`, `source`, `initial`; `deductions` with `requires`/`yields`; `accusations` with `suspect`/`requires`/`correct`; `gates.locations`/`gates.npcs`). `locations`, `npcs`, `spots`, `items`, `start` and `composure` are new and optional, so the demo still passes the schema. It does not pass the semantic rules: its `spot:golden_square_cup` names no spot (there is no `spots` section) and both of its gating facts have a single route. Add a `spots` section and a second deduction per gating fact to bring it up to date.

## Rules and error codes

| Code | Severity | Meaning |
|---|---|---|
| `SCHEMA` | error | does not match the schema (returned as `BAD_INPUT`) |
| `BAD_REF`, `DUP_ID` | error | an id that does not exist (including a `spot:` source naming no spot), or a duplicate deduction/accusation id |
| `CYCLE` | error | facts that derive each other through deductions (`fact:a -> fact:b -> fact:a`), or a deduction requiring its own result |
| `ORPHAN_CLUE` | error | a clue that no clue spot holds and no dialog reveals |
| `SOURCE_MISMATCH` | error | a clue says `dialog:X`, dialog X was supplied, and X never reveals it |
| `UNKNOWN_CLUE` | error | a supplied dialog reveals a clue the case does not have |
| `NO_ROUTE`, `SINGLE_ROUTE` | error | a gating fact with 0 or 1 independent routes |
| `UNREACHABLE_ACCUSATION` | error | an accusation whose requirements can never all hold |
| `NO_CORRECT_ACCUSATION` | error | no accusation has `correct: true` |
| `UNVERIFIED_SOURCE` | warning | a `dialog:` source whose dialog was not supplied; taken on trust |
| `BOTTLENECK_CLUE` | warning | every route to a gating fact needs one clue that has only one source |
| `INPUT_COUNT` | warning | a deduction with fewer than 2 or more than 3 inputs (spec: link 2-3) |
| `UNREACHABLE_LOCATION`, `UNREACHABLE_CLUE`, `UNUSED_CLUE`, `NO_SPEAKER`, `NO_LOCATIONS`, `YIELDS_INITIAL`, `ID_CLASH`, `ROUTES_TRUNCATED` | warning | as named |

### Gating facts

A fact is *gating* when it appears in `gates.locations`, `gates.npcs` or any accusation's `requires`, and is not `initial`.

### Independent routes (precise definition)

A **derivation** of a fact is a set of base tokens that is enough to prove it:

- a clue `c` has exactly one derivation, `{c}`;
- an `initial` fact has the empty derivation `{}`;
- a fact set by an `effects` entry in a supplied dialog has the derivation `{dialog:<id>}`;
- for a deduction `d` that yields fact `f` with requirements `r1..rn`, every union `D1 ∪ ... ∪ Dn`, with each `Di` a derivation of `ri`, is a derivation of `f`.

A derivation is **minimal** when no other derivation of the same fact is a strict subset of it. Two derivations are **independent** when neither clue set is a subset of the other. The minimal derivations of a fact are pairwise independent by construction, so **the number of independent routes to a fact is the number of its minimal derivations**. The rule is: every gating fact has at least 2.

So `{a, b}` and `{a, b, c}` are one route (the second just adds a clue). `{a, b}` and `{b, c}` are two routes, even though they share `b`. When a shared clue appears in every route and has a single source, `BOTTLENECK_CLUE` warns: losing that one spot or line would lose the fact. Give it a second source (another spot or dialog) or route around it.

Routes are computed as a least fixpoint over the deduction graph, so they stay finite even when there is a cycle (which is reported separately). At most 32 minimal routes are kept per fact.

Routes look only at clues, not at how you reach them. Access is checked separately by reachability.

### Reachability

Starting from the initial facts and items, repeat until nothing changes:

1. a location is open when its gate refs all hold (no `locations` section: everything is open);
2. every clue spot in an open location (whose `requires` hold) gives its clues;
3. every NPC in an open location whose gate holds is talked to: a supplied dialog is walked over every branch whose `if` and `present` hold, collecting `reveals` and `effects`; a dialog that was not supplied gives the clues sourced to it;
4. every deduction whose requirements hold yields its fact.

Removals (`item:-coin`) are ignored here, so this is an over-approximation: "obtainable on some playthrough". Each accusation must be reachable in that closure. `mystery.simulate` covers the non-monotone part.

## The simulator

Each seed runs one bot (mulberry32 RNG, so a seed always gives the same run). One step is one action:

- `move:<location>` to any other open location,
- `examine:<spot>` in the current location,
- `talk:<npc>`: one conversation, choosing among open choices at random and taking a `press` half the time; effects such as `item:-coin` are applied for real,
- `deduce:<id>`: always taken when the bot holds every input; with one input missing it may guess, which is a wrong link (composure -1),
- `accuse:<id>` when its requirements hold; a wrong accusation costs composure; the correct one ends the run solved.

The bot prefers actions it has not done yet (`focus`, default 0.85) and talks to each NPC up to `talkRepeats` times (default 2) before that counts as stale. Composure never ends a run (spec: no game over); it is reported.

After every action the simulator recomputes the reachability closure from the bot's actual state:

- **dead end**: an action after which some clue or fact that was obtainable no longer is (for example, spending the only coin on Mrs Okafor means Finn will never trade). The case may still be solvable. Dead ends are grouped by action and lost items, with the seeds that hit them.
- **soft-lock**: an action after which no correct accusation is reachable any more (`solution_unreachable`), the bot has no action left (`no_actions`), or the case was unsolvable from the start (`unsolvable_from_start`).
- **timeout**: `maxSteps` (default 400) reached without solving.

`mystery.simulate` returns `ok: false` (`TASK_FAILED`) on any soft-lock or when no seed solves. `minSteps`/`maxSteps` are over solved runs. Pass `full: true` to get each run's action trail.

## Workflow

1. Draft clues with one physical source each, then the facts the player must prove.
2. Write two deductions for every fact that gates a location, an NPC or an accusation, using different clues.
3. `mystery.validate` with the dialogs you have; fix errors, read the warnings.
4. `mystery.simulate {seeds: 50}`; every dead end should be survivable, and no soft-locks.

Skill: `skills/mystery-case-design.md`.
