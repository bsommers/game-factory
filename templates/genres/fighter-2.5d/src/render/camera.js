// Side-on fight camera. `frameFighters` is pure math (tested in Node); `createCameraRig` wraps a three.js camera with smoothing,
// shake and punch-in. World: three X = sim x/100, Y = sim y/100, fight plane Z = 0, camera on +Z looking along -Z.

export const CAMERA_DEFAULTS = Object.freeze({
  fov: 30,            // vertical FOV, degrees
  margin: 1.5,        // metres of space kept outside each fighter (bodies + reach)
  minWidth: 5.2,      // never zoom in tighter than this visible width (m) at the fight plane
  maxWidth: 9.5,      // never zoom out further
  lookY: 1.05,        // camera target height with both fighters grounded
  heightOver: 0.35,   // camera eye sits this much above the target
  airFollow: 0.45,    // fraction of the higher fighter's height the target follows
  pad: 0.4,           // allowed overscan past the stage walls (m)
});

/**
 * Pure framing: where the camera should be for two fighters.
 * @param {{xs:number[], ys:number[], halfWidth:number, aspect:number}} o  xs/ys in metres; halfWidth = stage wall (m)
 * @returns {{ x, y, z, targetY, width, dist }}  camera position (z = distance from the fight plane) and visible width
 */
export function frameFighters({ xs, ys = [0, 0], halfWidth = 7, aspect = 16 / 9 }, cfg = CAMERA_DEFAULTS) {
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const width = Math.min(cfg.maxWidth, Math.max(cfg.minWidth, hi - lo + 2 * cfg.margin));
  const tanH = Math.tan((cfg.fov * Math.PI / 180) / 2);
  const dist = width / 2 / (tanH * aspect);
  const half = width / 2;
  let x = (lo + hi) / 2;
  const lim = halfWidth + cfg.pad - half;
  x = lim <= 0 ? 0 : Math.max(-lim, Math.min(lim, x));
  const top = Math.max(0, ...ys);
  const targetY = cfg.lookY + top * cfg.airFollow;
  return { x, y: targetY + cfg.heightOver, z: dist, targetY, width, dist };
}

/** Visible half-width at the fight plane for a camera at distance `dist` (for tests and culling). */
export function visibleHalfWidth(dist, aspect, fov = CAMERA_DEFAULTS.fov) { return dist * Math.tan((fov * Math.PI / 180) / 2) * aspect; }

/** Deterministic shake offset for time t (s) and amplitude a (m): smooth pseudo-noise from summed sines. */
export function shakeOffset(t, a) {
  if (a <= 0) return [0, 0];
  return [a * (Math.sin(t * 61.3) * 0.6 + Math.sin(t * 37.1 + 1.3) * 0.4), a * (Math.sin(t * 53.7 + 0.7) * 0.6 + Math.sin(t * 29.9 + 2.1) * 0.4)];
}

/** three.js camera rig: smooth follow, shake (decaying), punch-in zoom. */
export function createCameraRig(camera, cfg = CAMERA_DEFAULTS) {
  const st = { x: 0, y: cfg.lookY + cfg.heightOver, z: 9, ty: cfg.lookY, shake: 0, punch: 0, t: 0, init: false };
  return {
    cfg,
    shake(a) { st.shake = Math.max(st.shake, a); },
    punch(a) { st.punch = Math.max(st.punch, a); },
    /** xs/ys in metres. dt seconds. */
    update({ xs, ys, halfWidth, aspect }, dt) {
      const f = frameFighters({ xs, ys, halfWidth, aspect }, cfg);
      const k = st.init ? 1 - Math.exp(-6 * dt) : 1, kz = st.init ? 1 - Math.exp(-3 * dt) : 1;
      st.x += (f.x - st.x) * k; st.y += (f.y - st.y) * k; st.ty += (f.targetY - st.ty) * k;
      st.z += (f.z * (1 - st.punch * 0.18) - st.z) * kz; st.init = true;
      st.t += dt; st.shake *= Math.exp(-7 * dt); st.punch *= Math.exp(-2.5 * dt);
      const [sx, sy] = shakeOffset(st.t, st.shake);
      camera.position.set(st.x + sx, st.y + sy, st.z);
      camera.lookAt(st.x + sx * 0.5, st.ty + sy * 0.5, 0);
      return f;
    },
    snap() { st.init = false; },
    state: st,
  };
}
