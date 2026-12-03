#!/usr/bin/env node
// Literal placeholder fill for scaffolding. Never builds a sed/regex from user input.
//   node scripts/fill-placeholders.mjs --name TITLE [--slug SLUG] [--factory PATH] --write file...
//   node scripts/fill-placeholders.mjs --name TITLE --slug SLUG --factory PATH --agents [--solo] --out AGENTS.md template.md
import { readFileSync, writeFileSync } from 'node:fs';
import { fillText, slugify } from '../factory-core/languages/scaffold.mjs';

const args = { write: false, solo: false, agents: false, files: [] };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--write') args.write = true;
  else if (a === '--solo') args.solo = true;
  else if (a === '--agents') args.agents = true;
  else if (a === '--name') args.name = process.argv[++i];
  else if (a === '--slug') args.slug = process.argv[++i];
  else if (a === '--factory') args.factory = process.argv[++i];
  else if (a === '--out') args.out = process.argv[++i];
  else if (a.startsWith('-')) { console.error('unknown flag', a); process.exit(2); }
  else args.files.push(a);
}
if (args.name == null || !args.files.length) {
  console.error('usage: fill-placeholders.mjs --name TITLE [--slug S] [--factory P] [--write|--out F] [--agents [--solo]] file...');
  process.exit(2);
}
const slug = args.slug ?? slugify(args.name);
const factory = args.factory ?? '';
const opts = { name: args.name, slug, factory, agents: args.agents, solo: args.solo };

for (const f of args.files) {
  const out = fillText(readFileSync(f, 'utf8'), opts);
  if (args.out) writeFileSync(args.out, out);
  else if (args.write) writeFileSync(f, out);
  else process.stdout.write(out);
}
process.exitCode = 0;
