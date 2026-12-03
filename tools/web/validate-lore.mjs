#!/usr/bin/env node
// Validate src/lore/lore.json (the game's world + character lore, format lore/v1) against the ART manifest.
// node tools/validate-lore.mjs [path]   exit 0 ok (or no lore file: lore is optional), 1 invalid
// The library adapter (pixbuf-web) reads the same file to describe character assets.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ART } from '../src/core/defs.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const LORE_PATH = join(root, 'src/lore/lore.json');
const ID = /^[a-z][a-z0-9_-]*$/;

export function loadLore(path = LORE_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Returns a list of problem strings (empty = valid). `artNames` is the set of ART names the game defines. */
export function validateLore(lore, artNames) {
  const p = [];
  const str = (v) => typeof v === 'string' && v.trim().length > 0;
  if (lore?.$schema !== 'lore/v1') p.push('$schema must be "lore/v1"');
  const w = lore?.world;
  if (!w || typeof w !== 'object') p.push('world: missing');
  else for (const k of ['title', 'tagline', 'setting', 'tone']) if (!str(w[k])) p.push(`world.${k}: required non-empty string`);
  if (!Array.isArray(lore?.characters) || !lore.characters.length) { p.push('characters: need at least one'); return p; }
  const seen = new Set();
  const owner = new Map();
  for (const [i, c] of lore.characters.entries()) {
    const at = `characters[${i}]${c?.id ? ` (${c.id})` : ''}`;
    if (!ID.test(c?.id ?? '')) p.push(`${at}: id must match ${ID}`);
    else if (seen.has(c.id)) p.push(`${at}: duplicate id`);
    else seen.add(c.id);
    for (const k of ['name', 'role', 'description']) if (!str(c?.[k])) p.push(`${at}: ${k} required non-empty string`);
    if (!Array.isArray(c?.art)) { p.push(`${at}: art must be an array (empty for voice-only characters)`); continue; }
    for (const n of c.art) {
      if (!artNames.has(n)) p.push(`${at}: art "${n}" is not in the ART manifest`);
      else if (owner.has(n)) p.push(`${at}: art "${n}" already owned by ${owner.get(n)}`);
      else owner.set(n, c.id);
    }
  }
  return p;
}

/** Character-module art with no lore entry (informational; not an error for non-character art). */
export function unloredCharacterArt(lore, art = ART) {
  const owned = new Set(lore.characters.flatMap((c) => c.art));
  return art.filter((a) => /chars?$/.test(a.module) && !owned.has(a.name)).map((a) => a.name);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const path = process.argv[2] ?? LORE_PATH;
  if (!process.argv[2] && !existsSync(path)) { console.log('lore: no src/lore/lore.json (optional), skipped'); process.exit(0); }
  let lore;
  try { lore = loadLore(path); } catch (e) { console.error(`lore: cannot read ${path}: ${e.message}`); process.exit(1); }
  const problems = validateLore(lore, new Set(ART.map((a) => a.name)));
  const orphans = unloredCharacterArt(lore);
  for (const o of orphans) problems.push(`art "${o}" is in a chars module but no character owns it`);
  if (problems.length) { console.error(`lore: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`); process.exit(1); }
  console.log(`lore OK: ${lore.characters.length} characters, world "${lore.world.title}"`);
}
