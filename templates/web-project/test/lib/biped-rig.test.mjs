import test from 'node:test';
import assert from 'node:assert/strict';
import { bipedPose, POSES } from '../../src/lib/biped-rig.js';

test('every pose returns finite joint angles; unknown falls back to idle', () => {
  for (const pose of [...POSES, 'nonsense']) for (const ph of [0, 0.5, 1]) {
    const p = bipedPose(pose, ph, 1.3);
    for (const v of [p.bob, p.lean, p.head, p.lie, p.spin, ...p.armF, ...p.armB, ...p.legF, ...p.legB]) assert.ok(Number.isFinite(v), `${pose} ${ph}`);
  }
  assert.deepEqual(bipedPose('nonsense', 0, 0), bipedPose('idle', 0, 0));
});
test('strike frame extends the front arm further than windup; down lies flat', () => {
  assert.ok(bipedPose('attack1', 0.4)['armF'][0] > bipedPose('attack1', 0.1)['armF'][0]);
  assert.equal(bipedPose('down', 1).lie, 1);
});
