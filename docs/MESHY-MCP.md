# Meshy MCP server intake

Use the official Meshy MCP server (`@meshy-ai/meshy-mcp-server`) to make models from Claude, then bring them into a game with provenance. The factory never talks to Meshy here: `meshy.mcp-intake` and `meshy.mcp-doctor` are offline.

## Setup (once)
1. Keep the server in its own local directory (for example `~/src/fun/meshy-mcps/`), outside any game repo, with a wrapper script (`bin/meshy-mcp.sh`) that loads the key from `~/.meshy-api-key.env` and starts the server with its working directory set to `--out <dir>`.
2. Key file: exactly one line `MESHY_API_KEY=msy_...`, owned by you, `chmod 600`, not a symlink, never committed.
3. Register it for one project only:
   ```
   claude mcp add -s local meshy -- <wrapper> --out <game>/assets/_incoming/meshy
   ```
   Never use `--env MESHY_API_KEY=...`: that writes the key into Claude's config and shows it in `argv`.
4. In the project's Claude settings put every credit-spending `mcp__meshy__*` tool (text_to_3d, refine, image_to_3d, remesh, retexture, rig, animate, ...) under `permissions.ask` (or `deny`), and add `Read(~/.meshy-api-key.env)` to `permissions.deny`.
5. Check it: `bin/factory call meshy.mcp-doctor '{"settings":"<game>/.claude/settings.local.json"}' --json`. It returns `{ok, checks:[{id, status, detail}]}` and never prints the key.

## Intake, import, verify
The server writes `meshy_output/<YYYYMMDD_HHmmss>_<slug>_<taskId8>/` folders with `metadata.json` and `<stage>.glb` files.

```
bin/factory call meshy.mcp-intake '{"project":"<game>","dir":"assets/_incoming/meshy","plan":"pro","dryRun":true}' --json
bin/factory call meshy.mcp-intake '{"project":"<game>","dir":"assets/_incoming/meshy","plan":"pro","visibility":"private"}' --json
bin/factory call meshy.verify '{"project":"<game>","input":"assets/models/<id>.glb"}' --json
```

| input | meaning |
|---|---|
| `dir` | the `meshy_output/` dir or a dir containing it |
| `plan` | required: `free`, `pro`, `studio`, `enterprise` or `unknown`. The MCP metadata does not record it, and it sets the licence (free is CC-BY-4.0 with attribution). |
| `visibility` | `public`, `private` or `unknown` (default) |
| `include` | stages to consider, in preference order; default `animated, rigged, remeshed, retextured, refined, model, preview` |
| `out` | models dir inside the project (default `assets/models`) |
| `dryRun` | list what would be imported; write nothing |

Per folder it picks one GLB (best stage, newest task), and calls `meshy.import` with id `<slug>_<taskId8>` and provenance `{source:"meshy-mcp", plan, visibility, jobId (task_id), prompt, sourceFile (<folder>/<file>), sourceSha256}`. Output: `{imported, skipped:[{folder, reason}], errors}`.

Safety: files already in the manifest (same sha256) are skipped, so reruns are safe. Symlinks resolving outside `dir`, file names with path separators, and GLBs over 200 MB are skipped; a bad `metadata.json` is an error for that folder only.
