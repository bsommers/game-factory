# fighter2d (spec v4)

Deterministic one-on-one versus fighting engine for the `fighter-2.5d` genre: 3D (or 2D) characters fight on a single plane. Reference
implementation: `templates/web-project/src/lib/fighter2d.js` (CPU: `fighter-cpu.js`). Pure, zero deps, fixed step `DT = 1/60`, all state
plain JSON (`clone()` = deep copy), no `Date` / `Math.random` / DOM; chance rolls use a mulberry32 state stored in the match (`st.rng`,
seeded from `seed`). Schema for a fighter: `spec/v4/schemas/fighter2d.schema.json`. Examples: `spec/v4/examples/fighter2d/{brawler,zoner,duel}.json`.
Factory capabilities: `fighter.validate`, `fighter.simulate`. Reference game: `super-mamsclub-fighter` (`examples/super-mamsclub-fighter/`).

Everything below is what the reference code does; the code wins on any disagreement (file an issue and fix this page).

## Units and world
- Frames are integers at 60 Hz; speeds are cm/frame, gravity cm/frame². **1 unit = 1 cm**, `x` along the stage, **`y` up**, ground `y = 0`.
- Walls at `x = ±stage.halfWidth` (default 700). Fighters never overlap: pushboxes `{w, h, crouchH}` are pushed apart. The gap between
  fighters is clamped to `stage.maxGap` (default 520) so a camera can keep both in view.
- Round start: P1 at `x = -150` facing right (`face = 1`), P2 at `+150` facing left. Grounded fighters that are not attacking turn to face
  the opponent.
- Rects `{x, y, w, h}` (hitboxes, hurtboxes) are relative to the feet: `(x, y)` is the near-bottom corner, `x` measured along facing
  (so `x:-35, w:70` is centred). World rect: `x0 = face > 0 ? fx + x : fx - x - w`.

## API
```
createMatch({ seed = 1, fighters: [defA, defB], stage: {halfWidth, maxGap}, rounds = 2 /*wins needed*/, roundTime = 99 /*s, 0 = none*/,
              introFrames = 90, bus = null /*{emit(type, payload)}*/ })
  -> { update(dt, [inA, inB]), snapshot(), clone() /*events off*/, t, ticks, outcome, state /*internals, read-only*/, defs }
parseMotion(history, face, charge?, end?) -> motion keys     numpad(x, y, face) -> 1..9     parseCommand('236P') -> {motion, button, mask}
validateFighterDef(def, {poses = POSES}) -> {errors, warnings}     allMoves(def)     moveTotal(mv)     moveStrength(mv, isSuper)
frameDataTable(def) -> rows     frameDataMarkdown(def) -> markdown     constants: DT, BUTTONS, LEVELS, STATES, BASE_ANIMS, POSES, MOTIONS, TUNE
fighter-cpu: createCpu({ level: 1..8|'bot', seed, roster, state? }) -> { next(snapshot, me) -> input, getState(), level, profile }
             playCpuMatch({ defs, seed, levels, maxSeconds }) / winMatrix(defs, { seeds, level, maxSeconds, bar })
```
`createMatch` deep-copies and validates both defs (throws on errors). `update` ignores `dt` beyond advancing one tick (callers step at 60 Hz).

## Input
Per player per tick, the **held** state: `{ x: -1|0|1, y: -1|0|1 /*+1 = up*/, lp, mp, hp, lk, mk, hk }` (booleans; `null` = neutral).
The engine edge-detects presses, keeps a `TUNE.historyLen` (45) frame history per player and converts directions to numpad notation
relative to facing (6 = toward the opponent, 4 = back, 2 = down, 8 = up). Presses stay usable for `TUNE.pressBuffer` (4) frames and are
buffered through hitstop. Simultaneous presses: the heavier button wins, punches before kicks at equal strength.

### Motions (`MOTIONS`, matched highest priority first)
| key | sequence | window | prio |
|---|---|---|---|
| `236236` | 2 6 2 6 | 30 | 9 |
| `41236` / `63214` | 4 2 6 / 6 2 4 | 24 | 8 |
| `623` | 6 2 3 | 18 | 7 |
| `236` / `214` | 2 6 / 2 4 | 15 | 6 |
| `22` | 2, (4-9), 2 | 16 | 5 |
| `[4]6` / `[2]8` | hold back / down `TUNE.chargeFrames` (45), then 6 / 7-8-9 | charge kept `chargeMemory` (10) frames | 4 |
Required directions form a subsequence of the history inside the window; diagonals are optional (a keyboard roll 2,5,6 is a 236);
the last direction must be inside the final `finalDirWindow` (8) frames. A command is `<motion><button>`: `P`/`K` = any punch/kick,
or a specific `LP|MP|HP|LK|MK|HK` (regex `^(\[4\]6|\[2\]8|236236|41236|63214|623|236|214|22)(P|K|LP|MP|HP|LK|MK|HK)$`).

