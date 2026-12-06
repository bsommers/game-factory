// Regenerates the meshy_output fixture tree (tiny rigged GLBs from test/helpers/anim-glb.mjs).
// Run: node test/fixtures/meshy-mcp/build.mjs --write (without --write it does nothing, so `node --test test/` can load it safely). The files are committed; tests copy them to a scratch dir.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRigGLB } from '../../helpers/anim-glb.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), 'meshy_output');
const write = process.argv.includes('--write');
const put = (p, d) => { if (!write) return; mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), d); };
const json = (o) => JSON.stringify(o, null, 2) + '\n';
const glb = (clips) => buildRigGLB({ clips });

const knight = '20261201_101500_blue_knight_a1b2c3d4', crate = '20261202_090000_wooden_crate_e5f6a7b8';
put(`${knight}/preview.glb`, glb(['Wave']));
put(`${knight}/refined.glb`, glb(['Slide']));
put(`${knight}/rigged.glb`, glb(['Idle']));
put(`${knight}/animated.glb`, glb(['Idle', 'Wave', 'Slide']));
put(`${knight}/metadata.json`, json({ project_name: 'blue knight', folder: knight, root_task_id: 'a1b2c3d4-0000-4000-8000-000000000001', created_at: '2026-12-01T10:15:00.000Z', updated_at: '2026-12-01T11:00:00.000Z', tasks: [
  { task_id: 'a1b2c3d4-0000-4000-8000-000000000001', task_type: 'text-to-3d', stage: 'preview', prompt: 'blue knight', status: 'SUCCEEDED', files: ['preview.glb'], created_at: '2026-12-01T10:15:00.000Z' },
  { task_id: 'a1b2c3d4-0000-4000-8000-000000000002', task_type: 'text-to-3d', stage: 'refined', prompt: 'blue knight', status: 'SUCCEEDED', files: ['refined.glb', 'refined_base_color.png'], created_at: '2026-12-01T10:30:00.000Z' },
  { task_id: 'a1b2c3d4-0000-4000-8000-000000000003', task_type: 'rigging', stage: 'rigged', status: 'SUCCEEDED', files: ['rigged.glb'], created_at: '2026-12-01T10:45:00.000Z' },
  { task_id: 'a1b2c3d4-0000-4000-8000-000000000004', task_type: 'animation', stage: 'animated', status: 'SUCCEEDED', files: ['animated.glb'], created_at: '2026-12-01T11:00:00.000Z' }] }));
put(`${crate}/preview.glb`, glb(['Slide', 'Idle']));
put(`${crate}/refined.glb`, glb(['Wave', 'Idle']));
put(`${crate}/metadata.json`, json({ project_name: 'wooden crate', folder: crate, root_task_id: 'e5f6a7b8-0000-4000-8000-000000000001', created_at: '2026-12-02T09:00:00.000Z', updated_at: '2026-12-02T09:20:00.000Z', tasks: [
  { task_id: 'e5f6a7b8-0000-4000-8000-000000000001', task_type: 'text-to-3d', stage: 'preview', prompt: 'wooden crate', status: 'SUCCEEDED', files: ['preview.glb'], created_at: '2026-12-02T09:00:00.000Z' },
  { task_id: 'e5f6a7b8-0000-4000-8000-000000000002', task_type: 'text-to-3d', stage: 'refined', prompt: 'wooden crate', status: 'SUCCEEDED', files: ['refined.glb'], created_at: '2026-12-02T09:20:00.000Z' }] }));
put('20261203_120000_broken_99999999/metadata.json', '{ "tasks": [ not json\n');
put('20261204_080000_images_only_12345678/metadata.json', json({ project_name: 'concept art', folder: '20261204_080000_images_only_12345678', root_task_id: '12345678-0000-4000-8000-000000000001', tasks: [
  { task_id: '12345678-0000-4000-8000-000000000001', task_type: 'text-to-image', stage: 'model', status: 'SUCCEEDED', files: ['model.png'], created_at: '2026-12-04T08:00:00.000Z' }] }));
put('history.json', json({ version: 1, projects: [knight, crate].map((folder) => ({ folder, prompt: folder.split('_').slice(2, -1).join(' '), task_type: 'text-to-3d', root_task_id: 'x', created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z', task_count: 1 })) }));
