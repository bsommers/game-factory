// view25d: 2.5D lane/depth projection for brawlers. The ONLY place world->screen math should live; renderer and stage art both use it.
// World: x = along the store (px at depth scale 1), z = depth into the floor (0 = back wall line, ZMAX = front edge),
// y = height above the floor (up is positive). Screen: 1280x720 logical canvas.
export const VIEW = Object.freeze({ w: 1280, h: 720, floorTop: 392, floorBottom: 700, zMax: 300, sBack: 0.78, sFront: 1.0 });

/** Depth scale at z (0.78 at the back wall, 1.0 at the front). */
export const depthScale = (z) => VIEW.sBack + (VIEW.sFront - VIEW.sBack) * Math.max(0, Math.min(1, z / VIEW.zMax));

/** Floor screen y for depth z. */
export const floorY = (z) => VIEW.floorTop + (VIEW.floorBottom - VIEW.floorTop) * Math.max(0, Math.min(1, z / VIEW.zMax));

/** World point -> {sx, sy, s}. camX = world x at the LEFT edge of the screen at depth scale 1. Perspective is about the screen centre. */
export function project(x, y, z, camX) {
  const s = depthScale(z), cx = VIEW.w / 2;
  return { sx: cx + (x - camX - cx) * s, sy: floorY(z) - y * s, s };
}

/** Screen x of world x at an arbitrary scale s (for parallax/back-wall art: s<1 scrolls slower). */
export const screenXAt = (x, camX, s) => VIEW.w / 2 + (x - camX - VIEW.w / 2) * s;

/** Inverse of project for the floor (y=0): screen point -> world {x, z}. Used by touch/QA tools. */
export function unprojectFloor(sx, sy, camX) {
  const z = ((sy - VIEW.floorTop) / (VIEW.floorBottom - VIEW.floorTop)) * VIEW.zMax, s = depthScale(z);
  return { x: (sx - VIEW.w / 2) / s + camX + VIEW.w / 2, z };
}
