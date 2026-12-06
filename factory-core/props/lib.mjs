// props/v1 catalogue helpers (pure, no filesystem): class budgets, the Meshy MCP credit table, catalogue validation,
// prompt composition, batch planning and a format-preserving JSON patcher for writing status/provenance back.
import { validate as validateSchema } from '../schema.mjs';

export const SCHEMA_ID = 'props/v1';
export const BATCH_SCHEMA_ID = 'props-batch/v1';
export const CLASS_BUDGETS = { hero: { maxTris: 15000, maxTex: 2048 }, standard: { maxTris: 5000, maxTex: 1024 }, clutter: { maxTris: 1500, maxTex: 512 } };
export const CLASS_ORDER = ['hero', 'standard', 'clutter'];
export const RETRY_ALLOWANCE = 0.3;
export const PROMPT_MAX = 800;

// ---- Credit prices per Meshy MCP tool, from the tool descriptions of @meshy-ai/meshy-mcp-server 0.6.13 (verify at
// docs.meshy.ai/api/pricing before a large batch). "lite" = ai_model meshy-6-lite. image_to_3d includes its texture (+10).
export const MCP_CREDITS = {
  meshy_text_to_3d: { standard: 20, lite: 5 },
  meshy_text_to_3d_refine: { standard: 10, lite: 10 },
  meshy_image_to_3d: { standard: 30, lite: 15 },
  meshy_remesh: { standard: 5, lite: 5 },
  meshy_resize: { standard: 1, lite: 1 },
  meshy_download_model: { standard: 0, lite: 0 },
};
export const AI_MODELS = ['latest', 'meshy-7.1', 'meshy-6', 'meshy-6-lite'];
const tier = (aiModel) => (aiModel === 'meshy-6-lite' ? 'lite' : 'standard');
export const creditsFor = (tool, aiModel = 'latest') => MCP_CREDITS[tool][tier(aiModel)];

// ---------------- validation ----------------
/** Validate a catalogue object against the JSON schema plus the semantic rules. Returns {errors[], warnings[], summary}. */
export function validateCatalog(cat, schema) {
  const errors = validateSchema(schema, cat), warnings = [];
  const props = Array.isArray(cat?.props) ? cat.props : [];
  const seen = new Map();
  props.forEach((p, k) => {
    if (!p || typeof p !== 'object') return;
    const at = `$.props[${k}]`;
    if (typeof p.id === 'string') { if (seen.has(p.id)) errors.push(`${at}.id: duplicate id "${p.id}" (first at $.props[${seen.get(p.id)}])`); else seen.set(p.id, k); }
    const b = CLASS_BUDGETS[p.class];
    if (b) {
      if (Number.isFinite(p.targetTris) && p.targetTris > b.maxTris) errors.push(`${at}.targetTris: ${p.targetTris} is over the ${p.class} budget (${b.maxTris})`);
      if (Number.isFinite(p.texRes) && p.texRes > b.maxTex) errors.push(`${at}.texRes: ${p.texRes} is over the ${p.class} budget (${b.maxTex})`);
      if (Number.isFinite(p.asset?.tris) && p.asset.tris > b.maxTris) warnings.push(`${at}.asset.tris: imported mesh has ${p.asset.tris} triangles, over the ${p.class} budget (${b.maxTris}); remesh it`);
    }
    if (p.status === 'imported' && (!p.provenance || typeof p.provenance !== 'object' || !Object.keys(p.provenance).length)) errors.push(`${at}.provenance: an imported entry must record provenance`);
    if (p.method === 'image-to-3d' && !p.concept) errors.push(`${at}.concept: method image-to-3d needs a concept image`);
    if (p.source === 'meshy' && !['text-to-3d', 'image-to-3d'].includes(p.method)) errors.push(`${at}.method: a meshy entry uses text-to-3d or image-to-3d (got ${p.method})`);
    if (p.source !== 'meshy' && ['text-to-3d', 'image-to-3d'].includes(p.method)) warnings.push(`${at}.method: ${p.method} with source ${p.source}; props.plan only batches source "meshy"`);
    if (p.source === 'meshy' && typeof p.prompt === 'string') { const n = composePrompt(p, cat).length; if (n > PROMPT_MAX) errors.push(`${at}.prompt: ${n} characters with the style suffix and negative; Meshy takes at most ${PROMPT_MAX}`); }
    if (p.status === 'rejected' && !p.notes) warnings.push(`${at}.notes: say why it was rejected`);
  });
  const count = (key) => props.reduce((m, p) => { const v = p?.[key]; if (typeof v === 'string') m[v] = (m[v] || 0) + 1; return m; }, {});
  const districts = {}; for (const p of props) for (const d of Array.isArray(p?.district) ? p.district : []) districts[d] = (districts[d] || 0) + 1;
  return { errors, warnings, summary: { count: props.length, byClass: count('class'), byStatus: count('status'), bySource: count('source'), byDistrict: districts } };
}

