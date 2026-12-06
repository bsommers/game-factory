// Brawler sim on top of lib/brawler25d.js. Pure, deterministic, DOM-free (botplay runs it headless; the bot clones it).
//   createGame({seed, level, bus}) -> { update(dt, input), snapshot(), clone(), t, score, outcome, ticks }
//   input = {dx, dy, attack}: dx along the level, dy = depth lane (down = toward the camera), attack = held button (edge-detected + buffered).
//   outcome = null | {win:boolean, reason:string}. World: x along level, z lane 0..ZMAX, y height (unused here: no jumps).
import * as B from '../lib/brawler25d.js';
import { TUNING, FOES, ZMAX } from '../core/defs.js';

// Same data as levels/level01.json (a test keeps them identical): the browser imports this, no fetch needed in the single-file build.
export const DEFAULT_LEVEL = Object.freeze({
  id: 'level01', title: 'Back Alley', length: 3400, playerHp: 100, player: { x: 140, z: 160 },
  props: [{ kind: 'crate', x: 700, z: 120 }, { kind: 'crate', x: 1650, z: 220 }],
  pickups: [{ kind: 'health', x: 1100, z: 150 }, { kind: 'health', x: 2000, z: 190 }],
  waves: [
    { at: 450, spawns: [{ type: 'thug', count: 2, side: 'right', delay: 0.3 }] },
    { at: 1300, spawns: [{ type: 'thug', count: 2, side: 'both', delay: 0.3 }, { type: 'brute', count: 1, side: 'right', delay: 1 }] },
    { at: 2000, boss: true, spawns: [{ type: 'thug', count: 1, side: 'left', delay: 0.5 }, { type: 'boss', count: 1, side: 'right', delay: 1 }] },
  ],
});

const MODS = { easy: { hp: 0.7, dmg: 0.8 }, medium: { hp: 1, dmg: 1 }, hard: { hp: 1.3, dmg: 1.2 }, insane: { hp: 1.7, dmg: 1.4 } };
const VIEW_W = 1280;

export function initState(level, seed = 1) {
  const H = TUNING.hero, hp = level.playerHp ?? H.hp, st = level.player ?? { x: 140, z: 160 };
  const s = {
    t: 0, ticks: 0, score: 0, outcome: null, seed, rng: B.rngCreate(seed), uid: 1, combo: 0, comboT: 0, prevAtk: false, events: [],
    mods: MODS[level.difficulty] ?? MODS.medium, length: level.length ?? 3000, id: level.id ?? 'level', title: level.title ?? '',
    cam: B.cameraCreate({ length: level.length ?? 3000, viewW: VIEW_W }), wd: B.waveCreate(structuredClone(level.waves ?? [])),
    tk: B.tokensCreate(TUNING.foe.tokens), foes: [], props: [], pickups: [],
  };
  s.p = B.makeActor({ uid: 0, x: st.x, z: st.z, hp, maxHp: hp, face: 1, atkN: 0, lastAtk: -9, hitDone: true, buf: 0, moving: false });
  for (const o of level.props ?? []) s.props.push(B.propCreate({ uid: s.uid++, ...o }));
  for (const o of level.pickups ?? []) s.pickups.push({ uid: s.uid++, t: 0, ...o });
  return s;
}

const emit = (s, type, extra = {}) => s.events.push({ type, t: s.t, ...extra });
const alive = (s) => s.foes.filter((f) => !f.dead);

function spawnFoe(s, e) {
  const def = FOES[e.type] ?? FOES.thug, p = s.p, left = e.side === 'left';
  const hp = Math.round(def.hp * s.mods.hp);
  const f = B.makeActor({ uid: s.uid++, type: e.type, x: left ? s.cam.x - 40 : s.cam.x + VIEW_W + 40, z: e.z ?? B.rngRange(s.rng, 60, 260), face: left ? 1 : -1, hp, maxHp: hp, state: 'chase', cool: 0.6 + B.rngNext(s.rng), moving: true, boss: !!e.boss });
  s.foes.push(f); return f;
}

function hurtHero(s, dmg, from) {
  const p = s.p; if (p.inv > 0 || p.hp <= 0) return;
  p.hp = Math.max(0, p.hp - dmg); p.inv = TUNING.invuln; p.flash = 0.15; p.vx = Math.sign(p.x - from.x) * 140;
  B.setState(p, p.hp <= 0 ? 'down' : 'hurt', p.hp <= 0 ? 0.8 : 0.3); s.combo = 0; emit(s, 'hurt', { x: p.x, z: p.z });
}

function hurtFoe(s, f, dmg, heavy) {
  f.hp -= dmg; f.flash = 0.12; B.tokenRelease(s.tk, f.uid); f.vx = s.p.face * (heavy ? 320 : 90); s.combo++; s.comboT = 1.5;
  s.score += 10 * Math.min(s.combo, 10); emit(s, 'hit', { x: f.x, z: f.z, heavy });
  if (f.hp <= 0) { f.dead = true; B.setState(f, 'down', 0.7); s.score += FOES[f.type]?.score ?? 100; emit(s, 'ko', { x: f.x, z: f.z }); }
  else if (heavy) B.setState(f, 'down', 0.8); else B.setState(f, 'hurt', 0.3);
}

