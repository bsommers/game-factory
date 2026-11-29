#!/usr/bin/env bash
# Thin shim → scripts/verify.mjs (RN-10). Prefer `npm run verify` / `node scripts/verify.mjs`.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node scripts/verify.mjs
