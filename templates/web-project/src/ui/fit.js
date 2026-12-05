/**
 * Responsive fit math + input-mode tracking + browser wiring (docs/GENRE-BRAWLER-25D.md "Responsive fit").
 * The pure functions have no DOM access (unit-tested in test/web-fit.test.mjs). installResponsive() is the only DOM part.
 *
 * Logical units stay whatever the game draws in (default 1280x720; pass `logical` / `pixel` for other sizes). The canvas CSS size is
 * the largest 16:9 fit inside the visual viewport minus the safe-area insets; the backing store is that size x DPR, capped at 3840x2160.
 * Draw code keeps logical units: the renderer applies ctx.setTransform(backW / logical.w, 0, 0, backH / logical.h, 0, 0) (see renderer.setBacking in the brawler genre).
 */
export const LOGICAL = Object.freeze({ w: 1280, h: 720 });
export const PIXEL = Object.freeze({ w: 384, h: 216 });
export const MAX_BACK = Object.freeze({ w: 3840, h: 2160 });
export const MAX_DPR = 3; // the 3840x2160 pixel budget is what really caps big screens
export const GUTTER_MIN = 90; // CSS px: a letterbox side gutter at least this wide hosts the touch controls
export const OVERLAY_OPACITY = 0.55; // touch buttons drawn over the playfield (no usable gutter)

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

/**
 * fitCanvas({vw, vh, dpr, style, integer, logical, pixel}) -> {cssW, cssH, backW, backH, scale, integer}
 *  vw/vh: available CSS px (already minus safe-area insets). The result is the largest 16:9 fit.
 *  backW/backH: backing-store size in device px (DPR capped at MAX_DPR and the store capped at 3840x2160).
 *  scale: device px per logical unit (smooth styles) or per buffer pixel (pixel art).
 *  integer: pixel art only (style 'pixel16' or integer:true) - true when an integer scale fills >= 90% of the fractional fit
 *           (cssW/cssH then land on whole device-pixel multiples of the `pixel` buffer, so nearest-neighbour stays crisp).
 */
export function fitCanvas({ vw, vh, dpr = 1, style = 'toon', integer = false, logical = LOGICAL, pixel = PIXEL } = {}) {
  vw = num(vw, 1); vh = num(vh, 1);
  const rawDpr = num(dpr, 1);
  const fit = Math.min(vw / 16, vh / 9); // CSS px per 16:9 unit
  let cssW = fit * 16, cssH = fit * 9;
  const d = Math.min(rawDpr, MAX_DPR, MAX_BACK.w / cssW, MAX_BACK.h / cssH);
  if (style === 'pixel16' || integer) {
    const frac = Math.min((vw * d) / pixel.w, (vh * d) / pixel.h); // device px per buffer px
    const k = Math.floor(frac);
    if (k >= 1 && k / frac >= 0.9) {
      return { cssW: (pixel.w * k) / d, cssH: (pixel.h * k) / d, backW: pixel.w * k, backH: pixel.h * k, scale: k, integer: true };
    }
    return { cssW: Math.floor(cssW), cssH: Math.floor(cssH), backW: Math.round(cssW * d), backH: Math.round(cssH * d), scale: frac, integer: false };
  }
  cssW = Math.floor(cssW); cssH = Math.floor(cssH);
  const backW = Math.round(cssW * d), backH = Math.round(cssH * d);
  return { cssW, cssH, backW, backH, scale: backW / logical.w, integer: false };
}

/**
 * Start-menu scale. The menu is laid out at natural size (natW x natH CSS px, measured) then scaled with transform.
 * It tracks the game frame (frame / logical size, so it covers the same fraction of the frame at 1280x720, 1920x1080, 4K ...),
 * never below 1x for readability, then shrinks until it fits inside margin * viewport (min of both axes).
 * Only when that would drop below minScale does it stop shrinking and ask for internal scroll: maxH is the panel max-height in natural px.
 * -> { scale, maxH|null, base }
 */
export function menuFit(a, b, c) {
  if (typeof a === 'object' && a !== null) return menuFitFlex(a);
  return menuFitFrame(a, b, c);
}

export const MENU_MIN_SCALE = 1;
export const MENU_MAX_SCALE = 3.2;

