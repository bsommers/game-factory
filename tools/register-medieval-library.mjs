#!/usr/bin/env node
// Fingerprint the medieval theme into examples/medieval-audio.
//   node tools/register-medieval-library.mjs
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetHash, writeIndex } from '../factory-core/library/format.mjs';
import { MEDIEVAL_SOUNDTRACK, MEDIEVAL_THEME } from '../templates/web-project/src/kits/audio-kit/medieval.js';
import { renderMedieval } from './render-medieval-audio.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const LIBRARY_DIR = join(ROOT, 'examples', 'medieval-audio');

const CUES = [
  {
    file: 'medieval-bed',
    id: 'medieval.bed',
    type: 'music',
    title: 'Medieval bed',
    description: 'D dorian loop at 92 bpm. Theme medieval. Deterministic synth.',
    loopable: true,
    bpm: 92,
  },
  {
    file: 'sword-clash',
    id: 'medieval.sword-clash',
    type: 'sfx',
    title: 'Sword clash',
    description: 'Short metal hit for the medieval theme. Deterministic synth.',
    loopable: false,
  },
];

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function writeAsset(dir, descriptor, payloadName, bytes) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, payloadName);
  writeFileSync(file, bytes);
  const record = { path: payloadName, sha256: sha256(bytes), bytes: bytes.length };
  descriptor.files = [record];
  descriptor.hash = assetHash([record]);
  descriptor.contentId = descriptor.hash;
  const existingPath = join(dir, 'asset.json');
  let version = '1.0.0';
  try {
    const existing = JSON.parse(readFileSync(existingPath, 'utf8'));
    version = existing.version;
    if (existing.hash !== descriptor.hash) {
      const [major, minor, patch] = version.split('.');
      version = `${major}.${minor}.${Number(patch) + 1}`;
    }
  } catch {
    /* first write */
  }
  descriptor.version = version;
  writeFileSync(existingPath, JSON.stringify(descriptor, null, 2) + '\n');
}

function baseDescriptor(cue) {
  return {
    id: cue.id,
    type: cue.type,
    license: 'UNLICENSED',
    author: 'Non',
    tags: [MEDIEVAL_THEME, 'stud-open-world', 'synth', `theme:${MEDIEVAL_THEME}`, cue.type].sort(),
    name: cue.title,
    description: cue.description,
    format: cue.type === 'doc' ? 'json' : 'wav-pcm16-mono-44100',
    provenance: {
      source: 'templates/web-project/src/kits/audio-kit/medieval.js',
      generator: 'audio-kit',
      game: 'stud-open-world',
      tool: 'tools/register-medieval-library.mjs',
      note: 'Shared medieval theme. Credit cost 0. Not a recording.',
      plan: 'free',
    },
    licenseInfo: {
      spdx: 'UNLICENSED',
      status: 'needs-review',
      redistribute: false,
      commercialUse: false,
    },
    ipReview: { status: 'unchecked', notes: 'Original synth. Do not publish until the owner sets a license.' },
  };
}

export function registerMedievalLibrary(dir = LIBRARY_DIR) {
  const scratch = mkdtempSync(join(tmpdir(), 'medieval-lib-'));
  try {
  const rendered = renderMedieval(scratch);
  const byName = Object.fromEntries(rendered.map((item) => [basename(item.wav, '.wav'), item]));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'library.json'), JSON.stringify({
    formatVersion: 2,
    name: 'medieval-audio',
    version: '0.1.0',
    license: 'UNLICENSED',
    description: 'Medieval theme for stud-open-world: a D dorian bed and a sword clash. Tag theme:medieval.',
    tags: ['stud-open-world', `theme:${MEDIEVAL_THEME}`],
    assetTypes: ['music', 'sfx', 'doc'],
    authors: ['Non'],
  }, null, 2) + '\n');
  for (const cue of CUES) {
    const hit = byName[cue.file];
    const meta = JSON.parse(readFileSync(hit.meta, 'utf8'));
    const descriptor = {
      ...baseDescriptor(cue),
      duration: meta.duration,
      audio: {
        codec: 'pcm16',
        sampleRate: meta.sampleRate,
        channels: 1,
        loopable: cue.loopable,
        ...(cue.bpm ? { bpm: cue.bpm } : {}),
      },
    };
    writeAsset(join(dir, 'assets', cue.id), descriptor, 'audio.wav', readFileSync(hit.wav));
  }
  const style = {
    id: MEDIEVAL_THEME,
    scale: 'D dorian',
    bpm: 92,
    soundtrack: {
      menu: 'medieval.bed',
      play: 'medieval.bed',
      hit: 'medieval.sword-clash',
    },
    recipes: MEDIEVAL_SOUNDTRACK,
  };
  const styleBytes = Buffer.from(JSON.stringify(style, null, 2) + '\n');
  writeAsset(join(dir, 'assets', 'medieval.style'), {
    ...baseDescriptor({ id: 'medieval.style', type: 'doc', title: 'Medieval style', description: 'Theme id, scale, tempo, and the soundtrack map for the medieval bed and sword clash.' }),
  }, 'style.json', styleBytes);
    const indexed = writeIndex(dir);
    if (!indexed.ok) throw new Error(indexed.errors.join('; '));
    return indexed;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const result = registerMedievalLibrary();
  console.log(result.changed.length ? `wrote ${result.changed.join(', ')}` : 'index up to date');
}
