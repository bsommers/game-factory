// Settings persistence. Node-safe when storage is injected / absent.
// Generic core: master/sfx/music/mute. Games add their own keys (any primitive value) via the menu's `options`
// descriptors; unknown primitive keys survive sanitizeSettings/load/save. Use extendSettings() to add typed defaults.
import { GAME_ID } from './config.js';
export const SETTINGS_KEY = `${GAME_ID}.settings`;
export const DEFAULTS = Object.freeze({
  master: 0.8, sfx: 1, music: 0.7, mute: false, gfx: '16bit', crt: false, difficulty: 'medium', size: 1,
});

// Validators for the legacy template keys; anything else of primitive type passes through unchanged.
const ENUMS = { gfx: ['16bit', '32bit'], difficulty: ['easy', 'medium', 'hard', 'insane'], size: [1, 2, 3] };
const VOLUMES = new Set(['master', 'sfx', 'music']);
const extra = {}; // game-registered defaults (extendSettings)

/** Register extra default keys, e.g. extendSettings({ difficulty: 'normal', shake: true }). Returns the merged defaults. */
export function extendSettings(defaults) {
  for (const [k, v] of Object.entries(defaults ?? {})) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (['string', 'number', 'boolean'].includes(typeof v)) extra[k] = v;
  }
  return { ...DEFAULTS, ...extra };
}

function store(storage) {
  if (storage) return storage;
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}
const clamp01 = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
const isPrim = (v) => typeof v === 'boolean' || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));

export function sanitizeSettings(o) {
  o = o && typeof o === 'object' ? o : {};
  const base = { ...DEFAULTS, ...extra };
  const out = {};
  for (const k of Object.keys(base)) {
    const d = base[k], v = o[k];
    if (VOLUMES.has(k)) out[k] = clamp01(v, d);
    else if (ENUMS[k] && !(k in extra)) out[k] = ENUMS[k].includes(v) ? v : d;
    else out[k] = typeof v === typeof d && (typeof v !== 'number' || Number.isFinite(v)) ? v : d;
  }
  for (const k of Object.keys(o)) {
    if (k in out || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (isPrim(o[k])) out[k] = o[k];
  }
  return out;
}
export function loadSettings(storage) {
  try {
    const s = store(storage);
    return sanitizeSettings(s ? JSON.parse(s.getItem(SETTINGS_KEY)) : null);
  } catch { return sanitizeSettings(null); }
}
export function saveSettings(settings, storage) {
  try {
    const s = store(storage);
    if (s) { s.setItem(SETTINGS_KEY, JSON.stringify(sanitizeSettings(settings))); return true; }
  } catch { /* ignore */ }
  return false;
}
