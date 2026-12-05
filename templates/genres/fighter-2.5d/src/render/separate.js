// Keep the two posed bodies (spine chain + half pushbox, see FighterView.coreSpan) from interpenetrating: root lunges, forward
// lean and long quadruped bodies can otherwise push one model into the other. Visual only, never fed back to the sim. Skipped
// while either fighter is well off the ground (cross-ups pass over) or in a throw, where the sim places them.
const NO_SEP = new Set(['throw', 'thrown']);
export function separateFighters(fvs, fs) {
  const [a, b] = fvs, [fa, fb] = fs;
  if (!a || !b || !fa || !fb) return 0;
  if ((fa.y ?? 0) > 60 || (fb.y ?? 0) > 60 || NO_SEP.has(fa.state) || NO_SEP.has(fb.state)) return 0;
  const dir = Math.sign(fb.x - fa.x) || (fa.face >= 0 ? 1 : -1);
  const [aLo, aHi] = a.coreSpan(), [bLo, bHi] = b.coreSpan();
  const overlap = dir > 0 ? aHi - bLo : bHi - aLo;
  if (overlap <= 0) return 0;
  const push = Math.min(overlap, 1.5) / 2;
  a.shift(-dir * push); b.shift(dir * push);
  return push;
}
