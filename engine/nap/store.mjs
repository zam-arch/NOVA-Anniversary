// AssetStore: loads a NAP v1 pack, verifies buffer hashes and exposes typed data plus adapters
// to the existing v0.112 runtime (skin56 / fiend82 / characterPose112), so decoder output can be
// fed to the engine without rewriting the runtime. Browser/WebView/Node compatible.
import {validatePack, COMPONENT_TYPES} from './contract.mjs';

const CTORS = {f32: Float32Array, i32: Int32Array, u32: Uint32Array, u16: Uint16Array, i16: Int16Array, u8: Uint8Array, i8: Int8Array};
const GETTERS = {f32: 'getFloat32', i32: 'getInt32', u32: 'getUint32', u16: 'getUint16', i16: 'getInt16', u8: 'getUint8', i8: 'getInt8'};
const NORM = {u8: 255, u16: 65535, i8: 127, i16: 32767};

export async function sha256Hex(bytes) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export class AssetStore {
  /**
   * @param manifest parsed NAP manifest
   * @param readBuffer async (uri) => Uint8Array  (fs in Node, fetch in browser)
   */
  static async open(manifest, readBuffer, {verify = true} = {}) {
    const report = validatePack(manifest);
    if (!report.ok) { const e = new Error('invalid pack:\n' + report.errors.slice(0, 20).join('\n')); e.report = report; throw e; }
    const buffers = new Map();
    for (const b of manifest.buffers ?? []) {
      const bytes = await readBuffer(b.uri);
      if (bytes.byteLength !== b.bytes) throw new Error(`buffer ${b.id}: ${bytes.byteLength} bytes, expected ${b.bytes}`);
      if (verify && await sha256Hex(bytes) !== b.sha256) throw new Error(`buffer ${b.id}: sha256 mismatch`);
      buffers.set(b.id, bytes);
    }
    const store = new AssetStore(manifest, buffers, report);
    const deep = store.validateData();
    if (deep.length) { const e = new Error('invalid pack data:\n' + deep.slice(0, 20).join('\n')); e.report = {...report, ok: false, errors: deep}; throw e; }
    return store;
  }

  constructor(manifest, buffers, report) {
    this.manifest = manifest; this.buffers = buffers; this.report = report;
    this.assets = new Map(manifest.assets.map(a => [a.id, a]));
  }

  get(id, kind) {
    const a = this.assets.get(id);
    if (!a) throw new Error(`asset not found: ${id}`);
    if (kind && a.kind !== kind) throw new Error(`asset ${id} is ${a.kind}, expected ${kind}`);
    return a;
  }

  list(kind) { return [...this.assets.values()].filter(a => !kind || a.kind === kind); }

  /** Resolve an accessor to a flat typed array (copy, little-endian, honours byteStride). */
  read(acc) {
    if (Array.isArray(acc.inline)) return Float64Array.from(acc.inline);
    const bytes = this.buffers.get(acc.buffer), w = COMPONENT_TYPES[acc.type], c = acc.components ?? 1;
    const stride = acc.byteStride ?? c * w, off = acc.byteOffset ?? 0, out = new CTORS[acc.type](acc.count * c);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), get = GETTERS[acc.type];
    for (let i = 0; i < acc.count; i++) for (let k = 0; k < c; k++) out[i * c + k] = dv[get](off + i * stride + k * w, true);
    if (acc.normalized && NORM[acc.type]) return Float32Array.from(out, v => v / NORM[acc.type]);
    return out;
  }

  /** Rows of `components` values, as plain arrays (what the legacy runtime expects). */
  rows(acc) {
    const flat = this.read(acc), c = acc.components ?? 1, rows = [];
    for (let i = 0; i < flat.length; i += c) rows.push(Array.from(flat.subarray(i, i + c)));
    return rows;
  }

  /** Value-level checks that need buffer contents (indices, weights, cardinalities, finiteness). */
  validateData() {
    const errs = [];
    for (const a of this.assets.values()) {
      if (a.kind === 'skin') {
        const sk = this.assets.get(a.skeleton), counts = this.read(a.counts), joints = this.read(a.joints), w = this.read(a.weights), pos = this.read(a.positions);
        if (!pos.every(Number.isFinite)) errs.push(`${a.id}: non-finite position`);
        let total = 0; for (const c of counts) { if (!Number.isInteger(c) || c < 1) { errs.push(`${a.id}: influence count must be >= 1`); break; } total += c; }
        if (total !== joints.length) errs.push(`${a.id}: sum(counts)=${total} != joints ${joints.length}`);
        for (const j of joints) if (!Number.isInteger(j) || j < 0 || j >= a.boneNodes.length) { errs.push(`${a.id}: joint ${j} outside boneNodes[0..${a.boneNodes.length - 1}]`); break; }
        for (const x of w) if (!Number.isFinite(x) || x < 0 || x > 1) { errs.push(`${a.id}: weight ${x} outside [0,1]`); break; }
        if (sk?.nodes) for (const b of a.boneNodes) if (b >= sk.nodes.length) { errs.push(`${a.id}: boneNode ${b} beyond skeleton`); break; }
      }
      if (a.kind === 'animation') for (const t of a.tracks ?? []) {
        const times = this.read(t.times), vals = this.read(t.values);
        if (!vals.every(Number.isFinite)) errs.push(`${a.id}/${t.name}: non-finite value`);
        for (let i = 1; i < times.length; i++) if (!(times[i] >= times[i - 1])) { errs.push(`${a.id}/${t.name}: times not non-decreasing`); break; }
      }
      if (a.kind === 'mesh') {
        const n = a.positions.count ?? (a.positions.inline?.length ?? 0) / 3;
        for (const i of this.read(a.indices)) if (i < 0 || i >= n) { errs.push(`${a.id}: index ${i} >= vertices ${n}`); break; }
      }
    }
    return errs;
  }

  /** Quaternion convention of a skeleton (default: native bdae-conjugate). */
  convention(skeletonId) { return this.get(skeletonId, 'skeleton').convention?.quaternion ?? 'bdae-conjugate'; }

  /** Rest transforms in the runtime's native convention. skin56TRS conjugates q, so a 'standard'
   *  quaternion is stored conjugated here; the runtime then builds R(q) exactly. */
  nativeRest(skeletonId) {
    const sk = this.get(skeletonId, 'skeleton'), conj = this.convention(skeletonId) === 'standard';
    return sk.nodes.map(n => { const t = n.transform.slice(); if (conj) { t[3] = -t[3]; t[4] = -t[4]; t[5] = -t[5]; } return t; });
  }

  /** Data shaped for skin56Globals/skin56Pose and fiend82Sample (data.skin). */
  toSkin56(skinId, skeletonId) {
    const s = this.get(skinId, 'skin');
    if (skeletonId !== undefined && s.skeleton !== skeletonId) throw new Error(`skin ${skinId} belongs to ${s.skeleton}, not ${skeletonId}`);
    const sk = this.get(s.skeleton, 'skeleton');
    return {
      positions: this.rows(s.positions),
      counts: Array.from(this.read(s.counts)),
      joints: Array.from(this.read(s.joints)),
      weights: Array.from(this.read(s.weights)),
      inverseBind: s.inverseBind.map(m => m.slice()),
      bindShape: s.bindShape.slice(),
      boneNodes: s.boneNodes.slice(),
      parents: sk.nodes.map(n => n.parent),
      rest: this.nativeRest(s.skeleton),
    };
  }

  /** Data shaped for characterPose112(model, ...). */
  toCharacterModel(skeletonId, skinIds = []) {
    const sk = this.get(skeletonId, 'skeleton'), rest = this.nativeRest(skeletonId);
    return {nodes: sk.nodes.map((n, i) => ({name: n.name, parent: n.parent, transform: rest[i]})), skins: skinIds.map(id => this.toSkin56(id, skeletonId))};
  }

  /** Tracks already "prepared" in fiend82 form (decoded arrays), in the runtime's native convention.
   *  Scalar/unbound tracks are skipped and reported. */
  toFiend82Tracks(animId) {
    const a = this.get(animId, 'animation'), tracks = [], skipped = [];
    const conj = a.skeleton ? this.convention(a.skeleton) === 'standard' : false;
    const nodes = a.skeleton ? this.get(a.skeleton, 'skeleton').nodes.length : Infinity;
    for (const t of a.tracks) {
      if (t.kind === 'scalar' || t.node === null) { skipped.push({name: t.name, reason: t.kind === 'scalar' ? 'scalar track' : 'unbound node'}); continue; }
      if (!Number.isInteger(t.node) || t.node < 0 || t.node >= nodes) throw new Error(`${animId}/${t.name}: node ${t.node} out of range`);
      const values = Array.from(this.read(t.values));
      if (conj && t.kind === 'rotation') for (let i = 0; i < values.length; i += 4) { values[i] = -values[i]; values[i + 1] = -values[i + 1]; values[i + 2] = -values[i + 2]; }
      tracks.push({name: t.name, node: t.node, kind: t.kind, keys: t.keys, components: t.components, times: Array.from(this.read(t.times)), values});
    }
    return {tracks, skipped, clips: (a.clips ?? []).map(c => ({...c})), ticksPerSecond: a.ticksPerSecond};
  }
}

/** Node helper: readBuffer rooted at the pack directory, refusing paths that escape it. */
export async function nodeReader(dir) {
  const {readFile} = await import('node:fs/promises');
  const path = await import('node:path');
  const root = path.resolve(dir);
  return async uri => {
    const p = path.resolve(root, uri);
    if (p !== root && !p.startsWith(root + path.sep)) throw new Error(`uri escapes pack: ${uri}`);
    return new Uint8Array(await readFile(p));
  };
}

/** Browser helper. */
export const fetchReader = base => async uri => new Uint8Array(await (await fetch(new URL(uri, base))).arrayBuffer());