/** The prompt actually sent to Meshy: prompt + style suffix (entry, else catalogue default) + ". Avoid: <negative>". */
export function composePrompt(p, cat = {}) {
  const style = p.style_suffix ?? cat.style_suffix, neg = p.negative ?? cat.negative;
  return `${p.prompt}${style ? `, ${style}` : ''}${neg ? `. Avoid: ${neg}` : ''}`;
}

// ---------------- planning ----------------
const ref = (step) => `{{${step}.task_id}}`;
/** Ordered Meshy MCP steps for one prop. Args use {{<step>.task_id}} placeholders the agent fills from earlier results. */
export function stepsFor(p, cat, aiModel = 'latest') {
  const prompt = composePrompt(p, cat), steps = [];
  const add = (key, tool, args, note) => steps.push({ step: steps.length + 1, key, tool, args, credits: creditsFor(tool, aiModel), ...(note ? { note } : {}) });
  if (p.method === 'image-to-3d') {
    add('generate', 'meshy_image_to_3d', { file_path: p.concept, ai_model: aiModel, should_texture: true, enable_pbr: true, target_formats: ['glb'] },
      'file_path is project-relative here: pass the absolute path to the tool. image_to_3d is textured already, so there is no refine step.');
  } else {
    add('generate', 'meshy_text_to_3d', { prompt, ai_model: aiModel, target_formats: ['glb'] });
    add('refine', 'meshy_text_to_3d_refine', { preview_task_id: ref('generate'), enable_pbr: true, target_formats: ['glb'] });
  }
  const textured = p.method === 'image-to-3d' ? 'generate' : 'refine';
  add('remesh', 'meshy_remesh', { input_task_id: ref(textured), topology: 'triangle', target_polycount: p.targetTris, target_formats: ['glb'] });
  add('resize', 'meshy_resize', { input_task_id: ref('remesh'), resize_height: p.realHeightM, origin_at: 'bottom' });
  add('download', 'meshy_download_model', { task_id: ref('resize'), task_type: 'resize', format: 'glb', parent_task_id: ref('generate') },
    'lands in meshy_output/<generate folder>/model.glb; record results[id] = {rootTaskId, taskIds} in this batch file for props.ingest');
  return { prompt, steps };
}

const withRetry = (base) => base + Math.ceil(base * RETRY_ALLOWANCE);
/** Select planned meshy entries and build the batch (no I/O). Throws BAD_INPUT-coded errors. */
export function planBatch(cat, { district, ids, aiModel = 'latest', maxCredits, n = 1, catalogPath } = {}) {
  const props = cat.props || [], skipped = [], idSet = ids ? new Set(ids) : null;
  if (idSet) for (const id of idSet) if (!props.some((p) => p.id === id)) throw Object.assign(new Error(`unknown prop id "${id}"`), { code: 'NOT_FOUND' });
  const picked = [];
  props.forEach((p, k) => {
    if (idSet && !idSet.has(p.id)) return;
    if (district && !(p.district || []).includes(district)) return;
    if (p.status !== 'planned') { skipped.push({ id: p.id, reason: `status ${p.status}` }); return; }
    if (p.source !== 'meshy') { skipped.push({ id: p.id, reason: `source ${p.source} (not generated with Meshy)` }); return; }
    picked.push({ p, k });
  });
  picked.sort((a, b) => CLASS_ORDER.indexOf(a.p.class) - CLASS_ORDER.indexOf(b.p.class) || a.k - b.k);
  const perTool = {}, out = picked.map(({ p }) => {
    const { prompt, steps } = stepsFor(p, cat, aiModel), base = steps.reduce((s, x) => s + x.credits, 0);
    for (const s of steps) perTool[s.tool] = (perTool[s.tool] || 0) + s.credits;
    return { id: p.id, class: p.class, method: p.method, prompt, ...(p.concept ? { concept: p.concept } : {}), targetTris: p.targetTris, texRes: p.texRes, realHeightM: p.realHeightM, credits: { base, withRetry: withRetry(base) }, steps };
  });
  const base = out.reduce((s, x) => s + x.credits.base, 0), retry = Math.ceil(base * RETRY_ALLOWANCE);
  const credits = { base, retry, total: base + retry, retryAllowance: RETRY_ALLOWANCE, maxCredits, aiModel, perTool };
  const batch = {
    schema: BATCH_SCHEMA_ID, batch: n, ...(catalogPath ? { catalog: catalogPath } : {}), ...(district ? { district } : {}), aiModel, credits,
    instructions: [
      'Run each prop\'s steps in order through the Meshy MCP server (tool names below; Claude Code shows them as mcp__meshy__<tool>). Every spending call asks for approval.',
      'Replace {{<step>.task_id}} with the task_id that step returned; poll meshy_get_task_status (free) until SUCCEEDED before the next step.',
      'Stop when spent credits approach credits.total; never exceed credits.maxCredits. Meshy keeps outputs about 3 days: download the same day.',
      'After each download, record results.<id> = {"rootTaskId": "<generate task id>", "taskIds": {"<step>": "<id>"}} in this file, then run props.ingest with this batch.',
    ],
    props: out, results: {},
  };
  return { batch, skipped };
}

