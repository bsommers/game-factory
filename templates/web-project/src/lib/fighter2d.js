// fighter2d: deterministic 2D one-on-one versus fighting engine (the "fighter-2.5d" genre core). Pure JS, zero deps, 60 Hz.
// Units: 1 unit = 1 cm, x along the stage, y up, ground y = 0. Everything is counted in frames. No Date / Math.random / DOM:
// chance rolls use a mulberry32 state stored in the match state (st.rng). All match state is plain JSON (clone = deep copy).
//
//   createMatch({ seed, fighters:[defA, defB], stage:{halfWidth, maxGap}, rounds = 2, roundTime = 99, introFrames = 90, bus })
//     -> { update(dt, [inA, inB]), snapshot(), clone(), t, ticks, outcome, state /* read-only internals for tools/tests */ }
//   parseMotion(history, face, charge?) -> matched motion keys; MOTIONS; parseCommand('236P'); validateFighterDef(def, {poses})
//   frameDataTable(def) / frameDataMarkdown(def) -> per-move frame data. Contract: spec/v4/fighter2d.md (schema: spec/v4/schemas/fighter2d.schema.json)
//
// Frames: a move's frame counter is 1 on the tick it starts. Startup = frames 1..startup, active = startup+1..startup+active,
// recovery = the next `recovery` frames; the fighter is actionable again on the tick after frame startup+active+recovery.
// Input per player per tick (held state): { x:-1|0|1, y:-1|0|1 (+1 = up), lp, mp, hp, lk, mk, hk }. Directions are converted to
// numpad notation relative to facing (6 = toward the opponent). Hitbox / hurtbox rects {x,y,w,h}: (x,y) is the rect's near-bottom
// corner relative to the feet, x measured along facing (so x:-30,w:60 is centred), y up.

export const DT = 1 / 60;
export const BUTTONS = ['lp', 'mp', 'hp', 'lk', 'mk', 'hk'];
const BIT = { lp: 1, mp: 2, hp: 4, lk: 8, mk: 16, hk: 32 };
const PUNCH = 1 | 2 | 4, KICK = 8 | 16 | 32;
export const LEVELS = ['high', 'mid', 'low', 'overhead'];
export const STATES = ['idle', 'walkF', 'walkB', 'crouch', 'jumpSquat', 'air', 'attack', 'block', 'hitstun', 'knockdown', 'getup',
  'throw', 'thrown', 'dizzy', 'ko', 'win', 'lose', 'intro'];
export const BASE_ANIMS = ['idle', 'walk', 'walkBack', 'crouch', 'jump', 'block', 'crouchBlock', 'hitHigh', 'hitLow', 'airHit',
  'knockdown', 'getup', 'dizzy', 'ko', 'win', 'lose', 'intro', 'throw', 'thrown'];
// Genre pose vocabulary for move poses (a view maps each to keyframes; unknown -> idle).
export const POSES = ['jab', 'straight', 'hook', 'uppercut', 'lowKick', 'midKick', 'highKick', 'roundhouse', 'sweep', 'crouchJab',
  'crouchPunch', 'crouchKick', 'airPunch', 'airKick', 'divekick', 'projectile', 'spinAttack', 'risingAttack', 'dashAttack',
  'headbutt', 'slam', 'grab', 'super', 'taunt'];

export const TUNE = Object.freeze({
  historyLen: 45, pressBuffer: 4, chargeFrames: 45, chargeMemory: 10, finalDirWindow: 8,
  hitstop: { light: 6, medium: 8, heavy: 10, super: 12 }, superFreeze: 15,
  comboScale: [1, 1, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3], minScale: 0.3,
  knockdownFrames: 26, getupFrames: 40, dizzyFrames: 120, stunMax: 500, stunDecayDelay: 45, stunDecay: 3,
  meterMax: 1000, superCost: 1000, throwTech: 7, throwFrames: 24, jumpSquat: 4, slideDecay: 0.85, juggleMax: 3,
  roundEndFrames: 150, winPoseDelay: 50, proximityGuard: 260,
});

// ---------------- rng (mulberry32, state is one uint32) ----------------
export function rngNext(st) {
  st.rng = (st.rng + 0x6d2b79f5) >>> 0;
  let t = st.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r3 = (v) => Math.round(v * 1000) / 1000;
const sgn = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);

// ---------------- motions ----------------
// Each motion: required direction sets in order (a subsequence of the recent history), within `window` frames, the last one seen in
// the final `finalDirWindow` frames. Diagonals are optional (a keyboard roll 2,5,6 still counts as 236), so priority sorts conflicts.
export const MOTIONS = Object.freeze({
  '236236': { seq: [[2], [6], [2], [6]], window: 30, prio: 9 },
  '41236': { seq: [[4], [2], [6]], window: 24, prio: 8 },
  '63214': { seq: [[6], [2], [4]], window: 24, prio: 8 },
  '623': { seq: [[6], [2], [3]], window: 18, prio: 7 },
  '236': { seq: [[2], [6]], window: 15, prio: 6 },
  '214': { seq: [[2], [4]], window: 15, prio: 6 },
  '22': { seq: [[2], [4, 5, 6, 7, 8, 9], [2]], window: 16, prio: 5 },
  '[4]6': { charge: 'b', release: [6], prio: 4 },
  '[2]8': { charge: 'd', release: [7, 8, 9], prio: 4 },
});
const MOTION_KEYS = Object.keys(MOTIONS).sort((a, b) => MOTIONS[b].prio - MOTIONS[a].prio);

/** Numpad direction (1..9) of a raw {x,y} input relative to facing (+1 = facing right). */
export function numpad(x, y, face) {
  const fx = sgn(x) * (face < 0 ? -1 : 1), col = fx < 0 ? 0 : fx > 0 ? 2 : 1;
  return (sgn(y) + 1) * 3 + col + 1;
}

/** Motion keys matched ending at history[end] (default newest). history = [{x,y,p}] oldest -> newest, raw directions. */
export function parseMotion(history, face, charge = null, end = history.length - 1) {
  const out = [];
  if (end < 0) return out;
  for (const key of MOTION_KEYS) {
    const m = MOTIONS[key];
    if (m.charge) {
      if (!charge) continue;
      const ready = m.charge === 'b' ? charge.bReady : charge.dReady;
      const d = numpad(history[end].x, history[end].y, face);
      if (ready && m.release.includes(d)) out.push(key);
      continue;
    }
    // frames recorded during hitstop (h.hs) are examined but do not count against the windows (inputs buffer through hitstop)
    let k = m.seq.length - 1, ok = false, span = 0;
    for (let i = end; i >= 0 && span < m.window; i--) {
      const d = numpad(history[i].x, history[i].y, face);
      if (m.seq[k].includes(d)) {
        if (k === m.seq.length - 1 && span >= TUNE.finalDirWindow) break;
        if (--k < 0) { ok = true; break; }
      }
      if (!history[i].hs) span++;
    }
    if (ok) out.push(key);
  }
  return out;
}

