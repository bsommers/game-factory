// vec-toon: shared cartoon-vector Canvas2D helpers. Pure Canvas2D; every shape gets the toon outline so all art reads as one style.
export const INK = '#1a1a1a';
export const LINE = 3; // outline width at depth scale 1 (renderer pre-scales the ctx)

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = (t) => t * t * (3 - 2 * t);
export const osc = (t, hz = 1, ph = 0) => Math.sin((t * hz + ph) * Math.PI * 2);

/** '#rrggbb' lightened (k>0) or darkened (k<0), k in [-1,1]. */
export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (c) => Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k));
  return '#' + ((1 << 24) | (f(r) << 16) | (f(g) << 8) | f(b)).toString(16).slice(1);
}

/** Fill + outline the current path built by fn(ctx). opts: {line, stroke, alpha, noStroke}. */
export function shape(ctx, fn, fill, o = {}) {
  ctx.beginPath(); fn(ctx);
  if (o.alpha != null) ctx.globalAlpha = o.alpha;
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (!o.noStroke) { ctx.lineWidth = o.line ?? LINE; ctx.strokeStyle = o.stroke ?? INK; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }
  if (o.alpha != null) ctx.globalAlpha = 1;
}
export const ellipse = (ctx, x, y, rx, ry, rot, fill, o) => shape(ctx, (c) => c.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot || 0, 0, Math.PI * 2), fill, o);
export const circle = (ctx, x, y, r, fill, o) => ellipse(ctx, x, y, r, r, 0, fill, o);
export const poly = (ctx, pts, fill, o) => shape(ctx, (c) => { c.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) c.lineTo(p[0], p[1]); c.closePath(); }, fill, o);
export const rrect = (ctx, x, y, w, h, r, fill, o) => shape(ctx, (c) => c.roundRect(x, y, w, h, r), fill, o);

/** Tapered capsule from (x1,y1) radius r1 to (x2,y2) radius r2: arms, legs, tails. */
export function limb(ctx, x1, y1, x2, y2, r1, r2, fill, o) {
  const a = Math.atan2(y2 - y1, x2 - x1), p = Math.PI / 2;
  shape(ctx, (c) => {
    c.moveTo(x1 + Math.cos(a + p) * r1, y1 + Math.sin(a + p) * r1);
    c.lineTo(x2 + Math.cos(a + p) * r2, y2 + Math.sin(a + p) * r2);
    c.arc(x2, y2, r2, a + p, a - p, true);
    c.lineTo(x1 + Math.cos(a - p) * r1, y1 + Math.sin(a - p) * r1);
    c.arc(x1, y1, r1, a - p, a + p, true);
  }, fill, o);
}

/** Two-bone chain from (x,y): returns {ex,ey,hx,hy} = elbow/knee and hand/foot positions. Angles in radians, 0 = straight down. */
export function chain(x, y, a1, len1, a2, len2) {
  const ex = x + Math.sin(a1) * len1, ey = y + Math.cos(a1) * len1;
  const hx = ex + Math.sin(a1 + a2) * len2, hy = ey + Math.cos(a1 + a2) * len2;
  return { ex, ey, hx, hy };
}

/** Simple speech-free "hit flash": call after drawing when a.flash>0 to tint the last drawn region white (renderer also does this). */
export function softShadow(ctx, rx, ry = rx * 0.28) {
  ctx.save(); ctx.globalAlpha = 0.28; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}
