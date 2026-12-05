// Generic start / pause menu (DOM overlay). Default-on, overridable: see docs/MENU.md.
// Views: main, levels, controls, options, scores, confirm-quit. Theme it with the --menu-* CSS variables in style.css.
//
// Close contract: close(resumed) is idempotent — if the menu is already closed or a close is in
// progress, onResume is not invoked again. onResume may call close(true); that re-entry is ignored.
import { loadScores, clearScores } from '../core/scores.js';
import { menuFit, LOGICAL } from './fit.js';

/** @param {{ open: boolean, closing?: boolean }} state */
export function safeClose(state, resumed, onResume) {
  if (state.closing || !state.open) return;
  state.closing = true;
  state.open = false;
  try {
    if (resumed) onResume?.();
  } finally {
    state.closing = false;
  }
}

/** Button/heading text. Override any key with opts.labels, e.g. { quit: 'Leave level' }. */
export const DEFAULT_LABELS = Object.freeze({
  quit: 'Exit to Main Menu', quitTitle: 'Exit to the main menu?', quitBody: 'Progress in this run is lost.', quitConfirm: 'Exit to Main Menu',
  cancel: 'Cancel', exit: 'Exit Game',
});
export const DEFAULT_ITEMS = Object.freeze(['resume', 'play', 'levels', 'controls', 'options', 'scores', 'quit']);

/** Default Options view. Games extend: options: [...DEFAULT_OPTIONS, { type:'choice', key:'difficulty', label:'Difficulty', values:[['easy','Easy'],['hard','Hard']] }] */
export const DEFAULT_OPTIONS = Object.freeze([
  Object.freeze({ type: 'toggle', key: 'mute', label: 'Mute all' }),
  Object.freeze({ type: 'slider', key: 'master', label: 'Master volume' }),
  Object.freeze({ type: 'slider', key: 'sfx', label: 'SFX volume' }),
  Object.freeze({ type: 'slider', key: 'music', label: 'Music volume' }),
]);

const DEFAULT_CONTROLS = [
  ['W A S D / Arrows', 'Move'],
  ['Esc / P', 'Pause / resume'],
];

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'role' || k.startsWith('aria-')) n.setAttribute(k, v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n[k] = v;
  }
  n.append(...kids.filter((x) => x != null));
  return n;
}

/** Default scores provider: core/scores.js entries grouped by key (`levelId[:variant]`). */
export function defaultScores(titles = {}) {
  return {
    load: () => Object.entries(loadScores()).filter(([, l]) => l?.length)
      .map(([key, list]) => ({ title: titles[key.split(':')[0]] ?? key, entries: list })),
    clear: () => clearScores(),
  };
}

/**
 * opts (all optional except where noted; see docs/MENU.md):
 *   title, tagline, logo (img url), controls [[keys, action]],
 *   levels [ids] + titles {id: label}, currentId, items [ids], options [descriptors],
 *   getSettings(), onSettings(s), scores {load(), clear?()},
 *   onPlay(levelId?), onResume(), canResume(), onQuit() (quit to title), onExit?() (real exit).
 *   pauseButton (default true): on-screen pause button while in-game (menu.pauseButton, menu.refresh()).
 * Returns { open(view), close(resumed), toggle(), handleKey(e), refresh(), pauseButton, isOpen }.
 */
