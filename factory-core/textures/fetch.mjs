// textures.fetch: CC0 PBR sets from Poly Haven or ambientCG -> <out>/<name>/<name>_{albedo,normal_gl,rough,ao,height}.<ext>
// plus <out>/MANIFEST.json (licence, source URL, slug used, sha256 per file, failed[]). Network goes only to the known
// hosts below; a loopback API override (env) exists for offline tests. Redirects are followed by hand and re-checked.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

export const KNOWN_HOSTS = ['api.polyhaven.com', 'dl.polyhaven.org', 'ambientcg.com', 'acg-download.struffelproductions.com'];
export const DEFAULT_ENDPOINTS = { polyhaven: 'https://api.polyhaven.com', ambientcg: 'https://ambientcg.com' };
export const MAPS = ['albedo', 'normal_gl', 'rough', 'ao', 'height'];
export const REQUIRED_MAPS = ['albedo', 'normal_gl', 'rough'];
const PH_KEYS = { albedo: 'Diffuse', normal_gl: 'nor_gl', rough: 'Rough', ao: 'AO', height: 'Displacement' };
const AC_SUFFIX = { Color: 'albedo', NormalGL: 'normal_gl', Roughness: 'rough', AmbientOcclusion: 'ao', Displacement: 'height' };
const RES_ORDER = ['1k', '2k', '4k', '8k'];
const UA = 'game-factory-textures/1.0';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_FILE = 512 * 1024 * 1024, MAX_JSON = 32 * 1024 * 1024;

/** Endpoints from env overrides (GF_TEXTURES_POLYHAVEN_API / GF_TEXTURES_AMBIENTCG_API); only loopback URLs are accepted. */
export function endpointsFromEnv(env = process.env) {
  const e = { ...DEFAULT_ENDPOINTS };
  for (const [k, v] of [['polyhaven', env.GF_TEXTURES_POLYHAVEN_API], ['ambientcg', env.GF_TEXTURES_AMBIENTCG_API]]) {
    if (!v) continue;
    const u = new URL(v);
    if (!LOOPBACK.has(u.hostname)) throw new Error(`${k} API override must be a loopback URL (tests only), got ${u.hostname}`);
    e[k] = v.replace(/\/$/, '');
  }
  return e;
}

function allowFor(endpoints) {
  const extra = Object.values(endpoints).map((v) => new URL(v)).filter((u) => LOOPBACK.has(u.hostname)).map((u) => u.host);
  return (url) => {
    const u = new URL(url);
    if (u.protocol === 'https:' && KNOWN_HOSTS.includes(u.hostname)) return true;
    return extra.includes(u.host) && (u.protocol === 'http:' || u.protocol === 'https:');
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** GET with an allowlist re-checked on every redirect hop, a byte cap and retries on network errors / 5xx. */
export async function httpGet(url, { allow, maxBytes = MAX_FILE, tries = 3, backoffMs = 800 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      let cur = url;
      for (let hop = 0; hop < 6; hop++) {
        if (!allow(cur)) throw Object.assign(new Error(`host not allowed: ${new URL(cur).host}`), { fatal: true });
        const r = await fetch(cur, { headers: { 'User-Agent': UA }, redirect: 'manual' });
        if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { cur = new URL(r.headers.get('location'), cur).href; await r.body?.cancel(); continue; }
        if (!r.ok) { await r.body?.cancel(); throw Object.assign(new Error(`HTTP ${r.status} ${cur}`), { fatal: r.status < 500 }); }
        const len = +r.headers.get('content-length');
        if (len > maxBytes) { await r.body?.cancel(); throw Object.assign(new Error(`${cur} is ${len} bytes (cap ${maxBytes})`), { fatal: true }); }
        const parts = []; let n = 0;
        for await (const c of r.body) { n += c.length; if (n > maxBytes) throw Object.assign(new Error(`${cur} exceeds ${maxBytes} bytes`), { fatal: true }); parts.push(c); }
        const buf = Buffer.concat(parts);
        if (!buf.length) throw new Error(`empty body ${cur}`);
        return { buf, url: cur };
      }
      throw Object.assign(new Error(`too many redirects from ${url}`), { fatal: true });
    } catch (e) {
      if (e.fatal || attempt >= tries) throw e;
      await sleep(backoffMs * attempt);
    }
  }
}
const getJson = async (url, o) => JSON.parse((await httpGet(url, { ...o, maxBytes: MAX_JSON })).buf.toString('utf8'));

/** Entries of a (non-zip64) zip archive whose names match `want`, inflated with a per-entry size cap. */
export function unzipEntries(buf, want, { maxEntry = MAX_FILE } = {}) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip (no end of central directory)');
  const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16); const out = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip central directory');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    if (!want(name)) continue;
    if (csize === 0xffffffff || usize > maxEntry) throw new Error(`zip entry ${name} too large`);
    if (buf.readUInt32LE(lho) !== 0x04034b50) throw new Error('bad zip local header');
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28), raw = buf.subarray(start, start + csize);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw, { maxOutputLength: Math.max(1, usize) }) : null;
    if (!data) throw new Error(`zip entry ${name}: unsupported compression ${method}`);
    out.push({ name, data });
  }
  return out;
}