function heroStrike(s) {
  const p = s.p, H = TUNING.hero, heavy = p.atkN === 2, dmg = H.dmg[p.atkN];
  for (const f of s.foes) if (!f.dead && f.state !== 'down' && B.hitsTarget(p, f, { reach: H.reach, depth: H.depth })) hurtFoe(s, f, dmg, heavy);
  for (const pr of s.props) if (!pr.broken && B.hitsTarget(p, { x: pr.x, z: pr.z, y: 0 }, { reach: H.reach, depth: H.depth + 8 }) && B.propHit(pr, 1) && B.rngChance(s.rng, 0.6)) s.pickups.push({ uid: s.uid++, kind: 'health', x: pr.x, z: pr.z, t: 0 });
}

function stepHero(s, dt, input) {
  const p = s.p, H = TUNING.hero;
  const press = !!input.attack && !s.prevAtk; s.prevAtk = !!input.attack;
  p.buf = press ? 0.18 : Math.max(0, p.buf - dt);
  B.stepKinematics(p, dt, { zMin: 20, zMax: ZMAX - 15, friction: 10 });
  p.moving = false;
  if (p.hp <= 0) { if (p.state !== 'down') B.setState(p, 'down', 0.8); if (p.t >= 0.8) { s.outcome = { win: false, reason: 'dead' }; emit(s, 'lose'); } return; }
  if (p.state === 'attack') {
    if (!p.hitDone && p.t >= p.dur * 0.4) { p.hitDone = true; heroStrike(s); }
    if (p.t >= p.dur) B.setState(p, 'idle');
  } else if (p.state === 'hurt') { if (p.t >= p.dur) B.setState(p, 'idle'); }
  if (p.state === 'idle') {
    if (p.buf > 0) {
      p.atkN = s.t - p.lastAtk <= H.comboWindow + H.atkDur ? (p.atkN + 1) % 3 : 0; p.lastAtk = s.t; p.hitDone = false; p.buf = 0; p.vx = p.face * 70;
      B.setState(p, 'attack', H.atkDur * (p.atkN === 2 ? 1.3 : 1));
    } else {
      let dx = Number.isFinite(input.dx) ? input.dx : 0, dy = Number.isFinite(input.dy) ? input.dy : 0;
      const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len; }
      p.x += dx * H.speed * dt; p.z += dy * H.zSpeed * dt; p.moving = len > 0.05; if (dx) p.face = Math.sign(dx);
    }
  }
  p.x = B.cameraClampX(s.cam, Math.min(p.x, s.length - 30), 30);
}

function stepFoes(s, dt) {
  const p = s.p, F = TUNING.foe, slots = B.assignSurround(alive(s), p, { rx: 150, dz: 40, zMin: 40, zMax: 270 });
  for (const f of s.foes) {
    const def = FOES[f.type] ?? FOES.thug;
    B.stepKinematics(f, dt, { zMin: 20, zMax: 285, friction: 8 });
    f.cool = Math.max(0, (f.cool ?? 0) - dt); f.moving = false;
    switch (f.state) {
      case 'hurt': if (f.t >= f.dur) B.setState(f, 'chase'); break;
      case 'down': if (!f.dead && f.t >= f.dur) { f.inv = 0.4; B.setState(f, 'chase'); } break;
      case 'recover': if (f.t >= f.dur) B.setState(f, 'chase'); break;
      case 'windup':
        f.face = Math.sign(p.x - f.x) || f.face;
        if (f.t >= f.dur) {
          if (B.hitsTarget(f, p, { reach: F.reach, depth: F.depth })) hurtHero(s, Math.round(def.dmg * s.mods.dmg), f);
          B.tokenRelease(s.tk, f.uid); f.cool = F.cooldown; B.setState(f, 'recover', 0.3);
        } break;
      default: { // chase
        const side = f.x < p.x ? -1 : 1;
        let tx, tz;
        if (p.hp > 0 && f.cool <= 0 && B.tokenAcquire(s.tk, f.uid)) { tx = p.x + side * (F.reach - 22); tz = p.z; }
        else { const sl = slots.get(f.uid) ?? { x: p.x + side * 150, z: p.z }; tx = sl.x; tz = sl.z; }
        const dx = tx - f.x, dz = tz - f.z, d = Math.hypot(dx, dz);
        f.face = Math.sign(p.x - f.x) || f.face;
        if (d > 6) { const v = Math.min(d, def.speed * F.speedMul * dt) / d; f.x += dx * v; f.z += dz * v * 0.8; f.moving = true; }
        if (f.cool <= 0 && s.tk.held.includes(f.uid) && Math.abs(p.x - f.x) <= F.reach - 10 && Math.abs(p.z - f.z) <= F.depth) B.setState(f, F.windup > 0 ? 'windup' : 'recover', F.windup);
      }
    }
  }
  B.separate(alive(s), { dx: 40, dz: 14 });
  s.foes = s.foes.filter((f) => !(f.dead && f.t >= f.dur));
  B.tokenPrune(s.tk, alive(s).map((f) => f.uid));
}

