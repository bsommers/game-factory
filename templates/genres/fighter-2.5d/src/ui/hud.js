// DOM HUD over the canvas: health bars (P2 mirrored), names, timer, round pips, super meters, combo counters, announcer text.
//   const hud = createHud(document.getElementById('hud'));  hud.setup({names, colors, rounds});  hud.update(snap);  hud.event(ev, snap)
// Styling lives in fighter.css (.hud-*). Pure formatting: src/ui/hud-format.js.
import { hpFrac, meterFrac, pips, timerText, announce, comboText } from './hud-format.js';

const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.append(e); return e; };

export function createHud(root) {
  root.innerHTML = '';
  const top = el('div', 'hud-top', root);
  let timer = null;
  const sides = [0, 1].map((i) => {
    if (i === 1) timer = el('div', 'hud-timer', top);
    const box = el('div', `hud-side hud-p${i + 1}`, top);
    const name = el('div', 'hud-name', box);
    const bar = el('div', 'hud-bar', box), lag = el('div', 'hud-lag', bar), fill = el('div', 'hud-fill', bar);
    const pipRow = el('div', 'hud-pips', box);
    const meter = el('div', 'hud-meter', root); meter.classList.add(`hud-m${i + 1}`);
    const mfill = el('div', 'hud-mfill', meter), mlabel = el('div', 'hud-mlabel', meter);
    const combo = el('div', `hud-combo hud-c${i + 1}`, root);
    return { name, fill, lag, pipRow, mfill, mlabel, combo, lagV: 1, pipKey: '' };
  });
  const ann = el('div', 'hud-announce', root);
  let names = ['P1', 'P2'], rounds = 2, annT = 0;
  const queue = []; // announcer lines wait for the current one (K.O. then the round winner); a new round flushes them
  const show = (a) => { ann.textContent = a.text; ann.classList.toggle('big', !!a.big); ann.classList.add('show'); annT = a.ms; };
  return {
    setup({ names: n, colors = [], rounds: r = 2 }) {
      names = n; rounds = r;
      sides.forEach((s, i) => { s.name.textContent = n[i]; s.fill.style.background = colors[i] ?? ''; s.lagV = 1; s.pipKey = ''; });
      ann.textContent = ''; queue.length = 0; annT = 0; root.hidden = false;
    },
    update(snap, dt = 1 / 60) {
      if (!snap) return;
      snap.fighters.forEach((f, i) => {
        const s = sides[i], v = hpFrac(f);
        s.fill.style.width = (v * 100).toFixed(1) + '%';
        s.lagV = v > s.lagV ? v : s.lagV + (v - s.lagV) * Math.min(1, dt * 3);
        s.lag.style.width = (s.lagV * 100).toFixed(1) + '%';
        const m = meterFrac(f); s.mfill.style.width = (m * 100).toFixed(1) + '%';
        s.mlabel.textContent = m >= 1 ? 'SUPER READY' : 'SUPER';
        s.mfill.classList.toggle('full', m >= 1);
        const key = pips(snap.wins[i], rounds).join();
        if (key !== s.pipKey) { s.pipKey = key; s.pipRow.innerHTML = ''; for (const p of pips(snap.wins[i], rounds)) el('span', `hud-pip ${p}`, s.pipRow); }
        s.combo.textContent = comboText(snap, i);
      });
      timer.textContent = timerText(snap);
      if (annT > 0) { annT -= dt * 1000; if (annT <= 0) { ann.classList.remove('show'); if (queue.length) show(queue.shift()); } }
    },
    event(ev, snap) {
      const a = announce(ev, snap, names, { rounds });
      if (!a) return;
      if (ev.type === 'roundStart' || ev.type === 'fight') { queue.length = 0; show(a); } else if (annT > 0) { if (queue.length < 3) queue.push(a); } else show(a);
    },
    get announcement() { return annT > 0 ? ann.textContent : ''; },
    get queued() { return queue.map((a) => a.text); },
    hide() { root.hidden = true; },
  };
}
