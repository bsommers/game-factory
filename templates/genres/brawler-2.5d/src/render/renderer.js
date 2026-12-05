// Canvas2D renderer for the brawler overlay: placeholder vector characters (lib/biped-rig + lib/vec-toon) on a simple stage.
// ALL world->screen math goes through lib/view25d (project, floorY, screenXAt). Replace the drawing functions with real art; keep render(snap).
// Two paths (the pixel16 idea, minimal): style 'toon' draws at 1280x720; style 'pixel16' draws the SAME scene scaled by 0.3 into a 384x216
// offscreen canvas and upscales it with imageSmoothingEnabled = false (crisp nearest-neighbour pixels). For real pixel art swap the draw
// functions for sprite blits on a fixed palette at integer coordinates, see docs/GENRE-BRAWLER-25D.md "pixel16".
import { VIEW, project, floorY, screenXAt } from '../lib/view25d.js';
import { ellipse, circle, rrect, limb, chain, shade, softShadow, shape, INK } from '../lib/vec-toon.js';
import { bipedPose } from '../lib/biped-rig.js';

export const ACTOR_SCALE = 1.3;      // characters are drawn larger than the raw depth scale; positions stay untouched
export const PIXEL = Object.freeze({ w: 384, h: 216, k: 384 / 1280 });
export const LOOKS = Object.freeze({
  hero:  { skin: '#f0c49a', shirt: '#2f7ae5', pants: '#2d3347', hair: '#4a2c17', size: 1 },
  thug:  { skin: '#e3b48a', shirt: '#c8553d', pants: '#3b3b3b', hair: '#222', size: 1 },
  brute: { skin: '#d9a77c', shirt: '#7a4fb0', pants: '#2b2b2b', hair: '#111', size: 1.2 },
  boss:  { skin: '#cf9a70', shirt: '#d9a516', pants: '#5a1e1e', hair: '#e8e8e8', size: 1.5 },
});

/** Placeholder biped at the origin (feet), facing +x. Swap this for real character art. */
export function drawBiped(ctx, a, look, t = 0) {
  const P = bipedPose(a.pose, a.phase, t), hipY = -42 - P.bob;
  ctx.save();
  if (P.lie) ctx.rotate(-P.lie * Math.PI / 2);
  const leg = (j, col) => { const c = chain(0, hipY, j[0], 21, j[1], 21); limb(ctx, 0, hipY, c.ex, c.ey, 7, 6, col); limb(ctx, c.ex, c.ey, c.hx, c.hy, 6, 5, col); ellipse(ctx, c.hx + 4, c.hy, 8, 4, 0, '#222'); };
  const arm = (j, col) => { const c = chain(0, 0, j[0], 17, j[1], 16); limb(ctx, 0, 0, c.ex, c.ey, 5.5, 4.5, col); limb(ctx, c.ex, c.ey, c.hx, c.hy, 4.5, 4, look.skin); circle(ctx, c.hx, c.hy, 5, look.skin); };
  leg(P.legB, shade(look.pants, -0.2));
  ctx.save(); ctx.translate(0, hipY); ctx.rotate(P.lean + P.spin); ctx.translate(0, -hipY);
  ctx.save(); ctx.translate(0, hipY - 36); arm(P.armB, shade(look.shirt, -0.25)); ctx.restore();
  rrect(ctx, -12, hipY - 40, 24, 44, 8, look.shirt);
  circle(ctx, 0, hipY - 53, 13, look.skin);
  shape(ctx, (c) => c.arc(0, hipY - 56, 13.5, Math.PI, 0), look.hair);
  circle(ctx, 6, hipY - 52, 1.8, INK); circle(ctx, -2, hipY - 52, 1.8, INK);
  ctx.save(); ctx.translate(0, hipY - 36); arm(P.armF, look.shirt); ctx.restore();
  ctx.restore();
  leg(P.legF, look.pants);
  ctx.restore();
}