/**
 * menuFit(frameW, frameH[, logical]) -> {scale, left, top}: the start menu is laid out at logical size (1280x720 units) and scaled with a CSS transform.
 * scale = frame / logical (min of both axes), clamped to 1x..3.2x, so the menu covers the same fraction of the frame on every screen.
 * left/top: CSS px offset of the menu's top-left corner inside the frame so the scaled menu is centred in it (negative when the frame is smaller than 1x).
 * startmenu.js adds the canvas rect origin and applies `translate(left, top) scale(scale)` with transform-origin 0 0.
 */
function menuFitFrame(frameW, frameH, logical = LOGICAL) {
  const fw = num(frameW, logical.w), fh = num(frameH, logical.h);
  const scale = Math.min(MENU_MAX_SCALE, Math.max(MENU_MIN_SCALE, Math.min(fw / logical.w, fh / logical.h)));
  return { scale, left: (fw - logical.w * scale) / 2, top: (fh - logical.h * scale) / 2 };
}

function menuFitFlex({ vw, vh, natW = 300, natH = 400, margin = 0.94, minScale = 0.5, maxScale = 3.2, logical = LOGICAL } = {}) {
  vw = num(vw, 1); vh = num(vh, 1); natW = num(natW, 1); natH = num(natH, 1);
  const base = Math.min(vw / logical.w, vh / logical.h);
  const want = Math.min(maxScale, Math.max(1, base));
  let scale = Math.min(want, (vw * margin) / natW, (vh * margin) / natH), maxH = null;
  if (scale < minScale) { scale = minScale; if (natH * scale > vh * margin) maxH = Math.floor((vh * margin) / scale); }
  return { scale, maxH, base };
}

/**
 * Where the touch controls go. left/right = usable letterbox gutter widths in CSS px beside the canvas (safe-area insets removed).
 * gutter: action buttons live in the right gutter (and the move zone in the left gutter when that is wide enough too, else on the canvas's left half).
 * overlay: buttons float over the playfield, drawn at OVERLAY_OPACITY.
 */
export function touchPlacement({ left = 0, right = 0, min = GUTTER_MIN } = {}) {
  const gutter = right >= min;
  return { mode: gutter ? 'gutter' : 'overlay', moveZone: gutter && left >= min ? 'gutter' : 'canvas', left, right };
}

/** Which input device was used last. Touch events -> 'touch'; keyboard or a real mouse -> 'keys'. Anything else keeps the mode. */
export function nextInputMode(mode, evt = {}) {
  const { type, pointerType } = evt;
  if (type === 'touchstart' || type === 'touchend') return 'touch';
  if (type === 'pointerdown' || type === 'pointermove') {
    if (pointerType === 'touch' || pointerType === 'pen') return 'touch';
    if (pointerType === 'mouse') return 'keys';
    return mode;
  }
  if (type === 'keydown') return 'keys';
  return mode;
}

/** Show the on-screen controls? Before any input, fall back to whether the primary pointer is coarse (phones/tablets). */
export function touchControlsVisible({ mode = null, coarse = false } = {}) {
  if (mode === 'touch') return true;
  if (mode === 'keys') return false;
  return !!coarse;
}

/** Show the "rotate your phone" hint: portrait + narrow + coarse pointer, and not dismissed. */
export function rotateHintVisible({ vw, vh, coarse = false, dismissed = false } = {}) {
  return !dismissed && !!coarse && vh > vw && vw < 820;
}

/**
 * Browser glue: wires resize / orientation / visualViewport (coalesced through requestAnimationFrame), input-mode tracking
 * (body.touch-mode), fullscreen (F key + #fs-btn, webkit fallback), the portrait hint (#rotate-hint, "Play anyway" = #rotate-dismiss)
 * and the touch gutter classes (body.touch-gutter, body.touch-gutter-left, --gutter-l / --gutter-r). It also dispatches a `gamefit`
 * event on `win` ({detail: {fit, gutterL, gutterR, mode}}) which src/ui/touch.js listens to for button placement.
 * onFit(fit) is where the renderer resizes its backing store. Returns { relayout, layout, toggleFullscreen, dispose }.
 */
