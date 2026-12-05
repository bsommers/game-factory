// Entry point (fighter-2.5d overlay): title menu -> fight (sim src/sim on lib/fighter2d.js, view src/render on three.js) -> result -> next match.
// Smoke convention (docs/BOTPLAY.md): `?autostart=1[&seed=N][&bot=1][&level=level02][&diff=hard][&p1=blue][&versus=1]` skips the menu and
// starts at once; the running game is published as `window.__game` = { t, ticks, outcome, seed, viewReady, snapshot() } so
// tools/smoke_web.sh / tools/shot.mjs can assert the sim advanced and the models loaded.
// menu:begin
import { createStartMenu, DEFAULT_OPTIONS } from './ui/startmenu.js';
import { DIFFICULTIES } from './levels/difficulty.js';
// menu:end
import { loadSettings, saveSettings, extendSettings } from './core/settings.js';
import { recordScore } from './core/scores.js';
import { createBus } from './core/events.js';
import { DT, EVENTS } from './core/defs.js';
import { createTouch } from './ui/touch.js';
import { installResponsive } from './ui/fit.js';
import { createHud } from './ui/hud.js';
import { createGame, DEFAULT_LEVEL } from './sim/game.js';
import { createBot } from './sim/autopilot.js';
import { applyDifficulty } from './levels/difficulty.js';
import { LADDER } from './data/ladder.js';
import { ROSTER, ROSTER_IDS, LOOKS } from './data/roster.js';
import { createInput, createTouchAdapter } from './input/input.js';
import { createSfx } from './audio/sfx.js';

const c = document.getElementById('game');
const hudRoot = document.getElementById('hud');
const resultEl = document.getElementById('result');
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const autostart = params.get('autostart') === '1';

extendSettings({ fighter: 'red', mode: 'arcade' });
let settings = loadSettings();
let game = null, bot = null, seed = 1, started = false, acc = 0, last = 0, ladderI = 0, endT = 0, opts0 = {}, attract = false;
let menu = null; // start/pause menu handle (docs/MENU.md); stays null without a menu
let view = null, viewReady = false, loadToken = 0;
const events = [];                  // bus events since the last rendered frame (view FX + HUD + audio)
const bus = createBus();
for (const type of EVENTS) bus.on(type, (p) => events.push({ type, ...(p ?? {}) }));
const input = createInput();
const touch = createTouch(c, { buttons: [{ id: 'lp', label: 'P' }, { id: 'lk', label: 'K' }, { id: 'hp', label: 'HP' }, { id: 'hk', label: 'HK' }] });
const touchIn = createTouchAdapter();
const sfx = createSfx({ volume: settings.mute ? 0 : settings.master * settings.sfx });
const hud = hudRoot ? createHud(hudRoot) : null;

// three.js view, loaded lazily: the sim, HUD and smoke contract work without it (Node tests, no WebGL).
const viewP = import('./render/view.js').then((m) => { view = m.createView(c); return view; }).catch((e) => { console.warn('view unavailable:', e?.message || e); return null; });

