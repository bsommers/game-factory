# Security model

The factory runs code and writes files on your machine. It has no sandbox. This page says what it does and does not protect.

## Trust
- **CLI** (`bin/factory ...`) is your own shell. It is never restricted.
- **HTTP** (`factory serve`) binds `127.0.0.1` only and checks the `Host` header (blocks DNS rebinding). Any local process can still call it unless you set a token.
- **MCP** (`factory mcp`) runs over stdio as the user who started it.
- **A game's own scripts are code.** `package.json` scripts and `tools/*` run when you call `project.run`, `web.*`, `package.*` or `godot.*`. Only point those at projects you trust.

## Risk classes
Every capability has one (`factory-core/risk.mjs`, shown as `risk` in `capabilities --json`, `x-risk` in OpenAPI, and `readOnlyHint`/`destructiveHint`/`openWorldHint` annotations in MCP):

| class | meaning |
|---|---|
| `read` | no side effects |
| `write` | creates or changes files |
| `exec` | runs a project's scripts or an external program (node, godot, cargo, python, ...) |
| `net` | talks to the network (and may write) |

A test fails if a capability has no entry.

## Restricting HTTP and MCP (opt-in)
| setting | effect |
|---|---|
| `--root <dir>` (repeatable) or `FACTORY_ROOTS` (path-delimited) | every path-like input (`dir`, `project`, `out`, `file`, ... see `PATH_FIELDS` in `factory-core/policy.mjs`) must resolve inside a root, after following symlinks. Otherwise `FORBIDDEN` (HTTP 403). |
| `--allow-risk read,write` or `FACTORY_ALLOW_RISKS` | other classes return `FORBIDDEN`. |
| `FACTORY_TOKEN` (HTTP only) | every request except `/healthz` needs `Authorization: Bearer <token>`. Env only, so it never appears in `argv`. |

With none of these set, behaviour is unchanged (no jail). If an agent that reads untrusted content (web pages, other repos) can drive these surfaces, set all three: a scratch `--root`, `--allow-risk read,write`, and a token.

## Limits
- The jail checks the declared path fields. A capability that runs a project's script can still do anything that script does. For untrusted projects use `--allow-risk read`, or run the factory in a container or VM.
- `net` capabilities (Meshy, registry, library publish) send data to the hosts they name. `meshy.*` only accepts `MESHY_*` key variables and the Meshy API host or loopback.
- Meshy MCP server: the API key lives only in `~/.meshy-api-key.env` (mode 600, one line), loaded by a wrapper script; never pass it with `claude mcp add --env`. `meshy.mcp-doctor` (read) checks the file's owner, mode, symlink status and format and reports only pass/fail, never the key. `meshy.mcp-intake` (write) refuses symlinks that leave the output dir, file names with path separators and GLBs over 200 MB. See `docs/MESHY-MCP.md`.
- No auth beyond the optional bearer token; no accounts; no remote hosting.