export function createStartMenu(opts = {}) {
  const LEVELS = opts.levels ?? [];
  const TITLES = opts.titles ?? {};
  const CONTROLS = opts.controls ?? DEFAULT_CONTROLS;
  const TITLE = opts.title ?? 'GAME';
  const L = { ...DEFAULT_LABELS, ...(opts.labels ?? {}) };
  const ITEMS = opts.items ?? DEFAULT_ITEMS;
  const OPTIONS = opts.options ?? DEFAULT_OPTIONS;
  const SCORES = opts.scores ?? defaultScores(TITLES);
  const canResume = () => !!opts.canResume?.();
  const getSettings = () => opts.getSettings?.() ?? {};
  const setSettings = (s) => opts.onSettings?.(s);
  const onExit = () => opts.onExit ?? (typeof globalThis.__desktopExit === 'function' ? globalThis.__desktopExit : null);

  const root = el('div', { id: 'startmenu', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': `${TITLE} menu` });
  document.body.appendChild(root);
  // Scale with the game frame: the menu is laid out at 1280x720 units and transformed by menuFit() (1x..3.2x) into the canvas rect.
  function fitRoot() {
    const st = root.style;
    if (!st) return;
    const cv = opts.canvas ?? document.getElementById?.('game');
    const r = cv?.getBoundingClientRect?.();
    const w = r?.width || globalThis.innerWidth, h = r?.height || globalThis.innerHeight;
    if (!(w > 0 && h > 0)) return;
    const f = menuFit(w, h);
    st.transform = `translate(${(f.left + (r?.left || 0)).toFixed(1)}px, ${(f.top + (r?.top || 0)).toFixed(1)}px) scale(${f.scale.toFixed(4)})`;
    st.setProperty?.('--menu-w', String(Math.min(LOGICAL.w, w / f.scale)));
    st.setProperty?.('--menu-h', String(Math.min(LOGICAL.h, h / f.scale)));
  }
  for (const t of ['gamefit', 'resize']) globalThis.addEventListener?.(t, fitRoot);
  fitRoot();
  // On-screen pause button (touch devices have no Esc). Shown only in-game while the menu is closed. opts.pauseButton: false disables.
  const pauseBtn = opts.pauseButton === false ? null : el('button', {
    id: 'menu-pause', class: 'menu-pause', type: 'button', hidden: true, textContent: '\u23F8', 'aria-label': 'Pause',
    onclick: () => openMenu('main'),
  });
  if (pauseBtn) document.body.appendChild(pauseBtn);
  const syncPause = () => { if (pauseBtn) pauseBtn.hidden = menuState.open || !canResume(); };
  let view = 'main';
  let returnFocus = null;
  const menuState = { open: false, closing: false };

  const btn = (label, fn, cls = '') => el('button', { class: 'mbtn ' + cls, type: 'button', textContent: label, onclick: fn });
  const back = () => btn('« Back', () => go('main'), 'sub');

  function slider(d) {
    const v0 = Number(getSettings()[d.key]);
    const pct = (v) => Math.round((Number.isFinite(v) ? v : 0) * 100);
    const out = el('span', { class: 'val', textContent: pct(v0) + '%' });
    const inp = el('input', {
      type: 'range', min: 0, max: 100, step: 5, value: pct(v0), 'aria-label': d.label,
      oninput: (e) => {
        const v = Number(e.target.value) / 100;
        out.textContent = pct(v) + '%';
        setSettings({ ...getSettings(), [d.key]: v });
      },
    });
    return el('label', { class: 'row' }, el('span', { textContent: d.label }), inp, out);
  }
  function toggle(d) {
    const b = el('button', { class: 'mbtn small', type: 'button', 'aria-label': d.label });
    const paint = () => { b.textContent = getSettings()[d.key] ? 'ON' : 'OFF'; };
    paint();
    b.addEventListener('click', () => { setSettings({ ...getSettings(), [d.key]: !getSettings()[d.key] }); paint(); });
    return el('div', { class: 'row' }, el('span', { textContent: d.label }), b);
  }
  function choice(d) {
    const vals = d.values ?? [];
    const b = el('button', { class: 'mbtn small', type: 'button', 'aria-label': d.label });
    const idx = () => Math.max(0, vals.findIndex(([v]) => v === getSettings()[d.key]));
    const paint = () => { b.textContent = vals[idx()]?.[1] ?? String(getSettings()[d.key] ?? ''); };
    paint();
    b.addEventListener('click', () => {
      if (!vals.length) return;
      setSettings({ ...getSettings(), [d.key]: vals[(idx() + 1) % vals.length][0] });
      paint();
    });
    return el('div', { class: 'row' }, el('span', { textContent: d.label }), b);
  }
  const optionRow = (d) => (d.type === 'slider' ? slider(d) : d.type === 'choice' ? choice(d) : toggle(d));

  function mainItems() {
    const inGame = canResume();
    const out = [];
    for (const id of ITEMS) {
      if (id === 'resume' && inGame) out.push(btn('Resume', () => close(true), 'primary'));
      else if (id === 'play') {
        out.push(btn(inGame ? 'Restart' : 'Play', () => opts.onPlay?.(opts.currentId ?? LEVELS[0]), inGame ? '' : 'primary'));
      } else if (id === 'levels' && LEVELS.length) out.push(btn('Levels', () => go('levels')));
      else if (id === 'controls') out.push(btn('Controls', () => go('controls')));
      else if (id === 'options') out.push(btn('Options', () => go('options')));
      else if (id === 'scores') out.push(btn('Top Scores', () => go('scores')));
      else if (id === 'quit' && inGame) out.push(btn(L.quit, () => go('confirm-quit')));
      else if ((id === 'quit' || id === 'exit') && !inGame && onExit()) out.push(btn(L.exit, () => onExit()()));
      else if (id === 'exit' && inGame && onExit()) out.push(btn(L.exit, () => onExit()()));
    }
    return out;
  }

  function render() {
    const kids = [];
    if (view === 'main') {
      if (opts.logo && !canResume()) kids.push(el('img', { class: 'logo', src: opts.logo, alt: TITLE }));
      kids.push(el('h1', { textContent: canResume() ? 'PAUSED' : TITLE.toUpperCase() }));
      if (opts.tagline) kids.push(el('p', { class: 'tag', textContent: opts.tagline }));
      kids.push(...mainItems());
    } else if (view === 'levels') {
      kids.push(el('h2', { textContent: 'Choose a level' }));
      for (const id of LEVELS) kids.push(btn(TITLES[id] ?? id, () => opts.onPlay?.(id), id === opts.currentId ? 'primary' : ''));
      kids.push(back());
    } else if (view === 'controls') {
      kids.push(el('h2', { textContent: 'Controls' }));
      const t = el('table', { class: 'ctl' });
      for (const [k, v] of CONTROLS) t.append(el('tr', {}, el('th', { textContent: k }), el('td', { textContent: v })));
      kids.push(t, back());
    } else if (view === 'options') {
      kids.push(el('h2', { textContent: 'Options' }), ...OPTIONS.map(optionRow), back());
    } else if (view === 'scores') {
      kids.push(el('h2', { textContent: 'Top Scores (this browser)' }));
      let groups = [];
      try { groups = SCORES.load() ?? []; } catch { /* a broken provider must not break the menu */ }
      groups = groups.filter((g) => g?.entries?.length);
      for (const g of groups) {
        const ol = el('ol', { class: 'scores' });
        for (const e of g.entries.slice(0, 5)) {
          const parts = [String(e.score).padStart(6, ' ')];
          if (e.win !== undefined) parts.push(e.win ? 'WIN ' : 'LOSS');
          if (e.date) parts.push(e.date);
          if (e.detail) parts.push(e.detail);
          ol.append(el('li', { textContent: parts.join('  ') }));
        }
        kids.push(el('h3', { textContent: g.title }), ol);
      }
      if (!groups.length) kids.push(el('p', { class: 'tag', textContent: 'No runs yet. Play to set a score.' }));
      if (SCORES.clear) kids.push(btn('Clear scores', () => { SCORES.clear(); render(); }, 'sub'));
      kids.push(back());
    } else if (view === 'confirm-quit') {
      kids.push(
        el('h2', { textContent: L.quitTitle }),
        el('p', { class: 'tag', textContent: L.quitBody }),
        btn(L.quitConfirm, doQuit, 'primary'),
        btn(L.cancel, () => go('main')),
      );
    }
    root.replaceChildren(el('div', { class: 'panel' }, ...kids));
    const first = root.querySelector('.primary') ?? root.querySelector('button');
    first?.focus();
  }

  function doQuit() {
    safeClose(menuState, false);
    try { opts.onQuit?.(); } finally { openMenu('main'); }
  }
  function go(v) { view = v; render(); }
  function openMenu(v = 'main') {
    if (!menuState.open) returnFocus = typeof document !== 'undefined' ? document.activeElement : null;
    menuState.open = true;
    menuState.closing = false;
    view = v;
    root.hidden = false;
    fitRoot();
    syncPause();
    render();
  }
  function close(resumed) {
    safeClose(menuState, resumed, opts.onResume);
    if (!menuState.open) {
      root.hidden = true;
      try { returnFocus?.focus?.(); } catch { /* ignore */ }
      returnFocus = null;
    }
    syncPause();
  }

  /** Keyboard policy. Returns true when the key was consumed (caller should preventDefault). */
  function handleKey(e) {
    const k = e?.key;
    if (k === 'Escape') {
      if (!menuState.open) { if (canResume()) { openMenu('main'); return true; } return false; }
      if (view !== 'main') { go('main'); return true; }
      if (canResume()) { close(true); return true; }
      return false; // title screen: Esc does nothing
    }
    if (menuState.open && (k === 'ArrowDown' || k === 'ArrowUp')) {
      const items = [...root.querySelectorAll('button, input')];
      if (!items.length) return false;
      const i = items.indexOf(document.activeElement);
      const step = k === 'ArrowDown' ? 1 : -1;
      items[i < 0 ? (step > 0 ? 0 : items.length - 1) : (i + step + items.length) % items.length].focus();
      return true;
    }
    return false; // Enter/Space activate the focused button natively
  }

  return {
    open: openMenu,
    close,
    handleKey,
    refresh: syncPause, // call after canResume() changes while the menu is closed (e.g. game started/ended)
    pauseButton: pauseBtn,
    get isOpen() { return menuState.open; },
    get view() { return view; },
    toggle() { menuState.open ? (canResume() && close(true)) : openMenu('main'); },
  };
}

/** Wire handleKey to a keydown target (default window): `attachMenuKeys(menu)`. Returns a detach function. */
export function attachMenuKeys(menu, target = globalThis) {
  const fn = (e) => { if (menu.handleKey(e)) e.preventDefault?.(); };
  target.addEventListener('keydown', fn);
  return () => target.removeEventListener('keydown', fn);
}
