// N.O.V.A. Asset Pack (NAP) v1 — contract shared by the decoders (threads BDAE, maps, AI/events,
// executable analysis) and the Anniversary engine. Pure ES module: runs in browser, WebView and Node.
// A pack is a JSON manifest plus external binary buffers kept under local/ (never committed).
// Every asset carries `status` so verified facts and hypotheses stay separate (AGENTS.md).

export const NAP_FORMAT = 'nova-asset-pack';
export const NAP_VERSION = 1;
export const STATUSES = ['verified', 'hypothesis', 'pending'];
export const COMPONENT_TYPES = {f32: 4, i32: 4, u32: 4, u16: 2, i16: 2, u8: 1, i8: 1};
export const TRACK_KINDS = ['translation', 'rotation', 'scale', 'scalar'];
export const TRACK_WIDTH = {translation: 3, rotation: 4, scale: 3};
export const BLEND_MODES = ['opaque', 'cutout', 'alpha', 'additive'];
// 'bdae-conjugate' = native runtime convention (skin56TRS conjugates); certified against baked poses
// (BDAE thread) and the executable (getRelativeTransformation). 'standard' packs are converted by AssetStore.
export const QUATERNION_CONVENTIONS = ['bdae-conjugate', 'standard'];
export const KINDS = ['skeleton', 'skin', 'animation', 'mesh', 'material', 'texture', 'map', 'audio', 'event', 'ai'];

const isInt = Number.isInteger;
const isFin = Number.isFinite;
const isMat = m => Array.isArray(m) && m.length === 16 && m.every(isFin);
const isSha = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

class Report {
  constructor() { this.errors = []; this.warnings = []; }
  err(path, msg) { this.errors.push(`${path}: ${msg}`); }
  warn(path, msg) { this.warnings.push(`${path}: ${msg}`); }
  need(cond, path, msg) { if (!cond) this.err(path, msg); return !!cond; }
  get ok() { return this.errors.length === 0; }
}

/** Accessor: either an inline array {"inline":[...]} or a buffer view. */
function checkAccessor(r, path, a, ctx, {type, components} = {}) {
  if (!a || typeof a !== 'object') return r.err(path, 'accessor required'), 0;
  const c = a.components ?? 1;
  if (!r.need(isInt(c) && c >= 1 && c <= 16, path, 'components must be an integer 1..16')) return 0;
  if (components && c !== components) r.err(path, `components ${c} != ${components}`);
  if (Array.isArray(a.inline)) {
    if (!a.inline.every(isFin)) r.err(path, 'inline values must be finite numbers');
    if (a.type !== undefined) {
      if (!COMPONENT_TYPES[a.type]) r.err(path, `bad component type ${a.type}`);
      else if (type && a.type !== type && !(Array.isArray(type) && type.includes(a.type))) r.err(path, `type ${a.type} not allowed`);
      if (/^[ui]/.test(a.type ?? '') && !a.inline.every(isInt)) r.err(path, `inline ${a.type} values must be integers`);
    } else if (Array.isArray(type) ? !type.includes('f32') : type && type !== 'f32') r.err(path, 'inline integer data must declare type');
    if (a.inline.length % c) r.err(path, 'inline length not multiple of components');
    return Math.floor(a.inline.length / c);
  }
  if (!r.need(typeof a.buffer === 'string', path, 'buffer id or inline array required')) return 0;
  const buf = ctx.buffers.get(a.buffer);
  if (!r.need(buf, path, `unknown buffer ${a.buffer}`)) return 0;
  const w = COMPONENT_TYPES[a.type];
  if (!r.need(w, path, `bad component type ${a.type}`)) return 0;
  if (type && a.type !== type && !(Array.isArray(type) && type.includes(a.type))) r.err(path, `type ${a.type} not allowed`);
  const n = a.count, off = a.byteOffset ?? 0, stride = a.byteStride ?? c * w;
  if (!r.need(isInt(n) && n >= 0, path, 'count must be integer >= 0')) return 0;
  r.need(isInt(off) && off >= 0 && off % w === 0, path, 'byteOffset must be aligned');
  r.need(isInt(stride) && stride >= c * w && stride % w === 0, path, 'byteStride invalid');
  if (n && off + (n - 1) * stride + c * w > buf.bytes) r.err(path, 'accessor exceeds buffer');
  return n;
}