function drawStage(ctx, camX, t) {
  const g = ctx.createLinearGradient?.(0, 0, 0, VIEW.floorTop);
  if (g) { g.addColorStop(0, '#2a3350'); g.addColorStop(1, '#5a4a5e'); ctx.fillStyle = g; } else ctx.fillStyle = '#3a3a55';
  ctx.fillRect(0, 0, VIEW.w, VIEW.floorTop + 2);
  // back wall: brick rows + windows scroll slower (s < 1 = parallax)
  const s = VIEW.sBack, step = 120 * s, off = ((-camX * s) % step + step) % step;
  ctx.fillStyle = '#3d3550'; ctx.fillRect(0, 150, VIEW.w, VIEW.floorTop - 150);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2;
  for (let y = 150; y < VIEW.floorTop; y += 30) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(VIEW.w, y); ctx.stroke(); }
  for (let x = off - step; x < VIEW.w + step; x += step) { rrect(ctx, x + 20, 190, 60 * s, 80 * s, 4, '#e8c86a'); }
  const lamp = screenXAt(900, camX, s); circle(ctx, lamp, 120 + Math.sin(t * 3) * 1.5, 14, '#fff3b0');
  // floor
  const f = ctx.createLinearGradient?.(0, VIEW.floorTop, 0, VIEW.floorBottom);
  if (f) { f.addColorStop(0, '#4b4a55'); f.addColorStop(1, '#6a6872'); ctx.fillStyle = f; } else ctx.fillStyle = '#55555f';
  ctx.fillRect(0, VIEW.floorTop, VIEW.w, VIEW.h - VIEW.floorTop);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2;
  for (let z = 0; z <= VIEW.zMax; z += 60) { const y = floorY(z); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(VIEW.w, y); ctx.stroke(); }
}

function drawProp(ctx, o, camX) {
  const p = project(o.x, 0, o.z, camX), sc = p.s * 1.15; if (o.broken) return;
  ctx.save(); ctx.translate(p.sx, p.sy); ctx.scale(sc, sc); softShadow(ctx, 30);
  rrect(ctx, -26, -46, 52, 46, 4, o.flash > 0 ? '#ffe9b0' : '#b5803f'); ctx.restore();
}
function drawPickup(ctx, o, camX, t) {
  const p = project(o.x, 14 + Math.sin(t * 4) * 4, o.z, camX), sc = p.s * 1.15;
  ctx.save(); ctx.translate(p.sx, p.sy); ctx.scale(sc, sc);
  rrect(ctx, -12, -12, 24, 24, 5, '#fff'); rrect(ctx, -3, -9, 6, 18, 1, '#e23b3b', { noStroke: true }); rrect(ctx, -9, -3, 18, 6, 1, '#e23b3b', { noStroke: true }); ctx.restore();
}
function drawActor(ctx, a, camX, t) {
  const p = project(a.x, a.y ?? 0, a.z, camX), look = LOOKS[a.type] ?? LOOKS.thug, sc = p.s * ACTOR_SCALE * look.size;
  const sh = project(a.x, 0, a.z, camX);
  ctx.save(); ctx.translate(sh.sx, sh.sy); ctx.scale(sh.s * ACTOR_SCALE * look.size, sh.s * ACTOR_SCALE * look.size); softShadow(ctx, 26); ctx.restore();
  ctx.save(); ctx.translate(p.sx, p.sy); ctx.scale(sc * (a.face < 0 ? -1 : 1), sc);
  if (a.flash > 0 && 'filter' in ctx) ctx.filter = 'brightness(2.4)';
  if (a.inv > 0 && a.type === 'hero' && Math.floor(t * 20) % 2) ctx.globalAlpha = 0.5;
  drawBiped(ctx, a, look, t);
  ctx.restore();
  if (a.type !== 'hero' && !a.dead) { // HP bar
    const w = 44 * look.size * p.s, y = p.sy - 118 * sc / ACTOR_SCALE * 0.9;
    ctx.fillStyle = '#000'; ctx.fillRect(p.sx - w / 2 - 1, y - 1, w + 2, 7); ctx.fillStyle = '#e24'; ctx.fillRect(p.sx - w / 2, y, w * Math.max(0, a.hp / a.maxHp), 5);
  }
}

