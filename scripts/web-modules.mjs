#!/usr/bin/env node
// Used by bin/factory-scaffold.sh: node scripts/web-modules.mjs sync <project> [--kits a,b] [--libs x,y]
import { resolveSelection, syncModules } from '../factory-core/webtools/modules.mjs';
const argv = process.argv.slice(2), cmd = argv[0], project = argv[1]?.startsWith('--') ? undefined : argv[1], rest = argv.slice(project ? 2 : 1);
const flag = (n) => { const i = rest.indexOf(n); return i < 0 ? [] : [rest[i + 1] || '']; };
try {
  if (cmd === 'check') { resolveSelection({ kits: flag('--kits'), libs: flag('--libs') }); process.exit(0); }
  if (cmd !== 'sync' || !project) throw Object.assign(new Error('usage: web-modules.mjs sync <project> [--kits a,b] [--libs x,y]'), { code: 'BAD_INPUT' });
  const r = syncModules(project, resolveSelection({ kits: flag('--kits'), libs: flag('--libs') }), { prune: true });
  console.log(`kits: ${r.kits.join(',') || 'none'}; libs: ${r.libs.join(',')}`);
} catch (e) { console.error(e.message); process.exitCode = e.code === 'BAD_INPUT' ? 2 : 1; }
