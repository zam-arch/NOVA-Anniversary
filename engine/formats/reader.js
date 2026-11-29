// Bounds-checked little-endian reader shared by the map/material decoders.
// Pure JavaScript (browser + Node). Contains no game data.

export class FormatError extends Error {
  constructor(message, offset) {
    super(offset === undefined ? message : `${message} @0x${offset.toString(16)}`);
    this.name = 'FormatError';
    this.offset = offset;
  }
}

export class Reader {
  constructor(bytes) {
    if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
    if (!(bytes instanceof Uint8Array)) throw new TypeError('Reader expects Uint8Array or ArrayBuffer');
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.length = bytes.byteLength;
  }

  check(offset, size) {
    if (!Number.isInteger(offset) || offset < 0 || size < 0 || offset + size > this.length) {
      throw new FormatError(`out of bounds read of ${size} bytes`, Number.isInteger(offset) ? offset : 0);
    }
  }

  u8(o) { this.check(o, 1); return this.view.getUint8(o); }
  u16(o) { this.check(o, 2); return this.view.getUint16(o, true); }
  u32(o) { this.check(o, 4); return this.view.getUint32(o, true); }
  i32(o) { this.check(o, 4); return this.view.getInt32(o, true); }
  f32(o) { this.check(o, 4); return this.view.getFloat32(o, true); }

  f32s(o, n) { const out = new Array(n); for (let i = 0; i < n; i++) out[i] = this.f32(o + 4 * i); return out; }
  u32s(o, n) { const out = new Array(n); for (let i = 0; i < n; i++) out[i] = this.u32(o + 4 * i); return out; }

  slice(o, n) { this.check(o, n); return this.bytes.subarray(o, o + n); }

  // NUL-terminated ASCII/UTF-8 string starting at o.
  cstring(o, max = 1024) {
    if (!Number.isInteger(o) || o <= 0 || o >= this.length) throw new FormatError('invalid string pointer', o | 0);
    const end = Math.min(this.length, o + max);
    for (let i = o; i < end; i++) {
      if (this.bytes[i] === 0) return new TextDecoder().decode(this.bytes.subarray(o, i));
    }
    throw new FormatError('unterminated string', o);
  }

  // Table of `count` records of `stride` bytes; validates the full extent once.
  table(count, offset, stride, limit = 1 << 20) {
    if (!Number.isInteger(count) || count < 0 || count > limit) throw new FormatError(`invalid table count ${count}`, offset);
    if (count) this.check(offset, count * stride);
    const out = new Array(count);
    for (let i = 0; i < count; i++) out[i] = offset + i * stride;
    return out;
  }
}

export function hexU32(v) { return '0x' + (v >>> 0).toString(16).padStart(8, '0'); }
