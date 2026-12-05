// Keyboard (two layouts) + gamepads -> fighter2d held input { x, y (+1 = up), lp, mp, hp, lk, mk, hk }. The engine edge-detects
// presses and reads motions (236, 623, [2]8 ...) from the held directions, so this layer only reports what is held right now.
// Pure mapping (keysToInput, padToInput, mergeInputs) is unit-tested; createInput() binds window keys and polls navigator.getGamepads().
export const BUTTONS = Object.freeze(['lp', 'mp', 'hp', 'lk', 'mk', 'hk']);
export const NEUTRAL = Object.freeze({ x: 0, y: 0, lp: false, mp: false, hp: false, lk: false, mk: false, hk: false });

/** Key layouts by KeyboardEvent.code. P1 alone may also use the arrows (merged in createInput when there is no P2 human). */
export const KEYMAPS = Object.freeze({
  p1: { left: ['KeyA'], right: ['KeyD'], up: ['KeyW', 'Space'], down: ['KeyS'], lp: ['KeyU'], mp: ['KeyI'], hp: ['KeyO'], lk: ['KeyJ'], mk: ['KeyK'], hk: ['KeyL'] },
  p2: { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], lp: ['Numpad4', 'Insert'], mp: ['Numpad5', 'Home'], hp: ['Numpad6', 'PageUp'],
    lk: ['Numpad1', 'Delete'], mk: ['Numpad2', 'End'], hk: ['Numpad3', 'PageDown'] },
  solo: { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], lp: ['KeyZ'], mp: ['KeyX'], hp: ['KeyC'], lk: ['KeyV'], mk: ['KeyB'], hk: ['KeyN'] },
});
/** Standard-mapping gamepad: face buttons X/Y/RB = punches, A/B/RT = kicks; d-pad or left stick moves. */
export const PADMAP = Object.freeze({ lp: 2, mp: 3, hp: 5, lk: 0, mk: 1, hk: 7, up: 12, down: 13, left: 14, right: 15 });

const any = (keys, codes) => codes.some((c) => keys.has(c));
export function keysToInput(keys, map) {
  const out = { x: (any(keys, map.right) ? 1 : 0) - (any(keys, map.left) ? 1 : 0), y: (any(keys, map.up) ? 1 : 0) - (any(keys, map.down) ? 1 : 0) };
  for (const b of BUTTONS) out[b] = any(keys, map[b]);
  return out;
}
export function padToInput(pad, dead = 0.45) {
  if (!pad) return { ...NEUTRAL };
  const btn = (i) => { const b = pad.buttons?.[i]; return !!(b && (b.pressed || b.value > 0.5)); };
  const ax = pad.axes?.[0] ?? 0, ay = pad.axes?.[1] ?? 0;
  const out = {
    x: (btn(PADMAP.right) || ax > dead ? 1 : 0) - (btn(PADMAP.left) || ax < -dead ? 1 : 0),
    y: (btn(PADMAP.up) || ay < -dead ? 1 : 0) - (btn(PADMAP.down) || ay > dead ? 1 : 0),
  };
  for (const b of BUTTONS) out[b] = btn(PADMAP[b]);
  return out;
}
/** OR the buttons, and take the first non-zero direction per axis. */
export function mergeInputs(...ins) {
  const out = { ...NEUTRAL };
  for (const i of ins) {
    if (!i) continue;
    if (!out.x && i.x) out.x = Math.sign(i.x);
    if (!out.y && i.y) out.y = Math.sign(i.y);
    for (const b of BUTTONS) out[b] = out[b] || !!i[b];
  }
  return out;
}
/** Touch sample (src/ui/touch.js: {dx, dy, active, pressed}) -> input. Taps are one-shot, so they are held for `hold` sim ticks. */
export function createTouchAdapter(hold = 4) {
  const left = {};
  return {
    sample(t) {
      if (!t) return { ...NEUTRAL };
      for (const [id, on] of Object.entries(t.pressed ?? {})) if (on && BUTTONS.includes(id)) left[id] = hold;
      const out = { x: t.active ? (t.dx > 0.35 ? 1 : t.dx < -0.35 ? -1 : 0) : 0, y: t.active ? (t.dy < -0.5 ? 1 : t.dy > 0.5 ? -1 : 0) : 0 };
      for (const b of BUTTONS) { out[b] = (left[b] ?? 0) > 0; if (left[b] > 0) left[b]--; }
      return out;
    },
  };
}

/** Browser binding. sample(side, {versus}) -> held input for P1 (0) or P2 (1). */
export function createInput({ target = globalThis, pads = () => globalThis.navigator?.getGamepads?.() ?? [] } = {}) {
  const keys = new Set();
  const down = (e) => { keys.add(e.code); if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault?.(); };
  const up = (e) => keys.delete(e.code);
  const blur = () => keys.clear();
  target.addEventListener?.('keydown', down); target.addEventListener?.('keyup', up); target.addEventListener?.('blur', blur);
  return {
    keys,
    sample(side, { versus = false } = {}) {
      const list = [...(pads() ?? [])].filter(Boolean);
      if (side === 0) return mergeInputs(keysToInput(keys, KEYMAPS.p1), versus ? null : keysToInput(keys, KEYMAPS.solo), padToInput(list[0]));
      return mergeInputs(keysToInput(keys, KEYMAPS.p2), padToInput(list[1]));
    },
    dispose() { target.removeEventListener?.('keydown', down); target.removeEventListener?.('keyup', up); target.removeEventListener?.('blur', blur); },
  };
}
