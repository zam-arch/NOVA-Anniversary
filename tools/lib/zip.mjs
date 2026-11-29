// Minimal ZIP reader (stored + deflate) for local, user-supplied archives (IPA and .pack files).
// Node only (uses zlib). Never writes anything by itself.
import { inflateRawSync } from 'node:zlib';

export class ZipArchive {
  constructor(bytes) {
    this.bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    this.entries = new Map();
    this.#readDirectory();
  }

  #readDirectory() {
    const v = this.view, n = this.bytes.length;
    let eocd = -1;
    for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('ZIP: end of central directory not found');
    const count = v.getUint16(eocd + 10, true);
    let p = v.getUint32(eocd + 16, true);
    for (let k = 0; k < count; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP: bad central directory entry');
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true);
      const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(this.bytes.subarray(p + 46, p + 46 + nameLen));
      if (!name.endsWith('/')) this.entries.set(name, { name, method, csize, usize, local });
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  names() { return [...this.entries.keys()]; }

  read(name) {
    const e = this.entries.get(name);
    if (!e) throw new Error(`ZIP: no entry ${name}`);
    const v = this.view;
    if (v.getUint32(e.local, true) !== 0x04034b50) throw new Error('ZIP: bad local header');
    const start = e.local + 30 + v.getUint16(e.local + 26, true) + v.getUint16(e.local + 28, true);
    const raw = this.bytes.subarray(start, start + e.csize);
    let out;
    if (e.method === 0) out = raw;
    else if (e.method === 8) out = new Uint8Array(inflateRawSync(raw));
    else throw new Error(`ZIP: unsupported method ${e.method}`);
    if (out.length !== e.usize) throw new Error(`ZIP: size mismatch for ${name}`);
    return out;
  }
}

// Case-insensitive view over all .pack archives inside the IPA: pack name -> {lower path -> real path}.
export class PackSet {
  constructor(ipaBytes) {
    const ipa = new ZipArchive(ipaBytes);
    this.packs = new Map();
    for (const n of ipa.names()) {
      if (!n.endsWith('.pack')) continue;
      const pack = n.split('/').pop().replace(/\.pack$/, '');
      const zip = new ZipArchive(ipa.read(n));
      const index = new Map(zip.names().map((x) => [x.toLowerCase(), x]));
      this.packs.set(pack, { zip, index });
    }
  }
  packNames() { return [...this.packs.keys()]; }
  list(pack) { return [...this.packs.get(pack).zip.names()]; }
  has(pack, path) { return !!this.packs.get(pack)?.index.has(path.toLowerCase()); }
  read(pack, path) {
    const p = this.packs.get(pack);
    const real = p?.index.get(path.toLowerCase());
    if (!real) throw new Error(`missing ${pack}/${path}`);
    return p.zip.read(real);
  }
  // First pack (preferred first) containing path, or null.
  find(path, preferred) {
    if (preferred && this.has(preferred, path)) return preferred;
    for (const k of this.packs.keys()) if (this.has(k, path)) return k;
    return null;
  }
}
