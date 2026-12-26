# Learnings from The Emmaus Trail (trail-survival sim, zero-dep TypeScript web game, 4 eras x 4 routes, 11 bosses)

Built outside the factory: the web template is plain JavaScript, and this game wanted strict TypeScript, a headless rules engine and an installable (PWA) build. It reused only the shared screenshot, server and PNG tools. Built by a swarm: one contract file, ten parallel build agents, then one integration agent and one fresh-eyes reviewer. Format: **what happened -> rule**.

## Swarm and contract

- **One contract file made ten agents fit first time.** Every type crossing a module boundary lived in `src/core/types.ts`; modules imported only it. The whole-project typecheck passed on the first run after all ten agents finished -> write the contract before spawning anyone, and forbid module-to-module imports.
- **Closed id lists let content agents work blind.** Ailment, boss, landmark, sound and lexicon ids were string unions in the contract, so the events agent could reference an ailment the ailments agent had not written yet -> put every cross-referenced id in a union, not in prose.
- **An id nobody consumes survives the typecheck.** One landmark id was in the union and in a route but never drawn; two story flags were set and never read -> test that each id and each flag has both a producer and a consumer.
- **Model by job.** Cheap model for repo surveys, mid model for content and for each module, the strongest only for the rules engine; integration and review went to fresh mid-model agents -> the expensive model writes the one part where rules interact, nothing else.
- **The orchestrator's context is the scarce resource.** It filled up while ten reports came back -> ask agents for ten-line reports, keep a checkpoint file on disk, and hand integration and review to fresh agents instead of doing them in the main session.
- **Two sessions shared one checkout.** A folder this session created was removed by the other one, and both committed to the same branch -> commit with an explicit pathspec (`git commit -- <game>/`), never `git add -A`, and keep each session's checkpoint inside its own game folder.

## Engine and interface

- **Headless engine, declarative view.** The engine exposes `view()` and `act(action)` and returns plain data (lines, choices, meters, scene spec); the DOM layer only renders it -> the balance bot, the unit tests and the browser smoke test all drive the same two calls.
- **Expose the engine handle to the page for smoke tests.** A `window` hook with `view` and `act`, plus an `?auto=1` flag, let headless Chrome play from title to an ending -> build this in from the start, not after the interface exists.
- **Era as data, not code.** Each era is a lexicon (18 keys), a currency, a theme and a few rule multipliers; event text uses `[key]` placeholders -> one set of 104 events reads correctly in four eras, and a content test checks that every era defines every key.
- **Rule multipliers must reach derived numbers.** A slow era shortened each day's travel but the deadline stayed fixed, so the era was unwinnable -> anything derived from a tuned value (deadline from speed) is computed, never stored per route.

## Balance

- **Write the bot before tuning.** Three bots (sensible, careless, expert) over 1000 seeded runs per route showed the sensible bot arriving on time in 8 to 18 percent of runs, and about 0 in slow eras; hand play had not shown it -> tune against a bot report, per era and per route, not against the default era only.
- **Give the careless bot a target too.** It should lose every time, and it did (wiped out near day 15) -> a floor for bad play is as much a balance check as a ceiling for good play.
- **Seeded RNG everywhere.** One small generator passed into the engine; `?seed=` in the URL -> every bug report and every balance number is reproducible.

## Checks that lie

- **A check that cannot run must not print OK.** The typecheck wrapper filtered compiler output by path and printed "OK" when no compiler was installed; several agents reported green on nothing -> exit with a distinct code and say "nothing was checked".
- **Say which machine ran the check.** The build host dropped in and out, and agents fell back to local runs without saying so -> the wrapper prints where it ran, and reports repeat it.
- **Shared ssh connections need a short socket path.** A control socket under a path with `..` in it exceeded the Unix socket limit -> resolve the path first and enable connection sharing only when it fits.

## What only the browser run found

- **Play to an ending at three sizes** (390x844, 844x390, 1280x720). Phone landscape squeezed hotel cards under the buttons, and some scenes stood the party on open water -> a smoke run that visits every screen type at each size, with screenshots kept.
- **Read the pixel font in a screenshot.** Two glyphs were mistaken for each other at small sizes -> render a sample of all glyphs once and look at it.
- **Input bugs need a second reader.** The fresh reviewer, given the spec and the code but not the builders' notes, found: the second tap of a double tap answering the next screen, a minigame capturing keys meant for the settings sheet, a minigame timer running under that sheet, and audio that never unlocked on iPhone (listen for `touchend` and `click`, not only `pointerdown`) -> review interaction paths separately from rules.
- **State bugs hide in "win after the fact" paths.** Winning a booking dispute after the money was spent still gave the room; a pilgrim who died mid-confrontation was still named in the next round; a save with missing fields was offered as Continue -> test each reward path with the resource already gone, and validate a save before offering it.

## Packaging

- **Node 22.18 runs `.ts` directly** with `erasableSyntaxOnly`, so tests and tools need no build step; esbuild is the only build dependency and nothing ships at runtime.
- **A cache-first service worker shows a new deploy on the second open.** The build stamps the cache name with a build id -> say so in the README, or add an update prompt.
- **Keep the originality rule in every agent brief.** No existing game, company, product or hotel chain named or imitated; the reviewer checks text for lines that echo a known game -> one line was flagged this way and left for the owner to decide.
