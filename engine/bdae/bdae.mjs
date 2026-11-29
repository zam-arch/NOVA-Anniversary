// N.O.V.A. Anniversary — lector BDAE (BRES) y evaluación de poses para el motor.
// Código propio, sin datos del juego. Convenciones verificadas contra el IPA
// original: ver docs/BDAE-SKELETON.md y reverse-engineering/bdae/nova_bdae.py.
//
// Matrices: Float64Array(16) en orden de filas y convención de vector columna
// (traslación en m[3], m[7], m[11]); es el mismo formato que skin56Mul/skin56TRS.

export const CHANNELS = Object.freeze({
  1: { kind: 'translation', axes: [0, 1, 2] },
  2: { kind: 'translation', axes: [0] },
  3: { kind: 'translation', axes: [1] },
  4: { kind: 'translation', axes: [2] },
  5: { kind: 'rotation', axes: 'quaternion' },
  // 6/7/8: el ejecutable no los implementa (hilo 4, switch 0x292ae4).
  6: { kind: 'unsupported', axes: null },
  7: { kind: 'unsupported', axes: null },
  8: { kind: 'unsupported', axes: null },
  // 9: ángulo en radianes alrededor del eje del cuaternión actual del nodo.
  9: { kind: 'rotation', axes: 'angle' },
  10: { kind: 'scale', axes: [0, 1, 2] },
  11: { kind: 'scale', axes: [0] },
  12: { kind: 'scale', axes: [1] },
  13: { kind: 'scale', axes: [2] },
  14: { kind: 'morph_weights', axes: null },
  257: { kind: 'material', axes: 'offsetU' },
  258: { kind: 'material', axes: 'offsetV' },
  261: { kind: 'material', axes: 'repeatV' },
});

export class BdaeError extends Error {}

const MAGIC = [0x42, 0x52, 0x45, 0x53, 0xfe, 0xff];
const utf8 = new TextDecoder('utf-8', { fatal: true });