/** Boss framing (lib/brawler25d bossCameraStep/bossKeepInFrame): a boss walks in freely, then stays a margin inside the locked window; the window leans toward the hero/boss midpoint. */
function stepBossFrame(s, dt) {
  const boss = s.foes.find((f) => f.boss && !f.dead);
  if (boss && !boss.entered && boss.x >= s.cam.x + B.BOSS_CAM.margin && boss.x <= s.cam.x + VIEW_W - B.BOSS_CAM.margin) boss.entered = true;
  B.bossCameraStep(s.cam, { heroX: s.p.x, bossX: boss ? boss.x : null, entered: !!boss?.entered }, dt);
  if (boss?.entered) {
    boss.x = B.bossKeepInFrame(s.cam, boss.x);
    const h = B.bossHomeStep(s.cam, boss, dt); // a boss pinned at the edge steps back toward the home line
    boss.x = h.x; boss.retreat = h.retreat;
  }
}

/** Advance a state by dt. Mutates `s`; returns the events that happened. */
export function step(s, dt, input = {}) {
  s.events = [];
  if (s.outcome) return s.events;
  s.t += dt; s.ticks++; s.comboT -= dt; if (s.comboT <= 0) s.combo = 0;
  stepHero(s, dt, input);
  B.cameraFollow(s.cam, s.p.x, dt); B.cameraNoteMove(s.cam);
  if (B.waveTrigger(s.wd, s.cam.x)) { B.cameraLock(s.cam, s.cam.x); emit(s, 'wave', { i: s.wd.i }); }
  for (const e of B.waveDue(s.wd, dt)) spawnFoe(s, e);
  stepFoes(s, dt);
  stepBossFrame(s, dt);
  if (B.waveCleared(s.wd, alive(s).length)) B.cameraUnlock(s.cam);
  for (const pk of s.pickups) pk.t += dt;
  s.pickups = s.pickups.filter((pk) => {
    if (!B.pickupNear(pk, s.p) || s.p.hp <= 0 || s.p.hp >= s.p.maxHp) return true;
    s.p.hp = Math.min(s.p.maxHp, s.p.hp + TUNING.pickupHeal); emit(s, 'pickup', { x: pk.x, z: pk.z }); return false;
  });
  if (!s.outcome && B.waveAllDone(s.wd) && alive(s).length === 0) {
    s.outcome = { win: true, reason: 'cleared' }; s.score += s.p.hp * 10; emit(s, 'win');
  }
  return s.events;
}

const pose = (a, isHero) => {
  if (a.state === 'attack') return { pose: 'attack' + (a.atkN + 1), phase: a.dur ? a.t / a.dur : 0 };
  if (a.state === 'windup') return { pose: 'attack1', phase: Math.min(0.5, (a.t / a.dur) * 0.5) };
  if (a.state === 'recover') return { pose: 'attack1', phase: 0.55 + 0.45 * Math.min(1, a.t / (a.dur || 1)) };
  if (a.state === 'hurt') return { pose: 'hurt', phase: a.t / (a.dur || 1) };
  if (a.state === 'down') return { pose: a.dead || (isHero && a.hp <= 0) ? 'ko' : 'down', phase: 1 };
  return { pose: a.moving ? 'walk' : 'idle', phase: 0 };
};
const actorView = (a, isHero) => ({ uid: a.uid, type: a.type ?? 'hero', x: a.x, y: a.y, z: a.z, face: a.face, hp: a.hp, maxHp: a.maxHp, flash: a.flash, inv: a.inv, dead: !!a.dead, boss: !!a.boss, ...pose(a, isHero) });

export function snapshot(s) {
  return {
    t: s.t, level: { id: s.id, title: s.title, length: s.length }, cam: { x: s.cam.x, locked: s.cam.locked, go: s.cam.go, lockLo: s.cam.lockLo, lockHi: s.cam.lockHi },
    player: { ...actorView(s.p, true), combo: s.combo }, foes: s.foes.map((f) => actorView(f, false)),
    props: s.props.map((r) => ({ uid: r.uid, kind: r.kind, x: r.x, z: r.z, broken: r.broken, flash: r.flash })), pickups: s.pickups.map((k) => ({ uid: k.uid, kind: k.kind, x: k.x, z: k.z })),
    score: s.score, combo: s.combo, wave: { i: s.wd.i, total: s.wd.waves.length, active: s.wd.active }, outcome: s.outcome, events: s.events,
  };
}

function wrap(s, bus) {
  return {
    update(dt, input) { for (const e of step(s, dt, input)) bus?.emit(e.type, e); },
    snapshot: () => snapshot(s),
    clone: () => wrap(structuredClone(s), null), // events off: the bot's lookahead must not fire sounds
    get t() { return s.t; }, get score() { return s.score; }, get outcome() { return s.outcome; }, get ticks() { return s.ticks; },
  };
}

export function createGame({ seed = 1, level = DEFAULT_LEVEL, bus = null } = {}) {
  return wrap(initState(level, seed), bus);
}
