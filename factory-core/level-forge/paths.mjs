// Is p (relative to root, or absolute) inside root once symlinks are followed?
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export const DEFAULT_ADAPTER = 'tools/level-forge.adapter.mjs';

/** The real location of p inside root, or null. A dangling link is refused: writing to it would leave the project. */
export function within(root, p) {
  let cur = resolve(root, p); const rest = [];
  const linked = (f) => { try { return lstatSync(f).isSymbolicLink(); } catch { return false; } };
  while (!existsSync(cur) && dirname(cur) !== cur) { if (linked(cur)) return null; rest.unshift(cur.slice(dirname(cur).length).replace(/^[\\/]/, '')); cur = dirname(cur); }
  const full = resolve(realpathSync(cur), ...rest), r = relative(realpathSync(root), full);
  return r === '..' || r.startsWith(`..${sep}`) || isAbsolute(r) ? null : full;
}
