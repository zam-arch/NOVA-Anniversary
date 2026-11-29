// Texture decoders for the 1.0.6 data: BTEX (BTEXpvr\0 + legacy PVR v2 header) and TGA.
// PVRTC 2/4 bpp decoding follows the public PVRTC1 algorithm (bilinear upscale of colours A/B,
// per-pixel modulation, Morton-ordered blocks). Output: RGBA8, row 0 = first stored row.
import { Reader, FormatError } from './reader.js';

export const PVR_FLAGS = { MIPMAP: 0x100, TWIDDLED: 0x200, NORMAL_MAP: 0x400, BORDER: 0x800, CUBE: 0x1000, VOLUME: 0x4000, ALPHA: 0x8000, VERTICAL_FLIP: 0x10000 };
export const PVR_TYPE = { 0x10: 'RGBA4444', 0x18: 'PVRTC2', 0x19: 'PVRTC4' };

export function parseBtexHeader(bytes) {
  const r = new Reader(bytes);
  const magic = new TextDecoder().decode(r.slice(0, 8));
  if (magic !== 'BTEXpvr\0') throw new FormatError('not BTEX', 0);
  const [headerSize, height, width, mipCount, flags, dataSize, bpp, rMask, gMask, bMask, aMask, pvrTag, surfaces] = r.u32s(8, 13);
  if (headerSize !== 52 || pvrTag !== 0x21525650) throw new FormatError('PVR v2 header', 8);
  if (r.length !== 60 + dataSize) throw new FormatError('BTEX data size', 28);
  const type = PVR_TYPE[flags & 0xff];
  if (!type) throw new FormatError(`pixel type 0x${(flags & 0xff).toString(16)}`, 24);
  return { width, height, mipCount, flags, dataSize, bpp, masks: [rMask, gMask, bMask, aMask], surfaces, type, hasAlpha: aMask !== 0 || !!(flags & PVR_FLAGS.ALPHA), verticalFlip: !!(flags & PVR_FLAGS.VERTICAL_FLIP), dataOffset: 60 };
}

export function levelSize(type, w, h) {
  if (type === 'RGBA4444') return w * h * 2;
  const bw = type === 'PVRTC2' ? 8 : 4;
  return Math.max(2, Math.ceil(w / bw)) * Math.max(2, Math.ceil(h / 4)) * 8;
}

// Decodes the top level (or `level`) of a BTEX file. `forceAlpha`:
//   'header' (default) : alpha honoured only if the header declares alpha (RGB upload semantics)
//   'data'             : alpha always taken from the data (RGBA upload semantics)
export function decodeBtex(bytes, { level = 0, alpha = 'header' } = {}) {
  const h = parseBtexHeader(bytes);
  let off = h.dataOffset, w = h.width, ht = h.height;
  for (let l = 0; l < level; l++) { off += levelSize(h.type, w, ht); w = Math.max(1, w >> 1); ht = Math.max(1, ht >> 1); }
  const size = levelSize(h.type, w, ht);
  if (off + size > bytes.length) throw new FormatError('mip level beyond data', off);
  const data = bytes.subarray(off, off + size);
  let rgba;
  if (h.type === 'RGBA4444') rgba = decodeRgba4444(data, w, ht);
  else rgba = decodePvrtc(data, w, ht, h.type === 'PVRTC2' ? 2 : 4);
  const keepAlpha = alpha === 'data' || h.hasAlpha;
  if (!keepAlpha) for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  return { width: w, height: ht, rgba, header: h, alphaSource: keepAlpha ? 'data' : 'forced-opaque' };
}

export function decodeRgba4444(data, w, h) {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = data[2 * i] | (data[2 * i + 1] << 8);
    out[4 * i] = ((v >> 12) & 15) * 17; out[4 * i + 1] = ((v >> 8) & 15) * 17;
    out[4 * i + 2] = ((v >> 4) & 15) * 17; out[4 * i + 3] = (v & 15) * 17;
  }
  return out;
}

// ---- PVRTC1 ---------------------------------------------------------------

function morton(nbx, nby, x, y) {
  const min = Math.min(nbx, nby);
  let out = 0, shift = 0;
  for (let bit = 1; bit < min; bit <<= 1, shift++) {
    if (y & bit) out |= 1 << (2 * shift);
    if (x & bit) out |= 2 << (2 * shift);
  }
  const rest = (nbx > nby ? x : y) >> shift;
  return (out + rest * (1 << (2 * shift))) >>> 0;
}

