# Dialog trees (`dialog/v1`)

Branching conversations for investigation games: interviews with press and present, conditions on what the player knows, clue reveals into a casebook, camera and gesture hints for a dialog director, voice-line keys and barks. Schema: `spec/v4/schemas/dialog.schema.json`. Library: `factory-core/dialog/dialog.mjs` (pure, deterministic). Example: `spec/v4/examples/dialog/okafor_interview.dialog.json` with the case subset `the_water_is_clean.case.json`. Skill: `skills/dialog-trees.md`.

## Format

```json
{
  "schema": "dialog/v1",
  "id": "okafor_interview",
  "speakers": { "clara": { "name": "Clara" }, "okafor": { "name": "Mrs Okafor" } },
  "start": "n1",
  "nodes": {
    "n1": { "speaker": "okafor", "text": "You're not police, and you're not drinking. So what are you?",
            "shot": "two_shot", "anim": "arms_crossed", "next": "c1" },
    "c1": { "choices": [
      { "text": "A friend of Mr Pell's sister.", "next": "n2" },
      { "text": "A writer. Paying.", "if": "item:coin", "effects": ["item:-coin"], "next": "n2" },
      { "text": "[Present] The metal cup.", "present": "clue:metal_cup", "next": "n2" }
    ] },
    "n2": { "speaker": "okafor", "text": "He sat with a gentleman. Good coat, worn cuffs.",
            "reveals": ["clue:shabby_gentleman"], "press": "n2p", "next": "end" },
    "n2p": { "speaker": "okafor", "text": "...paid in new coin.", "reveals": ["clue:new_coins"], "next": "end" }
  },
  "barks": { "idle": ["Mind the step."] }
}
```

| Field | Where | Meaning |
|---|---|---|
| `schema`, `id`, `speakers`, `start`, `nodes` | top | required. Ids are `[a-z0-9_]+`; `end` is reserved. Optional `title`, `case` (case id), `notes`, `barks`. |
| `speaker`, `text`, `next` | line node | `next` is a node id or `"end"`. Every line needs one. |
| `choices[]` | choice node | `{text, next, if?, effects?, present?, notes?}`. A choice node has no `next`. A node may have both `text` and `choices` (the line is shown, then the choices). |
| `if` | line, choice | one condition: `fact:x`, `clue:x`, `item:x`, `flag:x`; leading `!` negates. A false `if` hides a choice; on a line it skips the line (no reveals, no effects) and follows `next`. |
| `effects[]` | line, choice | `fact:x`, `clue:x`, `item:x` / `item:-x` (add or remove one), `flag:x`, `composure:-1` / `composure:+1`; `+` is accepted on any id (`fact:+x`). Line effects apply when the line is shown, choice effects when it is chosen. |
| `reveals[]` | line | `clue:x` written to the casebook with source `dialog`. |
| `press` | line | node reached by pressing the statement. |
| `present` | choice | `clue:x`: the choice is offered only while the clue is held. Nothing is consumed. |
| `present` | line | `{ "clue:x": "node" }`: presenting that clue against the statement jumps to the node. |
| `shot`, `anim` | line | camera (`two_shot`, `ots_reverse`, `push_in`, ...) and gesture hints for the director. |
| `notes` | anywhere | writer notes; never put them in `text`. |

Lines, choice texts and barks are at most 200 characters. Keys for voice and localisation: `<dialogId>.<nodeId>` (lines, also the voice file key), `<dialogId>.<nodeId>.<i>` (choices), `<dialogId>.barks.<key>.<i>` (barks).

## Capabilities

| Capability | Risk | What it does |
|---|---|---|
| `dialog.validate {file\|dialog, case?}` | read | schema; dangling `next` / `press` / `present` / choice targets; unreachable nodes; choices together with `next`; lines without `next` (missing `end`); no path to `end`; unknown speakers; lines over 200 characters; with `case` (mystery/v1 object or path), unknown clue and fact ids. |
| `dialog.simulate {file\|dialog, case?, facts?, clues?, items?, flags?, composure?, requireClues?, maxPaths?}` | read | explores every reachable (node, casebook state) pair with the runtime rules, then lists up to `maxPaths` concrete paths (`end`, `loop`, `dead_end`). Reports `reachableReveals`, `factsSet`, `deadEnds`, `unavailableChoices`, `unvisitedNodes`, `endReachable` and `missingClues` (clues the case sources from this dialog, `source: "dialog:<id>"` or `{source: "dialog", dialog: "<id>"}`, plus `requireClues`). Case facts with `initial: true` are added to the start state. |
| `dialog.graph {file\|dialog}` | read | Mermaid flowchart: line nodes with speaker, text, `if` and reveals; choice nodes as diamonds; numbered choice edges with their conditions; dotted press and present edges. |
| `dialog.export {file\|dialog, format: csv\|po, lang?, out?}` | write | CSV columns `key, kind, speaker, voice, text, translation, notes`, or a PO template with `msgctxt` = key. Returns the content; `out` writes it inside the project. |
| `dialog.import {file\|dialog, format, table\|tablePath, out?}` | write | merges non-empty translations by key. Reports `applied`, `stale` (source text changed since export), `unknownKeys`, `untranslated`; re-validates and refuses to write a dialog that breaks a rule. |

```sh
bin/factory call dialog.validate '{"file":"game/data/dialog/okafor_interview.dialog.json","case":"game/data/cases/the_water_is_clean.json"}'
bin/factory call dialog.simulate '{"file":"game/data/dialog/okafor_interview.dialog.json","clues":["metal_cup"],"items":{"coin":1}}'
bin/factory call dialog.export '{"file":"game/data/dialog/okafor_interview.dialog.json","format":"po","lang":"fr","out":"loc/okafor.fr.po"}'
```

## Runtime

A Godot runner (`DialogRunner` autoload) follows the same rules: `Casebook.check(if)`, `Casebook.apply_effect(effect)`, `Casebook.add_clue(id, "dialog")` for reveals, and signals `dialog_line(dialog_id, node_id, speaker, text, shot, anim)` / `dialog_choices` / `dialog_ended` for the UI and camera director. Keep `dialog.simulate` and the runtime in step: the test vectors in `test/fixtures/dialog/` are the reference.

## Writing tips
- Give every hub one unconditional exit ("That's all for now."), or the simulator reports a dead end once the gated choices close.
- Hide a hub question after it is asked with `if: "!flag:asked_x"` plus `effects: ["flag:asked_x"]`, or switch its wording on the clue it reveals (`!clue:x` / `clue:x`).
- Simulate from the start states players really reach: an empty casebook, after the key examine, with and without the item.
