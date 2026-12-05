import test from 'node:test';
import assert from 'node:assert/strict';
import { createTouch, layoutTouchButtons, TOUCH_MARGIN } from '../templates/web-project/src/ui/touch.js';

const ev = (...touches) => ({ preventDefault() {}, stopPropagation() {}, changedTouches: touches.map(([identifier, x, y]) => ({ identifier, clientX: x, clientY: y })) });

test('layoutTouchButtons: overlay is a thumb cluster in the corner, buttons thumb-sized and non-overlapping', () => {
  const l = layoutTouchButtons({ count: 5, mode: 'overlay', vw: 844, vh: 390 });
  assert.equal(l.length, 5);
  for (const b of l) { assert.ok(b.size >= 52 && b.size <= 110, `size ${b.size}`); assert.ok(b.right >= TOUCH_MARGIN && b.bottom >= TOUCH_MARGIN, 'inside the margin'); }
  assert.ok(l[0].size > l[1].size, 'primary button is the biggest');
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const a = l[i], b = l[j];
    const ox = a.right < b.right + b.size && b.right < a.right + a.size, oy = a.bottom < b.bottom + b.size && b.bottom < a.bottom + a.size;
    assert.ok(!(ox && oy), `buttons ${i} and ${j} overlap`);
  }
});

test('layoutTouchButtons: gutter is one centred column that fits inside the gutter and the height', () => {
  const l = layoutTouchButtons({ count: 5, mode: 'gutter', gutterR: 110, vw: 915, vh: 412 });
  for (const b of l) { assert.ok(b.size <= 110 - 16 + 1e-9); assert.ok(Math.abs(b.right - (110 - b.size) / 2) < 1e-9, 'centred'); }
  assert.ok(l.at(-1).bottom + l.at(-1).size <= 412 - TOUCH_MARGIN + 1e-6, 'column fits the height');
  assert.ok(l[0].bottom < l[1].bottom, 'button 0 at the bottom');
  assert.deepEqual(layoutTouchButtons({ count: 0 }), []);
  assert.equal(layoutTouchButtons({ count: 1, mode: 'gutter', gutterR: 90, vw: 1000, vh: 700 })[0].size, 74, 'shrinks to gutter - 16');
});

function fakeDocEnv() {
  const made = [], winL = {};
  const el = (tag) => {
    const e = { tag, style: {}, attrs: {}, l: {}, removed: false, className: '', textContent: '', setAttribute(k, v) { e.attrs[k] = v; }, addEventListener(t, fn) { e.l[t] = fn; }, remove() { e.removed = true; } };
    made.push(e); return e;
  };
  globalThis.document = { createElement: el, body: { appendChild() {} } };
  globalThis.window = { innerWidth: 915, innerHeight: 412, addEventListener: (t, fn) => { winL[t] = fn; }, removeEventListener: (t) => { delete winL[t]; } };
  return { made, winL, restore() { delete globalThis.document; delete globalThis.window; } };
}
const fakeCanvas = () => { const h = {}; return { h, addEventListener: (t, fn) => { h[t] = fn; }, getBoundingClientRect: () => ({ left: 100, top: 0, width: 400, height: 200 }) }; };

test('createTouch: buttons are always created (CSS shows them after touch), laid out on gamefit, one-shot presses, disposed cleanly', () => {
  const env = fakeDocEnv();
  try {
    const t = createTouch(fakeCanvas(), { buttons: [{ id: 'atk', label: 'ATK' }, { id: 'jmp', label: 'JMP' }] });
    const btns = env.made.filter((e) => e.className === 'touch-btn');
    assert.equal(btns.length, 2); assert.equal(btns[0].attrs['aria-label'], 'ATK');
    assert.match(btns[0].style.right, /safe-area-inset-right/);
    assert.ok(parseFloat(btns[0].style.width) > parseFloat(btns[1].style.width), 'overlay: primary is bigger');
    env.winL.gamefit({ detail: { mode: 'gutter', gutterR: 110 } });
    assert.equal(btns[0].style.width, btns[1].style.width, 'gutter: uniform column');
    assert.ok(parseFloat(btns[0].style.width) <= 94);
    btns[1].l.touchstart(ev([9, 0, 0]));
    assert.deepEqual(t.sample().pressed, { jmp: true }); assert.deepEqual(t.sample().pressed, {});
    const zone = env.made.find((e) => e.className === 'touch-zone');
    assert.ok(zone, 'left gutter move zone exists');
    zone.l.touchstart(ev([3, 30, 100])); // left of the canvas (< 100) -> counts as the left half: drives the stick
    zone.l.touchmove(ev([3, 60, 100]));
    assert.ok(t.sample().active);
    t.dispose();
    assert.ok(btns.every((b) => b.removed) && zone.removed && !env.winL.gamefit);
  } finally { env.restore(); }
});

test('createTouch: zone:false and showButtons:false create no DOM; the old API still works', () => {
  const env = fakeDocEnv();
  try {
    createTouch(fakeCanvas(), { buttons: [{ id: 'a' }], zone: false });
    assert.equal(env.made.filter((e) => e.className === 'touch-zone').length, 0);
    const before = env.made.length;
    createTouch(fakeCanvas(), { buttons: [{ id: 'a' }], showButtons: false });
    assert.equal(env.made.length, before);
    const t = createTouch(null, {}); assert.deepEqual(t.sample().pressed, {}); t.press('x'); t.dispose();
  } finally { env.restore(); }
});
