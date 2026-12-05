// remote.* capabilities: run a command on configured build hosts (ssh + rsync) and check those hosts.
// Hosts come from the local, untracked hosts config (see docs/REMOTE-BUILDS.md); nothing host-specific lives in the repo.
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { ok, fail } from '../registry.mjs';
import { loadHosts, pickHosts, runRemote, doctor } from './remote.mjs';

const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const strs = (description) => ({ type: 'array', items: { type: 'string' }, description });
const hostsSel = strs('host names from the hosts config, or ["all"]');
const hostsFile = { type: 'string', description: 'hosts config path (default $GAME_FACTORY_HOSTS or ~/.config/game-factory/hosts.json)' };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const asFail = (e) => fail(e.code === 'NOT_FOUND' ? 'NOT_FOUND' : e.code === 'BAD_INPUT' ? 'BAD_INPUT' : 'FAILED', e.message);
function select(i, dflt) {
  try { const cfg = loadHosts(i.hostsFile); return { cfg, hosts: pickHosts(cfg.hosts, i.hosts?.length ? i.hosts : dflt) }; } catch (e) { return asFail(e); }
}

export const capabilities = [
  { name: 'remote.run', summary: 'Sync a project to build hosts (rsync over ssh, BatchMode), run a command there, fetch outputs back. Unreachable hosts are skipped (code 75), never retried. Output tail per host in data.results.',
    inputSchema: obj({
      project: { type: 'string', description: 'project directory to sync (default .)' }, hosts: hostsSel, hostsFile,
      command: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'argv to run in the synced copy; a single item is a shell line' },
      fetch: strs('project-relative paths to copy back (multi-host: out/remote/<host>/<path>)'), env: strs('KEY=value pairs exported on the host'),
      slot: { type: 'string', pattern: '^[A-Za-z0-9_.-]+$', description: 'separate work dir for concurrent jobs on one host' },
      parallel: { type: 'boolean' }, timeoutSec: { type: 'integer', minimum: 1, maximum: 86400 },
    }, ['hosts', 'command']), outputSchema: out,
    handler: async (i) => {
      const project = resolve(i.project || '.'); if (!isDir(project)) return fail('NOT_FOUND', `project not found: ${project}`);
      const s = select(i, []); if (s.ok === false) return s;
      let res;
      try { res = await runRemote({ hosts: s.hosts, project, command: i.command, fetch: i.fetch || [], env: i.env || [], slot: i.slot, parallel: !!i.parallel, timeoutMs: i.timeoutSec ? i.timeoutSec * 1000 : undefined }); } catch (e) { return asFail(e); }
      const data = { project, code: res.code, results: res.results };
      if (res.code === 0) return ok(data, res.results.filter((r) => r.skipped).map((r) => `remote.doctor {"hosts":["${r.host}"]}`));
      return { ok: false, data, error: { code: res.code === 75 ? 'UNREACHABLE' : 'TASK_FAILED', message: res.code === 75 ? 'no selected host was reachable' : `remote command failed (exit ${res.code})` }, next: ['remote.doctor {}'] };
    } },
  { name: 'remote.doctor', summary: 'Check each configured build host: ssh reachability, OS, cores, node/npm/git/rsync/chrome/ffmpeg/godot/blender versions, and install suggestions. Installs nothing.',
    inputSchema: obj({ hosts: hostsSel, hostsFile }), outputSchema: out,
    handler: async (i) => {
      const s = select(i, ['all']); if (s.ok === false) return s;
      const rows = await doctor(s.hosts);
      return ok({ hostsFile: s.cfg.file, hosts: rows, reachable: rows.filter((r) => r.reachable).map((r) => r.host), unreachable: rows.filter((r) => !r.reachable).map((r) => r.host) });
    } },
];
export function registerRemote(reg) { capabilities.forEach((c) => reg.register(c)); return reg; }
