// Single place that decides where scratch/build output goes. Never hard-code a machine path.
// Order: FACTORY_SCRATCH, FACTORY_TEST_TMP, CLAUDE_CODE_TMPDIR, then the OS temp dir.
import { tmpdir } from 'node:os';
import { mkdirSync } from 'node:fs';

export function scratchDir({ create = false } = {}) {
  const d = process.env.FACTORY_SCRATCH || process.env.FACTORY_TEST_TMP || process.env.CLAUDE_CODE_TMPDIR || tmpdir();
  if (create) mkdirSync(d, { recursive: true });
  return d;
}
