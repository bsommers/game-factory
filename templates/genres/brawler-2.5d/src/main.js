// Entry point (brawler-2.5d overlay): menu -> brawler sim (src/sim, built on src/lib/brawler25d.js) -> renderer (src/render).
// Smoke convention (docs/BOTPLAY.md): `?autostart=1[&seed=N][&bot=1][&diff=hard][&style=pixel16]` skips the menu and starts at once, and every
// running game is published as `window.__game` = { t, ticks, outcome, seed, snapshot() } so tools/smoke_web.sh can assert the sim advanced.
// menu:begin
import { createStartMenu, DEFAULT_OPTIONS } from './ui/startmenu.js';
import { DIFFICULTIES } from './levels/difficulty.js';
// menu:end
import { loadSettings, saveSettings } from './core/settings.js';
import { createBus } from './core/events.js';
import { DT } from './core/defs.js';
import { createTouch } from './ui/touch.js';
import { installResponsive } from './ui/fit.js';
import { createGame, DEFAULT_LEVEL } from './sim/game.js';
import { createBot } from './sim/autopilot.js';
import { applyDifficulty } from './levels/difficulty.js';
import { createRenderer } from './render/renderer.js';

const c = document.getElementById('game');
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const autostart = params.get('autostart') === '1';
const seedParam = Number(params.get('seed'));
const renderer = createRenderer(c, { style: params.get('style') === 'pixel16' ? 'pixel16' : 'toon' }); // pixel16: 384x216 nearest-upscaled

let settings = loadSettings();
let game = null, bot = null, seed = 1, started = false, acc = 0, last = 0;
let menu = null; // start/pause menu handle (see docs/MENU.md); stays null without a menu
const keys = new Set();
const touch = createTouch(c, { buttons: [{ id: 'attack', label: 'HIT' }] });
const bus = createBus();
// Responsive fit (src/ui/fit.js): CSS size inside the safe area, touch-controls visibility + placement, fullscreen (F), portrait hint.
// The renderer owns the backing store (fit.backW x backH); draw code keeps logical 1280x720 units via setTransform.
installResponsive({ canvas: c, stage: document.getElementById('stage'), getStyle: () => renderer.style, onFit: (fit) => renderer.setBacking(fit.backW, fit.backH) });

function publish(gm, sd) {
  // Getters, not a snapshot copy: smoke reads live values. Never put the DOM or functions with side effects on this object.
  const handle = { seed: sd, snapshot: () => gm.snapshot() };
  for (const k of ['t', 'ticks', 'outcome']) Object.defineProperty(handle, k, { get: () => gm[k], enumerable: true });
  window.__game = handle;
}

function startGame(opts = {}) {
  seed = Number.isFinite(opts.seed) && opts.seed > 0 ? opts.seed : (Date.now() % 100000) + 1;
  const level = applyDifficulty(DEFAULT_LEVEL, opts.diff ?? settings.difficulty);
  game = createGame({ seed, level, bus });
  bot = opts.bot ? createBot({ skill: 1, seed }) : null;
  acc = 0; started = true;
  publish(game, seed);
}

const down = (...codes) => codes.some((k) => keys.has(k));
function input() {
  if (bot) return bot.decide(game);
  const t = touch.sample(); // touch overrides the keyboard while a finger is on the stick
  const dx = (down('ArrowRight', 'KeyD') ? 1 : 0) - (down('ArrowLeft', 'KeyA') ? 1 : 0);
  const dy = (down('ArrowDown', 'KeyS') ? 1 : 0) - (down('ArrowUp', 'KeyW') ? 1 : 0);
  const attack = down('KeyJ', 'KeyZ', 'Space') || !!t.hold || !!t.pressed?.attack;
  return t.active ? { dx: t.dx, dy: t.dy, attack } : { dx, dy, attack };
}

function frame(now) {
  if (game && !(menu && menu.isOpen) && !game.outcome) { // the menu doubles as pause
    acc = Math.min(acc + (now - last) / 1000, 0.25); // clamp: a background tab must not fast-forward the sim
    while (acc >= DT && !game.outcome) { game.update(DT, input()); acc -= DT; }
  }
  last = now;
  if (game) renderer.render(game.snapshot(), game.t); else renderer.render(TITLE, now / 1000);
  requestAnimationFrame(frame);
}
const TITLE = { t: 0, cam: { x: 0 }, player: { type: 'hero', x: 640, y: 0, z: 200, face: 1, pose: 'idle', phase: 0, hp: 1, maxHp: 1, flash: 0, inv: 0 }, foes: [], props: [], pickups: [], score: 0, combo: 0, wave: { i: 0, total: 0 }, outcome: null };

addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault?.();
// menu:begin
  if (menu && e.key === 'Escape' && menu.handleKey(e)) e.preventDefault(); // Esc: pause / back / resume (ignored on the title screen)
  else if (menu && (e.key === 'p' || e.key === 'P')) menu.toggle();
// menu:end
  if (e.code === 'KeyR' && started) startGame({ seed });
});
addEventListener('keyup', (e) => keys.delete(e.code));

if (autostart) {
  startGame({ seed: seedParam, bot: params.get('bot') === '1', diff: params.get('diff') ?? undefined });
} else {
// menu:begin
  menu = createStartMenu({
    title: '__NAME__',
    tagline: 'a 2.5D brawler scaffolded by game-factory',
    controls: [['W A S D / Arrows', 'Move (up/down = lane)'], ['J / Z / Space', 'Punch (3-hit combo)'], ['R', 'Restart'], ['Esc / P / pause button', 'Pause / resume']],
    options: [...DEFAULT_OPTIONS, { type: 'choice', key: 'difficulty', label: 'Difficulty', values: DIFFICULTIES.map((d) => [d, d[0].toUpperCase() + d.slice(1)]) }],
    getSettings: () => settings,
    onSettings: (s) => { settings = s; saveSettings(s); },
    onPlay: () => { startGame(); menu.close(true); },
    onResume: () => {},
    canResume: () => started,
    onQuit: () => { game = null; bot = null; started = false; delete window.__game; }, // quit to title: the menu reopens on its title view
  });
  menu.open('main');
// menu:end
//! startGame(); // scaffolded with --menu none: no start screen, the game starts at once
}
requestAnimationFrame((t) => { last = t; frame(t); });
