/**
 * Optional on-screen controls for touch devices. Multi-touch aware: every finger is tracked by its identifier.
 *   left half of the canvas  = floating move stick (origin = where the finger first lands, radius `radius` CSS px)
 *   right half of the canvas = hold (sample().hold) for a held action such as fire
 *   DOM buttons (opts.buttons, shown only on touch devices) = one-shot taps: sample().pressed[id] is true for exactly one sample
 * sample() returns { dx, dy, hold, pressed, active }. Merge it over the keyboard input in main.js (see input()).
 * Pure DOM-event logic: no game imports, unit-testable with a fake canvas (test/ui/touch.test.mjs).
 */
export function createTouch(canvas, { buttons = [], radius = 60, showButtons = true } = {}) {
  const state = { dx: 0, dy: 0, hold: false, active: false };
  const edges = new Set();
  const press = (id) => edges.add(id);
  if (!canvas || typeof canvas.addEventListener !== 'function') {
    return { sample: () => ({ ...state, pressed: {} }), press, dispose() {} };
  }
  let stickId = null, ox = 0, oy = 0;
  const holdIds = new Set();
  const on = (type, fn) => canvas.addEventListener(type, fn, { passive: false });
  const idOf = (t) => t.identifier ?? 'ptr';
  const leftHalf = (t) => { const r = canvas.getBoundingClientRect(); return (t.clientX - r.left) / r.width < 0.5; };

  function setStick(t) {
    const x = (t.clientX - ox) / radius, y = (t.clientY - oy) / radius, L = Math.hypot(x, y);
    state.dx = L > 1 ? x / L : x; state.dy = L > 1 ? y / L : y; state.active = true;
  }
  function refresh() {
    state.hold = holdIds.size > 0;
    if (stickId === null) { state.dx = 0; state.dy = 0; state.active = false; }
  }
  on('touchstart', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches ?? [e]) {
      if (leftHalf(t)) { if (stickId === null) { stickId = idOf(t); ox = t.clientX; oy = t.clientY; setStick(t); } }
      else holdIds.add(idOf(t));
    }
    refresh();
  });
  on('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches ?? [e]) if (idOf(t) === stickId) setStick(t); });
  const end = (e) => {
    e.preventDefault();
    for (const t of e.changedTouches ?? [e]) { if (idOf(t) === stickId) stickId = null; holdIds.delete(idOf(t)); }
    refresh();
  };
  on('touchend', end); on('touchcancel', end);

  const els = [];
  if (showButtons && typeof document !== 'undefined' && typeof window !== 'undefined' && 'ontouchstart' in window) {
    buttons.forEach((b, i) => {
      const el = document.createElement('button');
      el.className = 'touch-btn'; el.type = 'button'; el.textContent = b.label ?? b.id; el.setAttribute('aria-label', b.label ?? b.id);
      el.style.bottom = `calc(4vmin + ${i} * (22vmin + 8px))`; // stack upward from the bottom-right corner
      el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); press(b.id); }, { passive: false });
      el.addEventListener('click', () => press(b.id)); // keyboard / assistive tech
      document.body.appendChild(el); els.push(el);
    });
  }

  return {
    sample() {
      const pressed = Object.fromEntries([...edges].map((id) => [id, true]));
      edges.clear();
      return { dx: state.dx, dy: state.dy, hold: state.hold, pressed, active: state.active };
    },
    press,
    dispose() { for (const el of els) el.remove(); },
  };
}
