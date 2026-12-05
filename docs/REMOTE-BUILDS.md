# Remote builds: run game builds and tests on other machines

`tools/remote/run-remote.mjs` (and the `remote.run` / `remote.doctor` capabilities) copies a game project to one or more build hosts over ssh + rsync, runs a command in that copy, streams the output with a `[host]` prefix, and copies chosen outputs back. Use it to move heavy work (verify gates, screenshot sweeps, bot sweeps, packaging) off your own machine, or to run the same check on Linux and macOS at once.

Nothing about your machines is stored in this repo. Hosts are read from a local, untracked config file.

## 1. Configure hosts

Copy `tools/remote/hosts.example.json` to `~/.config/game-factory/hosts.json` and edit it. You can also pass `--hosts FILE` or set `$GAME_FACTORY_HOSTS`.

```json
{
  "linux-builder": { "ssh": "builder@linux-builder.example", "os": "linux", "cores": 24 },
  "workstation":   { "ssh": "linux-workstation.example", "os": "linux" },
  "mac":           { "ssh": "mac-builder.example", "os": "macos" },
  "local":         { "local": true, "os": "linux" }
}
```

| Field | Meaning |
|---|---|
| `ssh` | `[user@]host` or an alias from `~/.ssh/config`. It must not start with `-`. |
| `local` | `true` runs on this machine: rsync goes to a local work dir and no ssh is used. Useful for tests and for a clean copy. |
| `os` | `linux` or `macos`. Used for install suggestions. |
| `cores` | Informational. |
| `opts` | Extra ssh arguments, for example `["-o", "Port=2222", "-i", "~/.ssh/id_builder"]`. |
| `dir` | Work dir base. The default is `~/.cache/game-factory/remote`. |

Every ssh call uses `BatchMode=yes` and `ConnectTimeout=8`, so it never asks for a password and fails fast. One shared ssh connection (ControlMaster, `~/.ssh/cm/`) is reused per host. If a host does not answer, it is checked once, reported as `SKIPPED`, and never retried in a loop.

Each host needs `rsync`, `bash`, and the project's own toolchain (Node 22+ for web games). Check them with:

```bash
tools/remote/run-remote.mjs --doctor              # every host
tools/remote/run-remote.mjs --doctor --host mac --json
bin/factory call remote.doctor '{}'
```

The doctor reports whether each host is reachable, its OS and core count, and the versions of node, npm, git, rsync, Chrome or Chromium, ffmpeg, Godot and Blender. It also suggests install commands (for example `brew install node@22` on a Mac without Node). It never installs anything.

## 2. Run something

```bash
tools/remote/run-remote.mjs --host <name|all|a,b> --project <dir> [--fetch PATH]... [--parallel] [--slot S] [--env K=V]... [--timeout SEC] -- <command...>
```

- The project is copied to `~/.cache/game-factory/remote/<project-name>[-<slot>]` on the host with `rsync -a --delete`. These are never copied: `.git`, `node_modules`, `out`, `dist`, `target`, `.tracker`, `.godot`, `.import`, virtualenvs, `__pycache__`, `.cache` and similar caches, agent skill installs (`.claude`, `.agents`, `.cursor`, `.opencode`, `.pi`), and anything your `.gitignore` files exclude. The local tree is always the source of truth. Dependencies are installed on the host (`npm ci`) and stay there between runs, because `node_modules` is excluded from both the copy and the `--delete`.
- One word after `--` is a shell line that you wrote: `-- 'npm ci && npm run verify'`. Several words are an argv, and each one is quoted: `-- node tools/shot.mjs --out out/shots/a.png`. The command runs in `bash -lc`, so the host's login PATH applies (Homebrew, nvm). `GF_REMOTE=1` and `GF_REMOTE_HOST=<name>` are exported.
- `--fetch out/shots` copies that path back into the project. With more than one host, each host's copy goes to `out/remote/<host>/out/shots`, so the copies never overwrite each other.
- Exit code: 0 if every reachable host passed, otherwise the first failing host's code. It is 75 if no host was reachable, 124 on `--timeout`, and 2 on usage errors.
- Each run adds start and done/failed lines to `.tracker/events/remote-<host>.jsonl`, so remote jobs show up as lanes on the swarm dashboard. Use `--no-track` to turn this off.

### Examples

Run the full verify gate on the 24-core Linux builder:

```bash
tools/remote/run-remote.mjs --host linux-builder --project ~/src/fun/mygame -- 'npm ci && npm run verify'
```

Take headless screenshots on the workstation and bring them back:

```bash
tools/remote/run-remote.mjs --host workstation --project . --fetch out/shots -- 'npm ci && node tools/shot.mjs --url "/index.html?autostart=1" --out out/shots/title.png'
```

Build the macOS package on the Mac (see `docs/BUILD-MACOS.md`):

```bash
tools/remote/run-remote.mjs --host mac --project . --fetch dist/desktop -- 'npm ci && node tools/package-desktop.mjs --platform mac'
```

`dist` is never pushed to the host, but `--fetch dist/desktop` still pulls the packages back. Godot games use their own scripts here, for example `tools/package_macos.sh`.

Run the same test suite on Linux and macOS at the same time:

```bash
tools/remote/run-remote.mjs --host linux-builder,mac --parallel --project . -- 'npm ci && npm test'
```

Run two independent jobs on one host (one slot each, so their work dirs differ):

```bash
tools/remote/run-remote.mjs --host linux-builder --slot bots  --project . -- node tools/botplay.mjs --seeds 1,2,3,4 &
tools/remote/run-remote.mjs --host linux-builder --slot shots --project . --fetch out/shots -- node tools/shot.mjs --url /index.html --out out/shots/a.png &
wait
```

The same through the registry (CLI, HTTP, MCP, or import). `remote.run` has the `net` risk class, so a policy that allows only `read` blocks it:

```bash
bin/factory call remote.run '{"project":".","hosts":["linux-builder"],"command":["npm ci && npm run verify"],"fetch":["out/shots"]}'
```

## 3. VM targets (prov-vm)

Disposable Linux build VMs come from the `prov-vms` fleet CLI (a separate repo built on `lin-devvm` and `win-devvm`). Its `game-dev` profile is Ubuntu 24.04 with 8 vCPU, 16 GB RAM, a 60 GB disk, Node 22 LTS, git, Chromium, ffmpeg, ImageMagick, Inkscape, Blender, xvfb and Mesa Vulkan drivers. Godot 4 is optional and installed with `GAME_DEV_GODOT=1`.

```bash
prov-vm provision game-dev && prov-vm wait game-dev
prov-vm status game-dev          # shows the forwarded ssh port on 127.0.0.1
```

Then add an alias to `~/.ssh/config` (HostName 127.0.0.1, the port from `status`, the VM's key and user), and add that alias to `hosts.json`:

```json
{ "game-dev-vm": { "ssh": "game-dev-vm", "os": "linux" } }
```

Now `--host game-dev-vm` works like any other host. Use `prov-vm checkpoint game-dev clean` before experiments and `prov-vm rollback game-dev clean` after them. If the VM runs on another machine, use `ProxyJump` in the ssh alias.

## 4. Remote agents (porting the `ragent` idea)

A game can also run a whole headless swarm agent on a build host. This is the pattern from the per-game `tools/remote/ragent.sh` scripts. It is not built in. Compose it from `run-remote.mjs`:

1. Give the agent its own slot, so its work dir does not clash with other jobs: `--slot agent-<id>`.
2. Rewrite local absolute paths in the prompt to the remote work dir. Add a header that says the agent runs on the host and must run commands directly.
3. Run `claude -p "$(cat .agent-prompt.md)" --model sonnet --permission-mode acceptEdits --allowedTools "<explicit list>"` as the remote command. Always give an explicit tool allowlist. Never skip permission checks on an unattended host.
4. Fetch back only the paths the agent owns (`--fetch src/owned/area --fetch docs/swarm/reports/<id>.md`). Then a stale remote copy can never overwrite other agents' local work.
5. For a live dashboard lane, pull `.tracker/events/<id>.jsonl` from the host now and then, or just rely on the `remote-<host>` lane that `run-remote.mjs` writes.

## Security notes

- Only hosts in your own config are used. The ssh target is checked so it cannot be read as an ssh option.
- Fetch paths must be relative to the project and must not contain `..`. Env names must be `[A-Za-z_][A-Za-z0-9_]*`.
- No local shell is used. rsync and ssh get argv arrays. The one string a shell sees is the remote command line, single-quoted for `bash -lc`.
- `remote.run` runs code on another machine. Treat it like `project.run`: only use it with projects you trust, on hosts you control.