export class BdaeFile {
  constructor(buffer) {
    const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    this.u8 = u8;
    this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.length < 32 || MAGIC.some((b, i) => u8[i] !== b)) throw new BdaeError('cabecera BRES');
    if (this.u(12) !== u8.length) throw new BdaeError('longitud declarada');
    this.r = this.u(28);
    this.span(this.r, 0x74);
  }

  span(o, n) {
    if (!Number.isInteger(o) || o < 0 || n < 0 || o + n > this.u8.length) throw new BdaeError(`fuera de límites ${o}+${n}`);
    return o;
  }
  u(o) { this.span(o, 4); return this.dv.getUint32(o, true); }
  f32(o, n) { this.span(o, 4 * n); const a = new Float64Array(n); for (let i = 0; i < n; i++) a[i] = this.dv.getFloat32(o + 4 * i, true); return a; }
  name(o) {
    if (!(o > 0 && o < this.u8.length)) throw new BdaeError('puntero de nombre');
    const end = this.u8.indexOf(0, o);
    if (end < 0 || end - o > 1024) throw new BdaeError('nombre sin terminar');
    return utf8.decode(this.u8.subarray(o, end));
  }
  table(n, off, stride) { if (n) this.span(off, n * stride); return Array.from({ length: n }, (_, i) => off + i * stride); }
  static colMajor(a, k = 0) { // 16 floats en orden de columnas -> fila
    const m = new Float64Array(16);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) m[r * 4 + c] = a[k * 16 + c * 4 + r];
    return m;
  }

  meshes() {
    const out = new Map();
    for (const e of this.table(this.u(this.r + 0x4c), this.u(this.r + 0x50), 16)) {
      if (this.u(e + 8) !== 0) continue;
      const name = this.name(this.u(e)), d = this.u(e + 12), n = this.u(d + 4), v = this.u(d + 8);
      const stride = this.u(v), c = this.u(v + 4);
      if (!n || c < 1 || c > 32 || stride < 12 || stride > 256) throw new BdaeError('descriptor de vértices');
      const offsets = this.table(c, this.u(v + 8), 4).map(p => this.u(p));
      const types = this.table(c, this.u(v + 16), 4).map(p => this.u(p));
      if (offsets[0] !== 0 || types[0] !== 6) throw new BdaeError('posición no en offset 0');
      const base = this.span(this.u(v + 28), n * stride);
      const positions = new Float64Array(3 * n);
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) positions[3 * i + k] = this.dv.getFloat32(base + i * stride + 4 * k, true);
      if (!positions.every(Number.isFinite)) throw new BdaeError('posición no finita');
      const sorted = [...offsets].sort((a, b) => a - b);
      const attributes = offsets.map((o, i) => ({ offset: o, type: types[i], bytes: (sorted.find(x => x > o) ?? stride) - o }));
      const groups = this.table(this.u(d + 12), this.u(d + 16), 60).map(g => {
        const cnt = this.u(g + 24), p = this.span(this.u(g + 28), 2 * cnt);
        const indices = new Uint16Array(cnt);
        for (let i = 0; i < cnt; i++) indices[i] = this.dv.getUint16(p + 2 * i, true);
        if (cnt !== 3 * this.u(g + 8) || indices.some(x => x >= n)) throw new BdaeError('índices de triángulo');
        return { material: this.name(this.u(g + 4)), indices };
      });
      out.set(name, { name, vertexCount: n, stride, attributes, positions, groups, rawOffset: base });
    }
    return out;
  }

  nodes() {
    const sc = this.u(this.r + 0x70), nodes = [], seen = new Set();
    if (!sc) return nodes;
    const walk = (o, parent) => {
      if (seen.has(o)) throw new BdaeError('nodo repetido');
      seen.add(o); this.span(o, 80);
      const a = i => this.u(o + 4 * i);
      const t = this.f32(o + 12, 10);
      if (!t.every(Number.isFinite)) throw new BdaeError('transformación no finita');
      const instances = [];
      for (let k = 0; k < a(16); k++) {
        // entrada de 8 bytes {tipo, puntero}; la URL está en puntero+4
        const io = a(17) + 8 * k, p = this.u(io + 4), url = p ? this.u(p + 4) : 0;
        instances.push({ kind: this.u(io), url: url ? this.name(url).replace(/^#/, '') : null });
      }
      const node = { index: nodes.length, name: this.name(a(0)), sid: a(2) ? this.name(a(2)) : null, parent, transform: Array.from(t), instances };
      nodes.push(node);
      for (const c of this.table(a(14), a(15), 80)) walk(c, node.index);
    };
    this.span(sc, 16);
    for (const o of this.table(this.u(sc + 8), this.u(sc + 12), 80)) walk(o, -1);
    return nodes;
  }

  skins() {
    const out = new Map();
    for (const e of this.table(this.u(this.r + 0x54), this.u(this.r + 0x58), 12)) {
      if (this.u(e) !== 0) continue;
      const name = this.name(this.u(e + 4)), o = this.u(e + 8);
      const nb = this.u(o + 0x44), nw = this.u(o + 0x54), nv = this.u(o + 0x5c), ni = this.u(o + 0x64);
      if (ni % 2) throw new BdaeError('tabla de influencias');
      const ibRaw = this.f32(this.u(o + 0x50), 16 * nb), w = this.f32(this.u(o + 0x58), nw);
      const counts = Array.from(this.u8.subarray(this.span(this.u(o + 0x60), nv), this.u(o + 0x60) + nv));
      const pp = this.span(this.u(o + 0x68), 2 * ni), joints = [], weights = [];
      for (let i = 0; i < ni / 2; i++) {
        const j = this.dv.getUint16(pp + 4 * i, true), k = this.dv.getUint16(pp + 4 * i + 2, true);
        if (j >= nb || k >= nw) throw new BdaeError('tabla de influencias');
        joints.push(j); weights.push(w[k]);
      }
      if (counts.reduce((s, x) => s + x, 0) !== joints.length) throw new BdaeError('tabla de influencias');
      out.set(name, {
        name, source: this.name(this.u(o)).replace(/^#/, ''),
        bindShape: BdaeFile.colMajor(this.f32(o + 4, 16)),
        boneSids: this.table(nb, this.u(o + 0x48), 4).map(p => this.name(this.u(p))),
        inverseBind: Array.from({ length: nb }, (_, k) => BdaeFile.colMajor(ibRaw, k)),
        counts, joints, weights,
      });
    }
    return out;
  }

  tracks() {
    return this.table(this.u(this.r + 0x10), this.u(this.r + 0x14), 36).map(q => {
      const name = this.name(this.u(q)), d = this.u(q + 8), tg = this.u(q + 24);
      const target = this.name(this.u(tg + 4)), channel = this.u(tg + 8);
      const keys = this.u(d + 4), nvals = this.u(d + 16);
      if (!keys || nvals % keys) throw new BdaeError('cardinalidad de pista');
      const tp = this.span(this.u(d + 8), 4 * keys);
      const times = new Int32Array(keys);
      for (let i = 0; i < keys; i++) times[i] = this.dv.getInt32(tp + 4 * i, true);
      const values = this.f32(this.u(d + 20), nvals);
      for (let i = 1; i < keys; i++) if (times[i] < times[i - 1]) throw new BdaeError('pista desordenada');
      if (!values.every(Number.isFinite)) throw new BdaeError('pista no finita');
      return { name, target, channel, components: nvals / keys, keys, times, values, interpolation: this.u(d + 24) };
    });
  }

  clips() {
    return this.table(this.u(this.r + 0x1c), this.u(this.r + 0x20), 12).map(q => {
      const c = { name: this.name(this.u(q)), start: this.u(q + 4), end: this.u(q + 8) };
      if (c.end < c.start) throw new BdaeError('clip negativo');
      return c;
    });
  }
}

// --- matemática de pose -------------------------------------------------

export function mul(a, b) {
  const m = new Float64Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[i * 4 + k] * b[k * 4 + j]; m[i * 4 + j] = s;
  }
  return m;
}

/** T·R(conj(q))·S; transform = [tx,ty,tz, qx,qy,qz,qw (almacenado), sx,sy,sz]. */
export function localMatrix(t) {
  let [x, y, z, w] = [t[3], t[4], t[5], t[6]];
  const n = Math.hypot(x, y, z, w);
  if (!(n > 1e-12)) throw new BdaeError('cuaternión nulo');
  x = -x / n; y = -y / n; z = -z / n; w /= n;
  const [a, b, c] = [t[7], t[8], t[9]];
  return Float64Array.of(
    (1 - 2 * (y * y + z * z)) * a, 2 * (x * y - z * w) * b, 2 * (x * z + y * w) * c, t[0],
    2 * (x * y + z * w) * a, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z - x * w) * c, t[1],
    2 * (x * z - y * w) * a, 2 * (y * z + x * w) * b, (1 - 2 * (x * x + y * y)) * c, t[2],
    0, 0, 0, 1);
}

/** Eje de una pista de canal 9: xyz normalizado de la rotación de reposo, o +Y. */
export function scalarRotationAxis(restQ) {
  const n = Math.hypot(restQ[0], restQ[1], restQ[2]);
  if (n > 1e-6) return [restQ[0] / n, restQ[1] / n, restQ[2] / n];
  return [0, 1, 0];
}

/** SLERP de CQuaternion (0x2996c0): niega si dot<0; lerp normalizado si 1-dot<0.05. */
export function slerp(a, b, f) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map(v => -v); d = -d; }
  if (1 - d < 0.05) {
    const q = a.map((v, k) => (1 - f) * v + f * b[k]), m = Math.hypot(...q);
    return q.map(v => v / m);
  }
  const th = Math.acos(Math.min(1, d)), s = Math.sin(th), ka = Math.sin((1 - f) * th) / s, kb = Math.sin(f * th) / s;
  return a.map((v, k) => ka * v + kb * b[k]);
}

