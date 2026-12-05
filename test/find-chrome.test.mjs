import test from 'node:test';
import assert from 'node:assert/strict';
import { chromeCandidates, findChrome } from '../tools/web/find-chrome.mjs';

const MAC = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

test('findChrome: $CHROME wins over every default', () => {
  assert.equal(findChrome({ env: { CHROME: '/opt/x/chrome' }, home: '/h', exists: () => true }), '/opt/x/chrome');
});

test('findChrome: Linux /usr/bin before macOS bundles', () => {
  const have = new Set(['/usr/bin/chromium', MAC]);
  assert.equal(findChrome({ env: {}, home: '/h', exists: (p) => have.has(p) }), '/usr/bin/chromium');
});

test('findChrome: macOS app bundles, system and per-user', () => {
  assert.equal(findChrome({ env: {}, home: '/h', exists: (p) => p === MAC }), MAC);
  const user = '/h/Applications/Chromium.app/Contents/MacOS/Chromium';
  assert.equal(findChrome({ env: {}, home: '/h', exists: (p) => p === user }), user);
});

test('findChrome: Windows Program Files, null when nothing exists', () => {
  const c = chromeCandidates({ env: { PROGRAMFILES: 'C:\\PF' }, home: '/h' });
  assert.ok(c.some((p) => /Google.Chrome.Application.chrome\.exe$/.test(p)));
  assert.equal(findChrome({ env: {}, home: '/h', exists: () => false }), null);
});
