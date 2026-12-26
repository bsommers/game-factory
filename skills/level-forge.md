---
name: level-forge
description: Make, check and approve levels for any 2D side-view game: write a small adapter, then draft, check, repair, show and let a person approve; or generate seeded levels without a model.
triggers: [level forge, remix level, new level from parts, level checker, playable level, seeded levels, llm level design, level adapter]
needs: [Node 22+, a level forge adapter in the game]
outputs: [tools/level-forge.adapter.mjs, levels/drafts/*.json, levels/*.json]
model: sonnet
cost: medium
capabilities: [levelforge.check, levelforge.kit, levelforge.finish, levelforge.seed, levelforge.new, levelforge.approve]
---
# level-forge

## When to use
Someone wants a new level, scene or area made from a 2D side-view game's existing parts, from a description or at random; wants levels checked for playability; or wants to give a game that ability. A model or a generator drafts; code decides.

## Steps
1. No adapter yet? Write `tools/level-forge.adapter.mjs` in the game (contract: `docs/LEVEL-FORGE.md`; example: `test/fixtures/level-forge-cavern/`). It gives the schema, physics, `view(def)`, rule limits, the kit and bots that drive the game's own sim. Never copy game rules into it that the game already exports. Prove it: every shipped level passes `levelforge.check`, and a broken one fails for its own reason.
2. `levelforge.kit`: read the parts, rules and draft format. Use only those.
3. Write a draft inside the project (not in the approved folder) and run `levelforge.finish`. Fix what the messages say and keep what was asked for. After 3 failures stop and say which part of the request does not fit.
4. Look at it in the running game or in screenshots (`headless-gpu-screenshots`). The checker cannot see.
5. Hand it over: what is in it, what could not be done, how to play it.
6. Only a person approves. Run `levelforge.approve {file, by}` only after they have played that level and said yes, with their name, never yours.

## Other ways to draft
- `levelforge.seed {seed, count, options}`: no model; the same seed gives the same level.
- `levelforge.new {brief}`: Claude Code drafts without tools, code checks and it repairs (up to `tries`). It spends the user's Claude usage: without `yes:true` it only shows the plan. Inside a session, prefer steps 2 to 4.

## Gotchas
- Never weaken the checker to get a level through: not the rules, limits, `rules.off`, the schema, the kit or the bots. If a rule looks wrong, say so and leave it to the person.
- The adapter is project code and is executed. Only run the forge on a project you trust.
- A game with no `required` bot, or an enabled rule without its limit, is refused on purpose.

## Verification
`levelforge.check` is ok on the game's own levels and on the new one; a person has played anything approved.
