import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { HANDS, specFromImage, specFromText, validateSpec } from '../tools/minifig.mjs';

test('text becomes a locked minifig, and gold follows the good knight', () => {
  const hero = specFromText('a golden knight with a lion shield');
  assert.equal(hero.traits.hands, HANDS);
  assert.equal(hero.preset, 'good-knight');
  assert.equal(hero.traits.metal, 'gold');
  assert.match(hero.prompt, /C-shaped/);
  assert.doesNotMatch(hero.prompt, /\bLEGO\b/i);
  const villain = specFromText('an angry spiked knight with a red cape');
  assert.equal(villain.preset, 'bad-knight');
  assert.match(villain.traits.cape, /cape/);
  const farmer = specFromText('a peasant with a pitchfork');
  assert.equal(farmer.preset, 'villager');
  assert.match(farmer.traits.prop, /pitchfork/);
  assert.throws(() => specFromText('   '), /empty/);
});

test('a bad spec and a picture both validate', () => {
  assert.throws(() => validateSpec({ anatomy: 'voxel', traits: { hands: 'gloves' }, prompt: 'hi' }), /anatomy/);
  const magick = spawnSync('magick', ['-version'], { encoding: 'utf8' });
  if (magick.status !== 0) return;
  const dir = mkdtempSync(join(tmpdir(), 'minifig-'));
  try {
    const file = join(dir, 'swatch.jpg');
    spawnSync('magick', ['-size', '16x16', 'xc:#2244aa', file], { encoding: 'utf8' });
    const spec = specFromImage(file, { notes: 'friendly villager', preset: 'villager' });
    assert.equal(spec.traits.hands, HANDS);
    assert.equal(spec.preset, 'villager');
    assert.equal(spec.referenceSha256.length, 64);
    assert.ok(spec.palette.some((hex) => hex.startsWith('#')));
    writeFileSync(join(dir, 'ok'), '1');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
