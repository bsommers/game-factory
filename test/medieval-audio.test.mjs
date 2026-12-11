import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseBar, pcmStats, renderSfx, renderSong } from '../templates/web-project/src/kits/audio-kit/index.js';
import { COMBAT_SFX, MEDIEVAL_BED, MEDIEVAL_THEME } from '../templates/web-project/src/kits/audio-kit/medieval.js';
import { LIBRARY_DIR, registerMedievalLibrary } from '../tools/register-medieval-library.mjs';
import { renderMedieval } from '../tools/render-medieval-audio.mjs';

test('medieval bed bars are 16 steps and the clash is a short hit', () => {
  for (const channel of Object.values(MEDIEVAL_BED.channels)) {
    assert.equal(channel.pat.length, MEDIEVAL_BED.bars);
    for (const bar of channel.pat) parseBar(bar);
  }
  for (const bar of MEDIEVAL_BED.drums.pat) assert.equal(bar.length, 16);
  const bed = renderSong(MEDIEVAL_BED, 44100);
  const bedStats = pcmStats(bed);
  assert.ok(bedStats.peak > 0.05 && bedStats.peak <= 1);
  assert.ok(bed.length / 44100 > 8 && bed.length / 44100 < 14);
  const clash = renderSfx(COMBAT_SFX, 'sword-clash', 44100);
  assert.ok(clash.length / 44100 < 0.6);
  assert.ok(pcmStats(clash).peak > 0.05);
});

test('the shared library and the theme id match', () => {
  const indexed = registerMedievalLibrary();
  assert.equal(indexed.ok, true);
  const index = JSON.parse(readFileSync(join(LIBRARY_DIR, 'INDEX.json'), 'utf8'));
  const ids = index.assets.map((asset) => asset.id).sort();
  assert.deepEqual(ids, ['medieval.bed', 'medieval.style', 'medieval.sword-clash']);
  for (const asset of index.assets) assert.ok(asset.tags.includes(`theme:${MEDIEVAL_THEME}`));
  const again = registerMedievalLibrary();
  assert.deepEqual(again.changed, []);
});

test('renderer writes wav headers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'medieval-'));
  try {
    const written = renderMedieval(dir);
    assert.equal(written.length, 2);
    for (const item of written) {
      const bytes = readFileSync(item.wav);
      assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
      assert.equal(bytes.subarray(8, 12).toString(), 'WAVE');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
