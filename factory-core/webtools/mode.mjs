// Switch a web game between solo and swarm mode (RN-09). Mirrors what `factory new --web [--solo]` sets up.
// Neither direction deletes anything the author wrote: solo removes only the generated tracker copy and npm scripts.
import { existsSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FACT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const BLOCK = ['<!-- factory:swarm:start -->', '<!-- factory:swarm:end -->'];
const SWARM_IGNORE = ['.tracker/', 'docs/CHECKPOINT.md', 'docs/swarm/prompts/', 'docs/swarm/progress/'];
const readPkg = (p) => JSON.parse(readFileSync(join(p, 'package.json'), 'utf8'));
const writePkg = (p, j) => writeFileSync(join(p, 'package.json'), JSON.stringify(j, null, 2) + '\n');
const tmplScripts = () => JSON.parse(readFileSync(join(FACT, 'templates/web-project/package.json'), 'utf8')).scripts;
const swarmBlock = () => [BLOCK[0], '## Swarm', `- Plan and run: \`npm run plan\`, \`npm run tracker\` (port 4780). Agents report with \`${FACT}/bin/factory call swarm.track\`. Rules: \`docs/PLAYBOOK.md\`; manifest: \`docs/swarm/SWARM.md\` (file ownership must be disjoint).`, BLOCK[1], ''].join('\n');

export function isSolo(project) { try { return readPkg(project).game?.solo === true; } catch { return false; } }

function stripSwarm(text) {
  const a = text.indexOf(BLOCK[0]), b = text.indexOf(BLOCK[1]);
  if (a >= 0 && b > a) text = text.slice(0, a) + text.slice(b + BLOCK[1].length).replace(/^\n/, '');
  // best effort for the lines the scaffold wrote itself
  return text.split('\n').filter((l) => !/npm run tracker|docs\/swarm\/SWARM\.md/.test(l)).join('\n');
}

export function swarmify(project) {
  const done = [], pkg = readPkg(project), t = tmplScripts();
  pkg.scripts = { ...pkg.scripts, plan: t.plan, tracker: t.tracker };
  if (pkg.game) { delete pkg.game.solo; if (!Object.keys(pkg.game).length) delete pkg.game; }
  writePkg(project, pkg); done.push('package.json: plan/tracker scripts, game.solo removed');
  const tr = join(project, 'tools/swarm-tracker');
  if (!existsSync(tr)) { mkdirSync(tr, { recursive: true }); for (const d of ['bin', 'dashboard', 'lib']) cpSync(join(FACT, 'swarm', d), join(tr, d), { recursive: true }); done.push('tools/swarm-tracker'); }
  mkdirSync(join(project, 'docs/swarm'), { recursive: true });
  for (const [src, dst] of [['swarm/templates/SWARM.md', 'docs/swarm/SWARM.md'], ['swarm/templates/CHECKPOINT.md', 'docs/CHECKPOINT.md'], ['swarm/PLAYBOOK.md', 'docs/PLAYBOOK.md']]) {
    if (!existsSync(join(project, dst))) { cpSync(join(FACT, src), join(project, dst)); done.push(dst); }
  }
  rmSync(join(project, 'docs/SOLO.md'), { force: true });
  const gi = join(project, '.gitignore'), cur = existsSync(gi) ? readFileSync(gi, 'utf8') : '';
  const miss = SWARM_IGNORE.filter((x) => !cur.split('\n').includes(x));
  if (miss.length) { writeFileSync(gi, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + miss.join('\n') + '\n'); done.push('.gitignore'); }
  const ag = join(project, 'AGENTS.md');
  if (existsSync(ag) && !readFileSync(ag, 'utf8').includes(BLOCK[0]) && !/npm run tracker/.test(readFileSync(ag, 'utf8'))) { writeFileSync(ag, readFileSync(ag, 'utf8').replace(/\n*$/, '\n\n') + swarmBlock()); done.push('AGENTS.md swarm block'); }
  return { mode: 'swarm', changed: done };
}

export function solo(project) {
  const done = [], kept = [], pkg = readPkg(project);
  if (pkg.scripts) { delete pkg.scripts.plan; delete pkg.scripts.tracker; }
  pkg.game = { ...pkg.game, solo: true };
  writePkg(project, pkg); done.push('package.json: game.solo, plan/tracker scripts removed');
  if (existsSync(join(project, 'tools/swarm-tracker'))) { rmSync(join(project, 'tools/swarm-tracker'), { recursive: true, force: true }); done.push('tools/swarm-tracker removed'); }
  for (const f of ['docs/swarm/SWARM.md', 'docs/PLAYBOOK.md', 'ARCHITECTURE.md', 'docs/ARCHITECTURE.md']) if (existsSync(join(project, f))) kept.push(f);
  mkdirSync(join(project, 'docs'), { recursive: true });
  if (!existsSync(join(project, 'docs/SOLO.md'))) { writeFileSync(join(project, 'docs/SOLO.md'), '# Solo mode\n\nOne author, no agent swarm. `package.json` has `"game": {"solo": true}`, and `factory guide check` skips swarm advice.\n\nGo multi-agent again with `factory call project.swarmify \'{"project":"."}\'`.\n'); done.push('docs/SOLO.md'); }
  const ag = join(project, 'AGENTS.md');
  if (existsSync(ag)) { const before = readFileSync(ag, 'utf8'), after = stripSwarm(before); if (after !== before) { writeFileSync(ag, after); done.push('AGENTS.md swarm lines removed'); } }
  return { mode: 'solo', changed: done, kept };
}
