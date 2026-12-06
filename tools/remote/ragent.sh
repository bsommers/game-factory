#!/usr/bin/env bash
# ragent: run a swarm agent (headless Claude Code) on a remote build host in a synced copy of this repo.
# Its tracker lane streams back live; the files it owns are pulled back when it finishes.
#
#   tools/remote/ragent.sh --id ID --model sonnet|haiku|opus --prompt FILE --own PATH [--own PATH]... [--max-turns N]
#
#   --prompt FILE  prompt text (e.g. docs/swarm/prompts/<id>.md). Every occurrence of this repo's absolute path is rewritten
#                  to the remote work dir, and a header tells the agent it runs ON the host (no rexec needed).
#   --own PATH     repo-relative path the agent owns; pulled back on exit (repeatable). Only owned paths ever come back,
#                  so a stale remote copy can never overwrite other agents' local work.
# Host: $REXEC_HOST, else factory.config.json {"remote":{"host":"..."}}, else exit 2 (same rule as rexec.sh; no default).
# Env: REXEC_HOST, REXEC_BASE (default work), RAGENT_POLL (tracker pull interval s, default 15).
# Remote claude runs headless with an explicit tool allowlist (RAGENT_TOOLS; file edits + a fixed set of build/test/inspect
# commands), never with permission checks skipped: anything outside the list is refused, not prompted.
# Exit code = the remote claude exit code. Log: out/logs/ragent-<id>.log (local copy of the remote transcript text).
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT=$PWD REPO=$(basename "$ROOT")
HOST=${REXEC_HOST:-} BASE=${REXEC_BASE:-work} POLL=${RAGENT_POLL:-15}
if [ -z "$HOST" ] && [ -f factory.config.json ]; then
  HOST=$(node -e 'try{const h=JSON.parse(require("fs").readFileSync("factory.config.json","utf8")).remote?.host;if(typeof h==="string")process.stdout.write(h)}catch{}' 2>/dev/null || true)
fi
[[ "$HOST" =~ ^[A-Za-z0-9][A-Za-z0-9_.@-]*$ ]] || { echo "ragent: no build host. Set REXEC_HOST=<ssh alias> or add {\"remote\":{\"host\":\"<alias>\"}} to factory.config.json (see docs/REMOTE.md)" >&2; exit 2; }
TOOLS=${RAGENT_TOOLS:-"Read Write Edit Glob Grep Bash(node:*) Bash(npm:*) Bash(ls:*) Bash(mkdir:*) Bash(cat:*) Bash(head:*) Bash(tail:*) Bash(wc:*) Bash(grep:*) Bash(find:*) Bash(date:*) Bash(hostname) Bash(montage:*) Bash(convert:*) Bash(identify:*) Bash(cp:*) Bash(mv:*) Bash(sleep:*) Bash(test:*) Bash(echo:*) Bash(diff:*)"}
ID="" MODEL=sonnet PROMPT="" OWNS=() MAXT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --id) ID=${2:?}; shift ;; --model) MODEL=${2:?}; shift ;; --prompt) PROMPT=${2:?}; shift ;;
    --own) OWNS+=("${2:?}"); shift ;; --max-turns) MAXT=${2:?}; shift ;;
    -h|--help) sed -n 2,17p "$0"; exit 0 ;; *) echo "ragent: unknown arg $1" >&2; exit 2 ;;
  esac; shift
