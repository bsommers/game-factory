// textures.* : CC0 PBR sets (fetch), procedural weathering variants (variant), checks (audit) and an experimental
// photo -> seamless PBR set (from-image). Paths are relative to `project` (default: the current directory).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { ok, fail } from '../registry.mjs';
import { fetchTextures, endpointsFromEnv, KNOWN_HOSTS } from './fetch.mjs';
import { makeVariants, KINDS, DEFAULTS as VARIANT_DEFAULTS } from './variant.mjs';
import { auditTextures } from './audit.mjs';
import { fromImage } from './from-image.mjs';
import { findMagick } from './magick.mjs';

export const PRESETS_DIR = fileURLToPath(new URL('./presets/', import.meta.url));
const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const NAME = '^[a-z0-9][a-z0-9_-]{0,63}$';
const project = { type: 'string', description: 'base dir for relative paths (default .)' };
const at = (i, p) => resolve(i.project || '.', p);
const sq = (o) => `'${JSON.stringify(o)}'`;

export function listPresets() {
  return existsSync(PRESETS_DIR) ? readdirSync(PRESETS_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() : [];
}
export function loadPreset(name) {
  if (!/^[a-z0-9-]+$/.test(name) || !listPresets().includes(name)) return null;
  return JSON.parse(readFileSync(join(PRESETS_DIR, `${name}.json`), 'utf8'));
}

const setSchema = obj({
  name: { type: 'string', pattern: NAME, description: 'local set name; files land in <out>/<name>/<name>_<map>.<ext>' },
  slugs: { type: 'array', minItems: 1, maxItems: 16, items: { type: 'string', pattern: '^((polyhaven|ambientcg):)?[A-Za-z0-9_-]{1,80}$' }, description: 'candidates in order; first with albedo+normal_gl+rough wins. Prefix polyhaven:/ambientcg: to override source' },
  source: { type: 'string', enum: ['polyhaven', 'ambientcg'], description: 'default polyhaven' },
  variants: { type: 'array', items: { type: 'string', enum: KINDS }, description: 'informational (presets): which textures.variant kinds suit this set' },
  note: { type: 'string' },
}, ['name', 'slugs']);

export function registerTextures(r) {
  r.register({ name: 'textures.fetch', summary: `Fetch CC0 PBR texture sets from Poly Haven or ambientCG into <out>/<name>/<name>_{albedo,normal_gl,rough,ao,height}.<ext> with MANIFEST.json (licence CC0, source URL, slug used, sha256 per file, failed[]). Several fallback slugs per set; idempotent (sets already on disk with matching hashes are reused). Network only to ${KNOWN_HOSTS.join(', ')}. Presets: ${listPresets().join(', ') || 'none'}.`,
    inputSchema: obj({
      sets: { type: 'array', minItems: 1, maxItems: 64, items: setSchema, description: 'texture sets to fetch (or use preset)' },
      preset: { type: 'string', pattern: '^[a-z0-9-]+$', description: 'named set list from factory-core/textures/presets (e.g. victorian-london)' },
      only: { type: 'array', items: { type: 'string', pattern: NAME }, description: 'with preset: fetch only these set names' },
      res: { type: 'string', enum: ['1k', '2k', '4k', '8k'], description: 'default 2k (or the preset res); falls back to lower, then higher, per map' },
      out: { type: 'string', description: 'output dir (default assets/textures)' },
      dryRun: { type: 'boolean', description: 'resolve slugs through the APIs and report what would be downloaded; writes nothing' },
      force: { type: 'boolean', description: 're-download sets that are already on disk' },
      project,
    }), outputSchema: out,
    handler: async (i) => {
      let sets = i.sets, res = i.res;
      if (i.preset) {
        const p = loadPreset(i.preset); if (!p) return fail('NOT_FOUND', `no preset "${i.preset}"`, { presets: listPresets() });
        sets = [...(p.sets || []), ...(i.sets || [])]; res = res || p.res;
        if (i.only) { const miss = i.only.filter((n) => !sets.some((s) => s.name === n)); if (miss.length) return fail('NOT_FOUND', `not in preset: ${miss.join(', ')}`); sets = sets.filter((s) => i.only.includes(s.name)); }
      }
      if (!sets?.length) return fail('BAD_INPUT', 'pass sets or preset');
      const dup = sets.map((s) => s.name).filter((n, k, a) => a.indexOf(n) !== k); if (dup.length) return fail('BAD_INPUT', `duplicate set names: ${[...new Set(dup)].join(', ')}`);
      let endpoints; try { endpoints = endpointsFromEnv(); } catch (e) { return fail('BAD_INPUT', e.message); }
      const dest = at(i, i.out || 'assets/textures');
      const rep = await fetchTextures({ sets, res: res || '2k', out: dest, dryRun: !!i.dryRun, force: !!i.force }, { endpoints });
      const next = [];
      if (rep.failed.length) next.push(`add fallback slugs for: ${rep.failed.map((f) => f.name).join(', ')} (see failed[].tried)`);
      if (!i.dryRun && (rep.fetched.length || rep.reused.length)) {
        next.push(`bin/factory call textures.audit ${sq({ manifest: rep.manifest })}`);
        const first = rep.fetched[0]?.name || rep.reused[0];
        next.push(`bin/factory call textures.variant ${sq({ set: join(dest, first), kinds: ['wet', 'grime'], out: join(dest, first, 'variants') })}`);
      }
      if (!rep.dryRun && !rep.fetched.length && !rep.reused.length) return fail('TASK_FAILED', 'no set could be fetched', rep, next);
      return ok(rep, next);
    } });

  r.register({ name: 'textures.variant', summary: 'Bake procedural weathering variants of a PBR set with ImageMagick: wet (darker albedo, roughness drop), soot (vertical streak multiply mask), grime (AO-weighted cavity darkening), damp (rising-damp gradient up to ~1 m). Seeded and deterministic: same inputs + same ImageMagick build = same bytes. Writes <out>/<name>_<kind>_{albedo,rough,mask}.png and VARIANTS.json.',
    inputSchema: obj({
      set: { type: 'string', description: 'directory holding the set (<name>_albedo.* plus optional _rough/_ao/_height)' },
      name: { type: 'string', pattern: NAME, description: 'set name when the directory holds several sets' },
      kinds: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', enum: KINDS } },
      out: { type: 'string', description: 'output dir (default <set>/variants)' },
      params: { type: 'object', description: `optional overrides: {seed, wet:{darken,pow,saturation,roughScale,roughFloor}, soot:{strength,streakCoverage,topBias}, damp:{heightMeters,tileMeters,strength,roughDrop}, grime:{strength,gamma}}. Defaults: ${JSON.stringify(VARIANT_DEFAULTS)}`,
        additionalProperties: false, properties: {
          seed: { type: 'integer', minimum: 0, maximum: 2147483647 },
          wet: obj({ darken: { type: 'number', minimum: 0, maximum: 1 }, pow: { type: 'number', minimum: 0.5, maximum: 3 }, saturation: { type: 'number', minimum: 0, maximum: 200 }, roughScale: { type: 'number', minimum: 0, maximum: 1 }, roughFloor: { type: 'number', minimum: 0, maximum: 1 } }),
          soot: obj({ strength: { type: 'number', minimum: 0, maximum: 1 }, streakCoverage: { type: 'number', minimum: 0, maximum: 1 }, topBias: { type: 'number', minimum: 0, maximum: 1 } }),
          damp: obj({ heightMeters: { type: 'number', minimum: 0, maximum: 100 }, tileMeters: { type: 'number', minimum: 0.01, maximum: 100 }, strength: { type: 'number', minimum: 0, maximum: 1 }, roughDrop: { type: 'number', minimum: 0, maximum: 1 } }),
          grime: obj({ strength: { type: 'number', minimum: 0, maximum: 1 }, gamma: { type: 'number', minimum: 0.1, maximum: 8 } }),
        } },
      overwrite: { type: 'boolean' },
      project,
    }, ['set', 'kinds']), outputSchema: out,
    handler: async (i) => {
      const dir = at(i, i.set);
      if (!existsSync(dir) || !statSync(dir).isDirectory()) return fail('NOT_FOUND', `set directory not found: ${dir}`);
      const dup = i.kinds.filter((k, n, a) => a.indexOf(k) !== n); if (dup.length) return fail('BAD_INPUT', `duplicate kinds: ${dup.join(', ')}`);
      const dest = at(i, i.out || join(i.set, 'variants'));
      const rep = await makeVariants({ dir, name: i.name, kinds: i.kinds, out: dest, params: i.params, overwrite: !!i.overwrite }).catch((e) => ({ error: { code: 'TASK_FAILED', message: e.message } }));
      if (rep.error) return fail(rep.error.code, rep.error.message);
      return ok(rep, [`bin/factory call textures.audit ${sq({ dir: dest })}`, 'Godot: blend base and variant albedo/roughness by a global wetness uniform or a vertex-colour mask; use _mask.png as a decal/detail mask', ...rep.warnings]);
    } });

  r.register({ name: 'textures.audit', summary: 'Audit a texture folder or MANIFEST.json: resolution budgets (2k target, 4k max), power-of-two sizes, missing maps (albedo/normal/rough; variants exempt), licence recorded in a MANIFEST.json, maps of mismatched size, and the normal convention (DirectX vs OpenGL guessed from a green-channel derivative statistic; reported as a warning). Fails with TASK_FAILED when there are errors.',
    inputSchema: obj({
      dir: { type: 'string', description: 'texture folder (scanned recursively, 5 levels)' },
      manifest: { type: 'string', description: 'a MANIFEST.json; its folder is audited' },
      budgets: obj({ targetSize: { type: 'integer', minimum: 1 }, maxSize: { type: 'integer', minimum: 1 }, requirePowerOfTwo: { type: 'boolean' }, requiredMaps: { type: 'array', items: { type: 'string', enum: ['albedo', 'normal', 'rough', 'ao', 'height', 'metal'] } }, maxBytesPerSet: { type: 'integer', minimum: 1 }, normalMinConfidence: { type: 'number', minimum: 0, maximum: 1 } }),
      project,
    }), outputSchema: out,
    handler: async (i) => {
      if (!i.dir === !i.manifest) return fail('BAD_INPUT', 'pass exactly one of dir or manifest');
      const p = at(i, i.dir || i.manifest);
      if (!existsSync(p)) return fail('NOT_FOUND', `not found: ${p}`);
      if (i.dir && !statSync(p).isDirectory()) return fail('BAD_INPUT', `${p} is not a directory`);
      const rep = await auditTextures({ dir: i.dir ? p : undefined, manifest: i.manifest ? p : undefined, budgets: i.budgets });
      const next = rep.findings.filter((f) => f.level !== 'info').slice(0, 10).map((f) => `${f.level}: ${f.set || ''} ${f.check}: ${f.message}`.replace(/\s+/g, ' '));
      if (!findMagick()) next.push('ImageMagick not found: JPEG normal maps are not checked for convention');
      return rep.summary.pass ? ok(rep, next) : fail('TASK_FAILED', `${rep.summary.errors} error(s) in ${rep.summary.sets} set(s)`, rep, next);
    } });

  r.register({ name: 'textures.from-image', summary: 'EXPERIMENTAL. Turn one photo or generated image into a seamless PBR set: centre crop to a power-of-two square, offset-and-blend tiling (per axis), normal_gl from a Sobel of the luma height, AO and roughness estimates. Writes <out>/<name>_{albedo,normal_gl,rough,ao,height}.png and <name>_FROM-IMAGE.json (seam scores before/after). Needs ImageMagick to decode anything but a PNG already at the target size.',
    inputSchema: obj({
      image: { type: 'string', description: 'source image (png, jpg, tga, tiff, webp, bmp)' },
      out: { type: 'string', description: 'output dir' },
      name: { type: 'string', pattern: NAME, description: 'set name (default: image file name)' },
      size: { type: 'integer', enum: [64, 128, 256, 512, 1024, 2048, 4096], description: 'output size (default 1024)' },
      tileable: { type: 'boolean', description: 'make it seamless (default true); false = the image already tiles' },
      blend: { type: 'number', minimum: 0.05, maximum: 1, description: 'blend ramp width as a fraction of the half tile (default 0.5)' },
      normalStrength: { type: 'number', minimum: 0.1, maximum: 20, description: 'default 2' },
      overwrite: { type: 'boolean' },
      project,
    }, ['image', 'out']), outputSchema: out,
    handler: async (i) => {
      const image = at(i, i.image);
      if (!existsSync(image) || !statSync(image).isFile()) return fail('NOT_FOUND', `image not found: ${image}`);
      const name = i.name || image.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_-]/g, '_').replace(/^[^a-z0-9]+/, '').slice(0, 64) || 'image';
      const dest = at(i, i.out);
      const rep = await fromImage({ image, out: dest, name, size: i.size, tileable: i.tileable, blend: i.blend, normalStrength: i.normalStrength, overwrite: !!i.overwrite }).catch((e) => ({ error: { code: 'TASK_FAILED', message: e.message } }));
      if (rep.error) return fail(rep.error.code, rep.error.message);
      return ok({ out: dest, name, ...rep }, [`bin/factory call textures.audit ${sq({ dir: dest })}`, 'experimental: check the tile in-engine at 5 m and 40 m; record the source licence in a MANIFEST.json entry']);
    } });
  return r;
}