const CMD_RE = /^(\[4\]6|\[2\]8|236236|41236|63214|623|236|214|22)(P|K|LP|MP|HP|LK|MK|HK)$/;
/** '236P' -> { motion:'236', mask } (mask = accepted button bits). null when malformed. */
export function parseCommand(cmd) {
  const m = typeof cmd === 'string' ? cmd.match(CMD_RE) : null;
  if (!m) return null;
  const b = m[2], mask = b === 'P' ? PUNCH : b === 'K' ? KICK : BIT[b.toLowerCase()];
  return { motion: m[1], button: b, mask };
}

// ---------------- validation ----------------
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isRect = (r) => r && isNum(r.x) && isNum(r.y) && isNum(r.w) && isNum(r.h) && r.w > 0 && r.h > 0;
function validateMove(mv, where, poses, errors, warnings) {
  if (!mv || typeof mv !== 'object') { errors.push(`${where}: move missing`); return; }
  if (typeof mv.id !== 'string' || !mv.id) errors.push(`${where}: id`);
  if (typeof mv.pose !== 'string') errors.push(`${where}: pose`);
  else if (poses && !poses.includes(mv.pose)) errors.push(`${where}: pose "${mv.pose}" not in vocabulary`);
  for (const k of ['startup', 'active']) if (!Number.isInteger(mv[k]) || mv[k] < 1) errors.push(`${where}: ${k} must be an integer >= 1`);
  if (!Number.isInteger(mv.recovery) || mv.recovery < 0) errors.push(`${where}: recovery must be an integer >= 0`);
  for (const k of ['damage', 'chip', 'hitstun', 'blockstun', 'pushback', 'meterGain']) if (!isNum(mv[k]) || mv[k] < 0) errors.push(`${where}: ${k} must be a number >= 0`);
  if (!LEVELS.includes(mv.level)) errors.push(`${where}: level must be one of ${LEVELS.join('/')}`);
  if (!(mv.cancel == null || mv.cancel === 'special' || mv.cancel === 'super')) errors.push(`${where}: cancel`);
  if (!mv.projectile && !mv.grab && !isRect(mv.hitbox)) errors.push(`${where}: hitbox {x,y,w,h} required`);
  if (mv.hitbox != null && !isRect(mv.hitbox)) errors.push(`${where}: hitbox malformed`);
  if (mv.projectile) { const p = mv.projectile; if (!isNum(p.speed) || !isNum(p.life) || !isNum(p.w) || !isNum(p.h) || !isNum(p.y) || typeof p.kind !== 'string') errors.push(`${where}: projectile {speed,life,w,h,y,kind}`); }
  if (mv.grab && (!isNum(mv.grab.range) || !isNum(mv.grab.damage))) errors.push(`${where}: grab {range, damage}`);
  if (mv.invuln && !(Array.isArray(mv.invuln) && mv.invuln.length === 2 && mv.invuln.every(Number.isInteger))) errors.push(`${where}: invuln [from,to]`);
  if (mv.motion && !(Array.isArray(mv.motion) && mv.motion.every((s) => Number.isInteger(s.from) && Number.isInteger(s.to)))) errors.push(`${where}: motion [{from,to,vx,vy}]`);
  if (mv.launch && !(isNum(mv.launch.vx) && isNum(mv.launch.vy))) errors.push(`${where}: launch {vx,vy}`);
  if (mv.hits != null && (!Number.isInteger(mv.hits) || mv.hits < 1 || mv.hits > mv.active)) errors.push(`${where}: hits must be 1..active`);
  if (isNum(mv.damage) && mv.damage > 450) warnings.push(`${where}: damage ${mv.damage} is very high`);
  if (isNum(mv.startup) && mv.startup > 40) warnings.push(`${where}: startup ${mv.startup} is very slow`);
}
export function validateFighterDef(def, { poses = POSES } = {}) {
  const errors = [], warnings = [];
  if (!def || typeof def !== 'object') return { errors: ['def must be an object'], warnings };
  if (typeof def.id !== 'string' || !def.id) errors.push('id');
  if (typeof def.name !== 'string' || !def.name) errors.push('name');
  for (const k of ['health', 'walkF', 'walkB', 'jumpV', 'jumpH', 'gravity', 'weight']) if (!isNum(def[k]) || def[k] <= 0) errors.push(`${k} must be > 0`);
  const pb = def.pushbox;
  if (!pb || !isNum(pb.w) || !isNum(pb.h) || !isNum(pb.crouchH) || pb.w <= 0 || pb.h <= 0 || pb.crouchH <= 0) errors.push('pushbox {w,h,crouchH}');
  for (const k of ['stand', 'crouch', 'air']) if (!Array.isArray(def.hurtbox?.[k]) || !def.hurtbox[k].length || !def.hurtbox[k].every(isRect)) errors.push(`hurtbox.${k}`);
  for (const g of ['stand', 'crouch', 'air']) for (const b of BUTTONS) validateMove(def.normals?.[g]?.[b], `normals.${g}.${b}`, poses, errors, warnings);
  if (!Array.isArray(def.specials)) errors.push('specials must be an array');
  else def.specials.forEach((s, i) => { if (!parseCommand(s?.command)) errors.push(`specials[${i}]: bad command ${s?.command}`); validateMove(s?.move, `specials[${i}]`, poses, errors, warnings); });
  if (def.super) { if (!parseCommand(def.super.command)) errors.push('super: bad command'); validateMove(def.super.move, 'super', poses, errors, warnings); }
  const th = def.throw;
  if (!th || !isNum(th.range) || !isNum(th.damage) || typeof th.pose !== 'string') errors.push('throw {range, damage, pose}');
  else if (poses && !poses.includes(th.pose)) errors.push(`throw: pose "${th.pose}" not in vocabulary`);
  const ids = new Set();
  for (const mv of allMoves(def)) { if (ids.has(mv.id)) errors.push(`duplicate move id ${mv.id}`); ids.add(mv.id); }
  return { errors, warnings };
}
/** Every move object of a def (normals, specials, super). */
export function allMoves(def) {
  const out = [];
  for (const g of ['stand', 'crouch', 'air']) for (const b of BUTTONS) if (def?.normals?.[g]?.[b]) out.push(def.normals[g][b]);
  for (const s of def?.specials ?? []) if (s?.move) out.push(s.move);
  if (def?.super?.move) out.push(def.super.move);
  return out;
}
export const moveTotal = (mv) => mv.startup + mv.active + mv.recovery;

// ---------------- frame data (docs and balance tools) ----------------
const GROUP_NOTATION = { stand: '5', crouch: '2', air: 'j.' };
const sgnStr = (n) => (n > 0 ? '+' + n : String(n));
/**
 * One row per move: { input, id, name, pose, startup, active, recovery, total, damage, chip, level, advHit, advBlock, notes }.
 * Advantage = stun - active - recovery for a hit on the first active frame (hitstop excluded); 'KD' = knockdown/launch on hit,
 * '-' for projectiles and grabs (advantage depends on distance).
 */
