// Writes NAP v1 packs (manifest + binary buffers) into a local/ directory. Never into the repo tree.
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {NAP_FORMAT, NAP_VERSION, validatePack} from '../../engine/nap/contract.mjs';
import {assertLocalPath} from './paths.mjs';

const TYPED = {f32: Float32Array, i32: Int32Array, u32: Uint32Array, u16: Uint16Array, u8: Uint8Array};

export class PackWriter {
  constructor({source, generator}) { this.source = source; this.generator = generator; this.chunks = []; this.size = 0; this.assets = []; }
  /** Append values to the single pack buffer; returns an accessor. */
  accessor(type, values, components = 1, extra = {}) {
    const T = TYPED[type]; if (!T) throw new Error(`type ${type}`);
    const arr = values instanceof T ? values : T.from(values);
    if (arr.length % components) throw new Error('values not multiple of components');
    const pad = (4 - (this.size % 4)) % 4; if (pad) { this.chunks.push(new Uint8Array(pad)); this.size += pad; }
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength).slice();
    const acc = {buffer: 'b0', type, components, count: arr.length / components, byteOffset: this.size, ...extra};
    this.chunks.push(bytes); this.size += bytes.length;
    return acc;
  }
  /** Append raw bytes already in little-endian layout. */
  raw(bytes, type, components, count) {
    const pad = (4 - (this.size % 4)) % 4; if (pad) { this.chunks.push(new Uint8Array(pad)); this.size += pad; }
    const acc = {buffer: 'b0', type, components, count, byteOffset: this.size};
    this.chunks.push(Uint8Array.from(bytes)); this.size += bytes.length; return acc;
  }
  add(asset) { this.assets.push(asset); return asset.id; }
  build() {
    const data = new Uint8Array(this.size); let p = 0; for (const c of this.chunks) { data.set(c, p); p += c.length; }
    const manifest = {format: NAP_FORMAT, version: NAP_VERSION, source: this.source, generator: this.generator,
      buffers: this.size ? [{id: 'b0', uri: 'pack.bin', bytes: data.length, sha256: createHash('sha256').update(data).digest('hex')}] : [], assets: this.assets};
    return {manifest, data};
  }
  write(dir, {allowOutsideLocal = false} = {}) {
    if (!allowOutsideLocal) assertLocalPath(dir);
    const {manifest, data} = this.build(), report = validatePack(manifest);
    if (!report.ok) throw Object.assign(new Error('refusing to write invalid pack:\n' + report.errors.slice(0, 20).join('\n')), {report});
    mkdirSync(dir, {recursive: true});
    if (data.length) writeFileSync(path.join(dir, 'pack.bin'), data);
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    return {manifest, report};
  }
}