const SOURCE_KEYS = ['path', 'sha256'];
function checkCommon(r, path, a) {
  r.need(typeof a.id === 'string' && a.id.length > 0, path, 'id required');
  r.need(KINDS.includes(a.kind), path, `unknown kind ${a.kind}`);
  r.need(STATUSES.includes(a.status), path, `status must be one of ${STATUSES.join('|')}`);
  if (a.status !== 'verified' && !a.evidence) r.warn(path, 'non-verified asset without evidence note');
  if (a.source) for (const k of SOURCE_KEYS) if (k in a.source && k === 'sha256') r.need(isSha(a.source.sha256), path + '.source', 'sha256 hex');
}

const checkers = {
  skeleton(r, p, a) {
    const nodes = a.nodes;
    if (!r.need(Array.isArray(nodes) && nodes.length, p, 'nodes required')) return;
    nodes.forEach((n, i) => {
      r.need(isInt(n.parent) && n.parent >= -1 && n.parent < i, `${p}.nodes[${i}]`, 'parent must precede child (topological order)');
      r.need(Array.isArray(n.transform) && n.transform.length === 10 && n.transform.every(isFin), `${p}.nodes[${i}]`, 'transform = [tx,ty,tz,qx,qy,qz,qw,sx,sy,sz]');
      if (n.transform?.length === 10) {
        const q = Math.hypot(...n.transform.slice(3, 7));
        if (q < 1e-9) r.err(`${p}.nodes[${i}]`, 'zero quaternion');
        else if (Math.abs(q - 1) > 1e-3) r.warn(`${p}.nodes[${i}]`, `quaternion norm ${q.toFixed(5)}`);
      }
    });
    if (a.convention !== undefined) r.need(QUATERNION_CONVENTIONS.includes(a.convention?.quaternion), p, `convention.quaternion ${QUATERNION_CONVENTIONS.join('|')}`);
  },
  skin(r, p, a, ctx) {
    const nv = checkAccessor(r, p + '.positions', a.positions, ctx, {type: 'f32', components: 3});
    const nc = checkAccessor(r, p + '.counts', a.counts, ctx, {type: ['u8', 'u16', 'u32', 'i32']});
    const nj = checkAccessor(r, p + '.joints', a.joints, ctx, {type: ['u8', 'u16', 'u32', 'i32']});
    const nw = checkAccessor(r, p + '.weights', a.weights, ctx, {type: ['f32', 'u8', 'u16']});
    r.need(nv === nc, p, `counts (${nc}) must match vertices (${nv})`);
    r.need(nj === nw, p, `joints (${nj}) must match weights (${nw})`);
    r.need(Array.isArray(a.boneNodes) && a.boneNodes.length > 0 && a.boneNodes.every(i => isInt(i) && i >= 0), p, 'boneNodes = non-empty skeleton node indices');
    r.need(nv > 0, p, 'skin needs vertices');
    r.need(Array.isArray(a.inverseBind) && a.inverseBind.length === a.boneNodes?.length && a.inverseBind.every(isMat), p, 'inverseBind: one row-major 4x4 per bone');
    r.need(isMat(a.bindShape), p, 'bindShape row-major 4x4');
    r.need(typeof a.skeleton === 'string', p, 'skeleton asset id required');
    if (a.weights?.type && a.weights.type !== 'f32') r.need(a.weights.normalized === true, p, 'integer weights must declare normalized:true');
  },
  animation(r, p, a, ctx) {
    r.need(typeof a.skeleton === 'string' || a.skeleton === null, p, 'skeleton id or null (unbound)');
    r.need(isFin(a.ticksPerSecond) && a.ticksPerSecond > 0, p, 'ticksPerSecond > 0');
    (a.tracks ?? []).forEach((t, i) => {
      const tp = `${p}.tracks[${i}]`;
      r.need(TRACK_KINDS.includes(t.kind), tp, `kind ${TRACK_KINDS.join('|')}`);
      r.need(t.node === null || (isInt(t.node) && t.node >= 0), tp, 'node must be a non-negative index or null');
      if (t.node === null) r.need(typeof t.target === 'string', tp, 'unbound track needs target name for later binding');
      const w = TRACK_WIDTH[t.kind];
      if (w) r.need(t.components === w, tp, `${t.kind} needs ${w} components`);
      const nk = checkAccessor(r, tp + '.times', t.times, ctx, {type: ['i32', 'u32', 'f32'], components: 1});
      const nvals = checkAccessor(r, tp + '.values', t.values, ctx, {type: 'f32', components: t.components});
      r.need(nk === t.keys && nvals === t.keys, tp, `keys ${t.keys} vs times ${nk} / values ${nvals}`);
    });
    (a.clips ?? []).forEach((c, i) => r.need(typeof c.name === 'string' && isFin(c.start) && isFin(c.end) && c.end >= c.start, `${p}.clips[${i}]`, 'clip name/start<=end'));
  },
  mesh(r, p, a, ctx) {
    const nv = checkAccessor(r, p + '.positions', a.positions, ctx, {type: 'f32', components: 3});
    for (const k of ['normals', 'uv0', 'uv1', 'colors']) if (a[k]) {
      const n = checkAccessor(r, `${p}.${k}`, a[k], ctx);
      r.need(n === nv, `${p}.${k}`, `count ${n} != vertices ${nv}`);
    }
    const ni = checkAccessor(r, p + '.indices', a.indices, ctx, {type: ['u16', 'u32'], components: 1});
    r.need(ni % 3 === 0, p, 'indices must form triangles');
    let covered = 0;
    (a.groups ?? []).forEach((g, i) => {
      r.need(isInt(g.start) && isInt(g.count) && g.start >= 0 && g.count % 3 === 0 && g.start + g.count <= ni, `${p}.groups[${i}]`, 'group range invalid');
      r.need(typeof g.material === 'string', `${p}.groups[${i}]`, 'material id');
      covered += g.count;
    });
    if (covered !== ni) r.warn(p, `groups cover ${covered} of ${ni} indices`);
  },
  material(r, p, a) {
    r.need(BLEND_MODES.includes(a.blend), p, `blend ${BLEND_MODES.join('|')}`);
    if (a.blend === 'cutout') r.need(isFin(a.alphaCutoff) && a.alphaCutoff > 0 && a.alphaCutoff < 1, p, 'cutout needs 0<alphaCutoff<1');
    r.need(typeof a.doubleSided === 'boolean', p, 'doubleSided boolean');
    for (const [slot, ref] of Object.entries(a.textures ?? {})) r.need(typeof ref === 'string', `${p}.textures.${slot}`, 'texture id');
  },
  texture(r, p, a) {
    r.need(isInt(a.width) && isInt(a.height) && a.width > 0 && a.height > 0, p, 'width/height');
    r.need(['rgba8', 'rgb8', 'rgb565', 'rgba4444', 'pvrtc2', 'pvrtc4', 'a8', 'la8'].includes(a.format), p, 'format');
    r.need(typeof a.uri === 'string' || typeof a.buffer === 'string', p, 'uri or buffer');
  },
  map(r, p, a, ctx) {
    r.need(Array.isArray(a.meshes), p, 'meshes ids');
    if (a.collision) {
      const n = checkAccessor(r, p + '.collision', a.collision, ctx, {type: 'f32', components: 9});
      if (n === 0) r.warn(p, 'empty collision');
    }
    r.need(isFin(a.unitScale) && a.unitScale > 0, p, 'unitScale (engine metres per source unit)');
    r.need(['z-up', 'y-up'].includes(a.upAxis), p, 'upAxis z-up|y-up');
    (a.spawns ?? []).forEach((s, i) => r.need(Array.isArray(s.p) && s.p.length === 3 && s.p.every(isFin), `${p}.spawns[${i}]`, 'spawn p[3]'));
  },
  audio(r, p, a) {
    r.need(typeof a.uri === 'string' || typeof a.buffer === 'string', p, 'uri or buffer');
    r.need(isInt(a.sampleRate) && a.sampleRate > 0, p, 'sampleRate');
    r.need([1, 2].includes(a.channels), p, 'channels 1|2');
  },
  event(r, p, a) {
    r.need(typeof a.trigger === 'object' && typeof a.trigger?.type === 'string', p, 'trigger.type');
    r.need(Array.isArray(a.actions) && a.actions.every(x => typeof x?.op === 'string'), p, 'actions[].op');
  },
  ai(r, p, a) {
    r.need(typeof a.archetype === 'string', p, 'archetype');
    r.need(a.states === undefined || (Array.isArray(a.states) && a.states.every(s => typeof s.name === 'string')), p, 'states[].name');
  },
};

