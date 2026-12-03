// Capability coverage lint: every registry capability must be named in a skill's `capabilities:` list
// or sit in skills/COVERAGE-ALLOW.json with a reason. Also flags stale references.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadSkills, SKILLS_DIR } from './index.mjs';

export function loadAllowlist(dir = SKILLS_DIR) {
  const p = join(dir, 'COVERAGE-ALLOW.json');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')).allow || {}) : {};
}

export function capabilityCoverage(names, { dir = SKILLS_DIR } = {}) {
  const { skills } = loadSkills(dir), allow = loadAllowlist(dir), known = new Set(names);
  const covered = new Set(skills.flatMap((s) => s.capabilities || []));
  const uncovered = names.filter((n) => !covered.has(n) && !(n in allow));
  const unknownRefs = [...covered].filter((n) => !known.has(n)).sort();
  const staleAllow = Object.keys(allow).filter((n) => !known.has(n) || covered.has(n)).sort();
  const noReason = Object.entries(allow).filter(([, r]) => !String(r || '').trim()).map(([n]) => n);
  return { total: names.length, covered: names.length - uncovered.length, uncovered, unknownRefs, staleAllow, noReason };
}
