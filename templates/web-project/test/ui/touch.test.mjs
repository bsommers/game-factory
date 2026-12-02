import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTouch } from '../../src/ui/touch.js';

function fakeCanvas() {
  const h = {};
  return { h, addEventListener: (t, fn) => { h[t] = fn; }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }) };
}
const ev = (...touches) => ({ preventDefault() {}, changedTouches: touches.map(([identifier, x, y]) => ({ identifier, clientX: x, clientY: y })) });

test('touch: floating stick and hold are independent fingers', () => {
  const c = fakeCanvas(), t = createTouch(c, { showButtons: false, radius: 50 });
  c.h.touchstart(ev([1, 100, 100]));
  c.h.touchmove(ev([1, 130, 100]));
  c.h.touchstart(ev([2, 300, 100]));
  let s = t.sample();
  assert.ok(Math.abs(s.dx - 0.6) < 1e-9 && s.dy === 0 && s.active && s.hold);
  c.h.touchend(ev([2, 300, 100]));
  s = t.sample(); assert.ok(s.active && s.dx > 0 && !s.hold, 'stick survives the hold finger lifting');
  c.h.touchmove(ev([1, 400 - 250, 100]));
  assert.ok(Math.hypot(t.sample().dx, t.sample().dy) <= 1 + 1e-9, 'stick is clamped to unit length');
  c.h.touchend(ev([1, 0, 0]));
  s = t.sample(); assert.deepEqual([s.dx, s.dy, s.hold, s.active], [0, 0, false, false]);
});

test('touch: a second finger on the left half does not steal the stick', () => {
  const c = fakeCanvas(), t = createTouch(c, { showButtons: false });
  c.h.touchstart(ev([1, 50, 100])); c.h.touchstart(ev([2, 150, 100]));
  c.h.touchmove(ev([2, 190, 100]));
  assert.equal(t.sample().dx, 0, 'finger 2 is ignored; stick still at its origin');
});

test('touch: press() is a one-shot edge', () => {
  const t = createTouch(fakeCanvas(), { showButtons: false });
  assert.deepEqual(t.sample().pressed, {});
  t.press('action');
  assert.deepEqual(t.sample().pressed, { action: true });
  assert.deepEqual(t.sample().pressed, {});
});