// ---------------- format-preserving JSON patch ----------------
/** Parse JSON text into a node tree with character spans: {type, start, end, members:[{key, keyStart, value}], items:[node]}. */
export function parseSpans(text) {
  let i = 0;
  const ws = () => { while (i < text.length && ' \t\n\r'.includes(text[i])) i++; };
  const err = (m) => { throw Object.assign(new Error(`JSON parse error at ${i}: ${m}`), { code: 'BAD_INPUT' }); };
  const str = () => { const s = i; i++; while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1; if (text[i] !== '"') err('unterminated string'); i++; return { type: 'string', start: s, end: i, value: JSON.parse(text.slice(s, i)) }; };
  const value = () => {
    ws(); const s = i, c = text[i];
    if (c === '{') {
      i++; const members = []; ws();
      if (text[i] === '}') { i++; return { type: 'object', start: s, end: i, members }; }
      for (;;) { ws(); if (text[i] !== '"') err('expected key'); const k = str(); ws(); if (text[i] !== ':') err('expected :'); i++; const v = value(); members.push({ key: k.value, keyStart: k.start, value: v }); ws(); if (text[i] === ',') { i++; continue; } if (text[i] === '}') { i++; break; } err('expected , or }'); }
      return { type: 'object', start: s, end: i, members };
    }
    if (c === '[') {
      i++; const items = []; ws();
      if (text[i] === ']') { i++; return { type: 'array', start: s, end: i, items }; }
      for (;;) { items.push(value()); ws(); if (text[i] === ',') { i++; continue; } if (text[i] === ']') { i++; break; } err('expected , or ]'); }
      return { type: 'array', start: s, end: i, items };
    }
    if (c === '"') return str();
    const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 64)); if (!m) err('unexpected token');
    i += m[0].length; return { type: 'scalar', start: s, end: i };
  };
  const root = value(); ws(); if (i !== text.length) err('trailing data');
  return root;
}
const lineIndent = (text, pos) => { const ls = text.lastIndexOf('\n', pos - 1) + 1; return /^[ \t]*/.exec(text.slice(ls))[0]; };
/** One-line JSON with a space after : and , ({ "a": 1, "b": [1, 2] }) for compact single-line entries. */
export function inlineJSON(v) {
  if (Array.isArray(v)) return `[${v.map(inlineJSON).join(', ')}]`;
  if (v && typeof v === 'object') { const e = Object.entries(v).filter(([, x]) => x !== undefined); return e.length ? `{ ${e.map(([k, x]) => `${JSON.stringify(k)}: ${inlineJSON(x)}`).join(', ')} }` : '{}'; }
  return JSON.stringify(v);
}
function render(v, multiline, baseIndent, unit) {
  if (!multiline || v === null || typeof v !== 'object') return inlineJSON(v);
  return JSON.stringify(v, null, unit).split('\n').map((l, k) => (k ? baseIndent + l : l)).join('\n');
}
/**
 * Apply per-prop key changes to catalogue text: changes = Map(id -> {key: value}). Existing keys get their value replaced in place,
 * new keys are appended after the last member using the entry's own separator style. Everything else stays byte-identical.
 */
export function patchCatalogText(text, changes) {
  const root = parseSpans(text), propsNode = root.members?.find((m) => m.key === 'props')?.value;
  if (!propsNode || propsNode.type !== 'array') throw Object.assign(new Error('catalogue has no props array'), { code: 'BAD_INPUT' });
  const unitM = /\n([ \t]+)"/.exec(text), unit = unitM ? unitM[1] : '  ';
  const edits = [];
  for (const node of propsNode.items) {
    if (node.type !== 'object') continue;
    const idm = node.members.find((m) => m.key === 'id'); if (!idm || idm.value.type !== 'string' || !changes.has(idm.value.value)) continue;
    const ch = changes.get(idm.value.value), last = node.members[node.members.length - 1];
    const multi = text.slice(node.start, node.end).includes('\n');
    const prevEnd = node.members.length > 1 ? node.members[node.members.length - 2].value.end : null;
    const sep = prevEnd !== null ? text.slice(prevEnd, last.keyStart).replace(/^\s*,/, '') : (multi ? '\n' + lineIndent(text, last.keyStart) : ' ');
    const appended = [];
    for (const [key, val] of Object.entries(ch)) {
      const m = node.members.find((x) => x.key === key);
      if (m) {
        const old = text.slice(m.value.start, m.value.end), emptyBefore = (m.value.members || m.value.items || [1]).length === 0;
        const valMulti = old.includes('\n') || (multi && emptyBefore && val && typeof val === 'object' && Object.keys(val).length > 0);
        edits.push({ start: m.value.start, end: m.value.end, text: render(val, valMulti, lineIndent(text, m.keyStart), unit) });
      } else {
        const keyIndent = sep.includes('\n') ? sep.slice(sep.lastIndexOf('\n') + 1) : '';
        appended.push(`,${sep}${JSON.stringify(key)}: ${render(val, sep.includes('\n'), keyIndent, unit)}`);
      }
    }
    if (appended.length) edits.push({ start: last.value.end, end: last.value.end, text: appended.join('') });
  }
  edits.sort((a, b) => b.start - a.start);
  let out = text; for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}