export function sampleTrack(tr, t) {
  const { times, values, components: n } = tr;
  let lo = 0, hi = times.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m + 1; else hi = m; }
  const at = i => Array.from(values.subarray ? values.subarray(i * n, i * n + n) : values.slice(i * n, i * n + n));
  if (lo === 0) return at(0);
  if (lo >= times.length) return at(times.length - 1);
  const a = at(lo - 1), b = at(lo);
  const span = times[lo] - times[lo - 1], f = span > 0 ? (t - times[lo - 1]) / span : 0;
  if (tr.channel === 5) return slerp(a, b, f);
  return a.map((v, k) => (1 - f) * v + f * b[k]);
}

export class Rig {
  constructor(file) {
    this.file = file;
    this.nodes = file.nodes();
    this.meshes = file.meshes();
    this.skins = file.skins();
    this.parents = this.nodes.map(n => n.parent);
    this.parents.forEach((p, i) => { if (!(p >= -1 && p < i)) throw new BdaeError('jerarquía no topológica'); });
    this.byName = new Map(); this.bySid = new Map();
    for (const n of this.nodes) {
      if (!this.byName.has(n.name)) this.byName.set(n.name, []);
      this.byName.get(n.name).push(n.index);
      if (n.sid) { if (!this.bySid.has(n.sid)) this.bySid.set(n.sid, []); this.bySid.get(n.sid).push(n.index); }
    }
  }