// Responsive fit (src/ui/fit.js): CSS size inside the safe area, touch placement, fullscreen (F), portrait hint. The WebGL backing store
// follows fit.backW x backH; the DOM HUD is laid over the canvas rect and scales with --u (1 at 1280 CSS px wide).
installResponsive({ canvas: c, stage: document.getElementById('stage'), getStyle: () => 'toon', onFit: (fit) => {
  viewP.then((v) => v?.resize(fit.backW, fit.backH));
  for (const e of [hudRoot, resultEl]) {
    if (!e) continue;
    const r = c.getBoundingClientRect();
    Object.assign(e.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    e.style.setProperty('--u', String(r.width / 1280));
  }
} });

function publish(gm, sd) {
  // Getters, not a snapshot copy: smoke reads live values. Never put the DOM or functions with side effects on this object.
  const handle = { seed: sd, snapshot: () => gm.snapshot() };
  for (const k of ['t', 'ticks', 'outcome']) Object.defineProperty(handle, k, { get: () => gm[k], enumerable: true });
  Object.defineProperty(handle, 'viewReady', { get: () => viewReady, enumerable: true });
  window.__game = handle;
}

const levelAt = (i) => LADDER[Math.max(0, Math.min(LADDER.length - 1, i))];
function startGame(opts = {}) {
  opts0 = opts; attract = !!opts.attract;
  seed = Number.isFinite(opts.seed) && opts.seed > 0 ? opts.seed : (Date.now() % 100000) + 1;
  if (opts.levelId) ladderI = Math.max(0, LADDER.findIndex((l) => l.id === opts.levelId));
  const versus = opts.versus ?? settings.mode === 'versus';
  const p1 = ROSTER[opts.p1] ? opts.p1 : ROSTER[settings.fighter] ? settings.fighter : levelAt(ladderI).p1;
  const level = { ...applyDifficulty(levelAt(ladderI), opts.diff ?? settings.difficulty), p1, p2human: versus && !opts.bot };
  events.length = 0;
  game = createGame({ seed, level, bus });
  bot = opts.bot ? createBot({ skill: 1, seed }) : null;
  acc = 0; endT = 0; started = true; viewReady = false;
  if (resultEl) resultEl.hidden = true;
  if (attract) { hud?.hide(); bot = createBot({ skill: 1, seed }); } else hud?.setup({ names: [LOOKS[level.p1]?.name ?? level.p1, LOOKS[level.p2]?.name ?? level.p2], colors: [LOOKS[level.p1]?.color, LOOKS[level.p2]?.color], rounds: level.rounds ?? 2 });
  if (!attract) publish(game, seed);
  const token = ++loadToken;
  viewP.then((v) => v?.load({ p1: level.p1, p2: level.p2, stage: level.stage })).then((v) => { if (v && token === loadToken) viewReady = true; })
    .catch((e) => console.error('view load failed:', e));
}

function inputs() {
  const versus = !!game.level.p2human;
  const p1 = bot ? bot.decide(game) : (() => { const t = touch.sample(); const k = input.sample(0, { versus }); return t.active || Object.keys(t.pressed ?? {}).length ? touchIn.sample(t) : k; })();
  return versus ? [p1, input.sample(1, { versus })] : p1;
}

function showResult() {
  if (!resultEl) return;
  const o = game.outcome, last = ladderI >= LADDER.length - 1, vs = !!game.level.p2human;
  const head = vs ? (o.win ? 'PLAYER 1 WINS' : 'PLAYER 2 WINS') : o.win ? (last ? 'LADDER CLEAR!' : 'YOU WIN') : 'YOU LOSE';
  const next = vs ? 'Enter: rematch' : o.win ? (last ? 'Enter: back to the title' : 'Enter: next match') : 'Enter: retry';
  resultEl.innerHTML = `<div class="res-card"><h2>${head}</h2><p>score ${game.score}</p><p class="res-next">${next} &middot; Esc: menu</p></div>`;
  resultEl.hidden = false;
  if (!vs) recordScore(game.level.id, { score: game.score, win: o.win, t: game.t });
}
function advance() {
  if (!game?.outcome) return;
  const vs = !!game.level.p2human;
  if (!vs && game.outcome.win) {
    if (ladderI >= LADDER.length - 1) { ladderI = 0; if (menu) { quitToTitle(); return; } }
    else ladderI++;
  }
  startGame({ ...opts0, levelId: LADDER[ladderI].id, seed: opts0.bot ? seed + 1 : undefined });
}
function quitToTitle() {
  started = false; delete window.__game;
  if (resultEl) resultEl.hidden = true; hud?.hide();
  startAttract();
  menu?.open('main');
}
/** Title-screen attract mode: the autopilot vs the CPU behind the menu (no HUD, no scores, loops). */
function startAttract() {
  const p1 = ROSTER_IDS[Math.floor(Math.random() * ROSTER_IDS.length)];
  startGame({ attract: true, p1, levelId: LADDER[LADDER.length - 1].id, versus: false });
  started = false;
}

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  if (attract && game?.outcome && endT >= 2.2) startAttract();
  if (game && (attract || !(menu && menu.isOpen)) && endT < 2.2) { // the menu doubles as pause; after the match, ~2 s of win poses then the result
    acc = Math.min(acc + dt, 0.25);                   // clamp: a background tab must not fast-forward the sim
    while (acc >= DT) { game.update(DT, inputs()); acc -= DT; if (game.outcome) endT += DT; }
    if (endT >= 2.2 && !attract) { showResult(); if (bot) setTimeout(advance, 2500); }
  }
  last = now;
  const snap = game ? game.snapshot() : null;
  const evs = events.splice(0);
  for (const ev of evs) { sfx.event(ev); hud?.event(ev, snap); }
  hud?.update(snap, dt);
  if (view && snap && viewReady) view.render(snap, evs, dt);
  requestAnimationFrame(frame);
}