const resTry = (res) => [res, ...RES_ORDER.slice(0, RES_ORDER.indexOf(res)).reverse(), ...RES_ORDER.slice(RES_ORDER.indexOf(res) + 1)];
const extOf = (u) => (u.match(/\.(jpe?g|png|exr)(?:$|\?)/i) || [, 'jpg'])[1].toLowerCase().replace('jpeg', 'jpg');

/** Poly Haven: pick per map the requested res (then lower, then higher), jpg before png. */
async function resolvePolyhaven(slug, res, ctx) {
  const files = await getJson(`${ctx.endpoints.polyhaven}/files/${encodeURIComponent(slug)}`, ctx.net);
  const maps = {};
  for (const m of MAPS) {
    const byRes = files?.[PH_KEYS[m]];
    const r = byRes && resTry(res).find((x) => byRes[x]?.jpg || byRes[x]?.png);
    if (r) { const f = byRes[r].jpg || byRes[r].png; maps[m] = { url: f.url, md5: f.md5 || null, res: r }; }
  }
  return { maps, sourceUrl: `https://polyhaven.com/a/${slug}` };
}

/** ambientCG: one zip per resolution; maps are extracted from it in memory. */
async function resolveAmbientcg(slug, res, ctx) {
  const j = await getJson(`${ctx.endpoints.ambientcg}/api/v2/full_json?id=${encodeURIComponent(slug)}&include=downloadData`, ctx.net);
  const a = (j.foundAssets || []).find((x) => String(x.assetId).toLowerCase() === slug.toLowerCase());
  if (!a) return { maps: {}, sourceUrl: null, error: 'not found' };
  const dl = a.downloadFolders?.default?.downloadFiletypeCategories?.zip?.downloads || [];
  let pick = null;
  for (const r of resTry(res)) { pick = dl.find((d) => d.attribute === `${r.toUpperCase()}-JPG`) || dl.find((d) => d.attribute === `${r.toUpperCase()}-PNG`); if (pick) { pick = { ...pick, res: r }; break; } }
  return { zip: pick && { url: pick.fullDownloadPath || pick.downloadLink, res: pick.res }, maps: {}, sourceUrl: `https://ambientcg.com/view?id=${a.assetId}`, assetId: a.assetId };
}

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const md5 = (b) => createHash('md5').update(b).digest('hex');
const parseSlug = (s, source) => { const m = /^(polyhaven|ambientcg):(.+)$/.exec(s); return m ? { source: m[1], slug: m[2] } : { source, slug: s }; };

/** Try a set's slugs in order; the first one that yields albedo+normal_gl+rough wins. */
async function fetchSet(set, o, ctx) {
  const tried = [];
  for (const raw of set.slugs) {
    const { source, slug } = parseSlug(raw, set.source || 'polyhaven');
    try {
      let files = {}, sourceUrl, plan;
      if (source === 'polyhaven') {
        const r = await resolvePolyhaven(slug, o.res, ctx); sourceUrl = r.sourceUrl;
        const miss = REQUIRED_MAPS.filter((m) => !r.maps[m]);
        if (miss.length) { tried.push({ source, slug, reason: `missing ${miss.join(',')}` }); continue; }
        plan = Object.entries(r.maps).map(([map, f]) => ({ map, url: f.url, res: f.res, ext: extOf(f.url) }));
        const off = plan.filter((p) => !ctx.net.allow(p.url));
        if (off.length) { tried.push({ source, slug, reason: `host not allowed: ${new URL(off[0].url).host}` }); continue; }
        if (!o.dryRun) for (const p of plan) {
          const { buf } = await httpGet(p.url, ctx.net);
          const f = r.maps[p.map];
          if (f.md5 && md5(buf) !== f.md5) throw new Error(`md5 mismatch ${p.url}`);
          files[p.map] = buf;
        }
      } else if (source === 'ambientcg') {
        const r = await resolveAmbientcg(slug, o.res, ctx); sourceUrl = r.sourceUrl;
        if (!r.zip) { tried.push({ source, slug, reason: r.error || 'no JPG/PNG zip' }); continue; }
        plan = [{ map: 'zip', url: r.zip.url, res: r.zip.res }];
        if (!o.dryRun) {
          const { buf } = await httpGet(r.zip.url, ctx.net);
          const ents = unzipEntries(buf, (n) => /_(Color|NormalGL|Roughness|AmbientOcclusion|Displacement)\.(jpe?g|png)$/i.test(n));
          for (const e of ents) { const m = e.name.match(/_(Color|NormalGL|Roughness|AmbientOcclusion|Displacement)\.(jpe?g|png)$/i); files[AC_SUFFIX[m[1]]] = Object.assign(e.data, { ext: m[2].toLowerCase().replace('jpeg', 'jpg') }); }
          const miss = REQUIRED_MAPS.filter((m) => !files[m]);
          if (miss.length) { tried.push({ source, slug, reason: `zip lacks ${miss.join(',')}` }); continue; }
          plan = Object.keys(files).map((map) => ({ map, url: r.zip.url, res: r.zip.res, ext: files[map].ext }));
        }
      } else { tried.push({ source, slug, reason: `unknown source ${source}` }); continue; }
      return { slug, source, sourceUrl, plan, files, tried };
    } catch (e) { tried.push({ source, slug, reason: e.message }); }
  }
  return { failed: true, tried };
}

