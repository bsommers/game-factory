import test from 'node:test';
import assert from 'node:assert/strict';
import { menuFit, fitCanvas } from '../../src/ui/fit.js';

const within = (a, b, tol) => assert.ok(Math.abs(a - b) <= Math.abs(b) * tol + 1e-9, `${a} vs ${b} (±${tol * 100}%)`);

test('menuFit(frameW, frameH): scale tracks the frame at 1280x720..3840x2160 (within 2%)', () => {
  for (const [w, h, s] of [[1280, 720, 1], [1920, 1080, 1.5], [2560, 1440, 2], [3840, 2160, 3]]) {
    const f = menuFit(w, h);
    within(f.scale, s, 0.02);
    // the scaled 1280x720 menu is centred in the frame and covers the same fraction of it
    within(f.left, 0, 0.02); within(f.top, 0, 0.02);
    within((720 * f.scale) / h, 1, 0.02);
  }
});

test('menuFit: clamps to 1x..3.2x and centres smaller / larger frames', () => {
  const small = menuFit(844, 390);
  assert.equal(small.scale, 1);
  assert.equal(small.left, (844 - 1280) / 2);
  assert.equal(small.top, (390 - 720) / 2);
  assert.equal(menuFit(7680, 4320).scale, 3.2);
  assert.ok(menuFit(7680, 4320).left > 0);
  assert.ok(Number.isFinite(menuFit(0, NaN).scale));
});

test('menuFit tracks the fitted canvas rect', () => {
  const c = fitCanvas({ vw: 2000, vh: 1000 });
  const f = menuFit(c.cssW, c.cssH);
  within(f.scale, c.cssH / 720, 0.01);
});
