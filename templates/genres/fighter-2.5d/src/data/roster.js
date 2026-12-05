// Roster: fighter defs (sim) + looks (view/HUD). Ids are binding across sim, assets/models/manifest.json and the view.
// Add a fighter: write src/data/fighters-<id>.js (copy one, change id/name/moves), add it to ROSTER and LOOKS, add a model
// spec in assets/models/specs/<id>.json + `npm run models`, and a manifest entry. test/fighter/roster.test.mjs checks the parity.
import { RED } from './fighters-red.js';
import { BLUE } from './fighters-blue.js';

export const ROSTER = Object.freeze({ red: RED, blue: BLUE });
export const ROSTER_IDS = Object.freeze(Object.keys(ROSTER));
/** HUD / select-screen data. color = accent (health bar, sparks, projectiles). */
export const LOOKS = Object.freeze({
  red: { name: 'Red', title: 'Rushdown', color: '#e0443a', glow: '#ffb070' },
  blue: { name: 'Blue', title: 'Zoner', color: '#3f7cf0', glow: '#7fe7ff' },
});
export function getFighter(id) {
  const d = ROSTER[id];
  if (!d) throw new Error(`unknown fighter "${id}" (roster: ${ROSTER_IDS.join(', ')})`);
  return d;
}
