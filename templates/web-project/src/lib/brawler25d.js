// brawler25d: a GENERIC, game-agnostic 2.5D beat-'em-up engine kit (lane/depth brawler). Zero dependencies, DOM-free, deterministic.
// Everything is plain data plus pure-ish functions that mutate the objects you hand them, so a whole game state survives
// structuredClone() (the bot's look-ahead clones the game). No game names live here; a game supplies stats and rules.
//
// World: x along the level, z = depth lane (0 back .. zMax front), y = height above the floor (up is +). Time in seconds.
//
// API
//   RNG        rngCreate(seed) -> {s} · rngNext(r) in [0,1) · rngRange(r,a,b) · rngInt(r,n) · rngPick(r,arr) · rngChance(r,p)
//   Actors     makeActor(o) · setState(a,state,dur) (resets a.t) · phase01(a) (a.t/a.dur in 0..1) · stepKinematics(a,dt,env)
//              (gravity, knock velocity vx, lane velocity vz, bounds; returns 'landed' | null)
//   Combat     hitsTarget(src,tgt,{reach,back,depth,maxY,radius}) depth-tolerant box test with facing ·
//              inRadius(src,tgt,{rx,depth}) (360 degree) · separate(actors,{dx,dz,push}) soft crowd spacing
//   Director   tokensCreate(max) · tokenAcquire(tk,uid) · tokenRelease(tk,uid) · tokenPrune(tk,aliveUids) ·
//              assignSurround(foes,center,{rx,dz,zMin,zMax}) -> Map uid -> {x,z}
//   Camera     cameraCreate({length,viewW}) · cameraFollow(cam,targetX,dt) · cameraLock(cam,lo,hi) · cameraUnlock(cam) (starts GO) ·
//              cameraClampX(cam,x,margin) · cameraNoteMove(cam) (clears GO once the camera has advanced)
//   Boss frame (opt-in) bossCameraStep(cam,{heroX,bossX,entered},dt,{range,speed}) slides the LOCKED window toward the hero/boss midpoint ·
//              bossKeepInFrame(cam,x,{margin}) keeps a boss a margin inside the frame (skip it while the boss is still entering)
//              bossHomeStep(cam,{x,retreat},dt,{speed}) -> {x,retreat,moving}: a pinned boss steps back from 80% to 70% of the frame ·
//              bossStandoffX(cam,bossX,reach) / bossStandoffDx(heroX,bossX,spotX): autopilot standoff on the screen-centre side of the boss
//   Waves      waveCreate(waves) · waveTrigger(wd,camX) -> wave|null (starts it) · waveDue(wd,dt) -> spawn entries now due ·
//              waveCleared(wd,aliveFoes) -> true once (advances) · waveAllDone(wd)
//   Dialogue   dlgCreate(secondsPerLine) · dlgPush(q,lines) · dlgStep(q,dt,skip) · dlgCurrent(q) -> {who,text,t}|null
//   Projectile projSpawn(list,uid,o) · projStep(p,dt) -> alive (supports boomerang via p.turn) · projHits(p,tgt,{dx,dz,maxY})
//   Props      propCreate(o) · propHit(prop,n) -> broke · pickupNear(pk,a,{dx,dz}) · hazardCreate(o) · hazardStep(h,dt) -> alive ·
//              hazardContains(h,a)
//   Misc       clamp(v,a,b) · sign(v)
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sign = (v) => (v < 0 ? -1 : v > 0 ? 1 : 0);

