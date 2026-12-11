#!/usr/bin/env node
// Construction-toy minifigure specs from a picture or a text description.
// Anatomy is locked to the Arthurian reference photos: yellow head, C-hands, block legs, glossy plastic.
//   node tools/minifig.mjs from-text --text "..." --out <dir>
//   node tools/minifig.mjs from-image --image <file> --out <dir> [--notes "..."] [--preset <id>]
//   node tools/minifig.mjs validate <spec.json>
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const HANDS = 'c-shaped';

export const PRESETS = {
  'good-knight': {
    role: 'knight',
    helm: 'silver nasal helm with a small crest knob',
    face: 'yellow head, brown beard, dark eyes, determined brows',
    torso: 'blue tunic with a white lion rampant, brown belt, silver buckle',
    arms: 'chainmail sleeves',
    legs: 'brown legs with chainmail at the hips',
    prop: 'straight silver sword raised in the right hand',
    cape: 'none',
    metal: 'silver',
    cloth: 'blue',
    pose: 'standing, sword raised, empty hand open',
  },
  'bad-knight': {
    role: 'knight',
    helm: 'dark spiked helm',
    face: 'pale head, scar on the cheek, angry brows',
    torso: 'black plate armor with a red emblem',
    arms: 'spiked pauldrons',
    legs: 'black legs with red and silver knee plates',
    prop: 'jagged dark sword',
    cape: 'dark red cape',
    metal: 'blackened steel',
    cloth: 'red',
    pose: 'standing, sword raised, empty hand open',
  },
  villager: {
    role: 'villager',
    helm: 'brown cloth hood',
    face: 'yellow head, short beard, friendly smile',
    torso: 'patched brown tunic with a rope belt',
    arms: 'bare yellow arms',
    legs: 'ragged brown pants',
    prop: 'wooden pitchfork',
    cape: 'none',
    metal: 'none',
    cloth: 'brown',
    pose: 'standing, tool in the right hand, empty hand open',
  },
};

const PRESET_ORDER = [
  { id: 'bad-knight', test: /bad|dark|spiked|evil|black knight|scar/i },
  { id: 'villager', test: /peasant|villager|farmer|pitchfork|hood/i },
  { id: 'good-knight', test: /knight|king|sword|lion|gold|golden/i },
];

export function slug(text) {
  const out = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
  if (!out) throw new Error('could not make an id');
  return out;
}

export function choosePreset(text) {
  for (const row of PRESET_ORDER) if (row.test.test(text)) return row.id;
  return null;
}

function goldify(traits) {
  const next = { ...traits, metal: 'gold' };
  if (traits.role === 'knight') {
    next.helm = 'gold nasal helm with a small crest knob';
    next.torso = 'gold tunic with a gold lion rampant, brown belt, gold buckle';
    next.cloth = 'gold';
    if (/sword/i.test(traits.prop)) next.prop = 'straight gold sword raised in the right hand';
  }
  return next;
}

export function traitsFromText(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('text is empty');
  const presetId = choosePreset(raw);
  let traits = presetId
    ? { ...PRESETS[presetId] }
    : {
      role: 'figure',
      helm: 'none',
      face: 'yellow head, simple printed eyes and smile',
      torso: raw,
      arms: 'plain plastic arms',
      legs: 'plain block legs',
      prop: 'none',
      cape: 'none',
      metal: 'none',
      cloth: 'unspecified',
      pose: 'standing, empty hands open',
    };
  if (/gold|golden/i.test(raw)) traits = goldify(traits);
  if (/cape/i.test(raw) && traits.cape === 'none') traits.cape = 'a short cloth cape';
  traits.hands = HANDS;
  return { presetId, traits, notes: raw };
}

export function buildPrompt(spec) {
  const t = spec.traits;
  const costume = [
    t.helm === 'none' ? 'no helmet' : t.helm,
    t.face,
    t.torso,
    t.arms,
    t.legs,
    t.cape === 'none' ? '' : t.cape,
    t.prop === 'none' ? '' : t.prop,
  ].filter(Boolean).join(', ');
  const change = spec.notes ? ` Apply this change and nothing else: ${spec.notes}` : '';
  const ref = spec.referenceImage
    ? 'Match the reference figure\'s proportions and pose.'
    : 'Full-body three-quarter view.';
  return [
    `A full-body studio portrait of an original construction-toy minifigure. ${ref}`,
    `Yellow cylindrical head, glossy ABS plastic, open C-shaped hands, and two block legs. ${costume}. ${t.pose}.`,
    `Plain white background, soft ground shadow, no logo and no text.${change}`,
  ].join(' ');
}