/** Validate a NAP manifest. Returns {ok, errors, warnings, counts}. */
export function validatePack(m) {
  const r = new Report(), counts = {};
  if (!m || m.format !== NAP_FORMAT) { r.err('$', `format must be ${NAP_FORMAT}`); return summary(); }
  r.need(m.version === NAP_VERSION, '$', `version must be ${NAP_VERSION}`);
  r.need(m.source && isSha(m.source.sha256), '$.source', 'source.sha256 of the original input');
  r.need(m.generator && typeof m.generator.tool === 'string', '$.generator', 'generator.tool');
  const buffers = new Map();
  (m.buffers ?? []).forEach((b, i) => {
    const p = `$.buffers[${i}]`;
    r.need(typeof b.id === 'string' && !buffers.has(b.id), p, 'unique id');
    r.need(typeof b.uri === 'string' && !/^([a-z]+:|\/|\\)/i.test(b.uri) && !b.uri.split(/[\\/]/).includes('..'), p, 'uri must be relative, inside pack');
    r.need(isInt(b.bytes) && b.bytes >= 0, p, 'bytes');
    r.need(isSha(b.sha256), p, 'sha256');
    buffers.set(b.id, b);
  });
  const ids = new Map();
  (m.assets ?? []).forEach((a, i) => {
    const p = `$.assets[${i}]`;
    checkCommon(r, p, a);
    if (ids.has(a.id)) r.err(p, `duplicate id ${a.id}`);
    ids.set(a.id, a);
    counts[a.kind] = (counts[a.kind] ?? 0) + 1;
    checkers[a.kind]?.(r, p, a, {buffers});
  });
  // cross references
  for (const [id, a] of ids) {
    const ref = (k, want) => { if (a[k] == null) return; const t = ids.get(a[k]); if (!t || t.kind !== want) r.err(`asset ${id}`, `${k} -> ${a[k]} is not a ${want}`); };
    if (a.kind === 'skin') {
      ref('skeleton', 'skeleton');
      const sk = ids.get(a.skeleton);
      if (sk?.nodes && a.boneNodes?.some(n => n >= sk.nodes.length)) r.err(`asset ${id}`, 'boneNodes beyond skeleton');
    }
    if (a.kind === 'animation') {
      ref('skeleton', 'skeleton');
      const sk = ids.get(a.skeleton);
      if (sk?.nodes) a.tracks?.forEach((t, i) => { if (isInt(t.node) && t.node >= sk.nodes.length) r.err(`asset ${id}.tracks[${i}]`, 'node beyond skeleton'); });
    }
    if (a.kind === 'mesh') a.groups?.forEach(g => { const t = ids.get(g.material); if (t && t.kind !== 'material') r.err(`asset ${id}`, `group material ${g.material} wrong kind`); else if (!t) r.warn(`asset ${id}`, `material ${g.material} not in pack`); });
    if (a.kind === 'material') for (const t of Object.values(a.textures ?? {})) if (!ids.has(t)) r.warn(`asset ${id}`, `texture ${t} not in pack`);
    if (a.kind === 'map') for (const mesh of a.meshes ?? []) if (ids.get(mesh)?.kind !== 'mesh') r.err(`asset ${id}`, `mesh ${mesh} missing`);
  }
  return summary();
  function summary() { return {ok: r.ok, errors: r.errors, warnings: r.warnings, counts}; }
}