// ---------------------------------------------------------------- RNG (mulberry32 on a plain {s} so it clones)
export const rngCreate = (seed = 1) => ({ s: (seed | 0) || 1 });
export function rngNext(r) {
  r.s = (r.s + 0x6d2b79f5) | 0;
  let t = Math.imul(r.s ^ (r.s >>> 15), 1 | r.s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const rngRange = (r, a, b) => a + (b - a) * rngNext(r);
export const rngInt = (r, n) => Math.floor(rngNext(r) * n);
export const rngPick = (r, arr) => arr[rngInt(r, arr.length)];
export const rngChance = (r, p) => rngNext(r) < p;

// ---------------------------------------------------------------- actors
export function makeActor(o = {}) {
  return { uid: 0, x: 0, y: 0, z: 150, vx: 0, vy: 0, vz: 0, face: 1, hp: 1, maxHp: 1, state: 'idle', t: 0, dur: 0, inv: 0, flash: 0, ...o };
}
export function setState(a, state, dur = 0) { a.state = state; a.t = 0; a.dur = dur; }
export const phase01 = (a) => (a.dur > 0 ? clamp(a.t / a.dur, 0, 1) : (a.t * 1.6) % 1);

/** Integrate one step. env = {gravity, zMin, zMax, xMin, xMax, friction}. a.vx is knockback/dash velocity (decays by friction/s), a.vz lane velocity. */
export function stepKinematics(a, dt, env) {
  a.t += dt;
  a.x += a.vx * dt;
  a.z += a.vz * dt;
  let landed = null;
  if (a.y > 0 || a.vy > 0) {
    a.vy -= (env.gravity ?? 1700) * dt;
    a.y += a.vy * dt;
    if (a.y <= 0) { a.y = 0; a.vy = 0; landed = 'landed'; }
  }
  const f = Math.max(0, 1 - (env.friction ?? 8) * dt);
  a.vx *= f;
  if (Math.abs(a.vx) < 1) a.vx = 0;
  a.z = clamp(a.z, env.zMin ?? 0, env.zMax ?? 300);
  if (env.xMin != null) a.x = Math.max(env.xMin, a.x);
  if (env.xMax != null) a.x = Math.min(env.xMax, a.x);
  if (a.inv > 0) a.inv = Math.max(0, a.inv - dt);
  if (a.flash > 0) a.flash = Math.max(0, a.flash - dt);
  return landed;
}

// ---------------------------------------------------------------- hit / hurt boxes with depth tolerance
/** Does src's frontal box reach tgt? reach = px ahead, back = px behind, depth = |dz| tolerance, maxY = tgt must be at or below (low attacks). */
export function hitsTarget(src, tgt, box) {
  const dx = (tgt.x - src.x) * src.face;
  const r = box.radius ?? 22;
  if (dx > (box.reach ?? 60) + r || dx < -(box.back ?? 0) - r) return false;
  if (Math.abs(tgt.z - src.z) > (box.depth ?? 18)) return false;
  if (box.maxY != null && tgt.y > box.maxY) return false;
  return true;
}
/** 360 degree area test (spin attacks). */
export function inRadius(src, tgt, o) {
  return Math.abs(tgt.x - src.x) <= (o.rx ?? 100) && Math.abs(tgt.z - src.z) <= (o.depth ?? 40);
}
/** Soft crowd spacing: nudges overlapping actors apart (deterministic: input order). */
export function separate(actors, o = {}) {
  const dx = o.dx ?? 34, dz = o.dz ?? 12, push = o.push ?? 1;
  for (let i = 0; i < actors.length; i++) {
    for (let j = i + 1; j < actors.length; j++) {
      const a = actors[i], b = actors[j];
      const ox = dx - Math.abs(a.x - b.x), oz = dz - Math.abs(a.z - b.z);
      if (ox > 0 && oz > 0) {
        if (ox < oz * 3) { const s = (a.x <= b.x ? -1 : 1) * ox * 0.5 * push; a.x += s; b.x -= s; }
        else { const s = (a.z <= b.z ? -1 : 1) * oz * 0.5 * push; a.z += s; b.z -= s; }
      }
    }
  }
}

// ---------------------------------------------------------------- attack-token director + surround slots
export const tokensCreate = (max = 2) => ({ max, held: [] });
export function tokenAcquire(tk, uid) {
  if (tk.held.includes(uid)) return true;
  if (tk.held.length >= tk.max) return false;
  tk.held.push(uid); return true;
}
export function tokenRelease(tk, uid) { const i = tk.held.indexOf(uid); if (i >= 0) tk.held.splice(i, 1); }
export function tokenPrune(tk, aliveUids) { tk.held = tk.held.filter((u) => aliveUids.includes(u)); }

/** Surround slots: each foe takes the side it is already on (ties by uid), stacked outward in x and fanned out in z. -> Map uid -> {x,z} */
export function assignSurround(foes, c, o = {}) {
  const rx = o.rx ?? 190, dz = o.dz ?? 46, zMin = o.zMin ?? 20, zMax = o.zMax ?? 285;
  const out = new Map(), sides = { '-1': [], '1': [] };
  const sorted = [...foes].sort((a, b) => a.uid - b.uid);
  for (const f of sorted) sides[f.x < c.x ? '-1' : f.x > c.x ? '1' : (f.uid % 2 ? '1' : '-1')].push(f);
  // balance: if one side holds 3+ more than the other, move the furthest overflow foe across
  for (let g = 0; g < 4 && Math.abs(sides['-1'].length - sides['1'].length) > 2; g++) {
    const big = sides['-1'].length > sides['1'].length ? '-1' : '1', small = big === '1' ? '-1' : '1';
    sides[small].push(sides[big].pop());
  }
  for (const k of ['-1', '1']) {
    sides[k].sort((a, b) => Math.abs(a.x - c.x) - Math.abs(b.x - c.x) || a.uid - b.uid);
    sides[k].forEach((f, i) => {
      const ring = i >> 1, up = i % 2 === 0 ? 1 : -1;
      out.set(f.uid, { x: c.x + Number(k) * (rx + ring * 90), z: clamp(c.z + up * (dz * (1 + ring)) * (i === 0 ? 0 : 1), zMin, zMax) });
    });
  }
  return out;
}

// ---------------------------------------------------------------- camera with lock zones and GO
export function cameraCreate({ length = 4800, viewW = 1280 } = {}) {
  return { x: 0, minX: 0, maxX: Math.max(0, length - viewW), viewW, locked: false, lockLo: 0, lockHi: viewW, go: false, goFrom: 0, lead: [0.3, 0.45], length };
}
export function cameraFollow(cam, targetX, dt) {
  if (cam.locked) { cam.x = cam.lockLo; return; }
  const lo = targetX - cam.viewW * cam.lead[1], hi = targetX - cam.viewW * cam.lead[0];
  let x = cam.x;
  if (x < lo) x = lo; else if (x > hi) x = hi;
  x = clamp(x, cam.minX, cam.maxX);
  const lim = (cam.maxSpeed ?? 700) * dt; // ease after an unlock instead of snapping
  cam.x = cam.x + clamp(x - cam.x, -lim, lim);
  x = cam.x;
  if (x - 120 > cam.minX) cam.minX = x - 120;
}
export function cameraLock(cam, lo, hi) { cam.locked = true; cam.lockLo = lo; cam.lockHi = hi ?? lo + cam.viewW; cam.go = false; cam.x = lo; if (lo - 120 > cam.minX) cam.minX = lo - 120; }
export function cameraUnlock(cam) { cam.locked = false; cam.go = true; cam.goFrom = cam.x; }
export function cameraNoteMove(cam) { if (cam.go && cam.x - cam.goFrom > 260) cam.go = false; }
/** Keep a world x inside the visible (or locked) window. */
export function cameraClampX(cam, x, margin = 40) {
  const lo = cam.x + margin;
  const hi = (cam.locked ? cam.lockHi : cam.x + cam.viewW) - margin;
  return clamp(x, lo, Math.max(lo, hi));
}

// ---------------------------------------------------------------- boss framing (opt-in, pure, deterministic)
export const BOSS_CAM = Object.freeze({ range: 260, speed: 260, margin: 110 });
/**
 * Boss-fight framing. While the camera is locked (cameraLock), slide the window up to `range` px to the right of lockLo toward the
 * hero/boss midpoint, at most `speed` px/s (smoothed), never past cam.maxX. Not locked: offset resets to 0 and the camera is untouched.
 * target = {heroX, bossX = null (no boss alive), entered = true}. A boss that has not entered yet pulls the view toward the entrance (the right edge).
 * Call it right after cameraFollow(). Mutates cam.x, cam.lockHi and cam.bossOff (plain data, survives structuredClone). Returns the offset.
 */
export function bossCameraStep(cam, { heroX = 0, bossX = null, entered = true } = {}, dt = 1 / 60, { range = BOSS_CAM.range, speed = BOSS_CAM.speed } = {}) {
  if (!cam.locked) { cam.bossOff = 0; return 0; }
  const maxOff = Math.max(0, Math.min(range, cam.maxX - cam.lockLo));
  let target = 0;
  if (bossX !== null && bossX !== undefined) target = entered ? clamp((heroX + bossX) / 2 - cam.viewW / 2 - cam.lockLo, 0, maxOff) : maxOff;
  const off = cam.bossOff ?? 0, step = speed * dt;
  cam.bossOff = off + clamp(target - off, -step, step);
  cam.x = cam.lockLo + cam.bossOff; cam.lockHi = cam.x + cam.viewW;
  return cam.bossOff;
}
/** Clamp a boss x to [cam.x + margin, cam.x + viewW - margin] so knockdowns never fling it out of frame. Do not call during its entrance. */
export function bossKeepInFrame(cam, x, { margin = BOSS_CAM.margin } = {}) {
  return clamp(x, cam.x + margin, Math.max(cam.x + margin, cam.x + cam.viewW - margin));
}

// Boss edge-pinning fix: a boss that reaches the keep-in-frame clamp line (~80% of the frame) steps back toward a home line (~70%)
// instead of standing pinned against the edge. Pure: pass {x, retreat} and a speed, get the next {x, retreat, moving}.
export const BOSS_EDGE_FRAC = 0.8, BOSS_HOME_FRAC = 0.7;
export function bossHomeStep(cam, boss, dt = 1 / 60, { speed = 100, edgeFrac = BOSS_EDGE_FRAC, homeFrac = BOSS_HOME_FRAC } = {}) {
  const edge = cam.x + cam.viewW * edgeFrac, home = cam.x + cam.viewW * homeFrac;
  let retreat = !!boss.retreat;
  const x = boss.x;
  if (x >= edge - 2) retreat = true;
  if (retreat) {
    if (x <= home) retreat = false;
    else return { x: Math.max(home, x - speed * dt), retreat: true, moving: true };
  }
  return { x, retreat, moving: false };
}
/** Where the hero should stand in a locked boss fight: on the screen-centre side of the boss, `reach * factor` away (never past it). */
export function bossStandoffX(cam, bossX, reach, { factor = 0.8 } = {}) {
  const side = bossX > cam.x + cam.viewW / 2 ? -1 : 1;
  return bossX + side * reach * factor;
}
/** Autopilot move axis (-1..1) toward the standoff spot: proportional ramp, dead zone `tol`, then a faint nudge toward the boss so the hero keeps facing it. */
export function bossStandoffDx(heroX, bossX, spotX, { tol = 8, ramp = 30, nudge = 0.06 } = {}) {
  const err = spotX - heroX;
  if (Math.abs(err) > tol) return sign(err) * Math.min(1, Math.abs(err) / ramp);
  return nudge * sign(bossX - heroX);
}

// ---------------------------------------------------------------- wave director
export function waveCreate(waves = []) { return { waves, i: 0, active: false, clock: 0, queue: [] }; }
/** If the next wave is not active and the camera reached its trigger, activate it and return it. */
export function waveTrigger(wd, camX) {
  if (wd.active || wd.i >= wd.waves.length) return null;
  const w = wd.waves[wd.i];
  if (camX < (w.at ?? 0)) return null;
  wd.active = true; wd.clock = 0; wd.queue = [];
  let n = 0;
  for (const sp of w.spawns ?? []) {
    const count = Math.max(1, Math.round(sp.count ?? 1));
    for (let k = 0; k < count; k++) {
      wd.queue.push({ t: (sp.delay ?? 0) + k * 0.55, type: sp.type, side: sp.side === 'both' ? (n % 2 ? 'right' : 'left') : (sp.side ?? 'right'), z: sp.z, boss: !!(w.boss && sp.type === (w.spawns[w.spawns.length - 1]?.type) && k === count - 1) });
      n++;
    }
  }
  wd.queue.sort((a, b) => a.t - b.t);
  return w;
}
export function waveDue(wd, dt) {
  if (!wd.active) return [];
  wd.clock += dt;
  const due = [];
  while (wd.queue.length && wd.queue[0].t <= wd.clock) due.push(wd.queue.shift());
  return due;
}
/** True exactly once when the active wave has spawned everything and no foe remains. */
export function waveCleared(wd, aliveFoes) {
  if (!wd.active || wd.queue.length || aliveFoes > 0) return false;
  wd.active = false; wd.i++; return true;
}
export const waveAllDone = (wd) => !wd.active && wd.i >= wd.waves.length;

// ---------------------------------------------------------------- dialogue queue
export const dlgCreate = (per = 2.5) => ({ per, lines: [], t: 0 });
export function dlgPush(q, lines) { for (const l of lines ?? []) q.lines.push({ who: l.who, text: l.text }); if (q.lines.length === (lines?.length ?? 0)) q.t = 0; }
/** Advance. skip = a button press edge this tick. Returns the line that just ended (or null). */
export function dlgStep(q, dt, skip) {
  if (!q.lines.length) return null;
  q.t += dt;
  if (skip || q.t >= q.per) { q.t = 0; return q.lines.shift(); }
  return null;
}
export const dlgCurrent = (q) => (q.lines.length ? { who: q.lines[0].who, text: q.lines[0].text, t: q.t } : null);

// ---------------------------------------------------------------- projectiles, props, pickups, hazards
export function projSpawn(list, uid, o) {
  const p = { uid, kind: 'bolt', x: 0, y: 40, z: 150, vx: 0, face: 1, t: 0, life: 2.5, dmg: 5, team: 'foe', ...o };
  list.push(p); return p;
}
/** Move a projectile. p.turn (seconds) makes it a boomerang. Returns false when it expired. */
export function projStep(p, dt) {
  p.t += dt;
  if (p.turn != null && !p.turned && p.t >= p.turn) { p.turned = true; p.vx = -p.vx; }
  p.x += p.vx * dt;
  return p.t < p.life;
}
export function projHits(p, tgt, o = {}) {
  return Math.abs(p.x - tgt.x) <= (o.dx ?? 30) && Math.abs(p.z - tgt.z) <= (o.dz ?? 18) && (o.maxY == null || tgt.y <= o.maxY);
}
export const propCreate = (o) => ({ uid: 0, kind: 'crate', x: 0, z: 150, hp: 3, maxHp: 3, broken: false, flash: 0, ...o });
export function propHit(prop, n = 1) {
  if (prop.broken) return false;
  prop.hp -= n; prop.flash = 0.1;
  if (prop.hp <= 0) { prop.broken = true; return true; }
  return false;
}
export const pickupNear = (pk, a, o = {}) => Math.abs(pk.x - a.x) <= (o.dx ?? 44) && Math.abs(pk.z - a.z) <= (o.dz ?? 30);
export const hazardCreate = (o) => ({ uid: 0, kind: 'germ', x: 0, z: 150, r: 70, t: 0, life: 4, tick: 0, ...o });
export function hazardStep(h, dt) { h.t += dt; h.tick = Math.max(0, h.tick - dt); return h.t < h.life; }
export const hazardContains = (h, a) => Math.abs(a.x - h.x) <= h.r && Math.abs(a.z - h.z) <= h.r * 0.45;
