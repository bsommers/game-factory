---
name: dialog-trees
description: Write, check and localise branching dialog/v1 conversations (interviews with press and present, conditions on casebook facts, clue reveals, barks); validate against the case, simulate every path, review as Mermaid, export CSV/PO for voice and translation.
triggers: [dialog, dialogue, dialog tree, conversation, interview, branching dialog, npc dialog, barks, press, present evidence, voice script, localisation, localization, translation, po file, dialog/v1]
needs: [Node 22+]
outputs: [data/dialog/*.dialog.json, loc/*.csv, loc/*.po]
model: sonnet
cost: low
capabilities: [dialog.validate, dialog.simulate, dialog.graph, dialog.export, dialog.import]
---
# dialog-trees

## When to use
You are writing or reviewing NPC conversations in the `dialog/v1` format (docs/DIALOG.md): line nodes, choice nodes, `if` conditions on facts/clues/items/flags, `effects`, `reveals` that write clues to a casebook, `press` and `present`, camera (`shot`) and gesture (`anim`) hints, and barks.

## Steps
1. Draft `data/dialog/<id>.dialog.json` (schema `spec/v4/schemas/dialog.schema.json`). Keep writer notes in `notes`, never in `text`; every line under 200 characters; every line ends in `next` (a node or `"end"`).
2. `dialog.validate {file, case}`: pass the mystery/v1 case so unknown clue and fact ids fail. Fix dangling targets, unreachable nodes, choice nodes with `next`, and missing ends.
3. `dialog.simulate {file, case, facts?, clues?, items?}` from the start states players can really have (empty casebook, after the key examine, with and without a coin). Check `reachableReveals`, `missingClues` (case clues sourced from this dialog), `deadEnds` and `unavailableChoices`.
4. `dialog.graph {file}` and paste the Mermaid into the PR for review.
5. `dialog.export {file, format:"csv"}` for the voice script (keys `<dialogId>.<nodeId>`), `format:"po"` for translators; `dialog.import {file, tablePath, format, out}` merges translations back.

## Gotchas
- `if` takes one condition (`fact:x`, `clue:x`, `item:x`, `flag:x`, `!` negates); chain nodes for AND. On a line node, a false `if` skips the line (no reveals or effects) and follows `next`.
- Give every hub (choice node) one unconditional exit, or `dialog.simulate` reports a dead end once the gated choices close.
- `present` consumes nothing. A choice with `present` is offered only while the clue is held; a line node's `present` map lets the player answer a statement with evidence.
- `end` is reserved; it is not a node id.
- Imported translations are re-validated; one over 200 characters blocks the write.

## Verification
dialog.validate valid with the case; dialog.simulate shows no dead ends, `missingClues` empty and `endReachable` true for each start state; the runtime's headless dialog tests pass.