export function validateSpec(spec) {
  const errors = [];
  if (!spec || typeof spec !== 'object') errors.push('spec must be an object');
  else {
    if (spec.anatomy !== 'construction-toy-minifig') errors.push('anatomy must be construction-toy-minifig');
    if (!spec.traits) errors.push('traits missing');
    else if (spec.traits.hands !== HANDS) errors.push(`hands must be ${HANDS}`);
    if (!spec.prompt || !spec.prompt.includes('C-shaped')) errors.push('prompt must lock the C-shaped hands');
    if (spec.prompt && /\blego\b/i.test(spec.prompt)) errors.push('prompt must not use the LEGO name');
  }
  if (errors.length) throw new Error(errors.join('; '));
  return spec;
}

function paletteFromImage(file) {
  const result = spawnSync('magick', [file, '-resize', '24x24', '-colors', '8', 'txt:-'], { encoding: 'utf8' });
  if (result.status !== 0) return [];
  const found = new Set();
  for (const match of result.stdout.matchAll(/#([0-9A-Fa-f]{6})\b/g)) {
    const hex = `#${match[1].toUpperCase()}`;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    if (r > 245 && g > 245 && b > 245) continue;
    found.add(hex);
  }
  return [...found].slice(0, 6);
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

export function specFromText(text, { id } = {}) {
  const parsed = traitsFromText(text);
  const spec = {
    id: id || slug(text),
    name: text.trim().slice(0, 80),
    source: 'text',
    anatomy: 'construction-toy-minifig',
    preset: parsed.presetId,
    referenceImage: null,
    traits: parsed.traits,
    palette: [],
    notes: parsed.notes,
    prompt: '',
  };
  spec.prompt = buildPrompt(spec);
  return validateSpec(spec);
}

function publicRef(value, fallback) {
  if (!value) return fallback;
  if (value.startsWith('/') || value.includes('..') || value.includes('\\')) {
    throw new Error('reference label must be a relative path with no parent segments');
  }
  return value;
}

export function specFromImage(file, { notes = '', preset = null, id, reference } = {}) {
  const abs = resolve(file);
  statSync(abs);
  const base = basename(abs, extname(abs));
  const presetId = preset || (PRESETS[base] ? base : null);
  let traits = presetId
    ? { ...PRESETS[presetId], hands: HANDS }
    : traitsFromText(notes || base).traits;
  if (/gold|golden/i.test(notes)) traits = { ...goldify(traits), hands: HANDS };
  traits.hands = HANDS;
  const spec = {
    id: id || slug(base),
    name: base.replace(/-/g, ' '),
    source: 'image',
    anatomy: 'construction-toy-minifig',
    preset: presetId,
    referenceImage: publicRef(reference, basename(abs)),
    referenceSha256: sha256(abs),
    traits,
    palette: paletteFromImage(abs),
    notes: notes.trim(),
    prompt: '',
  };
  spec.prompt = buildPrompt(spec);
  return validateSpec(spec);
}

export function writeSpec(spec, outDir) {
  validateSpec(spec);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, 'spec.json'), JSON.stringify(spec, null, 2) + '\n');
  writeFileSync(resolve(outDir, 'prompt.txt'), spec.prompt + '\n');
  return spec;
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : '';
}

function main() {
  const cmd = process.argv[2];
  try {
    if (cmd === 'from-text') {
      const spec = specFromText(arg('--text'), { id: arg('--id') || undefined });
      writeSpec(spec, arg('--out') || spec.id);
      console.log(spec.id);
    } else if (cmd === 'from-image') {
      const spec = specFromImage(arg('--image'), {
        notes: arg('--notes'),
        preset: arg('--preset') || null,
        id: arg('--id') || undefined,
        reference: arg('--ref') || undefined,
      });
      writeSpec(spec, arg('--out') || spec.id);
      console.log(spec.id);
    } else if (cmd === 'validate') {
      validateSpec(JSON.parse(readFileSync(process.argv[3], 'utf8')));
      console.log('ok');
    } else {
      console.error('usage: minifig.mjs from-text|from-image|validate ...');
      process.exit(2);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
