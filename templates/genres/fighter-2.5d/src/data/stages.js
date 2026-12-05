// Stages: sim geometry (cm) + view palette. halfWidth = wall distance from centre, maxGap = max distance between the fighters
// (the camera keeps both in view). Add a stage: a row here + a builder branch in src/render/stage.js (palette-only is fine).
export const STAGES = Object.freeze([
  { id: 'arena', name: 'Sunset Arena', halfWidth: 700, maxGap: 520,
    sky: ['#1d2346', '#c2577a', '#f3a95f'], floor: '#4a3c46', ring: '#e8c07a', pillars: '#2b2238', lights: '#ffd59a' },
]);
export function getStage(id) { return STAGES.find((s) => s.id === id) ?? STAGES[0]; }