// Colour A (bits 0..15 of the colour word) and B (16..31) expanded to 5,5,5,4 bits.
function colourA(c) {
  if (c & 0x8000) return [(c >> 10) & 31, (c >> 5) & 31, ((c & 0x1e) | ((c & 0x1e) >> 4)), 15];
  return [((c >> 7) & 0x1e) | ((c >> 11) & 1), ((c >> 3) & 0x1e) | ((c >> 7) & 1), ((c << 1) & 0x1c) | ((c >> 2) & 3), (c >> 11) & 0xe];
}
function colourB(c) {
  c >>>= 16;
  if (c & 0x8000) return [(c >> 10) & 31, (c >> 5) & 31, c & 31, 15];
  return [((c >> 7) & 0x1e) | ((c >> 11) & 1), ((c >> 3) & 0x1e) | ((c >> 7) & 1), ((c << 1) & 0x1e) | ((c >> 3) & 1), (c >> 11) & 0xe];
}

export function decodePvrtc(data, w, h, bpp) {
  const bw = bpp === 2 ? 8 : 4, bh = 4;
  const nbx = Math.max(2, Math.ceil(w / bw)), nby = Math.max(2, Math.ceil(h / bh));
  if (data.length < nbx * nby * 8) throw new FormatError('PVRTC data too short', 0);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const modWord = new Uint32Array(nbx * nby), colWord = new Uint32Array(nbx * nby);
  for (let y = 0; y < nby; y++) for (let x = 0; x < nbx; x++) {
    const o = 8 * morton(nbx, nby, x, y);
    modWord[y * nbx + x] = dv.getUint32(o, true);
    colWord[y * nbx + x] = dv.getUint32(o + 4, true);
  }
  // Per-pixel modulation weights (0..8) and punch-through mask over the padded block grid.
  const W = nbx * bw, H = nby * bh;
  const weight = new Uint8Array(W * H), punch = new Uint8Array(W * H);
  const REP = [0, 3, 5, 8];
  const stored = new Int8Array(W * H).fill(-1); // 2bpp interpolated: explicit samples
  const mode2 = new Uint8Array(nbx * nby); // 0 = direct, 1 = H+V, 2 = H, 3 = V
  for (let by = 0; by < nby; by++) for (let bx = 0; bx < nbx; bx++) {
    let m = modWord[by * nbx + bx];
    const modulated = colWord[by * nbx + bx] & 1;
    for (let y = 0; y < 4; y++) for (let x = 0; x < bw; x++) {
      const px = bx * bw + x, py = by * bh + y, i = py * W + px;
      if (bpp === 4) {
        const v = (m >>> (2 * (y * 4 + x))) & 3;
        if (!modulated) weight[i] = REP[v];
        else { weight[i] = v === 0 ? 0 : v === 3 ? 8 : 4; punch[i] = v === 2 ? 1 : 0; }
      } else if (!modulated) {
        weight[i] = (m >>> (y * 8 + x)) & 1 ? 8 : 0;
        stored[i] = weight[i]; // neighbours of interpolated blocks may sample direct blocks
      }
    }
    if (bpp === 2 && modulated) {
      const raw = m;
      mode2[by * nbx + bx] = !(raw & 1) ? 1 : (raw & (1 << 20)) ? 3 : 2;
      if (raw & 1) { if (raw & (1 << 21)) m |= 1 << 20; else m &= ~(1 << 20); }
      if (m & 2) m |= 1; else m &= ~1;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
        if ((x ^ y) & 1) continue;
        const k = (y * 8 + x) >> 1;
        stored[(by * bh + y) * W + bx * bw + x] = REP[(m >>> (2 * k)) & 3];
      }
    }
  }
  if (bpp === 2) {
    const s = (x, y) => stored[(((y % H) + H) % H) * W + (((x % W) + W) % W)];
    for (let by = 0; by < nby; by++) for (let bx = 0; bx < nbx; bx++) {
      const md = mode2[by * nbx + bx];
      if (!md) continue;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
        const px = bx * bw + x, py = by * bh + y, i = py * W + px;
        if (!((x ^ y) & 1)) { weight[i] = stored[i]; continue; }
        if (md === 1) weight[i] = (s(px, py - 1) + s(px, py + 1) + s(px - 1, py) + s(px + 1, py) + 2) >> 2;
        else if (md === 3) weight[i] = (s(px, py - 1) + s(px, py + 1) + 1) >> 1;
        else weight[i] = (s(px - 1, py) + s(px + 1, py) + 1) >> 1;
      }
    }
  }
  const out = new Uint8Array(w * h * 4);
  const ca = [0, 0, 0, 0], cb = [0, 0, 0, 0];
  const wrapX = (b) => ((b % nbx) + nbx) % nbx, wrapY = (b) => ((b % nby) + nby) % nby;
  for (let py = 0; py < h; py++) {
    const fy = py - bh / 2, by = Math.floor(fy / bh), wy = fy - by * bh;
    for (let px = 0; px < w; px++) {
      const fx = px - bw / 2, bx = Math.floor(fx / bw), wx = fx - bx * bw;
      const blocks = [[bx, by], [bx + 1, by], [bx, by + 1], [bx + 1, by + 1]];
      const f = [(bw - wx) * (bh - wy), wx * (bh - wy), (bw - wx) * wy, wx * wy];
      ca.fill(0); cb.fill(0);
      for (let k = 0; k < 4; k++) {
        const c = colWord[wrapY(blocks[k][1]) * nbx + wrapX(blocks[k][0])];
        const A = colourA(c), B = colourB(c);
        for (let j = 0; j < 4; j++) { ca[j] += A[j] * f[k]; cb[j] += B[j] * f[k]; }
      }
      for (let j = 0; j < 4; j++) {
        if (bpp === 4) {
          ca[j] = j < 3 ? (ca[j] >> 6) + (ca[j] >> 1) : (ca[j] >> 4) + ca[j];
          cb[j] = j < 3 ? (cb[j] >> 6) + (cb[j] >> 1) : (cb[j] >> 4) + cb[j];
        } else {
          ca[j] = j < 3 ? (ca[j] >> 7) + (ca[j] >> 2) : (ca[j] >> 5) + (ca[j] >> 1);
          cb[j] = j < 3 ? (cb[j] >> 7) + (cb[j] >> 2) : (cb[j] >> 5) + (cb[j] >> 1);
        }
      }
      const i = py * W + px, wt = weight[i], o = 4 * (py * w + px);
      for (let j = 0; j < 4; j++) out[o + j] = ((ca[j] * (8 - wt) + cb[j] * wt) / 8) | 0;
      if (punch[i]) out[o + 3] = 0;
    }
  }
  return out;
}

