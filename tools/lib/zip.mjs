// Minimal read-only ZIP reader (stored + deflate) for local IPA/.pack inspection.
// Own code. Works on a Buffer/Uint8Array; no extraction to disk unless the caller does it.
import {inflateRawSync, deflateRawSync} from 'node:zlib';
import {createHash} from 'node:crypto';

const EOCD_SIG = 0x06054b50, CEN_SIG = 0x02014b50, LOC_SIG = 0x04034b50;
const EOCD64_LOC_SIG = 0x07064b50, EOCD64_SIG = 0x06064b50;

export class ZipError extends Error {}

function view(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return {b, d: new DataView(b.buffer, b.byteOffset, b.byteLength)};
}

function findEocd(d, len) {
  const min = Math.max(0, len - 22 - 0xffff);
  for (let i = len - 22; i >= min; i--) if (d.getUint32(i, true) === EOCD_SIG) return i;
  throw new ZipError('end of central directory not found');
}

/** Parse central directory. Returns entries with name, sizes, method, offsets. */
export function listZip(buf) {
  const {b, d} = view(buf);
  if (b.length < 22) throw new ZipError('file too small');
  const e = findEocd(d, b.length);
  let count = d.getUint16(e + 10, true), size = d.getUint32(e + 12, true), off = d.getUint32(e + 16, true);
  if (count === 0xffff || off === 0xffffffff) {
    const loc = e - 20;
    if (loc < 0 || d.getUint32(loc, true) !== EOCD64_LOC_SIG) throw new ZipError('zip64 locator missing');
    const e64 = Number(d.getBigUint64(loc + 8, true));
    if (d.getUint32(e64, true) !== EOCD64_SIG) throw new ZipError('zip64 record missing');
    count = Number(d.getBigUint64(e64 + 32, true)); size = Number(d.getBigUint64(e64 + 40, true)); off = Number(d.getBigUint64(e64 + 48, true));
  }
  if (off + size > b.length) throw new ZipError('central directory out of bounds');
  const entries = [];
  let p = off;
  const dec = new TextDecoder('utf-8');
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || d.getUint32(p, true) !== CEN_SIG) throw new ZipError(`bad central header #${i}`);
    const method = d.getUint16(p + 10, true), crc32 = d.getUint32(p + 16, true);
    let compressed = d.getUint32(p + 20, true), size = d.getUint32(p + 24, true);
    const nlen = d.getUint16(p + 28, true), xlen = d.getUint16(p + 30, true), clen = d.getUint16(p + 32, true);
    let local = d.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    // zip64 extra field
    let x = p + 46 + nlen; const xend = x + xlen;
    while (x + 4 <= xend) {
      const id = d.getUint16(x, true), l = d.getUint16(x + 2, true);
      if (id === 1) {
        let q = x + 4;
        if (size === 0xffffffff) { size = Number(d.getBigUint64(q, true)); q += 8; }
        if (compressed === 0xffffffff) { compressed = Number(d.getBigUint64(q, true)); q += 8; }
        if (local === 0xffffffff) { local = Number(d.getBigUint64(q, true)); }
      }
      x += 4 + l;
    }
    entries.push({name, method, crc32, compressed, size, local, dir: name.endsWith('/')});
    p += 46 + nlen + xlen + clen;
  }
  return entries;
}

/** Read one entry's uncompressed bytes. Verifies size; CRC optional (on by default). */
export function readEntry(buf, entry, {checkCrc = true} = {}) {
  const {b, d} = view(buf);
  const p = entry.local;
  if (p + 30 > b.length || d.getUint32(p, true) !== LOC_SIG) throw new ZipError(`bad local header: ${entry.name}`);
  const start = p + 30 + d.getUint16(p + 26, true) + d.getUint16(p + 28, true);
  if (start + entry.compressed > b.length) throw new ZipError(`entry out of bounds: ${entry.name}`);
  const raw = b.subarray(start, start + entry.compressed);
  let out;
  if (entry.method === 0) out = raw;
  else if (entry.method === 8) out = new Uint8Array(inflateRawSync(raw));
  else throw new ZipError(`unsupported method ${entry.method}: ${entry.name}`);
  if (out.length !== entry.size) throw new ZipError(`size mismatch: ${entry.name}`);
  if (checkCrc && crc32(out) !== entry.crc32) throw new ZipError(`crc mismatch: ${entry.name}`);
  return out;
}

export function openZip(buf) {
  const entries = listZip(buf);
  const byName = new Map(entries.map(e => [e.name, e]));
  return {
    entries,
    has: n => byName.has(n),
    read: (n, o) => { const e = byName.get(n); if (!e) throw new ZipError(`missing entry: ${n}`); return readEntry(buf, e, o); },
  };
}

let CRC_TABLE;
export function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** Build a ZIP in memory (used for synthetic fixtures in tests). files: [{name, data, deflate}] */
export function buildZip(files) {
  const enc = new TextEncoder(), locals = [], cens = [];
  let offset = 0;
  for (const f of files) {
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const name = enc.encode(f.name), crc = crc32(data);
    const body = f.deflate ? new Uint8Array(deflateRawSync(data)) : data, method = f.deflate ? 8 : 0;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, LOC_SIG, true); lh.setUint16(4, 20, true); lh.setUint16(8, method, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, body.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, CEN_SIG, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(10, method, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, body.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    locals.push(new Uint8Array(lh.buffer), name, body); cens.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const cenSize = cens.reduce((s, x) => s + x.length, 0);
  const eo = new DataView(new ArrayBuffer(22));
  eo.setUint32(0, EOCD_SIG, true); eo.setUint16(8, files.length, true); eo.setUint16(10, files.length, true);
  eo.setUint32(12, cenSize, true); eo.setUint32(16, offset, true);
  const parts = [...locals, ...cens, new Uint8Array(eo.buffer)], out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let p = 0; for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}