## Fighter definition (the JSON in the schema)
```
{ id, name, style?, health, walkF, walkB, jumpV, jumpH, gravity, weight, stunMax?, pushbox:{w, h, crouchH},
  hurtbox:{ stand:[rect], crouch:[rect], air:[rect] },
  normals:{ stand:{lp,mp,hp,lk,mk,hk}, crouch:{...}, air:{...} },          // 18 moves, all required
  specials:[{ command:'236P', move }], super?:{ command:'236236P', move }, throw:{ range, damage, pose } , ...presentation keys }
move = { id (unique per fighter), name?, pose (POSES vocabulary), startup >= 1, active >= 1, recovery >= 0, damage, chip, hitstun, blockstun,
  level:'high'|'mid'|'low'|'overhead', pushback, cancel:'special'|'super'|null, meterGain, hitbox? (required unless projectile/grab),
  hits? (1..active), knockdown?, launch?{vx,vy}, motion?[{from,to,vx,vy}], invuln?[from,to], projectile?{speed,life,w,h,y,kind,x?,vy?,gravity?,hits?},
  grab?{range,damage,hold?}, air? (air-only special), strength?, stun?, variance?, hitstop? }
```
Presentation keys (`title`, `bio`, `color`, `model`, `height`, `home`, `unlock`, ...) are allowed and ignored by the engine.
`validateFighterDef` adds the semantic checks the schema cannot express: pose names in the vocabulary (pass `{poses}` for a custom one,
`null` to skip), command syntax, hitbox presence, `hits <= active`, unique move ids; warnings for damage > 450 and startup > 40.

## Frame data
A move's frame counter is 1 on the tick it starts. Startup = frames `1..startup`, active = `startup+1..startup+active`, recovery = the next
`recovery` frames; the fighter is actionable on the tick after frame `startup+active+recovery`. Advantage on hit / block for a hit on the
first active frame = `hitstun|blockstun - active - recovery` (hitstop excluded; `frameDataTable` prints it, `KD` for knockdown/launch).
While active, an attacker's hurtbox gains an 80 %-wide copy of its hitbox (whiffs are punishable).

## Rules
- **Block**: hold back (4) or down-back (1) while idle/walking/crouching/blocking on the ground. Holding back near an attack (`proximityGuard`, 260) enters the
  guard. Overheads must be stand-blocked, lows crouch-blocked, high and mid either way. Blocked hits deal `chip`. Air fighters cannot block.
- **Throws**: `6`/`4` + `hp` within `throw.range` (pushbox edge to edge) of a grounded, throwable opponent; unblockable; tech by pressing
  `lp+lk` within `TUNE.throwTech` (7) frames. Command grabs are moves with `grab`.
- **Hitstop** `TUNE.hitstop` light 6 / medium 8 / heavy 10 / super 12 frames by `moveStrength` (damage >= 85 heavy, >= 50 medium); a super
  freezes `superFreeze` (15) frames on activation.
- **Combos and scaling**: damage x `comboScale` `[1, 1, .8, .7, .6, .5, .4, .3]`, min 0.3. A combo ends when the defender is actionable.
  Juggles capped at `juggleMax` (3). Normals cancel into specials (`cancel:'special'`) or supers (`'super'`) on hit or block.
- **Knockdown**: `knockdownFrames` (26) + `getupFrames` (40), invulnerable throughout. **Stun**: hits fill a stun meter (`stunMax`, default
  500) that decays after `stunDecayDelay` (45) frames; full = `dizzyFrames` (120) dizzy.
- **Meter** 0..1000: attacker gains `meterGain` on hit (defender 40 %), 50 % on block (defender 25 %), 25 % on whiff; a super costs 1000.
- **Projectiles** spawn on frame `startup+1` at `x = 50` (or `projectile.x`) along facing, move `speed` per frame for `life` frames;
  opposing projectiles cancel each other. One projectile per player on screen: a projectile special does not come out while the
  previous one lives.
