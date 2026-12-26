// The JSON Schema subset a level format uses, and what Claude Code's --json-schema will take.
// factory-core/schema.mjs is not reused: it has no prefixItems, and these messages have to say how to fix a level.
const isObject = (v) => v !== null && typeof v === 'object';
const kind = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/** Check a value against type, enum, pattern, lengths, minimum, maximum, items, prefixItems, required and properties
 *  (unknown properties are always refused). Returns messages that start with the path. */
export function checkShape(v, s, at = 'level') {
  const bad = [], want = s.type === 'integer' ? 'number' : s.type;
  if (want && kind(v) !== want) return [`${at} must be ${s.type}, not ${kind(v)}`];
  if (s.enum && !s.enum.includes(v)) bad.push(`${at} ${JSON.stringify(v)} must be one of: ${s.enum.join(', ')}`);
  if (want === 'number') {
    if (!Number.isFinite(v) || (s.type === 'integer' && !Number.isInteger(v))) bad.push(`${at} must be a finite ${s.type}`);
    if (v < s.minimum || v > s.maximum) bad.push(`${at} is ${v}; allowed ${s.minimum} to ${s.maximum}`);
  } else if (want === 'string') {
    if (s.pattern && !new RegExp(s.pattern).test(v)) bad.push(`${at} "${v}" must match ${s.pattern}`);
    if (v.length < (s.minLength ?? 0) || v.length > (s.maxLength ?? Infinity)) bad.push(`${at} is ${v.length} characters long; allowed ${s.minLength ?? 0} to ${s.maxLength ?? 'any'}`);
  } else if (want === 'array') {
    if (v.length < (s.minItems ?? 0) || v.length > (s.maxItems ?? Infinity)) bad.push(`${at} has ${v.length} items; needs ${s.minItems ?? 0}${s.maxItems === s.minItems ? '' : ' or more'}`);
    v.forEach((e, i) => { const t = s.prefixItems?.[i] ?? s.items; if (t) bad.push(...checkShape(e, t, `${at}[${i}]`)); });
  } else if (want === 'object' && s.properties) {
    for (const k of s.required ?? []) if (!Object.hasOwn(v, k)) bad.push(`${at}.${k} is missing`);
    for (const [k, e] of Object.entries(v)) if (Object.hasOwn(s.properties, k)) bad.push(...checkShape(e, s.properties[k], `${at}.${k}`)); else bad.push(`${at}.${k} is not a known field`);
  }
  return bad;
}

/** Claude Code refuses $schema and prefixItems, so fixed lists go as a description. The checker still uses the full format. */
export function plainSchema(s) {
  if (Array.isArray(s)) return s.map(plainSchema);
  if (!isObject(s)) return s;
  const { $schema, prefixItems, ...rest } = s, out = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, plainSchema(v)]));
  if (prefixItems) {
    const parts = prefixItems.map((p) => (p.type === 'number' ? `number ${p.minimum} to ${p.maximum}` : `${p.type}${p.pattern ? ` like ${p.pattern}` : ''}`));
    out.description = [s.description, `exactly [${parts.join(', ')}]`].filter(Boolean).join('; ');
  }
  return out;
}
