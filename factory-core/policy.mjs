// Optional access policy for the network-facing surfaces (HTTP, MCP): a root jail for path-like inputs and a
// risk allowlist. The CLI is the user's own shell and is never restricted. No policy = unchanged behaviour.
import { realpathSync, existsSync } from 'node:fs';
import { resolve, sep, dirname, delimiter } from 'node:path';
import { fail } from './registry.mjs';
import { RISKS, riskOf } from './risk.mjs';

// Input fields that name a filesystem location the capability reads or writes.
export const PATH_FIELDS = ['dir', 'project', 'out', 'outDir', 'output', 'file', 'input', 'from', 'image', 'imagePath', 'glb', 'graphPath', 'recipeFile', 'scene', 'manifest', 'target', 'templatesDir', 'fromFile', 'dest', 'licenseFile', 'store', 'set', 'catalog', 'batch', 'keyFile', 'wrapper', 'settings', 'adapter'];

// Real location of p, following symlinks through the nearest existing ancestor (so a link cannot escape).
function real(p) {
  let cur = resolve(p); const rest = [];
  while (!existsSync(cur) && dirname(cur) !== cur) { rest.unshift(cur.slice(dirname(cur).length + 1)); cur = dirname(cur); }
  try { cur = realpathSync(cur); } catch { /* keep */ }
  return resolve(cur, ...rest);
}
const inside = (p, roots) => roots.some((r) => p === r || p.startsWith(r.endsWith(sep) ? r : r + sep));

export function parseRoots(v) { return (Array.isArray(v) ? v : String(v || '').split(delimiter)).map((s) => s.trim()).filter(Boolean); }
export function parseRisks(v) { const l = (Array.isArray(v) ? v : String(v || '').split(',')).map((s) => s.trim()).filter(Boolean); const bad = l.filter((x) => !RISKS.includes(x)); if (bad.length) throw new Error(`unknown risk "${bad[0]}"; valid: ${RISKS.join(',')}`); return l; }

export function createPolicy({ roots = [], allowRisks = null } = {}) {
  const R = parseRoots(roots).map((r) => real(r)), allow = allowRisks && allowRisks.length ? new Set(allowRisks) : null;
  return {
    roots: R, allowRisks: allow ? [...allow] : null,
    check(name, input = {}) {
      const risk = riskOf(name);
      if (allow && !allow.has(risk)) return fail('FORBIDDEN', `${name} is a "${risk}" capability and this server allows only: ${[...allow].join(',')}`);
      if (!R.length) return null;
      for (const k of PATH_FIELDS) {
        const v = input[k]; if (typeof v !== 'string' || !v) continue;
        const bases = /^([\\/]|[A-Za-z]:)/.test(v) || !input.project ? [process.cwd()] : [process.cwd(), resolve(String(input.project))];
        for (const b of bases) { const p = real(resolve(b, v)); if (!inside(p, R)) return fail('FORBIDDEN', `${k} "${v}" is outside the allowed roots`, { roots: R }); }
      }
      return null;
    },
  };
}