// ---- TGA (types 2 and 10, 24/32 bpp) ---------------------------------------
export function decodeTga(bytes) {
  const r = new Reader(bytes);
  const idLen = r.u8(0), cmapType = r.u8(1), type = r.u8(2);
  const w = r.u16(12), h = r.u16(14), depth = r.u8(16), desc = r.u8(17);
  if (cmapType !== 0 || (type !== 2 && type !== 10) || (depth !== 24 && depth !== 32)) throw new FormatError(`TGA type ${type}/${depth}`, 2);
  const px = depth / 8, out = new Uint8Array(w * h * 4);
  let o = 18 + idLen, n = 0;
  const put = (b, g, rr, a) => {
    const row = Math.floor(n / w), col = n % w;
    const y = desc & 0x20 ? row : h - 1 - row; // output row 0 = top of the image
    const x = desc & 0x10 ? w - 1 - col : col;
    const d = 4 * (y * w + x);
    out[d] = rr; out[d + 1] = g; out[d + 2] = b; out[d + 3] = a; n++;
  };
  const read = () => { r.check(o, px); const v = [r.bytes[o], r.bytes[o + 1], r.bytes[o + 2], px === 4 ? r.bytes[o + 3] : 255]; o += px; return v; };
  while (n < w * h) {
    if (type === 2) { put(...read()); continue; }
    const head = r.u8(o++), count = (head & 0x7f) + 1;
    if (head & 0x80) { const v = read(); for (let k = 0; k < count && n < w * h; k++) put(...v); } else for (let k = 0; k < count && n < w * h; k++) put(...read());
  }
  return { width: w, height: h, rgba: out, origin: desc & 0x20 ? 'top-left' : 'bottom-left', alphaBits: desc & 0x0f };
}