function drawHud(ctx, s, t) {
  const p = s.player;
  ctx.fillStyle = '#000'; ctx.fillRect(28, 24, 304, 26); ctx.fillStyle = '#2fd16a'; ctx.fillRect(32, 28, 296 * Math.max(0, p.hp / p.maxHp), 18);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 22px monospace'; ctx.fillText(`SCORE ${s.score}`, 28, 84);
  if (s.combo > 1) { ctx.fillStyle = '#ffd24a'; ctx.fillText(`COMBO x${s.combo}`, 28, 112); }
  ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.fillText(`WAVE ${Math.min(s.wave.i + 1, s.wave.total)}/${s.wave.total}`, VIEW.w - 28, 44); ctx.textAlign = 'left';
  if (s.cam.go) { ctx.fillStyle = '#ffd24a'; ctx.font = 'bold 40px monospace'; ctx.fillText(Math.floor(t * 3) % 2 ? 'GO >>' : '', VIEW.w - 190, 130); }
  if (s.outcome) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 250, VIEW.w, 150); ctx.fillStyle = s.outcome.win ? '#7dff9a' : '#ff6b6b'; ctx.font = 'bold 64px monospace'; ctx.textAlign = 'center';
    ctx.fillText(s.outcome.win ? 'LEVEL CLEAR' : 'KNOCKED OUT', VIEW.w / 2, 330); ctx.font = '24px monospace'; ctx.fillStyle = '#fff'; ctx.fillText('press R to restart', VIEW.w / 2, 375); ctx.textAlign = 'left';
  }
}

export function drawScene(ctx, s, t) {
  const camX = s.cam.x;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  drawStage(ctx, camX, t);
  const list = [...s.props.map((o) => ({ z: o.z, f: () => drawProp(ctx, o, camX) })), ...s.pickups.map((o) => ({ z: o.z, f: () => drawPickup(ctx, o, camX, t) })),
    ...s.foes.map((o) => ({ z: o.z, f: () => drawActor(ctx, o, camX, t) })), { z: s.player.z, f: () => drawActor(ctx, s.player, camX, t) }].sort((a, b) => a.z - b.z);
  for (const e of list) { try { e.f(); } catch { /* broken art must never kill a frame */ } }
  drawHud(ctx, s, t);
}

/**
 * createRenderer(canvas, {style}) -> { render(snapshot, t), style, setBacking(w, h), backing }.
 * style: 'toon' (1280x720 logical units) or 'pixel16' (384x216 nearest-upscaled).
 * setBacking(backW, backH) takes the device-pixel size from src/ui/fit.js (fit.backW x fit.backH); every draw then runs under
 * ctx.setTransform(backW / 1280, 0, 0, backH / 720, 0, 0), so the draw code keeps logical units whatever the screen or DPR.
 */
export function createRenderer(canvas, { style = 'toon' } = {}) {
  canvas.width = VIEW.w; canvas.height = VIEW.h;
  const ctx = canvas.getContext('2d');
  let backW = VIEW.w, backH = VIEW.h;
  let low = null, lctx = null;
  if (style === 'pixel16' && typeof document !== 'undefined' && document.createElement) {
    low = document.createElement('canvas'); low.width = PIXEL.w; low.height = PIXEL.h; lctx = low.getContext?.('2d') ?? null;
  }
  if (!lctx) { low = null; style = 'toon'; }
  return {
    style,
    get backing() { return { w: backW, h: backH }; },
    /** Resize the backing store (device px, capped at 3840x2160). Takes effect on the next render; tiny / non-finite values are ignored. */
    setBacking(w, h) {
      w = Math.round(Number(w)); h = Math.round(Number(h));
      if (!(w >= 16 && h >= 9)) return;
      backW = Math.min(w, 3840); backH = Math.min(h, 2160);
    },
    render(snap, t = snap.t) {
      if (canvas.width !== backW || canvas.height !== backH) { canvas.width = backW; canvas.height = backH; }
      if (!low) { ctx.setTransform(backW / VIEW.w, 0, 0, backH / VIEW.h, 0, 0); drawScene(ctx, snap, t); return; }
      lctx.setTransform(PIXEL.k, 0, 0, PIXEL.k, 0, 0); drawScene(lctx, snap, t);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false; ctx.drawImage(low, 0, 0, PIXEL.w, PIXEL.h, 0, 0, backW, backH);
    },
  };
}
