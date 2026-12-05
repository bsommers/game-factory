#!/usr/bin/env node
// run-remote: sync a game project to one or more build hosts, run a command there, stream output, fetch results back.
//
//   tools/remote/run-remote.mjs --host <name|all|a,b> --project <dir> [options] -- <command...>
//   tools/remote/run-remote.mjs --doctor [--host <name|all>]
//
//   --host H          host name(s) from the hosts config, comma-separated, or "all" (repeatable)
//   --project DIR     project to sync (default .); copied to ~/.cache/game-factory/remote/<name>[-<slot>] on the host
//   --fetch PATH      project-relative path to copy back afterwards (repeatable), e.g. out/shots.
//                     With several hosts it lands in out/remote/<host>/PATH.
//   --parallel        run on all selected hosts at once (default: one after another)
//   --slot NAME       separate work dir per concurrent job on the same host (e.g. one per agent)
//   --env K=V         export on the host before the command (repeatable)
//   --timeout SEC     kill the command after SEC seconds (exit 124)
//   --hosts FILE      hosts config (default $GAME_FACTORY_HOSTS or ~/.config/game-factory/hosts.json)
//   --no-track        do not append .tracker/events/remote-<host>.jsonl lines
//   --json            print a JSON summary at the end instead of the text one
//   --doctor          check reachability plus node/npm/git/rsync/chrome/ffmpeg/godot/blender versions per host
// One command word after -- is a shell line ("npm ci && npm test"); several words are an argv, quoted one by one.
// Exit: the first failing host's exit code, 0 if all reachable hosts passed, 75 if none was reachable, 2 on usage errors.
// Every ssh uses BatchMode=yes and ConnectTimeout=8; an unreachable host is skipped and reported, never retried.
import { loadHosts, pickHosts, runRemote, doctor } from '../../factory-core/remote/remote.mjs';

const USAGE = 'usage: run-remote.mjs --host <name|all> --project <dir> [--fetch PATH] [--parallel] [--slot S] [--env K=V] -- <command...>\n       run-remote.mjs --doctor [--host <name|all>]';
function parse(argv) {
  const o = { host: [], fetch: [], env: [], project: '.', parallel: false, doctor: false, json: false, track: true, command: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], val = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    switch (a) {
      case '--': o.command = argv.slice(i + 1); return o;
      case '--host': o.host.push(val()); break;
      case '--project': o.project = val(); break;
      case '--fetch': o.fetch.push(val()); break;
      case '--env': o.env.push(val()); break;
      case '--slot': o.slot = val(); break;
      case '--timeout': o.timeout = Number(val()); if (!(o.timeout > 0)) throw new Error('--timeout must be a positive number of seconds'); break;
      case '--hosts': o.hosts = val(); break;
      case '--parallel': o.parallel = true; break;
      case '--doctor': o.doctor = true; break;
      case '--json': o.json = true; break;
      case '--no-track': o.track = false; break;
      case '-h': case '--help': console.log(USAGE); process.exit(0);
      default: throw new Error(`unknown argument ${a}`);
    }
  }
  return o;
}

async function main() {
  let o;
  try { o = parse(process.argv.slice(2)); } catch (e) { console.error(`run-remote: ${e.message}\n${USAGE}`); return 2; }
  let cfg;
  try { cfg = loadHosts(o.hosts); } catch (e) { console.error(`run-remote: ${e.message}`); return e.code === 'NOT_FOUND' ? 3 : 2; }
  let hosts;
  try { hosts = pickHosts(cfg.hosts, o.host.length ? o.host : o.doctor ? ['all'] : []); } catch (e) { console.error(`run-remote: ${e.message}\n${USAGE}`); return 2; }

  if (o.doctor) {
    const rows = await doctor(hosts);
    if (o.json) console.log(JSON.stringify(rows, null, 2));
    else for (const r of rows) {
      if (!r.reachable) { console.log(`[${r.host}] UNREACHABLE (skipped): ${r.reason}`); continue; }
      console.log(`[${r.host}] ok  ${r.uname || r.os}  cores=${r.cores ?? '?'}`);
      for (const [k, v] of Object.entries(r.tools)) console.log(`[${r.host}]   ${k.padEnd(7)} ${v || 'MISSING'}`);
      for (const s of r.suggestions) console.log(`[${r.host}]   suggest: ${s}`);
    }
    return rows.some((r) => r.reachable) ? 0 : 75;
  }

  if (!o.command.length) { console.error(`run-remote: no command after --\n${USAGE}`); return 2; }
  const onLine = (host, stream, line) => (stream === 'stderr' ? process.stderr : process.stdout).write(`[${host}] ${line}\n`);
  let res;
  try {
    res = await runRemote({ hosts, project: o.project, command: o.command, fetch: o.fetch, env: o.env, slot: o.slot, parallel: o.parallel, onLine, timeoutMs: o.timeout ? o.timeout * 1000 : undefined, trackEvents: o.track });
  } catch (e) { console.error(`run-remote: ${e.message}`); return 2; }
  if (o.json) console.log(JSON.stringify(res.results.map(({ output, ...r }) => r), null, 2));
  else for (const r of res.results) console.error(r.skipped ? `[${r.host}] SKIPPED: unreachable (${r.reason})` : `[${r.host}] exit ${r.code} in ${(r.ms / 1000).toFixed(1)}s${r.fetched.length ? `; fetched ${r.fetched.join(', ')}` : ''}${r.reason ? `; ${r.reason}` : ''}`);
  return res.code;
}
main().then((c) => { process.exitCode = c; }, (e) => { console.error(e.stack || e.message); process.exitCode = 1; });