- **Rounds**: `introFrames` then `fight`; a round ends at KO or timeout (higher health fraction wins; equal = draw, both score unless that
  would end the match on a draw, then the next round is sudden death). The match ends when a side has `rounds` wins
  (`outcome = {winner: 0|1|null, reason: 'ko'|'time'|'draw'}`).

## Step order (one `update`)
1. `t += DT`, `ticks++`; read inputs (edge detect, history, charge) for both players, buffering during hitstop; if `hitstop > 0`: decrement and stop.
2. Intro countdown (emit `fight` when done) or round timer (emit `timeUp` and end the round at 0).
3. For each fighter in side order: `think` (facing, new moves, specials/supers/throws, movement), then `advance` (move frames, motion
   segments, projectile spawn, gravity, landing, state timers).
4. `resolveSpace`: push apart, walls, `maxGap`.
5. During `fight`: collect hits (hitbox vs hurtbox overlaps), apply them (block/hit, damage scaling, stun, meter, hitstop, knockdown/launch);
   step projectiles; resolve throws and techs.
6. Combo resets, stun decay; KO check (`ko` then `roundEnd`); round-end win/lose poses and the next round or `matchEnd`.

## Snapshot (binding for views and HUDs)
```
{ t, ticks, phase:'intro'|'fight'|'roundEnd'|'matchEnd', round, timer /*whole seconds; 99 when untimed*/, wins:[a,b], hitstop,
  fighters:[{ id, x, y, face, vx, vy, hp, maxHp, meter, stun, combo /*hits the opponent has landed in the current combo*/, state, anim,
              animFrame, animLen, blocking, crouching, airborne, invuln, flash /*frames since last hit, capped 999*/ }],
  projectiles:[{ owner, x, y, face, kind, age }], outcome:null|{winner, reason} }
```
`state` is one of `STATES`: `idle walkF walkB crouch jumpSquat air attack block hitstun knockdown getup throw thrown dizzy ko win lose intro`.
`anim` is a base anim (`BASE_ANIMS`: `idle walk walkBack crouch jump block crouchBlock hitHigh hitLow airHit knockdown getup dizzy ko win
lose intro throw thrown`) or the current move's `pose` (`POSES`: `jab straight hook uppercut lowKick midKick highKick roundhouse sweep
crouchJab crouchPunch crouchKick airPunch airKick divekick projectile spinAttack risingAttack dashAttack headbutt slam grab super taunt`).
`animFrame / animLen` is the progress a view samples a pose at (`tools/web/3d/pose-lib`: `samplePose(anim, animFrame / animLen)`).

## Bus events (`bus.emit(type, payload)`)
`roundStart{round}`, `fight{}`, `hit{attacker, defender, x, y, damage, blocked, strength:'light'|'medium'|'heavy'|'super', combo}`,
`whiff{fighter, move}`, `special{fighter, move}`, `super{fighter}`, `projectile{owner, kind}`, `throw{fighter}`, `tech{}`, `jump{fighter}`,
`land{fighter}`, `knockdown{fighter}`, `dizzy{fighter}`, `ko{loser}`, `timeUp{}`, `roundEnd{winner, reason}`, `matchEnd{winner}`.
Fighters are referenced by side (0 | 1). `clone()` has no bus.

## CPU (`fighter-cpu.js`)
`createCpu({level, seed, roster})` reads only the public snapshot plus the static defs (`roster` = `{id: def}` or `id => def`). It
perceives the opponent through a reaction delay of `(9 - level) * 3` frames, blocks on reaction (by the attack's guard level), anti-airs,
punishes recovery, hit-confirms cancels, spaces with pokes and specials, and types every special out as a motion frame by frame through
the same parser as a human. Its own mulberry32 state; `getState()` / `{state}` clone it. `def.style` (`zoner`, `archer`, `charge`,
`grappler`, `aerial`, `unpredictable`, others = all-rounder) biases its neutral game. Level `'bot'` is a superhuman autopilot profile.

## Gates a game should keep
Engine unit tests (motion parser, frame data, block/throw/combo rules, rounds/timer/draw, determinism + clone: same seed and inputs ->
identical snapshots), `fighter.validate` over the roster, CPU-vs-CPU balance (`fighter.simulate` or `tools/fighter-balance.mjs`: no
pairing beyond 75/25), botplay of each ladder match, and `tools/fighter-frame-data.mjs --check` for the frame-data doc.
