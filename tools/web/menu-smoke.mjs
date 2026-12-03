#!/usr/bin/env node
// Generic menu click-through for scaffolded web games (src/ui/startmenu.js): headless Chrome via tools/shot.mjs --strict.
// node tools/menu-smoke.mjs [--url /index.html]   -> MENU_SMOKE OK, or the failing step (exit 1). Exit 0 + "skipped" when there is no menu
// or no Chrome, so scripts/verify.mjs can run it everywhere. Walks: title -> Controls/Options/Top Scores/Levels (each and back) -> Play ->
// Esc pause -> Options -> Resume -> Esc -> Restart -> Quit -> Cancel -> Quit -> confirm -> title. Any console error fails (--strict).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const urlArg = process.argv.indexOf('--url');
const URL_ = urlArg > 0 ? process.argv[urlArg + 1] : '/index.html';

if (!existsSync(path.join(ROOT, 'src/ui/startmenu.js'))) { console.log('MENU_SMOKE skipped (no src/ui/startmenu.js)'); process.exit(0); }

const script = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const steps = [];
  const root = () => document.getElementById('startmenu');
  const text = () => root().textContent;
  const btns = () => [...root().querySelectorAll('button')];
  const find = (label) => btns().find((x) => x.textContent.trim().startsWith(label));
  const click = async (label) => {
    const b = find(label);
    if (!b) throw new Error('no button "' + label + '" in: ' + text().slice(0, 140));
    b.click(); await sleep(60); steps.push(label);
  };
  const expect = (s) => { if (!text().includes(s)) throw new Error('expected "' + s + '" in: ' + text().slice(0, 160)); };
  const esc = async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(60); steps.push('Esc'); };
  const back = () => click('\\u00ab');
  if (!root() || root().hidden) throw new Error('menu not open at start');
  const title = root().querySelector('h1').textContent;

  for (const v of ['Controls', 'Options', 'Top Scores', 'Levels']) {
    if (!find(v)) continue;
    await click(v);
    if (v === 'Options') {
      for (const b of root().querySelectorAll('.row button')) { const t0 = b.textContent; b.click(); await sleep(30); b.click(); await sleep(30); steps.push('toggle ' + t0); }
      for (const s of root().querySelectorAll('input[type=range]')) { s.value = 40; s.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    if (v === 'Top Scores' && find('Clear scores')) await click('Clear scores');
    await back();
    expect(title);
  }

  await click('Play');
  if (!root().hidden && find('\\u00ab')) { // Play opened a level picker: take the first level button
    const lv = btns().find((b) => !b.classList.contains('small') && !b.classList.contains('sub'));
    lv.click(); await sleep(80); steps.push('level');
  }
  if (!root().hidden) throw new Error('menu still open after Play: ' + text().slice(0, 120));
  await sleep(300);
  if (window.__game && !(window.__game.ticks > 0 || window.__game.t > 0)) throw new Error('game did not advance after Play');

  await esc(); if (root().hidden) throw new Error('Esc did not open the pause menu'); expect('PAUSED');
  if (find('Options')) { await click('Options'); await back(); expect('PAUSED'); }
  await click('Resume'); if (!root().hidden) throw new Error('Resume did not close the menu');
  await esc(); expect('PAUSED');
  if (find('Restart')) { await click('Restart'); await sleep(80); if (!root().hidden) throw new Error('Restart did not close the menu'); await esc(); expect('PAUSED'); }
  const isQuit = (b) => /^(Exit to|Quit)/.test(b.textContent.trim());
  if (btns().some(isQuit)) {
    btns().find(isQuit).click(); await sleep(60); steps.push('quit');
    await click('Cancel'); expect('PAUSED');
    btns().find(isQuit).click(); await sleep(60);
    btns().filter(isQuit).pop().click(); await sleep(100); steps.push('confirm quit');
    if (root().hidden) throw new Error('menu closed after quit-to-title');
    expect(title);
  }
  return { ok: true, steps: steps.length };
})()`;

const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/shot.mjs'), '--url', URL_, '--out', path.join(ROOT, 'out/shots/menu_smoke.png'),
  '--wait', '1500', '--strict', '--eval', script], { encoding: 'utf8' });
const out = (r.stdout || '') + (r.stderr || '');
if (/no chrome|chrome not found|Cannot find Chrome|ENOENT/i.test(out) && !/"ok":\s*true/.test(out)) { console.log('MENU_SMOKE skipped (no headless Chrome)'); process.exit(0); }
if (r.status !== 0 || !/"ok":\s*true/.test(out)) { console.error(out); console.error('MENU_SMOKE FAIL'); process.exit(1); }
console.log('MENU_SMOKE OK ' + (out.match(/"steps":\s*(\d+)/)?.[1] ?? '?') + ' steps');
