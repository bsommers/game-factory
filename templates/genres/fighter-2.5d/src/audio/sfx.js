// Procedural fight sounds on the audio kit (src/kits/audio-kit): one recipe per event, synthesized live with WebAudio.
// No samples, nothing to license. FIGHT_SFX is plain data (Node renders it in test/fighter/sfx.test.mjs); createSfx() is the
// browser side: it creates the AudioContext on the first user gesture and maps bus events to recipes (eventSound).
import { describeSfx, scheduleVoices } from '../kits/audio-kit/index.js';

export const FIGHT_SFX = {
  light: (v) => { v({ src: 'noise', dur: 0.06, gain: 0.25, f: 1, filters: [{ type: 'bp', f: [3200, 1800], q: 1.2 }] }); v({ src: 'sine', dur: 0.07, gain: 0.25, f: [380, 160] }); },
  medium: (v) => { v({ src: 'noise', dur: 0.1, gain: 0.32, f: 1, filters: [{ type: 'bp', f: [2200, 900], q: 1 }] }); v({ src: 'sine', dur: 0.12, gain: 0.35, f: [240, 90] }); },
  heavy: (v) => { v({ src: 'noise', dur: 0.16, gain: 0.4, f: 1, filters: [{ type: 'lp', f: [2600, 400], q: 0.9 }] }); v({ src: 'sine', dur: 0.22, gain: 0.5, f: [160, 45] }); },
  super: (v) => { v({ src: 'saw', dur: 0.3, gain: 0.2, f: [900, 120], filters: [{ type: 'lp', f: 2400, q: 1 }] }); v({ src: 'sine', dur: 0.3, gain: 0.5, f: [120, 40] }); },
  block: (v) => { v({ src: 'square', dur: 0.05, gain: 0.12, f: [1400, 900], filters: [{ type: 'hp', f: 600, q: 0.7 }] }); v({ src: 'noise', dur: 0.04, gain: 0.15, f: 1, filters: [{ type: 'hp', f: 2500, q: 0.7 }] }); },
  whiff: (v) => v({ src: 'noise', dur: 0.12, gain: 0.1, att: 0.03, f: 1, filters: [{ type: 'bp', f: [700, 2400], q: 2 }] }),
  projectile: (v) => { v({ src: 'triangle', dur: 0.28, gain: 0.18, f: [300, 900], fm: { ratio: 2, depth: 120 } }); v({ src: 'noise', dur: 0.2, gain: 0.08, f: 1, filters: [{ type: 'bp', f: 1800, q: 3 }] }); },
  special: (v) => v({ src: 'square', dur: 0.12, gain: 0.08, f: [500, 1000], filters: [{ type: 'lp', f: 2500, q: 0.7 }] }),
  jump: (v) => v({ src: 'triangle', dur: 0.12, gain: 0.08, f: [200, 420] }),
  land: (v) => v({ src: 'sine', dur: 0.1, gain: 0.18, f: [110, 55] }),
  knockdown: (v) => { v({ src: 'sine', dur: 0.3, gain: 0.5, f: [90, 35] }); v({ src: 'noise', dur: 0.2, gain: 0.2, f: 1, filters: [{ type: 'lp', f: 600, q: 0.7 }] }); },
  round: (v, { arp }) => arp(v, [67, 72, 76], 0.09, { src: 'square', dur: 0.16, gain: 0.12, lp: 3000 }),
  fight: (v, { arp }) => arp(v, [72, 79, 84], 0.06, { src: 'saw', dur: 0.2, gain: 0.13, lp: 4000 }),
  ko: (v, { arp }) => { arp(v, [76, 72, 67, 60], 0.12, { src: 'square', dur: 0.3, gain: 0.14, lp: 2200 }); v({ src: 'sine', dur: 0.6, gain: 0.4, f: [80, 30] }); },
  win: (v, { arp }) => arp(v, [72, 76, 79, 84, 88], 0.1, { src: 'square', dur: 0.22, gain: 0.12, lp: 3500 }),
};

/** Bus event -> [recipe name, pan] or null. Pan follows the fighter (side 0 left, side 1 right). */
export function eventSound(ev) {
  const side = ev.attacker ?? ev.fighter ?? ev.owner ?? ev.loser;
  const pan = side === 0 ? -0.3 : side === 1 ? 0.3 : 0;
  switch (ev.type) {
    case 'hit': return [ev.blocked ? 'block' : ev.strength ?? 'medium', pan];
    case 'whiff': case 'projectile': case 'special': case 'jump': case 'land': case 'knockdown': return [ev.type, pan];
    case 'super': return ['super', pan];
    case 'roundStart': return ['round', 0];
    case 'fight': return ['fight', 0];
    case 'ko': return ['ko', 0];
    case 'matchEnd': return ['win', 0];
    default: return null;
  }
}

export function createSfx({ volume = 0.8 } = {}) {
  let ctx = null, master = null, vol = volume;
  const cache = new Map();
  const voices = (name) => { if (!cache.has(name)) cache.set(name, describeSfx(FIGHT_SFX, name)); return cache.get(name); };
  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume?.(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = vol; master.connect(ctx.destination);
  }
  for (const t of ['pointerdown', 'keydown', 'touchstart']) globalThis.addEventListener?.(t, unlock, { passive: true });
  return {
    play(name, pan = 0) { if (!ctx || ctx.state !== 'running' || !FIGHT_SFX[name]) return; scheduleVoices(ctx, master, voices(name), ctx.currentTime + 0.005, { pan }); },
    event(ev) { const s = eventSound(ev); if (s) this.play(s[0], s[1]); },
    setVolume(v) { vol = v; if (master) master.gain.value = v; },
  };
}
