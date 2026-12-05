// Shared definitions for the fighter-2.5d overlay. Keep the names below: tools (botplay, balance) import DT.
export const DT = 1 / 60;            // fixed simulation step in seconds (fighter2d counts everything in 60 Hz frames)
export const ART = [];               // art rows {module,name,w,h,frames,kind,desc} for the library adapter (none: 3D models)
// Bus events the sim emits (lib/fighter2d.js, spec/v4/fighter2d.md). HUD, audio and the view subscribe to these.
export const EVENTS = Object.freeze(['roundStart', 'fight', 'hit', 'whiff', 'special', 'super', 'projectile', 'throw', 'tech', 'jump', 'land',
  'knockdown', 'dizzy', 'ko', 'timeUp', 'roundEnd', 'matchEnd']);
// CPU level shift per menu difficulty (added to the ladder entry's cpuLevel, clamped to 1..8).
export const DIFF_SHIFT = Object.freeze({ easy: -2, medium: 0, hard: 1, insane: 2 });
