# Remote execution (`tools/remote/rexec.sh`)

Offload heavy commands (test suites, headless-Chrome renders, bot sweeps, builds) to a build host so several agents can work without loading your machine. The script syncs the repo to the host, runs the command there, and pulls outputs back. Shipped in the factory and copied into every web scaffold (`<game>/tools/remote/rexec.sh`).

```
tools/remote/rexec.sh [--slot NAME] [--pull PATH]... [--no-pull] [--local-fallback] -- <command...>
REXEC_HOST=om1 tools/remote/rexec.sh --slot gf-tools -- npm test
```

## Setup
1. Add an ssh alias for the host in `~/.ssh/config` (key auth only; `BatchMode=yes` is used, so no password prompts). The host needs `rsync`, `bash`, Node, and Chrome if you render.
2. Pick the host: `REXEC_HOST=<alias>` in the environment, or `factory.config.json` in the repo root: `{"remote": {"host": "<alias>"}}`. The env var wins. With neither, rexec exits 2 with a message (there is no built-in default).
3. Optional env: `REXEC_BASE` (remote parent dir, default `work`), `REXEC_SLOT` (default slot), `REXEC_ENV` (`"K=V K=V"` exported remotely).

## Behaviour
- **ControlMaster reuse**: one persistent ssh connection (`~/.ssh/cm/`, kept 2 h) is shared by every call; opening many ssh connections in a burst can get port 22 refused.
- **Slots**: the remote dir is `~/<base>/<repo>-<slot>`. Give each agent its own `--slot` (the swarm preamble uses the agent id) so parallel runs never share a tree. `$SCRATCH` (`~/<base>/.scratch-<slot>`) and `REXEC_REMOTE=1` are exported remotely.
- **What gets synced**: the local tree is canonical and is pushed with `rsync -a --delete`, excluding `.git/`, `node_modules/`, `dist/`, `out/`, `.tracker/` and skill installs (`.claude/`, `.agents/`, `.cursor/`, `.opencode/`, `.pi/`). Remote `node_modules` therefore must be installed there (or the project must be zero-dep, as web games are).
- **Pulling back**: `out/` by default; add `--pull <repo-relative path>` (repeatable; absolute paths and `..` are refused) or `--no-pull`. So give screenshot paths under `out/`.
- **`--local-fallback`**: if the host is unreachable, run the command locally instead of exiting 75.
- Exit code is the remote command's exit code; 2 for bad usage or no host; 75 for unreachable host.

Quick single-file checks (`node --check`, one unit test) are cheaper to run locally; offload the full suite, renders and sweeps. The swarm PLAYBOOK preamble template carries an optional rule for this (`swarm/templates/SWARM.md`).

## Remote agents (`tools/remote/ragent.sh`)
Run a whole headless Claude Code agent on the build host, in its own synced copy of the repo. Use it to fan out independent, file-disjoint jobs (art modules, level batches) without loading your machine. Same host rule as rexec (`REXEC_HOST`, else `factory.config.json` `remote.host`; no default; exit 2 without one; 75 if unreachable).

```
tools/remote/ragent.sh --id ID --model sonnet|haiku|opus --prompt FILE --own PATH [--own PATH]... [--max-turns N]
```
- `--prompt FILE`: the agent's instructions. This repo's absolute path inside it is rewritten to the remote dir, and a header tells the agent it runs ON the host (it must not call rexec).
- `--own PATH` (repeatable, repo-relative, no `..`): the only paths pulled back when the agent exits, plus `docs/swarm/reports/<id>.md` and `docs/swarm/progress/<id>.md`. A stale remote copy therefore can never overwrite other agents' local work. Give agents disjoint paths.
- **Tool allowlist, not skipped permissions**: remote claude runs with `--permission-mode acceptEdits --allowedTools "$RAGENT_TOOLS"` (Read/Write/Edit/Glob/Grep plus a fixed set of `Bash(cmd:*)` entries: node, npm, ls, mkdir, cat, head, tail, wc, grep, find, date, cp, mv, sleep, test, echo, diff, ImageMagick). Anything else is refused, not prompted. Because only plain allow-listed commands run, prompts must say: no `VAR=value cmd` prefixes, no `bash -c`, no scripts.
- The agent's tracker lane (`.tracker/events/<id>.jsonl`) is pulled every `RAGENT_POLL` seconds (default 15) so a dashboard shows it live. Log: `out/logs/ragent-<id>.log`. Exit code = the remote claude exit code.
- Needs `claude` on the host's login-shell PATH and an authenticated session there. Env: `REXEC_HOST`, `REXEC_BASE`, `RAGENT_POLL`, `RAGENT_TOOLS` (override the allowlist).
