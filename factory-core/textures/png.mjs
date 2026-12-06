// Pure-JS image helpers for textures.*: PNG encode (gray/RGB/RGBA 8-bit), PNG decode (8-bit, non-interlaced),
// and header-only size probes for PNG and JPEG. Zero deps; deterministic for a given Node zlib.
import { deflateSync, inflateSync, crc32 } from 'node:zlib';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const COLOR_TYPE = { 1: 0, 2: 4, 3: 2, 4: 6 }; // channels -> PNG colour type
const CHANNELS = { 0: 1, 4: 2, 2: 3, 6: 4 }; // PNG colour type -> channels (palette not supported)
export const MAX_PIXELS = 64 * 1024 * 1024; // refuse to decode anything bigger (8k x 8k)

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

/** Encode {width, height, channels (1|3|4), data: Uint8Array} as PNG. No timestamps, so equal pixels give equal bytes. */
export function encodePng({ width, height, channels, data }) {
  const ct = COLOR_TYPE[channels];
  if (ct === undefined) throw new Error(`unsupported channel count ${channels}`);
  const stride = width * channels, raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = ct;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };

/** Decode an 8-bit non-interlaced gray/gray-alpha/RGB/RGBA PNG. Throws on anything else (caller falls back to ImageMagick). */
export function decodePng(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG');
  let off = 8, width = 0, height = 0, depth = 0, ct = 0, interlace = 0; const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('latin1', off + 4, off + 8), body = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]; ct = body[9]; interlace = body[12]; }
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const channels = CHANNELS[ct];
  if (depth !== 8 || !channels || interlace) throw new Error(`unsupported PNG (depth ${depth}, colour type ${ct}, interlace ${interlace})`);
  if (!width || !height || width * height > MAX_PIXELS) throw new Error(`PNG size ${width}x${height} out of range`);
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: (width * channels + 1) * height + 1 });
  const stride = width * channels, out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[dst + x - channels] : 0, b = y ? out[dst - stride + x] : 0, c = y && x >= channels ? out[dst - stride + x - channels] : 0;
      const v = raw[src + x];
      out[dst + x] = f === 0 ? v : f === 1 ? v + a : f === 2 ? v + b : f === 3 ? v + ((a + b) >> 1) : f === 4 ? v + paeth(a, b, c) : (() => { throw new Error(`bad PNG filter ${f}`); })();
    }
  }
  return { width, height, channels, data: out };
}

/** Width/height from a PNG or JPEG header, or null. Reads no pixel data. */
export function imageSize(buf) {
  if (buf.length >= 24 && buf.subarray(0, 8).equals(SIG)) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: 'png' };
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let off = 2;
    while (off + 9 < buf.length) {
      if (buf[off] !== 0xff) { off++; continue; }
      const m = buf[off + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { off += 2; continue; }
      const len = buf.readUInt16BE(off + 2);
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: buf.readUInt16BE(off + 7), height: buf.readUInt16BE(off + 5), format: 'jpeg' };
      off += 2 + len;
    }
  }
  return null;
}

/** Parse binary PPM (P6) / PGM (P5) output from ImageMagick. */
export function decodePnm(buf) {
  let off = 0; const tok = [];
  while (tok.length < 4) {
    while (off < buf.length && /\s/.test(String.fromCharCode(buf[off]))) off++;
    if (buf[off] === 0x23) { while (off < buf.length && buf[off] !== 0x0a) off++; continue; }
    let s = ''; while (off < buf.length && !/\s/.test(String.fromCharCode(buf[off]))) s += String.fromCharCode(buf[off++]);
    tok.push(s);
  }
  off++;
  const [magic, w, h, max] = [tok[0], +tok[1], +tok[2], +tok[3]], channels = magic === 'P6' ? 3 : magic === 'P5' ? 1 : 0;
  if (!channels || max !== 255 || !(w > 0 && h > 0) || w * h > MAX_PIXELS) throw new Error(`unsupported PNM ${magic} ${w}x${h} max ${max}`);
  const data = new Uint8Array(buf.buffer, buf.byteOffset + off, w * h * channels);
  if (data.length !== w * h * channels) throw new Error('truncated PNM');
  return { width: w, height: h, channels, data: Uint8Array.from(data) };
}
