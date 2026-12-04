import test from 'node:test';
import assert from 'node:assert/strict';
import { VIEW, depthScale, floorY, project, unprojectFloor } from '../../src/lib/view25d.js';

test('depth scale and floor y interpolate back to front', () => {
  assert.equal(depthScale(0), VIEW.sBack); assert.equal(depthScale(VIEW.zMax), VIEW.sFront);
  assert.equal(floorY(0), VIEW.floorTop); assert.equal(floorY(VIEW.zMax), VIEW.floorBottom);
  assert.equal(depthScale(-50), VIEW.sBack); // clamped
});
test('project raises with height and unprojectFloor inverts it', () => {
  const p = project(700, 0, 150, 100), q = project(700, 60, 150, 100);
  assert.ok(q.sy < p.sy);
  const u = unprojectFloor(p.sx, p.sy, 100);
  assert.ok(Math.abs(u.x - 700) < 1e-6 && Math.abs(u.z - 150) < 1e-6);
});
