// Deterministic medieval bed and sword-clash for construction-toy games.
// Pure data. Render with audio-kit renderSong / renderSfx. No network.
// Theme id matches styles/themes/medieval.theme.json. Library tag is theme:medieval.

export const MEDIEVAL_THEME = 'medieval';

/** Game state -> recipe name. The shared library uses the medieval.* asset ids. */
export const MEDIEVAL_SOUNDTRACK = {
  menu: 'medieval-bed',
  play: 'medieval-bed',
  hit: 'sword-clash',
};

/** D dorian loop, about ten seconds at 92 bpm. One pass, seamless if looped by the renderer. */
export const MEDIEVAL_BED = {
  name: 'medieval-bed',
  bpm: 92,
  bars: 4,
  loop: true,
  channels: {
    drone: {
      wave: 'tri', duty: 0.5, vel: 0.22, gate: 0.95, sus: 0.85,
      pat: ['D3:16', 'D3:16', 'A2:8 D3:8', 'D3:16'],
    },
    melody: {
      wave: 'pulse', duty: 0.25, vel: 0.28, gate: 0.72, sus: 0.45,
      pat: [
        'D5:4 F5:4 A5:4 D5:4',
        'C5:4 D5:4 E5:4 F5:4',
        'G5:4 F5:4 E5:4 D5:4',
        'A4:4 C5:4 D5:8',
      ],
    },
  },
  drums: {
    vel: 0.35,
    pat: ['k...h...s...h...', 'k...h...s...h...', 'k...h...s...h...', 'k..th...s.k.h...'],
  },
};

/** Short metal hit: noise click, a falling band-passed square, a low sine ring. */
export const COMBAT_SFX = {
  'sword-clash': (v) => {
    v({ src: 'noise', dur: 0.08, gain: 0.4, att: 0.001, f: 1, filters: [{ type: 'hp', f: 1600, q: 0.7 }] });
    v({ src: 'square', dur: 0.16, gain: 0.2, att: 0.001, f: [1500, 240], filters: [{ type: 'bp', f: [2000, 500], q: 1.6 }] });
    v({ src: 'sine', dur: 0.28, gain: 0.16, f: [740, 160] });
  },
};
