import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildRegistry } from '../factory-core/index.mjs';
import { capabilityCoverage } from '../factory-core/guide/coverage.mjs';
import { SKILLS_DIR } from '../factory-core/guide/index.mjs';

const names = buildRegistry().list().map((c) => c.name);

test('every capability is named by a skill or allowlisted with a reason', () => {
  const r = capabilityCoverage(names);
  assert.deepEqual(r.uncovered, [], 'add these to a skill capabilities list or skills/COVERAGE-ALLOW.json');
  assert.deepEqual(r.unknownRefs, [], 'skills reference capabilities that do not exist');
  assert.deepEqual(r.staleAllow, [], 'allowlist entries that are unknown or already covered');
  assert.deepEqual(r.noReason, []);
});

test('the lint detects an uncovered capability, a typo and a stale allowlist entry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cov-'));
  cpSync(SKILLS_DIR, dir, { recursive: true });
  // styles.recommend is covered by start-new-game; listing it in allow is stale. Empty reason → noReason.
  writeFileSync(join(dir, 'COVERAGE-ALLOW.json'), JSON.stringify({ allow: { 'nope.gone': 'x', 'styles.recommend': '' } }));
  const r = capabilityCoverage([...names, 'fake.cap'], { dir });
  assert.ok(r.uncovered.includes('fake.cap'));
  assert.ok(r.staleAllow.includes('nope.gone') && r.staleAllow.includes('styles.recommend'));
  assert.deepEqual(r.noReason, ['styles.recommend']);
});

test('guide route finds web.botplay for a bot playtest goal', async () => {
  const res = await buildRegistry().call('guide.route', { goal: 'playtest balance with a bot' });
  assert.ok(res.ok);
  assert.match(JSON.stringify(res.data), /web\.botplay|verify-web-build/);
});
