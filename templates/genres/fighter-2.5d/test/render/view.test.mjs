// The three.js view in Node (via tools/3d/three-node-loader.mjs + the vendored three; no WebGL): models drawn at the sim collision
// height, feet on the floor, facing the opponent, poses that visibly move limbs, and posed bodies that never interpenetrate
// (separateFighters). This is the regression gate for "fighters overlap / float / face away" bugs. Also: the pure camera framing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frameFighters, visibleHalfWidth } from '../../src/render/camera.js';
import { separateFighters } from '../../src/render/separate.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const loader = path.join(ROOT, 'tools/3d/three-node-loader.mjs');
const have3 = fs.existsSync(loader) && fs.existsSync(path.join(ROOT, 'vendor/three/build/three.module.js'));

test('posed fighters: scale, grounding, facing, visible poses, no body overlap', { skip: !have3 && 'needs tools/3d + vendor/three (a scaffolded game)', timeout: 240000 }, () => {
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(loader).href, path.join(ROOT, 'test/render/pose-check.mjs')], { cwd: ROOT, encoding: 'utf8', timeout: 230000 });
  assert.equal(r.status, 0, r.stderr.slice(-2000));
  const m = JSON.parse(r.stdout.trim().split('\n').pop());
  for (const [id, f] of Object.entries(m.fighters)) {
    assert.ok(Math.abs(f.idleH - f.want) / f.want < 0.12, `${id}: idle height ${f.idleH.toFixed(2)} m vs collision height ${f.want} m`);
    assert.ok(Math.abs(f.idleMinY) < 0.05, `${id}: feet at y=${f.idleMinY.toFixed(3)} in idle`);
    assert.ok(f.punchReach > 0.15, `${id}: a straight moves the hand ${f.punchReach.toFixed(2)} m`);
    assert.ok(f.kickRise > 0.4, `${id}: a high kick lifts the foot ${f.kickRise.toFixed(2)} m`);
  }
  assert.ok(m.frames > 300, 'frames ' + m.frames);
  assert.equal(m.overlapFrames, 0, `bodies overlapped on ${m.overlapFrames} frames (max ${m.maxOverlap.toFixed(3)} m)`);
  assert.ok(m.floatFrames / m.frames < 0.03, `floating on ${m.floatFrames}/${m.frames} frames`);
  assert.ok(m.sinkFrames / m.frames < 0.03, `sinking on ${m.sinkFrames}/${m.frames} frames`);
  assert.equal(m.facingErrors, 0, 'a grounded fighter faced away from the opponent');
  assert.ok(Object.keys(m.anims).length >= 8, 'a bot match shows many different poses: ' + Object.keys(m.anims).join(','));
});

test('camera frames both fighters with margin and stays inside the stage', () => {
  const f = frameFighters({ xs: [-2.6, 2.6], ys: [0, 0], halfWidth: 7, aspect: 16 / 9 });
  const half = visibleHalfWidth(f.dist, 16 / 9);
  assert.ok(f.x - half <= -2.6 - 1 && f.x + half >= 2.6 + 1, 'both fighters + 1 m inside the frame');
  const edge = frameFighters({ xs: [6.5, 6.9], halfWidth: 7, aspect: 16 / 9 });
  assert.ok(edge.x + visibleHalfWidth(edge.dist, 16 / 9) <= 7 + 0.41, 'clamped at the wall');
});

test('separateFighters pushes overlapping bodies apart and leaves jumps and throws alone', () => {
  const fv = (lo, hi) => ({ lo, hi, coreSpan() { return [this.lo, this.hi]; }, shift(dx) { this.lo += dx; this.hi += dx; } });
  const a = fv(-0.5, 0.3), b = fv(0.1, 0.9);
  assert.ok(separateFighters([a, b], [{ x: -20, y: 0, state: 'attack', face: 1 }, { x: 20, y: 0, state: 'idle', face: -1 }]) > 0);
  assert.ok(a.hi <= b.lo + 1e-9);
  assert.equal(separateFighters([fv(-0.5, 0.3), fv(0.1, 0.9)], [{ x: -20, y: 100, state: 'air' }, { x: 20, y: 0, state: 'idle' }]), 0);
  assert.equal(separateFighters([fv(-0.5, 0.3), fv(0.1, 0.9)], [{ x: -20, y: 0, state: 'throw' }, { x: 20, y: 0, state: 'thrown' }]), 0);
});