  restPose() { return this.nodes.map(n => n.transform.slice()); }

  bind(tracks) {
    const bound = [], skipped = [];
    for (const tr of tracks) {
      const ids = this.byName.get(tr.target) ?? [], ch = CHANNELS[tr.channel];
      let reason = null;
      if (ids.length !== 1) reason = 'nodo ausente o ambiguo';
      else if (!ch || !['translation', 'rotation', 'scale'].includes(ch.kind)) reason = `canal ${tr.channel} no aplicable a nodo`;
      else if (tr.components !== ({ quaternion: 4, angle: 1 }[ch.axes] ?? ch.axes.length)) reason = 'componentes no coinciden con el canal';
      if (reason) { skipped.push({ name: tr.name, reason }); continue; }
      const node = ids[0], b = { node, track: tr, kind: ch.kind, axes: ch.axes };
      if (ch.axes === 'angle') b.axis = scalarRotationAxis(this.nodes[node].transform.slice(3, 7));
      bound.push(b);
    }
    return { bound, skipped };
  }

  poseAt(bound, t, rest = null) {
    const local = (rest ?? this.restPose()).map(x => x.slice());
    for (const b of bound) {
      const v = sampleTrack(b.track, t), L = local[b.node];
      if (b.kind === 'translation') b.axes.forEach((a, k) => { L[a] = v[k]; });
      else if (b.kind === 'scale') b.axes.forEach((a, k) => { L[7 + a] = v[k]; });
      else if (b.axes === 'quaternion') L.splice(3, 4, ...v);
      else { const s = Math.sin(v[0] / 2); L.splice(3, 4, b.axis[0] * s, b.axis[1] * s, b.axis[2] * s, Math.cos(v[0] / 2)); }
    }
    return local;
  }

  globals(local) {
    const g = [];
    local.forEach((t, i) => { const m = localMatrix(t), p = this.parents[i]; g.push(p < 0 ? m : mul(g[p], m)); });
    return g;
  }

  skinBones(skin) {
    return skin.boneSids.map(s => {
      const ids = this.bySid.get(s) ?? [];
      if (ids.length !== 1) throw new BdaeError(`hueso ${s} no resuelto`);
      return ids[0];
    });
  }

  /** Posiciones deformadas (Float64Array 3n) por skinning lineal. */
  deform(skin, g) {
    const mesh = this.meshes.get(skin.source);
    if (!mesh || mesh.vertexCount !== skin.counts.length) throw new BdaeError('vértices de piel y malla no coinciden');
    const bones = this.skinBones(skin);
    const M = bones.map((b, i) => mul(mul(g[b], skin.inverseBind[i]), skin.bindShape));
    const out = new Float64Array(mesh.positions.length), p = mesh.positions;
    let k = 0;
    for (let v = 0; v < skin.counts.length; v++) {
      const x = p[3 * v], y = p[3 * v + 1], z = p[3 * v + 2];
      let sum = 0;
      for (let c = 0; c < skin.counts[v]; c++, k++) {
        const m = M[skin.joints[k]], w = skin.weights[k];
        sum += w;
        out[3 * v] += w * (m[0] * x + m[1] * y + m[2] * z + m[3]);
        out[3 * v + 1] += w * (m[4] * x + m[5] * y + m[6] * z + m[7]);
        out[3 * v + 2] += w * (m[8] * x + m[9] * y + m[10] * z + m[11]);
      }
      // el juego divide por la suma de pesos (0x2c06ec)
      if (sum !== 1) for (let r = 0; r < 3; r++) out[3 * v + r] /= sum;
    }
    return out;
  }

