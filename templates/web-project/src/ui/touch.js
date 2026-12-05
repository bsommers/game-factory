/**
 * Optional on-screen controls for touch devices. Multi-touch aware: every finger is tracked by its identifier.
 *   left half of the canvas  = floating move stick (origin = where the finger first lands, radius `radius` CSS px)
 *   right half of the canvas = hold (sample().hold) for a held action such as fire
 *   DOM buttons (opts.buttons) = one-shot taps: sample().pressed[id] is true for exactly one sample. buttons[0] is the primary one (the corner / bottom of the column).
 * The buttons are always created but CSS shows them only while body.touch-mode is set (src/ui/fit.js: after a touch or on a coarse pointer;
 * a keyboard or real mouse hides them again). Placement (layoutTouchButtons): thumb-sized, inside the safe area; when the letterbox side gutter
 * is >= 90 CSS px (body.touch-gutter) they form one column centred in the right gutter and a MOVE zone covers the left gutter if it is wide enough;
 * otherwise they float over the playfield at OVERLAY_OPACITY (CSS .touch-btn).
 * sample() returns { dx, dy, hold, pressed, active }. Merge it over the keyboard input in main.js (see input()).
 * Pure DOM-event logic: no game imports, unit-testable with a fake canvas (test/ui/touch.test.mjs, test/web-touch.test.mjs).
 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const TOUCH_MARGIN = 12; // CSS px from the (safe-area) screen edge

/**
 * Pure placement of n action buttons. Returns [{size, right, bottom}] in CSS px, relative to the safe-area edge (add env(safe-area-inset-*) when applying).
 * mode 'gutter': one column, button 0 at the bottom, centred in the right gutter (width gutterR), shrunk so the column fits the height.
 * mode 'overlay': thumb cluster in the bottom-right corner: 0 = big corner button, 1 left of it, 2 above, 3 diagonal, further ones stack upward.
 */
export function layoutTouchButtons({ count = 0, mode = 'overlay', gutterR = 0, vw = 800, vh = 450 } = {}) {
  const n = Math.max(0, Math.floor(count)), vmin = Math.min(vw, vh);
  const base = clamp(vmin * 0.11, 52, 88), gap = clamp(vmin * 0.016, 6, 12), m = TOUCH_MARGIN;
  const out = [];
  if (mode === 'gutter') {
    const size = Math.max(40, Math.min(base, gutterR - 16, (vh - 2 * m - gap * Math.max(0, n - 1)) / Math.max(1, n)));
    for (let i = 0; i < n; i++) out.push({ size, right: (gutterR - size) / 2, bottom: m + i * (size + gap) });
    return out;
  }
  const big = base * 1.25;
  for (let i = 0; i < n; i++) {
    if (i === 0) out.push({ size: big, right: m, bottom: m });
    else if (i === 1) out.push({ size: base, right: m + big + gap, bottom: m });
    else if (i === 2) out.push({ size: base, right: m + (big - base) / 2, bottom: m + big + gap });
    else if (i === 3) out.push({ size: base, right: m + big + gap, bottom: m + base + gap });
    else out.push({ size: base, right: m + (big - base) / 2, bottom: m + big + gap + (i - 2) * (base + gap) });
  }
  return out;
}

export function createTouch(canvas, { buttons = [], radius = 60, showButtons = true, zone = true } = {}) {
  const state = { dx: 0, dy: 0, hold: false, active: false };
  const edges = new Set();
  const press = (id) => edges.add(id);
  if (!canvas || typeof canvas.addEventListener !== 'function') {
    return { sample: () => ({ ...state, pressed: {} }), press, dispose() {} };
  }
  let stickId = null, ox = 0, oy = 0;
  const holdIds = new Set();
  const hasDom = typeof document !== 'undefined' && typeof window !== 'undefined' && typeof document.createElement === 'function';
  // Left-gutter move zone (CSS shows it only while body.touch-gutter-left): a div beside the canvas whose touches drive the same stick.
  const zoneEl = zone && showButtons && hasDom ? document.createElement('div') : null;
  if (zoneEl) { zoneEl.className = 'touch-zone'; zoneEl.textContent = 'MOVE'; zoneEl.setAttribute?.('aria-hidden', 'true'); document.body.appendChild(zoneEl); }
  const on = (type, fn) => { canvas.addEventListener(type, fn, { passive: false }); zoneEl?.addEventListener(type, fn, { passive: false }); };
  const idOf = (t) => t.identifier ?? 'ptr';
  // (the gutter zone sits left of the canvas, so its touches come out < 0 and count as left)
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
  let placement = { mode: 'overlay', gutterR: 0 }, offFit = null;
  function place() {
    const px = layoutTouchButtons({ count: els.length, mode: placement.mode, gutterR: placement.gutterR, vw: window.innerWidth || 800, vh: window.innerHeight || 450 });
    els.forEach((el, i) => {
      const p = px[i], st = el.style;
      st.width = st.height = p.size + 'px'; st.right = `calc(env(safe-area-inset-right, 0px) + ${p.right}px)`; st.bottom = `calc(env(safe-area-inset-bottom, 0px) + ${p.bottom}px)`;
    });
  }
  if (showButtons && hasDom) { // always created; CSS shows them only while body.touch-mode (touch was the last input / coarse pointer)
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.className = 'touch-btn'; el.type = 'button'; el.textContent = b.label ?? b.id; el.setAttribute('aria-label', b.label ?? b.id);
      el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); press(b.id); }, { passive: false });
      el.addEventListener('click', () => press(b.id)); // keyboard / assistive tech
      document.body.appendChild(el); els.push(el);
    });
    const onFit = (e) => { placement = { mode: e.detail?.mode ?? 'overlay', gutterR: e.detail?.gutterR ?? 0 }; place(); };
    window.addEventListener?.('gamefit', onFit); window.addEventListener?.('resize', place);
    offFit = () => { window.removeEventListener?.('gamefit', onFit); window.removeEventListener?.('resize', place); };
    place();
  }

  return {
    sample() {
      const pressed = Object.fromEntries([...edges].map((id) => [id, true]));
      edges.clear();
      return { dx: state.dx, dy: state.dy, hold: state.hold, pressed, active: state.active };
    },
    press,
    dispose() { offFit?.(); for (const el of els) el.remove(); zoneEl?.remove?.(); },
  };
}
