// Locate a Chrome/Chromium binary for headless tools (zero deps, import-safe).
//   import { findChrome } from './find-chrome.mjs';  findChrome() -> absolute path or null
// Order: $CHROME, then Linux (/usr/bin, /usr/local/bin, /snap/bin), macOS app bundles (/Applications and ~/Applications),
// then Windows Program Files. The candidate list is exported so tests can check the platform coverage.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LINUX_NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
const MAC_APPS = [['Google Chrome.app', 'Google Chrome'], ['Google Chrome for Testing.app', 'Google Chrome for Testing'],
  ['Chromium.app', 'Chromium'], ['Google Chrome Canary.app', 'Google Chrome Canary']];

export function chromeCandidates({ env = process.env, home = os.homedir() } = {}) {
  const c = [];
  if (env.CHROME) c.push(env.CHROME);
  for (const d of ['/usr/bin/', '/usr/local/bin/', '/snap/bin/']) for (const n of LINUX_NAMES) c.push(d + n);
  for (const root of ['/Applications', path.posix.join(home, 'Applications')]) for (const [app, exe] of MAC_APPS) c.push(path.posix.join(root, app, 'Contents', 'MacOS', exe));
  for (const pf of [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)) {
    c.push(path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(pf, 'Chromium', 'Application', 'chrome.exe'));
  }
  return c;
}

export function findChrome(opts = {}) {
  const exists = opts.exists ?? fs.existsSync;
  return chromeCandidates(opts).find((p) => exists(p)) ?? null;
}