export function installResponsive({ canvas, stage, getStyle, onFit, integer = false, logical = LOGICAL, pixel = PIXEL, win = globalThis.window, doc = globalThis.document } = {}) {
  const noop = { relayout() {}, layout() {}, toggleFullscreen() {}, dispose() {} };
  if (!canvas || !stage || !doc?.documentElement || !doc.body?.classList || typeof win?.getComputedStyle !== 'function') return noop; // not a real browser DOM (unit tests with fakes)
  const px = (v) => parseFloat(v) || 0;
  let queued = false, mode = null, dismissed = false;
  const coarseMq = win.matchMedia?.('(pointer: coarse)');
  const rotate = doc.getElementById('rotate-hint');

  function layout() {
    queued = false;
    const vv = win.visualViewport;
    const cs = win.getComputedStyle(stage);
    const iw = vv?.width || win.innerWidth, ih = vv?.height || win.innerHeight;
    const vw = Math.max(1, Math.min(iw, stage.clientWidth || iw) - px(cs.paddingLeft) - px(cs.paddingRight));
    const vh = Math.max(1, Math.min(ih, stage.clientHeight || ih) - px(cs.paddingTop) - px(cs.paddingBottom));
    const style = getStyle?.();
    const fit = fitCanvas({ vw, vh, dpr: win.devicePixelRatio || 1, style, integer, logical, pixel });
    canvas.style.width = fit.cssW + 'px'; canvas.style.height = fit.cssH + 'px';
    canvas.dataset.scale = fit.scale.toFixed(3); canvas.dataset.integer = String(fit.integer);
    canvas.classList.toggle('pixelated', style === 'pixel16' || integer);
    try { onFit?.(fit); } catch { /* a consumer must not break layout */ }
    const coarse = !!coarseMq?.matches;
    const rect = canvas.getBoundingClientRect?.();
    let gl = 0, gr = 0, place = touchPlacement({});
    if (rect) { // usable letterbox gutters beside the canvas -> where the touch controls go (CSS reads --gutter-l/r and body.touch-gutter*)
      gl = Math.max(0, rect.left - px(cs.paddingLeft)); gr = Math.max(0, iw - rect.right - px(cs.paddingRight));
      place = touchPlacement({ left: gl, right: gr });
      const rs = doc.documentElement.style;
      rs.setProperty('--gutter-l', gl.toFixed(1) + 'px'); rs.setProperty('--gutter-r', gr.toFixed(1) + 'px');
      doc.body.classList.toggle('touch-gutter', place.mode === 'gutter');
      doc.body.classList.toggle('touch-gutter-left', place.mode === 'gutter' && place.moveZone === 'gutter');
    }
    doc.body.classList.toggle('touch-mode', touchControlsVisible({ mode, coarse }));
    if (rotate) rotate.hidden = !rotateHintVisible({ vw: iw, vh: ih, coarse, dismissed });
    try { win.dispatchEvent?.(new CustomEvent('gamefit', { detail: { fit, gutterL: gl, gutterR: gr, mode: place.mode, vw: iw, vh: ih } })); } catch { /* no CustomEvent */ }
  }
  const relayout = () => { if (!queued) { queued = true; win.requestAnimationFrame(layout); } };
  const setMode = (e) => { const m = nextInputMode(mode, e); if (m !== mode) { mode = m; relayout(); } };

  const on = (t, type, fn, o) => { t?.addEventListener?.(type, fn, o); return () => t?.removeEventListener?.(type, fn, o); };
  const fsEl = () => doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
  const fsOk = !!(doc.documentElement.requestFullscreen || doc.documentElement.webkitRequestFullscreen);
  function toggleFullscreen() {
    if (!fsOk) return;
    try {
      if (fsEl()) (doc.exitFullscreen ?? doc.webkitExitFullscreen).call(doc);
      else (doc.documentElement.requestFullscreen ?? doc.documentElement.webkitRequestFullscreen).call(doc.documentElement);
    } catch { /* fullscreen may be blocked */ }
  }
  const offs = [
    on(win, 'resize', relayout), on(win, 'orientationchange', relayout),
    on(win.visualViewport, 'resize', relayout), on(win.visualViewport, 'scroll', relayout),
    on(doc, 'touchstart', setMode, { passive: true, capture: true }),
    on(doc, 'pointerdown', setMode, { capture: true }),
    on(doc, 'keydown', (e) => { setMode(e); if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); toggleFullscreen(); } }),
    on(doc, 'fullscreenchange', relayout), on(doc, 'webkitfullscreenchange', relayout),
  ];
  const fsBtn = doc.getElementById('fs-btn');
  if (fsBtn) { fsBtn.hidden = !fsOk; offs.push(on(fsBtn, 'click', toggleFullscreen)); }
  const dismissBtn = doc.getElementById('rotate-dismiss');
  if (dismissBtn) offs.push(on(dismissBtn, 'click', () => { dismissed = true; relayout(); }));
  layout();
  return { relayout, layout, toggleFullscreen, dispose() { offs.forEach((f) => f()); } };
}
