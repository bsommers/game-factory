// Pure HUD logic (unit-tested in Node): bar fractions, round pips, timer text, and the announcer line for each bus event.
// The DOM side is src/ui/hud.js. Announcer lines are generic (no catchphrases from existing games).
export const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
export const hpFrac = (f) => clamp01(f.hp / (f.maxHp || 1));
export const meterFrac = (f, max = 1000) => clamp01(f.meter / max);
/** 'win' | 'empty' per pip; `rounds` = wins needed. */
export const pips = (wins, rounds) => Array.from({ length: rounds }, (_, i) => (i < wins ? 'win' : 'empty'));
export const timerText = (snap) => (snap.timer >= 99 || snap.timer < 0 ? '∞' : String(Math.max(0, snap.timer)).padStart(2, '0'));

/**
 * Announcer text for a bus event, or null. snap = the snapshot after the event; names = [p1Name, p2Name]; human = which sides are people.
 * Returns { text, ms, big }.
 */
export function announce(ev, snap, names = ['P1', 'P2'], { rounds = 2 } = {}) {
  switch (ev.type) {
    case 'roundStart': {
      const final = snap && snap.wins.every((w) => w === rounds - 1);
      return { text: final ? 'FINAL ROUND' : `ROUND ${ev.round}`, ms: 1300, big: true };
    }
    case 'fight': return { text: 'FIGHT!', ms: 800, big: true };
    case 'ko': return { text: 'K.O.', ms: 1100, big: true };
    case 'timeUp': return { text: 'TIME', ms: 1100, big: true };
    case 'roundEnd': {
      if (ev.winner == null) return { text: 'DRAW', ms: 1500, big: true };
      const f = snap?.fighters?.[ev.winner];
      const perfect = f && f.hp >= f.maxHp;
      return { text: `${names[ev.winner].toUpperCase()} ${perfect ? 'PERFECT' : 'TAKES THE ROUND'}`, ms: 1800, big: false };
    }
    case 'matchEnd': return { text: ev.winner == null ? 'DRAW GAME' : `${names[ev.winner].toUpperCase()} WINS`, ms: 3000, big: true };
    case 'super': return { text: 'SUPER!', ms: 600, big: false };
    case 'dizzy': return { text: 'DIZZY!', ms: 900, big: false };
    case 'tech': return { text: 'TECH', ms: 500, big: false };
    default: return null;
  }
}
/** Combo label for the side that is landing it (snap fighters[i].combo = hits the OTHER side has taken). */
export function comboText(snap, side) { const n = snap.fighters[side]?.combo ?? 0; return n >= 2 ? `${n} HITS` : ''; }