  /** Piezas rígidas: mallas instanciadas en nodos (p. ej. jefe final, armas). */
  rigidInstances(g) {
    const out = [];
    for (const n of this.nodes) for (const inst of n.instances) {
      const mesh = inst.kind === 3 && this.meshes.get(inst.url);
      if (!mesh) continue;
      const m = g[n.index], p = mesh.positions, v = new Float64Array(p.length);
      for (let i = 0; i < p.length; i += 3) for (let r = 0; r < 3; r++) v[i + r] = m[r * 4] * p[i] + m[r * 4 + 1] * p[i + 1] + m[r * 4 + 2] * p[i + 2] + m[r * 4 + 3];
      out.push({ node: n.name, mesh: inst.url, positions: v });
    }
    return out;
  }

  // --- adaptadores al runtime v0.112 (skin56 / fiend82) -------------------

  /** Piel en el formato que consume skin56Pose (arrays planos). */
  toSkin56(skinName) {
    const skin = this.skins.get(skinName), mesh = this.meshes.get(skin.source);
    const pos = []; for (let i = 0; i < mesh.vertexCount; i++) pos.push(Array.from(mesh.positions.subarray(3 * i, 3 * i + 3)));
    return {
      name: skinName, positions: pos, counts: skin.counts.slice(), joints: skin.joints.slice(), weights: skin.weights.slice(),
      inverseBind: skin.inverseBind.map(m => Array.from(m)), bindShape: Array.from(skin.bindShape),
      parents: this.parents.slice(), boneNodes: this.skinBones(skin), rest: this.restPose(),
      indices: mesh.groups.flatMap(g => Array.from(g.indices)),
    };
  }

  /**
   * Expande pistas escalares (canales 2-4, 7-9, 11-13) a pistas de ancho
   * completo {node, kind, keys, components, times, values} que fiend82Key y
   * characterPose112 aplican sin cambios. Las rotaciones de canal 9 se
   * convierten clave a clave en cuaterniones sobre el eje de reposo; con SLERP
   * equivalen a interpolar el ángulo mientras dos claves difieran menos de π
   * (fiend82Key usa nlerp: error angular pequeño entre claves).
   */
  toFullWidthTracks(bound) {
    return bound.map(b => {
      const { track: tr, node } = b, rest = this.nodes[node].transform;
      const kind = b.kind, comps = kind === 'rotation' ? 4 : 3;
      if (b.axes === 'quaternion' || b.axes.length === 3) {
        return { node, kind, keys: tr.keys, components: comps, times: Array.from(tr.times), values: Array.from(tr.values) };
      }
      const values = [];
      for (let i = 0; i < tr.keys; i++) {
        const v = tr.values[i];
        if (kind === 'rotation') { const s = Math.sin(v / 2); values.push(b.axis[0] * s, b.axis[1] * s, b.axis[2] * s, Math.cos(v / 2)); }
        else {
          const base = kind === 'translation' ? rest.slice(0, 3) : rest.slice(7, 10);
          base[b.axes[0]] = v; values.push(...base);
        }
      }
      return { node, kind, keys: tr.keys, components: comps, times: Array.from(tr.times), values };
    });
  }
}

/** Codifica una pista de ancho completo en el formato base64 de fiend82Prepare. */
export function toFiend82Base64(track) {
  const enc = (arr, int) => {
    const b = new Uint8Array(arr.length * 4), dv = new DataView(b.buffer);
    arr.forEach((v, i) => int ? dv.setInt32(i * 4, v, true) : dv.setFloat32(i * 4, v, true));
    let s = ''; for (const x of b) s += String.fromCharCode(x);
    return btoa(s);
  };
  return { node: track.node, kind: track.kind, keys: track.keys, components: track.components, times: enc(track.times, true), values: enc(track.values, false) };
}
