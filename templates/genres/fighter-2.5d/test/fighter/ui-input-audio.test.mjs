// Pure parts of the shell: HUD formatting + announcer, keyboard/gamepad/touch mapping, the SFX recipes and the event -> sound map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hpFrac, meterFrac, pips, timerText, announce, comboText } from '../../src/ui/hud-format.js';
import { keysToInput, padToInput, mergeInputs, createTouchAdapter, KEYMAPS, BUTTONS, createInput } from '../../src/input/input.js';
import { FIGHT_SFX, eventSound } from '../../src/audio/sfx.js';
import { describeSfx, renderVoices } from '../../src/kits/audio-kit/index.js';
import { EVENTS } from '../../src/core/defs.js';

test('HUD fractions, pips and timer', () => {
  assert.equal(hpFrac({ hp: 250, maxHp: 1000 }), 0.25); assert.equal(hpFrac({ hp: -5, maxHp: 1000 }), 0);
  assert.equal(meterFrac({ meter: 1500 }), 1);
  assert.deepEqual(pips(1, 2), ['win', 'empty']);
  assert.equal(timerText({ timer: 7 }), '07'); assert.equal(timerText({ timer: 99 }), '∞');
});

test('announcer: round, final round, fight, KO, perfect, match winner by name', () => {
  const snap = { wins: [0, 0], fighters: [{ hp: 1000, maxHp: 1000 }, { hp: 0, maxHp: 1000 }] };
  assert.equal(announce({ type: 'roundStart', round: 2 }, snap).text, 'ROUND 2');
  assert.equal(announce({ type: 'roundStart', round: 3 }, { ...snap, wins: [1, 1] }).text, 'FINAL ROUND');
  assert.equal(announce({ type: 'fight' }, snap).text, 'FIGHT!');
  assert.equal(announce({ type: 'ko', loser: 1 }, snap).text, 'K.O.');
  assert.match(announce({ type: 'roundEnd', winner: 0 }, snap, ['Red', 'Blue']).text, /RED PERFECT/);
  assert.equal(announce({ type: 'matchEnd', winner: 1 }, snap, ['Red', 'Blue']).text, 'BLUE WINS');
  assert.equal(announce({ type: 'hit' }, snap), null);
  assert.equal(comboText({ fighters: [{ combo: 3 }, { combo: 0 }] }, 0), '3 HITS');
});

test('keyboard layouts: P1 WASD+UIO/JKL, P2 arrows+numpad, no key shared between P1 and P2', () => {
  const p1 = keysToInput(new Set(['KeyD', 'KeyS', 'KeyU', 'KeyL']), KEYMAPS.p1);
  assert.deepEqual(p1, { x: 1, y: -1, lp: true, mp: false, hp: false, lk: false, mk: false, hk: true });
  const p2 = keysToInput(new Set(['ArrowLeft', 'ArrowUp', 'Numpad6']), KEYMAPS.p2);
  assert.equal(p2.x, -1); assert.equal(p2.y, 1); assert.equal(p2.hp, true);
  const all = (m) => Object.values(m).flat();
  for (const k of all(KEYMAPS.p1)) assert.ok(!all(KEYMAPS.p2).includes(k), k);
  const inp = createInput({ target: { addEventListener() {} }, pads: () => [] });
  inp.keys.add('ArrowRight'); inp.keys.add('KeyZ');
  assert.equal(inp.sample(0).x, 1, 'solo P1 also takes the arrows'); assert.equal(inp.sample(0).lp, true);
  assert.equal(inp.sample(0, { versus: true }).x, 0, 'in versus the arrows belong to P2'); assert.equal(inp.sample(1, { versus: true }).x, 1);
});

test('gamepad: d-pad / stick directions, face buttons', () => {
  const b = (on) => Array.from({ length: 16 }, (_, i) => ({ pressed: on.includes(i), value: on.includes(i) ? 1 : 0 }));
  assert.deepEqual(padToInput({ buttons: b([14, 2, 7]), axes: [0, 0] }), { x: -1, y: 0, lp: true, mp: false, hp: false, lk: false, mk: false, hk: true });
  assert.equal(padToInput({ buttons: b([]), axes: [0.9, -0.9] }).y, 1);
  assert.deepEqual(padToInput(null), { x: 0, y: 0, lp: false, mp: false, hp: false, lk: false, mk: false, hk: false });
  assert.deepEqual(mergeInputs({ x: 0, lp: true }, { x: -1, y: 1 }), { x: -1, y: 1, lp: true, mp: false, hp: false, lk: false, mk: false, hk: false });
});

test('touch taps are held for a few sim ticks so the engine sees the press', () => {
  const t = createTouchAdapter(3);
  assert.equal(t.sample({ active: false, pressed: { lp: true } }).lp, true);
  assert.equal(t.sample({ active: false, pressed: {} }).lp, true);
  assert.equal(t.sample({ active: false, pressed: {} }).lp, true);
  assert.equal(t.sample({ active: false, pressed: {} }).lp, false);
  assert.equal(t.sample({ active: true, dx: 0.9, dy: 0.9, pressed: {} }).y, -1);
  assert.equal(BUTTONS.length, 6);
});

test('every SFX recipe renders audible, finite PCM; every bus event maps to a recipe or nothing', () => {
  for (const name of Object.keys(FIGHT_SFX)) {
    const pcm = renderVoices(describeSfx(FIGHT_SFX, name), 22050);
    assert.ok(pcm.length > 100 && pcm.every(Number.isFinite), name);
    assert.ok(pcm.some((v) => Math.abs(v) > 0.01), `${name} audible`);
  }
  for (const type of EVENTS) { const s = eventSound({ type, strength: 'heavy', attacker: 0 }); if (s) assert.ok(FIGHT_SFX[s[0]], `${type} -> ${s[0]}`); }
  assert.deepEqual(eventSound({ type: 'hit', blocked: true, attacker: 1 }), ['block', 0.3]);
});