function loadManifest(p) {
  try { const m = JSON.parse(readFileSync(p, 'utf8')); return { entries: Array.isArray(m.entries) ? m.entries : [], failed: Array.isArray(m.failed) ? m.failed : [] }; } catch { return { entries: [], failed: [] }; }
}
const fileOk = (out, f) => { const p = join(out, f.file); return existsSync(p) && sha256(readFileSync(p)) === f.sha256; };
const writeAtomic = (p, buf) => { mkdirSync(dirname(p), { recursive: true }); const t = `${p}.part`; writeFileSync(t, buf); renameSync(t, p); };

/**
 * Fetch sets into `out`. o = {sets:[{name, slugs, source}], res, out (absolute), dryRun, force}; ctx.endpoints optional.
 * Returns {out, manifest, fetched, reused, failed, planned}. Never throws for a single bad set.
 */
export async function fetchTextures(o, ctx = {}) {
  const endpoints = ctx.endpoints || endpointsFromEnv();
  const c = { endpoints, net: { allow: allowFor(endpoints), tries: ctx.tries ?? 3, backoffMs: ctx.backoffMs ?? 800 } };
  const res = o.res || '2k', out = o.out, mpath = join(out, 'MANIFEST.json');
  const prev = loadManifest(mpath), keep = new Map(prev.entries.map((e) => [e.name, e]));
  const fetched = [], reused = [], failed = [], planned = [];
  for (const set of o.sets) {
    const old = keep.get(set.name);
    if (!o.force && !o.dryRun && old && old.res === res && old.files?.length && old.files.every((f) => fileOk(out, f))) { reused.push(set.name); continue; }
    const r = await fetchSet(set, { res, dryRun: o.dryRun }, c);
    if (r.failed) { failed.push({ name: set.name, tried: r.tried }); continue; }
    if (o.dryRun) { planned.push({ name: set.name, source: r.source, slug: r.slug, sourceUrl: r.sourceUrl, downloads: r.plan.map((p) => ({ map: p.map, url: p.url, res: p.res })) }); continue; }
    const files = [];
    for (const map of MAPS) {
      const buf = r.files[map]; if (!buf) continue;
      const ext = buf.ext || r.plan.find((p) => p.map === map)?.ext || 'jpg', rel = `${set.name}/${set.name}_${map}.${ext}`;
      writeAtomic(join(out, rel), buf);
      files.push({ map, file: rel, url: r.plan.find((p) => p.map === map)?.url, bytes: buf.length, sha256: sha256(buf) });
    }
    keep.set(set.name, { name: set.name, source: r.source, slug: r.slug, sourceUrl: r.sourceUrl, license: 'CC0', res, files, ...(r.tried.length ? { skipped: r.tried } : {}) });
    fetched.push({ name: set.name, source: r.source, slug: r.slug });
  }
  const done = new Set([...fetched.map((f) => f.name), ...reused]);
  const manifest = {
    license: 'CC0', generated_by: 'textures.fetch', note: 'Poly Haven and ambientCG assets are CC0 (public domain); sourceUrl records where each set came from.',
    entries: [...keep.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    failed: [...prev.failed.filter((f) => !done.has(f.name) && !failed.some((x) => x.name === f.name)), ...failed].sort((a, b) => (a.name < b.name ? -1 : 1)),
  };
  if (!o.dryRun) writeAtomic(mpath, JSON.stringify(manifest, null, 2) + '\n');
  return { out, manifest: o.dryRun ? null : mpath, res, fetched, reused, failed, planned, dryRun: !!o.dryRun };
}
