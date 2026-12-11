#!/usr/bin/env node
// Render the medieval bed and sword-clash to WAV. No network.
//   node tools/render-medieval-audio.mjs --out <dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pcmStats, renderSfx, renderSong, toWav } from '../templates/web-project/src/kits/audio-kit/index.js';
import { COMBAT_SFX, MEDIEVAL_BED } from '../templates/web-project/src/kits/audio-kit/medieval.js';

const SR = 44100;

export function renderMedieval(outDir) {
  mkdirSync(outDir, { recursive: true });
  const written = [];
  const bed = renderSong(MEDIEVAL_BED, SR);
  written.push(writeOne(outDir, 'medieval-bed', 'music', bed, { bpm: MEDIEVAL_BED.bpm, loop: true }));
  const clash = renderSfx(COMBAT_SFX, 'sword-clash', SR);
  written.push(writeOne(outDir, 'sword-clash', 'sfx', clash, { oneShot: true }));
  return written;
}

function writeOne(outDir, name, kind, pcm, extra) {
  const wav = toWav(pcm, SR);
  const stats = pcmStats(pcm);
  const wavPath = join(outDir, `${name}.wav`);
  writeFileSync(wavPath, wav);
  const meta = {
    name,
    kind,
    sampleRate: SR,
    frames: pcm.length,
    duration: Math.round((pcm.length / SR) * 1000) / 1000,
    peak: stats.peak,
    generator: 'audio-kit',
    ...extra,
  };
  const metaPath = join(outDir, `${name}.json`);
  writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n');
  return { wav: wavPath, meta: metaPath, duration: meta.duration, peak: stats.peak };
}

function main() {
  const i = process.argv.indexOf('--out');
  const out = i >= 0 ? process.argv[i + 1] : '';
  if (!out) {
    console.error('usage: render-medieval-audio.mjs --out <dir>');
    process.exit(2);
  }
  const written = renderMedieval(resolve(out));
  for (const item of written) console.log(`${item.wav} ${item.duration.toFixed(3)}s peak ${item.peak.toFixed(3)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
