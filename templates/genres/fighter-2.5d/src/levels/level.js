// Level (= one ladder match) schema, run by tools/validate-level.mjs (npm run verify) on every src/levels/*.json.
import { ROSTER } from '../data/roster.js';
import { STAGES } from '../data/stages.js';

export function validateLevel(def) {
  const errors = [];
  if (!def || typeof def !== 'object') return { ok: false, errors: ['level must be an object'] };
  for (const k of ['p1', 'p2']) if (!ROSTER[def[k]]) errors.push(`${k}: unknown fighter "${def[k]}" (roster: ${Object.keys(ROSTER).join(', ')})`);
  if (def.stage != null && !STAGES.some((s) => s.id === def.stage)) errors.push(`stage: unknown "${def.stage}"`);
  if (def.cpuLevel != null && !(Number.isInteger(def.cpuLevel) && def.cpuLevel >= 1 && def.cpuLevel <= 8)) errors.push('cpuLevel: integer 1..8');
  if (def.rounds != null && !(Number.isInteger(def.rounds) && def.rounds >= 1 && def.rounds <= 5)) errors.push('rounds: wins needed, integer 1..5');
  if (def.roundTime != null && !(Number.isInteger(def.roundTime) && def.roundTime >= 0 && def.roundTime <= 99)) errors.push('roundTime: seconds 0..99 (0 = no timer)');
  return { ok: !errors.length, errors };
}