done
[[ "$ID" =~ ^[A-Za-z0-9_.-]+$ ]] || { echo "ragent: --id required ([A-Za-z0-9_.-])" >&2; exit 2; }
[ -f "$PROMPT" ] || { echo "ragent: --prompt file not found" >&2; exit 2; }
[[ "$MODEL" =~ ^(haiku|sonnet|opus|fable)$ ]] || { echo "ragent: bad model" >&2; exit 2; }
for p in "${OWNS[@]}"; do [[ "$p" != /* && "$p" != *..* ]] || { echo "ragent: bad --own $p" >&2; exit 2; }; done
mkdir -p "$HOME/.ssh/cm" out/logs .tracker/events
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=30 -o ControlMaster=auto -o "ControlPath=$HOME/.ssh/cm/%r@%h:%p" -o ControlPersist=4h)
"${SSH[@]}" "$HOST" true || { echo "ragent: $HOST unreachable" >&2; exit 75; }
RHOME=$("${SSH[@]}" "$HOST" 'printf %s "$HOME"') RDIR_REL="$BASE/$REPO-agent-$ID"; RDIR="$RHOME/$RDIR_REL"
"${SSH[@]}" "$HOST" "mkdir -p $RDIR_REL"
rsync -a --delete -e "${SSH[*]}" --exclude .git/ --exclude node_modules/ --exclude dist/ --exclude out/ \
  --exclude '.tracker/events/' --exclude /.claude/skills/ --exclude /.agents/ --exclude /.cursor/ --exclude /.opencode/ --exclude /.pi/ \
  ./ "$HOST:$RDIR_REL/"
TMPP=$(mktemp); trap 'rm -f "$TMPP"' EXIT
{ printf 'NOTE: you are running ON the build host %s in %s (a synced copy of the repo). Run every command directly; do NOT use tools/remote/rexec.sh. SCRATCH and TRACKER_ROOT are already exported: NEVER prefix commands with VAR=value and never wrap them in `bash -c` or scripts; run plain commands such as `node tools/shot.mjs ...` (only allow-listed commands run: node, npm, ls, mkdir, cat, head, tail, wc, grep, find, date, montage, convert, identify, cp, mv, sleep, test, echo, diff; plus Read/Write/Edit/Glob/Grep). Only these paths are copied back when you finish: %s\n\n' \
    "$HOST" "$RDIR" "$RDIR" "${OWNS[*]:-none}"; sed "s#$ROOT#$RDIR#g" "$PROMPT"; } > "$TMPP"
rsync -a -e "${SSH[*]}" "$TMPP" "$HOST:$RDIR_REL/.ragent-prompt.md"

# Live tracker lane: pull the remote events file for this agent every POLL seconds.
( while sleep "$POLL"; do rsync -a -e "${SSH[*]}" "$HOST:$RDIR_REL/.tracker/events/$ID.jsonl" ".tracker/events/$ID.jsonl" 2>/dev/null || true; done ) &
POLLER=$!
trap 'kill $POLLER 2>/dev/null; rm -f "$TMPP"' EXIT
echo "ragent: $ID ($MODEL) running on $HOST:$RDIR"
set +e
"${SSH[@]}" "$HOST" "cd $RDIR_REL && export TRACKER_ROOT=$RDIR SCRATCH=$RDIR/.scratch && mkdir -p .scratch && bash -lc 'claude -p \"\$(cat .ragent-prompt.md)\" --model $MODEL --permission-mode acceptEdits --allowedTools $(printf %q "$TOOLS") ${MAXT:+--max-turns $MAXT}'" > "out/logs/ragent-$ID.log" 2>&1
CODE=$?
set -e
kill $POLLER 2>/dev/null || true
rsync -a -e "${SSH[*]}" "$HOST:$RDIR_REL/.tracker/events/$ID.jsonl" ".tracker/events/$ID.jsonl" 2>/dev/null || true
for p in "${OWNS[@]}" "docs/swarm/reports/$ID.md" "docs/swarm/progress/$ID.md"; do
  "${SSH[@]}" "$HOST" "test -e $RDIR_REL/$p" 2>/dev/null || continue
  mkdir -p "$(dirname "$p")"
  if "${SSH[@]}" "$HOST" "test -d $RDIR_REL/$p"; then rsync -a -e "${SSH[*]}" "$HOST:$RDIR_REL/$p/" "$p/"; else rsync -a -e "${SSH[*]}" "$HOST:$RDIR_REL/$p" "$p"; fi
done
echo "ragent: $ID exit $CODE; pulled: ${OWNS[*]:-none}; log out/logs/ragent-$ID.log"
tail -15 "out/logs/ragent-$ID.log"
exit $CODE
