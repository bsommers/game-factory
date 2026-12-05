import test from 'node:test';
import assert from 'node:assert/strict';
import { safeClose, createStartMenu, DEFAULT_OPTIONS, DEFAULT_ITEMS, attachMenuKeys } from '../../src/ui/startmenu.js';

// ---- minimal fake DOM -------------------------------------------------------------------------------------------
class Node_ {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.handlers = {}; this.textContent = ''; this.className = ''; this.hidden = false; }
  append(...k) { this.children.push(...k); }
  appendChild(k) { this.children.push(k); return k; }
  replaceChildren(...k) { this.children = k; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(t, f) { (this.handlers[t] ??= []).push(f); }
  focus() { globalThis.document.activeElement = this; }
  click() { this.fire('click'); }
  fire(t, e = {}) { for (const f of this.handlers[t] ?? []) f({ target: this, ...e }); }
  walk(out = []) { out.push(this); for (const c of this.children) c.walk(out); return out; }
  querySelectorAll(sel) {
    const tags = sel.split(',').map((x) => x.trim());
    return this.walk().filter((n) => n !== this && (tags.includes(n.tag) || tags.some((t) => t.startsWith('.') && n.className.split(' ').includes(t.slice(1)))));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  get text() { return [this.textContent, ...this.children.map((c) => c.text)].join(' '); }
}
function setup() {
  const body = new Node_('body');
  globalThis.document = { body, activeElement: null, createElement: (t) => new Node_(t) };
  return body;
}
const labels = (menu, body) => body.walk().filter((n) => n.tag === 'button' && !n.hidden && n.id !== 'menu-pause' && n.textContent).map((n) => n.textContent);
const find = (body, label) => body.walk().find((n) => n.tag === 'button' && n.textContent === label);
const mk = (o = {}) => {
  const body = setup();
  const calls = { play: [], resume: 0, quit: 0, exit: 0, settings: [] };
  let settings = { master: 0.8, sfx: 1, music: 0.7, mute: false, difficulty: 'easy' };
  let inGame = false;
  const menu = createStartMenu({
    title: 'Test', tagline: 'tag', controls: [['W', 'Up']],
    getSettings: () => settings, onSettings: (s) => { settings = s; calls.settings.push(s); },
    onPlay: (id) => { calls.play.push(id); inGame = true; menu.close(true); },
    onResume: () => { calls.resume++; }, onQuit: () => { calls.quit++; inGame = false; },
    canResume: () => inGame, ...o,
  });
  return { body, menu, calls, get settings() { return settings; }, setInGame: (v) => { inGame = v; menu.refresh(); } };
};

test('menu root gets a menuFit transform from the canvas rect on open and on gamefit', () => {
  const body = setup();
  let rect = { left: 100, top: 50, width: 1920, height: 1080 };
  const props = {};
  const canvas = { getBoundingClientRect: () => rect };
  const origGet = globalThis.document.getElementById;
  globalThis.document.getElementById = (id) => (id === 'game' ? canvas : null);
  const listeners = {};
  const hadAdd = Object.getOwnPropertyDescriptor(globalThis, 'addEventListener');
  globalThis.addEventListener = (t, f) => { (listeners[t] ??= []).push(f); };
  try {
    const menu = createStartMenu({ title: 'T' });
    const root = body.children[0];
    root.style = { setProperty: (k, v) => { props[k] = v; } };
    menu.open('main');
    assert.match(root.style.transform, /translate\(100\.0px, 50\.0px\) scale\(1\.5000\)/);
    assert.equal(props['--menu-w'], '1280');
    rect = { left: 0, top: 0, width: 844, height: 390 };
    for (const f of listeners.gamefit) f();
    assert.match(root.style.transform, /scale\(1\.0000\)/);
    assert.equal(props['--menu-h'], '390');
  } finally {
    if (hadAdd) Object.defineProperty(globalThis, 'addEventListener', hadAdd); else delete globalThis.addEventListener;
    globalThis.document.getElementById = origGet;
  }
});

test('safeClose is idempotent and ignores onResume re-entry', () => {
  const state = { open: true, closing: false };
  let n = 0;
  const onResume = () => { n += 1; safeClose(state, true, onResume); };
  safeClose(state, true, onResume);
  assert.equal(n, 1);
  assert.equal(state.open, false);
  safeClose(state, true, onResume);
  assert.equal(n, 1);
});

test('safeClose without resumed does not call onResume', () => {
  const state = { open: true, closing: false };
  let n = 0;
  safeClose(state, false, () => { n += 1; });
  assert.equal(n, 0);
  assert.equal(state.open, false);
});

test('default items on title: Play, Controls, Options, Top Scores (no Resume/Levels/Quit/Exit)', () => {
  const t = mk(); t.menu.open('main');
  assert.deepEqual(labels(t.menu, t.body), ['Play', 'Controls', 'Options', 'Top Scores']);
  assert.deepEqual([...DEFAULT_ITEMS], ['resume', 'play', 'levels', 'controls', 'options', 'scores', 'quit']);
  assert.equal(t.body.walk().find((n) => n.attrs.role === 'dialog').attrs['aria-modal'], 'true');
});

test('Play without levels calls onPlay() directly; with levels Play uses the first level and Levels lists them', () => {
  const t = mk(); t.menu.open('main'); find(t.body, 'Play').click();
  assert.deepEqual(t.calls.play, [undefined]);
  const l = mk({ levels: ['a', 'b'], titles: { a: 'Alpha' } }); l.menu.open('main');
  assert.ok(find(l.body, 'Levels'));
  find(l.body, 'Levels').click();
  assert.deepEqual(labels(l.menu, l.body), ['Alpha', 'b', '« Back']);
  find(l.body, 'b').click();
  assert.deepEqual(l.calls.play, ['b']);
});

test('in-game main view: Resume, Restart, Quit; items override controls order/visibility', () => {
  const t = mk(); t.setInGame(true); t.menu.open('main');
  assert.deepEqual(labels(t.menu, t.body), ['Resume', 'Restart', 'Controls', 'Options', 'Top Scores', 'Exit to Main Menu']);
  const o = mk({ items: ['options', 'play'] }); o.menu.open('main');
  assert.deepEqual(labels(o.menu, o.body), ['Options', 'Play']);
});

test('options descriptors: slider, toggle and choice update settings', () => {
  const t = mk({ options: [...DEFAULT_OPTIONS, { type: 'choice', key: 'difficulty', label: 'Difficulty', values: [['easy', 'Easy'], ['hard', 'Hard']] }] });
  t.menu.open('options'); // same as clicking Options
  const sl = t.body.walk().filter((n) => n.tag === 'input');
  assert.equal(sl.length, 3);
  sl[1].value = 40; sl[1].fire('input');
  assert.equal(t.settings.sfx, 0.4);
  const mute = t.body.walk().find((n) => n.tag === 'button' && n.textContent === 'OFF');
  mute.click(); assert.equal(t.settings.mute, true); assert.equal(mute.textContent, 'ON');
  const diff = find(t.body, 'Easy'); diff.click();
  assert.equal(t.settings.difficulty, 'hard'); assert.equal(diff.textContent, 'Hard');
  diff.click(); assert.equal(t.settings.difficulty, 'easy');
});

test('Quit -> confirm -> onQuit and menu returns to the title main view; Cancel keeps the game', () => {
  const t = mk(); t.setInGame(true); t.menu.open('main');
  find(t.body, 'Exit to Main Menu').click();
  assert.match(t.body.text, /Exit to the main menu\?/); assert.match(t.body.text, /Progress in this run is lost/);
  find(t.body, 'Cancel').click();
  assert.equal(t.calls.quit, 0); assert.equal(t.menu.view, 'main'); assert.ok(find(t.body, 'Resume'));
  find(t.body, 'Exit to Main Menu').click(); find(t.body, 'Exit to Main Menu').click(); // confirm button has the same label
  assert.equal(t.calls.quit, 1); assert.equal(t.menu.isOpen, true); assert.equal(t.menu.view, 'main');
  assert.deepEqual(labels(t.menu, t.body), ['Play', 'Controls', 'Options', 'Top Scores']);
  assert.match(t.body.text, /TEST/);
});

test('Exit appears on the title only when onExit is given', () => {
  const t = mk(); t.menu.open('main');
  assert.equal(find(t.body, 'Exit Game'), undefined);
  const e = mk({ onExit: () => { e.calls.exit++; } }); e.menu.open('main');
  find(e.body, 'Exit Game').click(); assert.equal(e.calls.exit, 1);
  e.setInGame(true); e.menu.open('main');
  assert.equal(find(e.body, 'Exit Game'), undefined); assert.ok(find(e.body, 'Exit to Main Menu'));
});

test('Esc: sub-view goes back, in-game main resumes, in-game closed pauses, title ignores', () => {
  const t = mk();
  t.menu.open('main');
  assert.equal(t.menu.handleKey({ key: 'Escape' }), false); assert.equal(t.menu.isOpen, true);
  t.setInGame(true); t.menu.open('options');
  assert.equal(t.menu.handleKey({ key: 'Escape' }), true); assert.equal(t.menu.view, 'main'); assert.equal(t.menu.isOpen, true);
  assert.equal(t.menu.handleKey({ key: 'Escape' }), true); assert.equal(t.menu.isOpen, false); assert.equal(t.calls.resume, 1);
  assert.equal(t.menu.handleKey({ key: 'Escape' }), true); assert.equal(t.menu.isOpen, true); // pause
  const c = mk(); // closed + not in game: ignored
  assert.equal(c.menu.handleKey({ key: 'Escape' }), false);
});

test('Up/Down move focus between controls and wrap', () => {
  const t = mk(); t.menu.open('main');
  const [a, b, c, d] = t.body.walk().filter((n) => n.tag === 'button' && n.textContent);
  assert.equal(document.activeElement, a);
  t.menu.handleKey({ key: 'ArrowDown' }); assert.equal(document.activeElement, b);
  t.menu.handleKey({ key: 'ArrowUp' }); t.menu.handleKey({ key: 'ArrowUp' }); assert.equal(document.activeElement, d);
  t.menu.handleKey({ key: 'ArrowDown' }); assert.equal(document.activeElement, a);
});

test('attachMenuKeys forwards keydown and prevents default when handled', () => {
  const t = mk(); t.setInGame(true);
  const tgt = new Node_('win'); tgt.removeEventListener = () => {};
  attachMenuKeys(t.menu, tgt);
  let prevented = 0; tgt.fire('keydown', { key: 'Escape', preventDefault: () => { prevented++; } });
  assert.equal(prevented, 1); assert.equal(t.menu.isOpen, true);
});

test('custom scores provider renders its groups and clear()', () => {
  let cleared = 0;
  const t = mk({ scores: { load: () => [{ title: 'Run A', entries: [{ score: 42, win: true, date: '2026-01-02', detail: 'fast' }] }], clear: () => { cleared++; } } });
  t.menu.open('scores');
  assert.match(t.body.text, /Run A/); assert.match(t.body.text, /42/); assert.match(t.body.text, /WIN/); assert.match(t.body.text, /fast/);
  find(t.body, 'Clear scores').click(); assert.equal(cleared, 1);
  const n = mk({ scores: { load: () => [] } }); n.menu.open('scores');
  assert.equal(find(n.body, 'Clear scores'), undefined); assert.match(n.body.text, /No runs yet/);
});

test('on-screen pause button: hidden on title and when menu open, shown in-game, opens the menu; can be disabled', () => {
  const t = mk(); const pb = t.menu.pauseButton;
  assert.ok(pb); assert.equal(pb.attrs['aria-label'], 'Pause');
  t.menu.open('main'); assert.equal(pb.hidden, true);
  find(t.body, 'Play').click(); // starts the game and closes the menu
  assert.equal(pb.hidden, false);
  pb.click(); assert.equal(t.menu.isOpen, true); assert.equal(pb.hidden, true);
  t.menu.close(true); assert.equal(pb.hidden, false);
  assert.equal(mk({ pauseButton: false }).menu.pauseButton, null);
});

test('in-game menu offers Controls and Exit to Main Menu; labels override the wording', () => {
  const t = mk(); t.menu.open('main'); find(t.body, 'Play').click(); t.menu.open('main');
  assert.ok(find(t.body, 'Controls')); assert.ok(find(t.body, 'Exit to Main Menu'));
  find(t.body, 'Controls').click(); assert.ok(t.body.walk().some((n) => n.textContent === 'Up'));
  const c = mk({ labels: { quit: 'Leave level', quitConfirm: 'Leave' } }); c.menu.open('main'); find(c.body, 'Play').click(); c.menu.open('main');
  find(c.body, 'Leave level').click(); find(c.body, 'Leave').click(); assert.equal(c.calls.quit, 1);
});
