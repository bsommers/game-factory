// A kit says what each backdrop (or theme) is and what may be put on it. Whatever is painted into the art is "tied": the
// forge adds it, and a draft cannot bring its own, so nobody can be sent to walk on painted water.
//   createKit({ entries, tied, free, schema, field, repeat, features, props, tile, mirror, adjust })
//   entries   { key: { max?, open?: [[x0,x1]], tied: { field: value }, <feature>: false, ...anything } }
//   tied      field names the art decides; free: field names a draft may set; schema: the full level schema
//   field     which level field picks the entry; repeat: the field counting tiles; features: fields an entry may forbid
//   props     { field, read(item) -> { name, x } }, held to the entry's open spans (no `open` = anywhere)
//   adjust    (def, entry, draft) -> def, for what the game derives from a draft
import { checkShape } from './shape.mjs';

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

export function createKit({ entries, tied = [], free, schema, field = 'bg', repeat = 'tiles', features = [], props, tile, mirror = true, adjust = (def) => def }) {
  if (!entries || !Object.keys(entries).length) throw new TypeError('kit.entries is empty');
  if (!free?.includes(field)) throw new TypeError(`kit.free must include "${field}"`);
  if (free.some((f) => tied.includes(f))) throw new TypeError('a field cannot be both free and tied');
  if (props && !tile && Object.values(entries).some((e) => e.open)) throw new TypeError('open spans need the tile width');
  const draftSchema = {
    ...(schema.$schema && { $schema: schema.$schema }), title: 'Level draft', type: 'object', additionalProperties: false, required: (schema.required ?? []).filter((k) => free.includes(k)),
    properties: { ...pick(schema.properties, free), [field]: { type: 'string', enum: Object.keys(entries) }, notes: { type: 'string', maxLength: 600, description: 'Anything asked for that could not be done with these parts, and choices worth telling the author' } },
  };
  if (!draftSchema.required.includes(field)) draftSchema.required.push(field);

  /** Draft -> full level, or the reasons it cannot be one. */
  function finishDraft(draft, origin = {}) {
    const errors = checkShape(draft, draftSchema, 'draft'); if (errors.length) return { def: null, errors };
    const { notes, ...d } = draft, entry = entries[d[field]];
    const def = adjust({ ...d, ...structuredClone(entry.tied ?? {}), origin: { ...origin, ...(notes && { notes }) } }, entry, draft);
    return { def, errors: [] };
  }

  /** Does a level respect its art? */
  function issues(def) {
    const key = def[field], out = [], bad = (code, msg, x) => out.push({ level: 'error', code, ...(x !== undefined && { x }), msg });
    if (!Object.hasOwn(entries, key)) return [{ level: 'error', code: 'unknown-backdrop', msg: `${field} "${key}" does not exist; use one of: ${Object.keys(entries).join(', ')}` }];
    const k = entries[key];
    for (const f of tied) if (JSON.stringify(def[f]) !== JSON.stringify(k.tied?.[f])) bad('off-the-art', `${f} must be the one painted in "${key}"; leave it to the forge`);
    const tiles = def[repeat] ?? 1;
    if (tiles > (k.max ?? Infinity)) bad('repeats-too-much', `"${key}" may be at most ${k.max} tiles wide, or its landmarks repeat`);
    for (const f of features) if (k[f] === false && def[f]?.length) bad(`no-${f}-here`, `${f} does not suit what is painted in "${key}"`);
    if (props && k.open) {
      const spans = Array.from({ length: tiles }, (_, i) => k.open.map(([a, b]) => (mirror && i % 2 ? [(i + 1) * tile - b, (i + 1) * tile - a] : [i * tile + a, i * tile + b]))).flat();
      for (const item of def[props.field] ?? []) {
        const { name, x } = props.read(item);
        if (!spans.some(([a, b]) => x >= a && x <= b)) bad('covers-the-art', `${name} at x=${x} would cover something painted; ${spans.length ? `free spans here: ${spans.map((s) => s.join(' to ')).join(', ')}` : 'this art has no room for props'}`, x);
      }
    }
    return out;
  }
  return { entries, draftSchema, finishDraft, issues };
}
