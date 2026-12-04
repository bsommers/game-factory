import test from 'node:test';
import assert from 'node:assert/strict';
import { shade, chain, limb, circle, INK, clamp } from '../../src/lib/vec-toon.js';

const mockCtx = () => { const calls = []; return new Proxy({ calls }, { get: (t, k) => (k in t ? t[k] : (...a) => { calls.push(k); }), set: () => true }); };
test('shade lightens and darkens', () => {
  assert.equal(shade('#808080', 1), '#ffffff'); assert.equal(shade('#808080', -1), '#000000');
  assert.match(shade('#336699', 0.2), /^#[0-9a-f]{6}$/);
});
test('chain: straight down arm ends len1+len2 below the shoulder', () => {
  const c = chain(10, 20, 0, 5, 0, 7); assert.ok(Math.abs(c.hy - 32) < 1e-9 && Math.abs(c.hx - 10) < 1e-9);
});
test('shapes fill then stroke with the ink outline', () => {
  const ctx = mockCtx(); circle(ctx, 0, 0, 4, '#fff'); limb(ctx, 0, 0, 10, 10, 3, 2, '#f00');
  assert.ok(ctx.calls.includes('fill') && ctx.calls.includes('stroke')); assert.equal(INK, '#1a1a1a'); assert.equal(clamp(5, 0, 3), 3);
});