addEventListener('keydown', (e) => {
// menu:begin
  if (menu && e.key === 'Escape' && menu.handleKey(e)) { e.preventDefault(); return; } // Esc: pause / back / resume
  if (menu && (e.key === 'p' || e.key === 'P')) { menu.toggle(); return; }
// menu:end
  if (attract) return;
  if (e.code === 'Enter' && game?.outcome && endT >= 2.2) advance();
  if (e.code === 'KeyR' && started && !menu?.isOpen) startGame({ ...opts0, seed: undefined });
});

if (autostart) {
  const seedParam = Number(params.get('seed'));
  startGame({ seed: seedParam, bot: params.get('bot') === '1', diff: params.get('diff') ?? undefined, levelId: params.get('level') ?? undefined,
    p1: params.get('p1') ?? undefined, versus: params.get('versus') === '1' });
} else {
// menu:begin
  menu = createStartMenu({
    title: '__NAME__',
    tagline: 'a 2.5D versus fighter scaffolded by game-factory',
    levels: LADDER.map((l) => l.id), titles: Object.fromEntries(LADDER.map((l) => [l.id, l.title])),
    controls: [['A D / Arrows', 'Walk (hold back = block)'], ['W / Space / Up', 'Jump'], ['S / Down', 'Crouch'],
      ['U I O  (or Z X C)', 'Light / medium / heavy punch'], ['J K L  (or V B N)', 'Light / medium / heavy kick'],
      ['236 + P', 'quarter circle forward + punch (Blue: Spark Orb)'], ['623 + P', 'forward, down, down-forward + punch (Red: Rising Fist)'],
      ['P2 (versus)', 'Arrows + Numpad 4 5 6 / 1 2 3'], ['Gamepad', 'X Y RB punches, A B RT kicks'], ['Enter / R / Esc', 'Next / restart / pause']],
    options: [...DEFAULT_OPTIONS,
      { type: 'choice', key: 'fighter', label: 'Fighter', values: ROSTER_IDS.map((id) => [id, LOOKS[id]?.name ?? id]) },
      { type: 'choice', key: 'mode', label: 'Mode', values: [['arcade', 'Arcade (vs CPU)'], ['versus', 'Versus (2 players)']] },
      { type: 'choice', key: 'difficulty', label: 'Difficulty', values: DIFFICULTIES.map((d) => [d, d[0].toUpperCase() + d.slice(1)]) }],
    getSettings: () => settings,
    onSettings: (s) => { settings = s; saveSettings(s); sfx.setVolume(s.mute ? 0 : s.master * s.sfx); },
    onPlay: (id) => { startGame({ levelId: id ?? DEFAULT_LEVEL.id }); menu.close(true); },
    onResume: () => {},
    canResume: () => started,
    onQuit: () => { started = false; delete window.__game; if (resultEl) resultEl.hidden = true; hud?.hide(); startAttract(); },
  });
  startAttract();
  menu.open('main');
// menu:end
//! startGame({ levelId: DEFAULT_LEVEL.id }); // scaffolded with --menu none: no start screen, the game starts at once
}
requestAnimationFrame((t) => { last = t; frame(t); });
