// ImageMagick discovery and invocation for textures.*. execFile only (no shell); every input file is read
// through an explicit coder prefix chosen from its extension, so a mislabelled file cannot pick a risky coder.
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { decodePng, decodePnm } from './png.mjs';

let cached;
/** {cmd, version, major} for `magick` (IM7) or `convert` (IM6), or null. $MAGICK overrides the binary. */
export function findMagick({ refresh = false } = {}) {
  if (cached !== undefined && !refresh) return cached;
  cached = null;
  for (const cmd of [process.env.MAGICK, 'magick', 'convert'].filter(Boolean)) {
    try {
      const v = execFileSync(cmd, ['-version'], { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'] });
      const m = v.match(/ImageMagick (\d+)\.(\d+)\.(\d+)(?:-(\d+))?/);
      if (m) { cached = { cmd, version: m[0].replace('ImageMagick ', ''), major: +m[1], hdri: /HDRI/.test(v), q: (v.match(/ Q(\d+)/) || [])[1] || null }; break; }
    } catch { /* try the next one */ }
  }
  return cached;
}

const CODERS = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.tga': 'tga', '.tif': 'tiff', '.tiff': 'tiff', '.bmp': 'bmp', '.webp': 'webp', '.exr': 'exr', '.ppm': 'ppm', '.pgm': 'pgm' };
export const IMAGE_EXTS = Object.keys(CODERS);
/** "png:/path/x.png"; throws for an extension we do not read. */
export function coded(file) {
  const c = CODERS[extname(file).toLowerCase()];
  if (!c) throw new Error(`unsupported image type: ${file} (use ${IMAGE_EXTS.join(' ')})`);
  return `${c}:${file}`;
}

// Resource caps applied to every call (16k pixels a side, bounded memory) and output settings that keep PNG
// bytes free of timestamps so that equal inputs give equal outputs.
export const LIMITS = ['-limit', 'width', '16384', '-limit', 'height', '16384', '-limit', 'memory', '1GiB', '-limit', 'disk', '4GiB'];
export const PNG_OUT = ['-strip', '-define', 'png:exclude-chunks=date,time,tIME', '-define', 'png:compression-level=9'];

/** Run ImageMagick with an argument array. Resolves {stdout: Buffer} or rejects with stderr in the message. */
export function magick(args, { timeoutMs = 300000, maxBuffer = 512 * 1024 * 1024 } = {}) {
  const im = findMagick();
  if (!im) return Promise.reject(Object.assign(new Error('ImageMagick not found (install it, or set $MAGICK to the magick/convert binary)'), { code: 'NO_MAGICK' }));
  return new Promise((done, reject) => execFile(im.cmd, [...LIMITS, ...args], { timeout: timeoutMs, maxBuffer, encoding: 'buffer', env: { ...process.env, MAGICK_THREAD_LIMIT: '1' } }, (err, stdout, stderr) => {
    if (err) return reject(new Error(`${im.cmd} failed: ${String(stderr || err.message).trim().split('\n').slice(-3).join(' ')}`));
    done({ stdout });
  }));
}

/** Width and height via `identify`-style format string (any format ImageMagick reads). */
export async function magickSize(file) {
  const { stdout } = await magick([coded(file) + '[0]', '-format', '%w %h', 'info:']);
  const [w, h] = String(stdout).trim().split(/\s+/).map(Number);
  return { width: w, height: h };
}

/**
 * Pixels of an image as 8-bit RGB (or gray with gray:true). PNGs are decoded in JS when possible; anything else
 * (or any resize) goes through ImageMagick as PPM/PGM. resize: {width, height, fill} -> exact size; fill crops to cover.
 */
export async function readPixels(file, { gray = false, resize = null } = {}) {
  if (!resize && /\.png$/i.test(file)) {
    try {
      const p = decodePng(readFileSync(file));
      return toChannels(p, gray ? 1 : 3);
    } catch { /* fall through to ImageMagick */ }
  }
  const args = [coded(file) + '[0]', '-auto-orient', '-colorspace', 'sRGB', '-alpha', 'off', '-depth', '8'];
  if (resize) {
    const g = `${resize.width}x${resize.height}`;
    args.push(...(resize.fill ? ['-resize', `${g}^`, '-gravity', 'center', '-extent', g] : ['-resize', `${g}!`]));
  }
  if (gray) args.push('-colorspace', 'Gray');
  args.push(gray ? 'pgm:-' : 'ppm:-');
  const { stdout } = await magick(args);
  return decodePnm(stdout);
}

/** Convert decoded pixels to 1 (luma) or 3 (RGB) channels; alpha is dropped. */
export function toChannels(p, want) {
  if (p.channels === want) return p;
  const n = p.width * p.height, out = new Uint8Array(n * want), c = p.channels;
  for (let i = 0; i < n; i++) {
    const r = p.data[i * c], g = c >= 3 ? p.data[i * c + 1] : r, b = c >= 3 ? p.data[i * c + 2] : r;
    if (want === 1) out[i] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    else { out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = b; }
  }
  return { width: p.width, height: p.height, channels: want, data: out };
}
