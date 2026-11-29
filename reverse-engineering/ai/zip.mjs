// Lector ZIP mínimo (stored/deflate, sin zip64) para leer el IPA y los .pack
// locales sin dependencias ni extracción a disco.
import { inflateRawSync } from 'node:zlib';

export class Zip {
  constructor(buf) {
    this.buf = buf;
    const b = buf, min = Math.max(0, b.length - 65557);
    let e = -1;
    for (let i = b.length - 22; i >= min; i--) if (b.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw Error('ZIP: end of central directory not found');
    const count = b.readUInt16LE(e + 10), size = b.readUInt32LE(e + 12), off = b.readUInt32LE(e + 16);
    if (off + size > b.length) throw Error('ZIP: central directory bounds');
    this.entries = new Map();
    let p = off;
    for (let k = 0; k < count; k++) {
      if (b.readUInt32LE(p) !== 0x02014b50) throw Error('ZIP: bad central header');
      const method = b.readUInt16LE(p + 10), csize = b.readUInt32LE(p + 20), usize = b.readUInt32LE(p + 24);
      const nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lho = b.readUInt32LE(p + 42);
      const name = b.toString('utf8', p + 46, p + 46 + nl);
      if (!name.endsWith('/')) this.entries.set(name, { name, method, csize, usize, lho });
      p += 46 + nl + xl + cl;
    }
  }
  names() { return [...this.entries.keys()]; }
  has(name) { return this.entries.has(name); }
  read(name) {
    const e = this.entries.get(name);
    if (!e) throw Error('ZIP: missing ' + name);
    const b = this.buf, h = e.lho;
    if (b.readUInt32LE(h) !== 0x04034b50) throw Error('ZIP: bad local header');
    const start = h + 30 + b.readUInt16LE(h + 26) + b.readUInt16LE(h + 28), raw = b.subarray(start, start + e.csize);
    const out = e.method === 0 ? Buffer.from(raw) : e.method === 8 ? inflateRawSync(raw) : null;
    if (!out) throw Error('ZIP: unsupported method ' + e.method);
    if (out.length !== e.usize) throw Error('ZIP: size mismatch ' + name);
    return out;
  }
}
