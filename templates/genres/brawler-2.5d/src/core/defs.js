// Shared definitions for the brawler-2.5d overlay. Keep the names below: tools (botplay, balance) import DT.
export const DT = 1 / 60;            // fixed simulation step in seconds
export const ART = [];               // art rows {module,name,w,h,frames,kind,desc} for the library adapter (none yet)
export const ZMAX = 300;             // lane depth: z 0 = back wall .. ZMAX = front edge (same as lib/view25d VIEW.zMax)
export const TUNING = Object.freeze({
  hero: { hp: 100, speed: 230, zSpeed: 150, reach: 78, depth: 24, dmg: [9, 9, 16], comboWindow: 0.55, atkDur: 0.32 },
  foe: { speedMul: 1, cooldown: 0.9, windup: 0.42, reach: 66, depth: 18, tokens: 2 },
  pickupHeal: 30, invuln: 0.7, hitStop: 0.05,
});
export const FOES = Object.freeze({  // data-driven: add a row, add a drawing in render/characters.js
  thug:  { hp: 34, speed: 105, dmg: 9,  score: 100 },
  brute: { hp: 70, speed: 80,  dmg: 14, score: 250 },
  boss:  { hp: 170, speed: 95, dmg: 18, score: 1500 },
});
export const EVENTS = Object.freeze(['hit', 'ko', 'hurt', 'pickup', 'wave', 'win', 'lose']);