export function frameDataTable(def) {
  const rows = [];
  const row = (input, m) => {
    const hits = m.hits ?? 1, odd = m.projectile || m.grab;
    rows.push({ input, id: m.id, name: m.name ?? m.id, pose: m.pose, startup: m.startup, active: m.active, recovery: m.recovery, total: moveTotal(m),
      damage: m.grab ? m.grab.damage : m.damage * hits, chip: m.chip ?? 0, level: m.grab ? 'throw' : m.level,
      advHit: odd ? '-' : (m.knockdown || m.launch) ? 'KD' : sgnStr(m.hitstun - m.active - m.recovery),
      advBlock: odd ? '-' : sgnStr(m.blockstun - m.active - m.recovery),
      notes: [m.projectile ? `projectile ${m.projectile.kind} (speed ${m.projectile.speed})` : '', m.grab ? `unblockable grab, range ${m.grab.range}` : '',
        m.invuln ? `invuln ${m.invuln[0]}-${m.invuln[1]}` : '', m.cancel ? `cancel: ${m.cancel}` : '', hits > 1 ? `${hits} hits` : ''].filter(Boolean).join('; ') });
  };
  for (const s of def.specials ?? []) row(s.command, s.move);
  if (def.super) row(def.super.command, def.super.move);
  for (const g of ['stand', 'crouch', 'air']) for (const b of BUTTONS) if (def.normals?.[g]?.[b]) row(GROUP_NOTATION[g] + b.toUpperCase(), def.normals[g][b]);
  return rows;
}
/** Markdown table of frameDataTable(def). */
export function frameDataMarkdown(def) {
  const L = ['| Input | Name | Pose | S | A | R | Damage | Chip | Level | Adv hit | Adv block | Notes |', '|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const r of frameDataTable(def)) L.push(`| ${r.input} | ${r.name} | ${r.pose} | ${r.startup} | ${r.active} | ${r.recovery} | ${r.damage} | ${r.chip} | ${r.level} | ${r.advHit} | ${r.advBlock} | ${r.notes} |`);
  return L.join('\n');
}
export function moveStrength(mv, isSuper = false) {
  if (isSuper) return 'super';
  if (mv.strength) return mv.strength;
  return mv.damage >= 85 ? 'heavy' : mv.damage >= 50 ? 'medium' : 'light';
}

// ---------------- state ----------------
function newFighter(def, side) {
  return {
    side, id: def.id, x: side ? 150 : -150, y: 0, vx: 0, vy: 0, face: side ? -1 : 1, hp: def.health, maxHp: def.health,
    meter: 0, stun: 0, stunIdle: 0, state: 'intro', stateT: 0, stateLen: 0, move: null, airUsed: false, noAirAttack: false,
    hitstun: 0, blockstun: 0, slide: 0, invuln: 0, flash: 999, comboHits: 0, comboDmg: 0, juggles: 0, crouchHit: false,
    held: { x: 0, y: 0, mask: 0 }, hist: [], chargeB: 0, chargeD: 0, bMem: 0, dMem: 0, throwT: 0, throwBack: false, grabbed: null,
    prevX: side ? 150 : -150, knockAir: false, jumpDir: 0, techable: false,
  };
}

function resetRound(st, defs) {
  st.fighters.forEach((f, i) => {
    const def = defs[i], keep = { meter: f.meter, hist: f.hist, held: f.held };
    Object.assign(f, newFighter(def, i), keep);
  });
  st.projectiles = [];
  st.timer = st.cfg.roundTime > 0 ? st.cfg.roundTime * 60 : -1;
  st.phase = 'intro'; st.phaseT = 0; st.hitstop = 0; st.koT = 0; st.roundWinner = null;
}

// ---------------- geometry ----------------
function worldRect(f, r) {
  const x0 = f.face > 0 ? f.x + r.x : f.x - r.x - r.w;
  return { x0, x1: x0 + r.w, y0: f.y + r.y, y1: f.y + r.y + r.h };
}
const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
function hurtRects(f, def) {
  if (f.invuln > 0 || f.state === 'knockdown' || f.state === 'getup' || f.state === 'thrown' || f.state === 'ko' || f.state === 'intro') return [];
  const set = f.y > 0 ? def.hurtbox.air : isCrouching(f) ? def.hurtbox.crouch : def.hurtbox.stand;
  const out = set.map((r) => worldRect(f, r));
  const mv = f.move && moveOf(def, f.move.key);
  if (f.state === 'attack' && mv && mv.hitbox && f.move.frame > mv.startup && !mv.invuln) {
    const h = mv.hitbox; out.push(worldRect(f, { x: h.x, y: h.y, w: h.w * 0.8, h: h.h })); // extended limb: whiffs are punishable
  }
  return out;
}
function isCrouching(f) {
  return f.state === 'crouch' || (f.state === 'block' && f.held.y < 0) || (f.state === 'hitstun' && f.y === 0 && f.crouchHit) ||
    (f.state === 'attack' && f.move?.key?.startsWith('n.crouch.'));
}
function moveOf(def, key) {
  if (!key) return null;
  if (key === 'super') return def.super?.move ?? null;
  if (key.startsWith('s.')) return def.specials[+key.slice(2)]?.move ?? null;
  const [, g, b] = key.split('.');
  return def.normals[g]?.[b] ?? null;
}

// ---------------- the match ----------------
export function createMatch({ seed = 1, fighters, stage = {}, rounds = 2, roundTime = 99, introFrames = 90, bus = null } = {}) {
  if (!Array.isArray(fighters) || fighters.length !== 2) throw new Error('createMatch: fighters must be [defA, defB]');
  const defs = fighters.map((d) => structuredClone(d));
  for (const d of defs) { const v = validateFighterDef(d, { poses: null }); if (v.errors.length) throw new Error(`fighter ${d?.id}: ${v.errors.join('; ')}`); }
  const st = {
    seed, rng: (seed >>> 0) || 1, t: 0, ticks: 0, phase: 'intro', phaseT: 0, round: 1, timer: 0, wins: [0, 0], hitstop: 0,
    suddenDeath: false, koT: 0, roundWinner: null, outcome: null, projectiles: [], nextProj: 1,
    cfg: { halfWidth: stage.halfWidth ?? 700, maxGap: stage.maxGap ?? 520, rounds, roundTime, introFrames, roundEndFrames: TUNE.roundEndFrames },
    fighters: defs.map((d, i) => newFighter(d, i)),
  };
  resetRound(st, defs);
  return wrapMatch(st, defs, bus, true);
}

function wrapMatch(st, defs, bus, fresh = false) {
  const emit = (type, payload) => { if (bus) bus.emit(type, payload); };
  if (fresh) emit('roundStart', { round: st.round });
  return {
    update(dt, inputs) { step(st, defs, inputs ?? [], emit); },
    snapshot: () => snapshot(st, defs),
    clone: () => wrapMatch(structuredClone(st), defs, null),
    get t() { return st.t; }, get ticks() { return st.ticks; }, get outcome() { return st.outcome; },
    get state() { return st; }, get defs() { return defs; },
  };
}

// ---------------- input ----------------
function readInput(f, inp, hs = false) {
  const x = sgn(inp?.x ?? 0), y = sgn(inp?.y ?? 0);
  let mask = 0; for (const b of BUTTONS) if (inp?.[b]) mask |= BIT[b];
  const p = mask & ~f.held.mask;
  f.held = { x, y, mask };
  f.hist.push(hs ? { x, y, p, hs: true } : { x, y, p });
  if (f.hist.length > TUNE.historyLen) f.hist.shift();
  // charge (relative to the current facing)
  const d = numpad(x, y, f.face);
  if (d === 1 || d === 4 || d === 7) { f.chargeB++; f.bMem = 0; } else { if (f.chargeB >= TUNE.chargeFrames) f.bMem = TUNE.chargeMemory; else if (f.bMem > 0) f.bMem--; f.chargeB = 0; }
  if (d <= 3) { f.chargeD++; f.dMem = 0; } else { if (f.chargeD >= TUNE.chargeFrames) f.dMem = TUNE.chargeMemory; else if (f.dMem > 0) f.dMem--; f.chargeD = 0; }
}
const chargeOf = (f) => ({ bReady: f.chargeB >= TUNE.chargeFrames || f.bMem > 0, dReady: f.chargeD >= TUNE.chargeFrames || f.dMem > 0 });
function consumeMemory(f, motion) { if (motion === '[4]6') { f.bMem = 0; f.chargeB = 0; } if (motion === '[2]8') { f.dMem = 0; f.chargeD = 0; } }

/** Find a special/super command in the buffer. Returns { key, idx } or null. Presses are consumed when the move starts. */
function findCommand(f, def, st, { air = false, superOnly = false } = {}) {
  const h = f.hist, n = h.length, cands = [];
  if (def.super) cands.push({ key: 'super', cmd: parseCommand(def.super.command), mv: def.super.move });
  if (!superOnly) def.specials.forEach((s, i) => cands.push({ key: 's.' + i, cmd: parseCommand(s.command), mv: s.move }));
  cands.sort((a, b) => MOTIONS[b.cmd.motion].prio - MOTIONS[a.cmd.motion].prio);
  for (let i = n - 1, span = 0; i >= 0 && span < TUNE.pressBuffer; i--) {
    const e = h[i], back = n - 1 - i;
    if (!e.hs) span++;
    if (!e.p) continue;
    const motions = parseMotion(h, f.face, back === 0 ? chargeOf(f) : null, i);
    for (const c of cands) {
      if (!(e.p & c.cmd.mask) || !motions.includes(c.cmd.motion)) continue;
      if (!!c.mv.air !== air) continue;
      if (c.key === 'super' && f.meter < TUNE.superCost) continue;
      if (c.mv.projectile && st.projectiles.some((p) => p.owner === f.side)) continue;
      return { key: c.key, idx: i, motion: c.cmd.motion };
    }
  }
  return null;
}
function newPress(f) { // newest unconsumed button press within the buffer
  for (let i = f.hist.length - 1, span = 0; i >= 0 && span < 2; i--) { const e = f.hist[i]; if (!e.hs) span++; if (e.p) return { mask: e.p, idx: i }; }
  return null;
}
const consume = (f, idx) => { if (f.hist[idx]) f.hist[idx].p = 0; };

// ---------------- move start ----------------
function startMove(st, f, def, key, emit, opts = {}) {
  const mv = moveOf(def, key);
  f.state = 'attack'; f.stateT = 0; f.move = { key, frame: 0, hitCount: 0, lastHit: -99, connected: false, spawned: false, grabbed: false };
  if (f.y === 0) { f.vx = 0; }
  if (key === 'super') { f.meter -= TUNE.superCost; emit('super', { fighter: f.side }); st.hitstop = Math.max(st.hitstop, TUNE.superFreeze); }
  else if (key.startsWith('s.')) emit('special', { fighter: f.side, move: mv.id });
  if (opts.air) f.airUsed = true;
}

// ---------------- per-fighter think (state machine + input) ----------------
function think(st, f, o, def, odef, emit) {
  f.stateT++;
  if (f.invuln > 0) f.invuln--;
  const fightOn = st.phase === 'fight';
  switch (f.state) {
    case 'hitstun':
      if (f.y > 0) return; // airborne hitstun: ends on landing
      if (--f.hitstun <= 0) toNeutral(f);
      else return;
      break;
    case 'block':
      if (f.blockstun > 0) { if (--f.blockstun > 0) return; toNeutral(f); }
      break;
    case 'knockdown':
      if (f.y > 0) return;
      if (f.stateT >= TUNE.knockdownFrames) { f.state = 'getup'; f.stateT = 0; f.stateLen = TUNE.getupFrames; }
      return;
    case 'getup':
      if (f.stateT >= TUNE.getupFrames) { toNeutral(f); f.invuln = 2; }
      return;
    case 'dizzy':
      if (f.stateT >= TUNE.dizzyFrames) { toNeutral(f); f.stun = 0; }
      return;
    case 'throw': case 'thrown': return; // driven by resolveThrows
    case 'ko': case 'win': case 'lose': case 'intro': return;
    case 'attack': {
      // cancels: a connected cancellable move may be interrupted by a buffered special / super
      const mv = moveOf(def, f.move.key);
      if (fightOn && f.move.connected && mv.cancel && f.move.frame <= moveTotal(mv)) {
        const isSpecial = f.move.key.startsWith('s.');
        const allow = mv.cancel === 'special' && !isSpecial ? 'all' : 'super';
        const c = findCommand(f, def, st, { air: f.y > 0, superOnly: allow === 'super' });
        if (c && c.key !== f.move.key) { consume(f, c.idx); consumeMemory(f, c.motion); startMove(st, f, def, c.key, emit, { air: f.y > 0 }); }
      }
      return;
    }
    case 'jumpSquat': {
      if (fightOn) { const c = findCommand(f, def, st); if (c) { consume(f, c.idx); consumeMemory(f, c.motion); startMove(st, f, def, c.key, emit); return; } }
      if (f.stateT >= TUNE.jumpSquat) {
        f.state = 'air'; f.stateT = 0; f.vy = def.jumpV; f.vx = f.jumpDir * def.jumpH; f.y = 0.001; f.airUsed = false; f.noAirAttack = false;
        emit('jump', { fighter: f.side });
      }
      return;
    }
    case 'air': {
      if (!fightOn || f.noAirAttack || f.airUsed) return;
      const c = findCommand(f, def, st, { air: true });
      if (c) { consume(f, c.idx); consumeMemory(f, c.motion); startMove(st, f, def, c.key, emit, { air: true }); return; }
      const pr = newPress(f);
      if (pr) { const b = strongest(pr.mask); consume(f, pr.idx); startMove(st, f, def, 'n.air.' + b, emit, { air: true }); }
      return;
    }
    default: break; // idle, walkF, walkB, crouch, block(no stun)
  }
  if (!fightOn) { f.vx = 0; if (f.state !== 'idle') { f.state = 'idle'; f.stateT = 0; } return; }
  // grounded, actionable
  if (Math.abs(o.x - f.x) > 1 && !['attack', 'throw', 'thrown'].includes(f.state)) f.face = o.x > f.x ? 1 : -1;
  const d = numpad(f.held.x, f.held.y, f.face);
  // 1) specials / super
  const c = findCommand(f, def, st);
  if (c) { consume(f, c.idx); consumeMemory(f, c.motion); startMove(st, f, def, c.key, emit); return; }
  // 2) throw: 6/4 + HP in range
  const pr = newPress(f);
  if (pr && (pr.mask & BIT.hp) && (d === 4 || d === 6) && throwable(o) && Math.abs(o.x - f.x) - (def.pushbox.w + odef.pushbox.w) / 2 <= def.throw.range) {
    consume(f, pr.idx); startThrow(st, f, o, d === 4, emit); return;
  }
  // 3) normals
  if (pr) { const b = strongest(pr.mask); consume(f, pr.idx); startMove(st, f, def, (d <= 3 ? 'n.crouch.' : 'n.stand.') + b, emit); return; }
  // 4) movement
  if (d >= 7) { f.state = 'jumpSquat'; f.stateT = 0; f.jumpDir = d === 7 ? -f.face : d === 9 ? f.face : 0; f.vx = 0; return; }
  if (d <= 3) { setState(f, 'crouch'); f.vx = 0; return; }
  const threatened = (o.state === 'attack' && Math.abs(o.x - f.x) < TUNE.proximityGuard) || st.projectiles.some((p) => p.owner === o.side && Math.abs(p.x - f.x) < TUNE.proximityGuard * 0.8);
  if (d === 4 && threatened) { setState(f, 'block'); f.blockstun = 0; f.vx = 0; return; }
  if (d === 6) { setState(f, 'walkF'); f.vx = f.face * def.walkF; return; }
  if (d === 4) { setState(f, 'walkB'); f.vx = -f.face * def.walkB; return; }
  setState(f, 'idle'); f.vx = 0;
}
const setState = (f, s) => { if (f.state !== s) { f.state = s; f.stateT = 0; } };
function toNeutral(f) { f.state = f.y > 0 ? 'air' : 'idle'; f.stateT = 0; f.hitstun = 0; f.blockstun = 0; f.move = null; if (f.y > 0) f.noAirAttack = true; }
function strongest(mask) { // simultaneous presses: heavier button wins; punches before kicks at equal strength
  for (const b of ['hp', 'hk', 'mp', 'mk', 'lp', 'lk']) if (mask & BIT[b]) return b;
  return 'lp';
}
function throwable(o) {
  return o.y === 0 && o.invuln <= 0 && ['idle', 'walkF', 'walkB', 'crouch', 'jumpSquat', 'attack', 'block'].includes(o.state) && !(o.state === 'block' && o.blockstun > 0) && o.state !== 'dizzy';
}
function startThrow(st, f, o, back, emit) {
  f.state = 'throw'; f.stateT = 0; f.throwT = 0; f.throwBack = back; f.move = null; f.vx = 0;
  o.state = 'thrown'; o.stateT = 0; o.move = null; o.vx = 0; o.throwT = 0; o.techable = true;
  emit('throw', { fighter: f.side });
}

// ---------------- move / physics advance ----------------
function advance(st, f, o, def, emit) {
  if (f.state === 'attack' && f.move) {
    const mv = moveOf(def, f.move.key);
    if (!f.grabbed) f.move.frame++; // a command grab holds its frame while the victim is held
    const fr = f.move.frame;
    if (mv.invuln && fr >= mv.invuln[0] && fr <= mv.invuln[1]) f.invuln = Math.max(f.invuln, 1);
    for (const seg of mv.motion ?? []) if (fr >= seg.from && fr <= seg.to) {
      if (seg.vx != null) f.vx = seg.vx * f.face;
      if (seg.vy) { if (fr === seg.from || f.y === 0) { f.vy = seg.vy; f.y = Math.max(f.y, 0.001); } }
    }
    if (mv.projectile && !f.move.spawned && fr === mv.startup + 1) {
      f.move.spawned = true;
      const p = mv.projectile;
      st.projectiles.push({ id: st.nextProj++, owner: f.side, x: f.x + f.face * (p.x ?? 50), y: f.y + p.y, vx: f.face * p.speed, vy: p.vy ?? 0, w: p.w, h: p.h,
        kind: p.kind, age: 0, life: p.life, face: f.face, hits: p.hits ?? 1, hitT: 0, src: f.move.key, g: p.gravity ?? 0 });
      emit('projectile', { owner: f.side, kind: p.kind });
    }
    if (fr > moveTotal(mv)) {
      if (!f.move.connected && !f.move.grabbed) { f.meter = Math.min(TUNE.meterMax, f.meter + Math.round(mv.meterGain * 0.25)); emit('whiff', { fighter: f.side, move: mv.id }); }
      const wasAirMove = f.move.key.startsWith('n.air.') || mv.air || f.y > 0;
      f.move = null;
      if (f.y > 0) { f.state = 'air'; f.noAirAttack = true; } else { f.state = 'idle'; }
      f.stateT = 0;
      if (f.y === 0 && !wasAirMove) f.vx = 0;
    }
  }
  // physics
  const grounded = f.y === 0;
  if (!grounded || f.vy > 0) {
    f.vy -= def.gravity * (f.state === 'hitstun' || f.state === 'knockdown' ? 1.1 : 1);
    f.y += f.vy;
    f.x += f.vx;
    if (f.y <= 0) land(st, f, def, emit);
  } else {
    f.x += f.vx + f.slide;
  }
  f.slide *= TUNE.slideDecay; if (Math.abs(f.slide) < 0.05) f.slide = 0;
}
function land(st, f, def, emit) {
  f.y = 0; f.vy = 0;
  if (f.state === 'hitstun' || f.state === 'knockdown' || f.knockAir) {
    if (f.hp > 0) { f.state = 'knockdown'; f.stateT = 0; f.stateLen = TUNE.knockdownFrames; emit('knockdown', { fighter: f.side }); }
    f.vx = 0; f.knockAir = false; f.move = null; return;
  }
  if (f.state === 'ko') { f.vx = 0; return; }
  if (f.state === 'attack' && f.move) {
    const mv = moveOf(def, f.move.key);
    if (f.move.key.startsWith('n.air.') || mv.air) { f.move = null; f.state = 'idle'; f.stateT = 0; f.vx = 0; }
    else f.vx = 0; // grounded move that left the floor (rising attack): finish its recovery on the ground
  } else if (f.state === 'air') { f.state = 'idle'; f.stateT = 0; f.vx = 0; }
  f.airUsed = false; f.noAirAttack = false;
  emit('land', { fighter: f.side });
}

// ---------------- pushboxes, walls, gap ----------------
function resolveSpace(st, defs) {
  const [a, b] = st.fighters, hw = st.cfg.halfWidth;
  const wallA = hw - defs[0].pushbox.w / 2, wallB = hw - defs[1].pushbox.w / 2;
  const hA = isCrouching(a) ? defs[0].pushbox.crouchH : defs[0].pushbox.h, hB = isCrouching(b) ? defs[1].pushbox.crouchH : defs[1].pushbox.h;
  const minD = (defs[0].pushbox.w + defs[1].pushbox.w) / 2;
  const yOver = a.y < b.y + hB * 0.75 && b.y < a.y + hA * 0.75;
  if (yOver && a.state !== 'thrown' && b.state !== 'thrown') {
    const dx = b.x - a.x, ov = minD - Math.abs(dx);
    if (ov > 0) {
      const side = dx !== 0 ? sgn(dx) : (a.prevX <= b.prevX ? 1 : -1);
      a.x -= side * ov / 2; b.x += side * ov / 2;
    }
  }
  a.x = clamp(a.x, -wallA, wallA); b.x = clamp(b.x, -wallB, wallB);
  if (yOver) { // after the wall clamp, re-separate by moving whichever is free
    const dx = b.x - a.x, ov = minD - Math.abs(dx);
    if (ov > 0 && a.state !== 'thrown' && b.state !== 'thrown') {
      const side = dx !== 0 ? sgn(dx) : 1;
      if (Math.abs(a.x) >= wallA - 0.01) b.x = clamp(a.x + side * minD, -wallB, wallB);
      else a.x = clamp(b.x - side * minD, -wallA, wallA);
    }
  }
  // max gap: blame whoever moved away this tick
  const gap = Math.abs(b.x - a.x);
  if (gap > st.cfg.maxGap) {
    const ex = gap - st.cfg.maxGap, dir = sgn(b.x - a.x) || 1;
    const awayA = Math.max(0, -(a.x - a.prevX) * dir), awayB = Math.max(0, (b.x - b.prevX) * dir), tot = awayA + awayB;
    const fa = tot > 0 ? awayA / tot : 0.5;
    a.x += dir * ex * fa; b.x -= dir * ex * (1 - fa);
    a.x = clamp(a.x, -wallA, wallA); b.x = clamp(b.x, -wallB, wallB);
  }
}

// ---------------- hits ----------------
function canBlock(d, lvl) {
  if (!['idle', 'walkF', 'walkB', 'crouch', 'block'].includes(d.state) || d.y > 0) return false;
  const rel = numpad(d.held.x, d.held.y, d.face);
  if (rel !== 4 && rel !== 1) return false;
  const crouch = rel === 1;
  if (lvl === 'overhead') return !crouch;
  if (lvl === 'low') return crouch;
  return true; // high & mid: either
}
function scaleFor(hits) { return hits < TUNE.comboScale.length ? TUNE.comboScale[hits] : TUNE.minScale; }

function collectHits(st, defs) {
  const hits = [];
  for (const a of st.fighters) {
    if (a.state !== 'attack' || !a.move) continue;
    const def = defs[a.side], mv = moveOf(def, a.move.key), fr = a.move.frame;
    if (fr <= mv.startup || fr > mv.startup + mv.active) continue;
    const d = st.fighters[1 - a.side], ddef = defs[d.side];
    if (mv.grab) {
      if (a.move.grabbed || fr !== mv.startup + 1) continue;
      const dist = Math.abs(d.x - a.x) - (def.pushbox.w + ddef.pushbox.w) / 2;
      if (dist <= mv.grab.range && throwable(d) || (dist <= mv.grab.range && d.state === 'dizzy' && d.y === 0)) hits.push({ a, d, mv, grab: true, key: a.move.key });
      continue;
    }
    if (!mv.hitbox) continue;
    const maxHits = mv.hits ?? 1;
    if (a.move.hitCount >= maxHits) continue;
    const gapF = Math.max(1, Math.floor(mv.active / maxHits));
    if (a.move.hitCount > 0 && fr - a.move.lastHit < gapF) continue;
    if (d.state === 'hitstun' && d.y > 0 && d.juggles >= TUNE.juggleMax) continue;
    const hb = worldRect(a, mv.hitbox);
    if (hurtRects(d, ddef).some((r) => overlap(hb, r))) hits.push({ a, d, mv, key: a.move.key });
  }
  return hits;
}

function applyHit(st, defs, { a, d, mv, grab, proj, key }, emit) {
  const ddef = defs[d.side], isSuper = !proj && key === 'super';
  const fromSpecial = isSuper || (!proj && key.startsWith('s.')) || (proj && !proj.src?.startsWith('n.'));
  if (grab) {
    if (!a.move || d.state === 'thrown') return; // traded / already held
    a.move.grabbed = true; a.move.connected = true;
    d.state = 'thrown'; d.stateT = 0; d.move = null; d.techable = false; d.vx = 0; d.throwT = 0;
    a.grabbed = { damage: mv.grab.damage, hold: mv.grab.hold ?? 20, isSuper };
    emit('throw', { fighter: a.side });
    return;
  }
  const lvl = proj ? (proj.level ?? 'mid') : (key.startsWith('n.air.') ? 'overhead' : mv.level);
  const dir = proj ? sgn(proj.vx) || proj.face : a.face;
  const strength = moveStrength(mv, isSuper);
  const blocked = canBlock(d, lvl);
  if (!proj && a.move) { a.move.hitCount++; a.move.lastHit = a.move.frame; a.move.connected = true; }
  d.flash = 0;
  let damage = 0;
  if (blocked) {
    damage = st.suddenDeath ? 0 : Math.round(mv.chip);
    if (!fromSpecial) damage = Math.min(damage, Math.max(0, d.hp - 1)); // normals never chip-KO
    d.hp = Math.max(0, d.hp - damage);
    d.state = 'block'; d.stateT = 0; d.blockstun = mv.blockstun; d.move = null; d.vx = 0;
    d.slide = dir * mv.pushback * (1 - TUNE.slideDecay) * 1.1;
    if (a.meter != null) a.meter = Math.min(TUNE.meterMax, a.meter + Math.round(mv.meterGain * 0.5));
    d.meter = Math.min(TUNE.meterMax, d.meter + Math.round(mv.meterGain * 0.25));
  } else {
    const scale = scaleFor(d.comboHits);
    const vary = mv.variance ? 1 + (rngNext(st) * 2 - 1) * mv.variance : 1; // generic "unpredictable" moves (seeded)
    damage = Math.max(1, Math.round(mv.damage * scale * vary));
    if (d.state === 'dizzy') { d.stun = 0; }
    if (st.suddenDeath) damage = d.hp;
    d.hp = Math.max(0, d.hp - damage);
    d.comboHits++; d.comboDmg += damage;
    a.meter = Math.min(TUNE.meterMax, a.meter + mv.meterGain);
    d.meter = Math.min(TUNE.meterMax, d.meter + Math.round(mv.meterGain * 0.4));
    if (d.state !== 'dizzy') d.stun += mv.stun ?? Math.round(mv.damage * 0.7);
    d.stunIdle = 0;
    const wasAir = d.y > 0;
    d.crouchHit = isCrouching(d);
    d.move = null; d.airUsed = true;
    if (wasAir || mv.knockdown || mv.launch) {
      const L = mv.launch ?? { vx: 3, vy: wasAir ? 6 : 5 };
      d.state = 'hitstun'; d.stateT = 0; d.hitstun = mv.hitstun; d.vx = dir * L.vx; d.vy = L.vy; d.y = Math.max(d.y, 0.001); d.knockAir = true;
      if (wasAir) d.juggles++;
    } else {
      d.state = 'hitstun'; d.stateT = 0; d.hitstun = mv.hitstun; d.vx = 0; d.slide = dir * mv.pushback * (1 - TUNE.slideDecay);
    }
    if (d.stun >= (ddef.stunMax ?? TUNE.stunMax) && d.y === 0 && !d.knockAir && d.hp > 0) {
      d.state = 'dizzy'; d.stateT = 0; d.stun = ddef.stunMax ?? TUNE.stunMax; emit('dizzy', { fighter: d.side });
    }
  }
  // corner: if the defender is against the wall, the attacker takes the pushback
  const wall = st.cfg.halfWidth - ddef.pushbox.w / 2 - 2;
  if (!proj && Math.abs(d.x) >= wall && sgn(d.x) === dir && a.y === 0) a.slide = -dir * mv.pushback * (1 - TUNE.slideDecay);
  st.hitstop = Math.max(st.hitstop, mv.hitstop ?? TUNE.hitstop[strength]);
  const hx = proj ? proj.x : (d.x + a.x) / 2, hy = proj ? proj.y : Math.min(d.y + 100, a.y + (mv.hitbox ? mv.hitbox.y + mv.hitbox.h / 2 : 100));
  emit('hit', { attacker: a.side, defender: d.side, x: r3(hx), y: r3(hy), damage, blocked, strength, combo: blocked ? 0 : d.comboHits });
}

function resolveThrows(st, defs, emit) {
  for (const a of st.fighters) {
    const d = st.fighters[1 - a.side];
    // command grabs
    if (a.state === 'attack' && a.grabbed && d.state === 'thrown') {
      a.throwT++;
      d.x = a.x + a.face * ((defs[0].pushbox.w + defs[1].pushbox.w) / 2); d.y = 0;
      if (a.throwT >= a.grabbed.hold) {
        const dmg = st.suddenDeath ? d.hp : a.grabbed.damage;
        d.hp = Math.max(0, d.hp - dmg); d.flash = 0;
        a.meter = Math.min(TUNE.meterMax, a.meter + 80);
        emit('hit', { attacker: a.side, defender: d.side, x: r3(d.x), y: 80, damage: dmg, blocked: false, strength: a.grabbed.isSuper ? 'super' : 'heavy', combo: 1 });
        st.hitstop = Math.max(st.hitstop, TUNE.hitstop.heavy);
        d.state = 'hitstun'; d.stateT = 0; d.vx = a.face * 3; d.vy = 7; d.y = 0.001; d.knockAir = true; d.hitstun = 1;
        a.grabbed = null; a.throwT = 0;
      }
      continue;
    }
    if (a.state === 'attack' && a.grabbed && d.state !== 'thrown') { a.grabbed = null; a.throwT = 0; }
    if (a.state !== 'throw') continue;
    a.throwT++;
    if (d.state === 'thrown') {
      d.throwT++;
      d.x = a.x + a.face * ((defs[0].pushbox.w + defs[1].pushbox.w) / 2); d.y = 0;
      const tech = d.techable && d.throwT <= TUNE.throwTech && (d.hist.at(-1)?.p ?? 0) && (d.held.mask & (BIT.lp | BIT.lk)) === (BIT.lp | BIT.lk);
      if (tech) {
        emit('tech', {});
        a.state = 'block'; a.blockstun = 12; a.stateT = 0; a.slide = -a.face * 4;
        d.state = 'block'; d.blockstun = 12; d.stateT = 0; d.slide = a.face * 4; d.techable = false;
        continue;
      }
      if (d.throwT === TUNE.throwTech + 1) {
        const dmg = st.suddenDeath ? d.hp : defs[a.side].throw.damage;
        d.hp = Math.max(0, d.hp - dmg); d.flash = 0; d.comboHits = 1;
        a.meter = Math.min(TUNE.meterMax, a.meter + 60);
        if (a.throwBack) { const tx = a.x; a.x = d.x; d.x = tx; a.face = -a.face; }
        emit('hit', { attacker: a.side, defender: d.side, x: r3(d.x), y: 80, damage: dmg, blocked: false, strength: 'heavy', combo: 1 });
        st.hitstop = Math.max(st.hitstop, TUNE.hitstop.heavy);
        d.state = 'hitstun'; d.stateT = 0; d.vx = a.face * 3.5; d.vy = 7; d.y = 0.001; d.knockAir = true; d.hitstun = 1; d.techable = false;
      }
    }
    if (a.throwT >= TUNE.throwFrames) { a.state = 'idle'; a.stateT = 0; a.throwT = 0; }
  }
}

function stepProjectiles(st, defs, emit) {
  const P = st.projectiles;
  for (const p of P) { p.vy -= p.g; p.x += p.vx; p.y += p.vy; p.age++; }
  // clash: opposing projectiles cancel
  for (const p of P) for (const q of P) {
    if (p.owner >= q.owner || p.dead || q.dead) continue;
    if (Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.abs(p.y - q.y) < (p.h + q.h) / 2) {
      const n = Math.min(p.hits, q.hits); p.hits -= n; q.hits -= n;
      if (p.hits <= 0) p.dead = true; if (q.hits <= 0) q.dead = true;
    }
  }
  for (const p of P) {
    if (p.dead) continue;
    const d = st.fighters[1 - p.owner], a = st.fighters[p.owner];
    const rect = { x0: p.x - p.w / 2, x1: p.x + p.w / 2, y0: p.y - p.h / 2, y1: p.y + p.h / 2 };
    if (p.hitT > 0) p.hitT--;
    else if (hurtRects(d, defs[d.side]).some((r) => overlap(rect, r))) {
      const mv = projMove(defs[p.owner], p.src);
      applyHit(st, defs, { a, d, mv, proj: { ...p, level: mv.level } }, emit);
      if (--p.hits <= 0) p.dead = true; else p.hitT = 8;
    }
    if (p.age >= p.life || Math.abs(p.x) > st.cfg.halfWidth + 100 || p.y < -50) p.dead = true;
  }
  st.projectiles = P.filter((p) => !p.dead);
}
function projMove(def, src) { return moveOf(def, src); }

// ---------------- rounds ----------------
function endRound(st, winner, reason, emit) {
  st.phase = 'roundEnd'; st.phaseT = 0; st.roundWinner = winner; st.roundReason = reason;
  const [a, b] = st.fighters;
  if (winner === null) {
    if (!st.suddenDeath && st.wins[0] + 1 >= st.cfg.rounds && st.wins[1] + 1 >= st.cfg.rounds) st.nextSudden = true;
    else if (!st.suddenDeath) { st.wins[0]++; st.wins[1]++; st.nextSudden = false; }
    else st.nextSudden = true;
  } else { st.wins[winner]++; st.nextSudden = false; }
  emit('roundEnd', { winner, reason });
  for (const f of [a, b]) if (f.state !== 'ko') f.hitstun = 0;
}

function step(st, defs, inputs, emit) {
  if (st.phase === 'matchEnd' && st.phaseT > 600) { st.t += DT; st.ticks++; return; }
  st.t += DT; st.ticks++;
  const F = st.fighters;
  F.forEach((f, i) => readInput(f, inputs[i], st.hitstop > 0));
  if (st.hitstop > 0) { st.hitstop--; return; }
  st.phaseT++;
  if (st.phase === 'intro') {
    for (const f of F) { f.state = 'intro'; f.stateT = st.phaseT; }
    if (st.phaseT >= st.cfg.introFrames) {
      st.phase = 'fight'; st.phaseT = 0;
      for (const f of F) { f.state = 'idle'; f.stateT = 0; }
      emit('fight', {});
    }
    return;
  }
  if (st.phase === 'fight' && st.timer > 0) {
    st.timer--;
    if (st.timer === 0) {
      emit('timeUp', {});
      const pa = F[0].hp / F[0].maxHp, pb = F[1].hp / F[1].maxHp;
      const w = Math.abs(pa - pb) < 1e-9 ? null : pa > pb ? 0 : 1;
      endRound(st, w, w === null ? 'draw' : 'time', emit);
    }
  }
  for (const f of F) { f.prevX = f.x; }
  for (const f of F) think(st, f, F[1 - f.side], defs[f.side], defs[1 - f.side], emit);
  for (const f of F) advance(st, f, F[1 - f.side], defs[f.side], emit);
  resolveSpace(st, defs);
  if (st.phase === 'fight' || st.phase === 'roundEnd') {
    const hits = st.phase === 'fight' ? collectHits(st, defs) : [];
    for (const h of hits) applyHit(st, defs, h, emit);
    if (st.phase === 'fight') stepProjectiles(st, defs, emit); else st.projectiles = [];
    resolveThrows(st, defs, emit);
  }
  for (const f of F) {
    if (f.flash < 999) f.flash++;
    // a combo ends when the defender is actionable again (blocking, recovering, back on its feet)
    if (!['hitstun', 'dizzy', 'thrown'].includes(f.state)) { f.comboHits = 0; f.comboDmg = 0; f.juggles = 0; }
    if (f.stun > 0 && f.state !== 'dizzy' && f.state !== 'hitstun') { if (++f.stunIdle > TUNE.stunDecayDelay) f.stun = Math.max(0, f.stun - TUNE.stunDecay); }
  }
  // KO
  if (st.phase === 'fight') {
    const ko = F.filter((f) => f.hp <= 0);
    if (ko.length) {
      for (const f of ko) { f.state = 'ko'; f.stateT = 0; f.move = null; if (f.y === 0) { f.vy = 5; f.y = 0.001; f.vx = (F[1 - f.side].x < f.x ? 1 : -1) * 3; } emit('ko', { loser: f.side }); }
      endRound(st, ko.length === 2 ? null : 1 - ko[0].side, ko.length === 2 ? 'draw' : 'ko', emit);
    }
  }
  if (st.phase === 'roundEnd') {
    for (const f of F) {
      if (f.state === 'ko') { if (f.y === 0) { f.vx = 0; } continue; }
      if (st.phaseT >= TUNE.winPoseDelay && ['idle', 'walkF', 'walkB', 'crouch', 'block', 'air', 'hitstun', 'getup'].includes(f.state) && f.y === 0) {
        const won = st.roundWinner === f.side;
        f.state = won ? 'win' : (st.roundWinner === null ? 'idle' : 'lose'); f.stateT = 0; f.vx = 0;
      }
    }
    if (st.phaseT >= st.cfg.roundEndFrames) {
      const w = st.wins, R = st.cfg.rounds;
      if (w[0] >= R || w[1] >= R) {
        const winner = w[0] >= R && w[1] >= R ? null : w[0] >= R ? 0 : 1;
        st.phase = 'matchEnd'; st.phaseT = 0;
        st.outcome = { winner, reason: st.roundReason };
        for (const f of F) { f.state = winner === null ? 'idle' : f.side === winner ? 'win' : 'lose'; f.stateT = 0; f.vx = 0; f.vy = 0; f.y = 0; f.move = null; }
        emit('matchEnd', { winner });
      } else {
        st.round++; st.suddenDeath = !!st.nextSudden;
        resetRound(st, defs);
        emit('roundStart', { round: st.round });
      }
    }
  }
}

// ---------------- snapshot (binding shape) ----------------
const ANIM = { idle: 'idle', walkF: 'walk', walkB: 'walkBack', crouch: 'crouch', jumpSquat: 'jump', air: 'jump', knockdown: 'knockdown',
  getup: 'getup', dizzy: 'dizzy', ko: 'ko', win: 'win', lose: 'lose', intro: 'intro', throw: 'throw', thrown: 'thrown' };
function animOf(f, def) {
  if (f.state === 'attack' && f.move) {
    const mv = moveOf(def, f.move.key);
    if (f.grabbed) return { anim: 'throw', frame: f.throwT, len: f.grabbed.hold };
    return { anim: mv.pose, frame: Math.min(f.move.frame, moveTotal(mv)), len: moveTotal(mv) };
  }
  if (f.state === 'block') return { anim: f.held.y < 0 ? 'crouchBlock' : 'block', frame: f.stateT, len: Math.max(1, f.stateT + f.blockstun) };
  if (f.state === 'hitstun') return { anim: f.y > 0 ? 'airHit' : f.crouchHit ? 'hitLow' : 'hitHigh', frame: f.stateT, len: Math.max(1, f.stateT + Math.max(0, f.hitstun)) };
  const anim = ANIM[f.state] ?? 'idle';
  const lens = { knockdown: TUNE.knockdownFrames, getup: TUNE.getupFrames, dizzy: TUNE.dizzyFrames, throw: TUNE.throwFrames, thrown: TUNE.throwFrames, jumpSquat: TUNE.jumpSquat };
  const len = lens[f.state] ?? 60;
  return { anim, frame: lens[f.state] ? Math.min(f.stateT, len) : f.stateT % len, len };
}
function snapshot(st, defs) {
  const F = st.fighters;
  return {
    t: st.t, ticks: st.ticks, phase: st.phase, round: st.round,
    timer: st.timer < 0 ? 99 : Math.ceil(st.timer / 60), wins: [...st.wins], hitstop: st.hitstop,
    fighters: F.map((f) => {
      const a = animOf(f, defs[f.side]);
      return {
        id: f.id, x: r3(f.x), y: r3(f.y), face: f.face, vx: r3(f.vx), vy: r3(f.vy), hp: f.hp, maxHp: f.maxHp, meter: f.meter,
        stun: f.stun, combo: F[1 - f.side].comboHits, state: f.state, anim: a.anim, animFrame: a.frame, animLen: a.len,
        blocking: f.state === 'block', crouching: isCrouching(f), airborne: f.y > 0, invuln: f.invuln > 0 || ['knockdown', 'getup'].includes(f.state),
        flash: f.flash,
      };
    }),
    projectiles: st.projectiles.map((p) => ({ owner: p.owner, x: r3(p.x), y: r3(p.y), face: p.face, kind: p.kind, age: p.age })),
    outcome: st.outcome ? { ...st.outcome } : null,
  };
}
