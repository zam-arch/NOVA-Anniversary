// Generador de archivos BRES/BDAE sintéticos para pruebas. No contiene datos
// del juego: sólo reproduce la disposición documentada en docs/BDAE-SKELETON.md.

class Heap {
  constructor() { this.bytes = []; }
  get size() { return this.bytes.length; }
  align() { while (this.bytes.length % 4) this.bytes.push(0); }
  reserve(n) { this.align(); const o = this.bytes.length; for (let i = 0; i < n; i++) this.bytes.push(0); return o; }
  setU32(o, v) { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, v >>> 0, true); for (let i = 0; i < 4; i++) this.bytes[o + i] = b.getUint8(i); }
  setF32(o, v) { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v, true); for (let i = 0; i < 4; i++) this.bytes[o + i] = b.getUint8(i); }
  str(s) { const o = this.bytes.length; for (const c of new TextEncoder().encode(s)) this.bytes.push(c); this.bytes.push(0); return o; }
  u32s(a) { const o = this.reserve(4 * a.length); a.forEach((v, i) => this.setU32(o + 4 * i, v)); return o; }
  i32s(a) { return this.u32s(a.map(v => v >>> 0)); }
  f32s(a) { const o = this.reserve(4 * a.length); a.forEach((v, i) => this.setF32(o + 4 * i, v)); return o; }
  u16s(a) { this.align(); const o = this.bytes.length; for (const v of a) this.bytes.push(v & 255, v >> 8); return o; }
  u8s(a) { const o = this.bytes.length; for (const v of a) this.bytes.push(v); return o; }
}

const colMajor = m => [0, 1, 2, 3].flatMap(c => [0, 1, 2, 3].map(r => m[r * 4 + c]));

/**
 * spec = { meshes:[{name, positions:[[x,y,z]], indices:[...]}],
 *          nodes:[{name, sid, parent, transform:[10], instances:[{kind,url}]}],
 *          skins:[{name, source, bindShape:[16 fila], boneSids:[], inverseBind:[[16 fila]], counts, joints, weights}],
 *          tracks:[{name, target, channel, times:[], values:[]}], clips:[{name,start,end}] }
 */
export function buildBdae(spec) {
  const h = new Heap();
  h.reserve(0x20); // cabecera
  const root = h.reserve(0x74);
  const R = (off, v) => h.setU32(root + off, v);

  // mallas
  const meshes = spec.meshes ?? [];
  const partTable = h.reserve(16 * meshes.length);
  meshes.forEach((m, i) => {
    const stride = 12, n = m.positions.length;
    const data = h.f32s(m.positions.flat());
    const offs = h.u32s([0]), types = h.u32s([6]), flags = h.u32s([0]);
    const vd = h.u32s([stride, 1, offs, 0, types, 0, flags, data]);
    const idx = h.u16s(m.indices);
    const g = h.reserve(60);
    h.setU32(g + 4, h.str('mat_' + i)); h.setU32(g + 8, m.indices.length / 3); h.setU32(g + 24, m.indices.length); h.setU32(g + 28, idx);
    const d = h.u32s([0, n, vd, 1, g]);
    const e = partTable + 16 * i;
    h.setU32(e, h.str(m.name)); h.setU32(e + 8, 0); h.setU32(e + 12, d);
  });
  R(0x4c, meshes.length); R(0x50, partTable);

  // controladores de piel
  const skins = spec.skins ?? [];
  const ctrl = h.reserve(12 * skins.length);
  skins.forEach((s, i) => {
    const nb = s.boneSids.length, uniq = [...new Set(s.weights)];
    const o = h.reserve(0x6c);
    h.setU32(o, h.str('#' + s.source));
    colMajor(s.bindShape).forEach((v, k) => h.setF32(o + 4 + 4 * k, v));
    h.setU32(o + 0x44, nb); h.setU32(o + 0x48, h.u32s(s.boneSids.map(x => h.str(x))));
    h.setU32(o + 0x50, h.f32s(s.inverseBind.flatMap(colMajor)));
    h.setU32(o + 0x54, uniq.length); h.setU32(o + 0x58, h.f32s(uniq));
    h.setU32(o + 0x5c, s.counts.length); h.setU32(o + 0x60, h.u8s(s.counts));
    h.setU32(o + 0x64, 2 * s.joints.length); h.setU32(o + 0x68, h.u16s(s.joints.flatMap((j, k) => [j, uniq.indexOf(s.weights[k])])));
    h.setU32(ctrl + 12 * i, 0); h.setU32(ctrl + 12 * i + 4, h.str(s.name)); h.setU32(ctrl + 12 * i + 8, o);
  });
  R(0x54, skins.length); R(0x58, ctrl);

  // escena (nodos de 80 bytes; hijos contiguos)
  const nodes = spec.nodes ?? [];
  if (nodes.length) {
    const children = nodes.map((_, i) => nodes.map((n, j) => n.parent === i ? j : -1).filter(j => j >= 0));
    const roots = nodes.map((n, j) => n.parent < 0 ? j : -1).filter(j => j >= 0);
    const addr = new Array(nodes.length);
    const place = list => { const base = h.reserve(80 * list.length); list.forEach((j, k) => { addr[j] = base + 80 * k; }); return base; };
    const rootBase = place(roots);
    const order = [...roots];
    const childBase = {};
    for (let q = 0; q < order.length; q++) {
      const j = order[q];
      if (children[j].length) { childBase[j] = place(children[j]); order.push(...children[j]); }
    }
    nodes.forEach((n, j) => {
      const o = addr[j];
      h.setU32(o, h.str(n.name)); if (n.sid) h.setU32(o + 8, h.str(n.sid));
      n.transform.forEach((v, k) => h.setF32(o + 12 + 4 * k, v));
      h.setU32(o + 52, 1); h.setU32(o + 56, children[j].length); h.setU32(o + 60, childBase[j] ?? 0);
      const inst = n.instances ?? [];
      if (inst.length) {
        // entradas de 8 bytes {tipo, puntero} seguidas de los bloques de instancia (url en +4)
        const ib = h.reserve(8 * inst.length + 24 * inst.length);
        inst.forEach((x, k) => {
          const blk = ib + 8 * inst.length + 24 * k;
          h.setU32(ib + 8 * k, x.kind); h.setU32(ib + 8 * k + 4, blk); h.setU32(blk + 4, h.str('#' + x.url));
        });
        h.setU32(o + 64, inst.length); h.setU32(o + 68, ib);
      }
    });
    const sc = h.u32s([0, 0, roots.length, rootBase]);
    R(0x70, sc);
  }

  // pistas
  const tracks = spec.tracks ?? [];
  const tt = h.reserve(36 * tracks.length);
  tracks.forEach((t, i) => {
    const times = h.i32s(t.times), values = h.f32s(t.values);
    const d = h.u32s([4, t.times.length, times, 6, t.values.length, values, 15, 0]);
    const tg = h.u32s([0xffffffff, h.str(t.target), t.channel, 0xffffffff, 0]);
    const q = tt + 36 * i;
    h.setU32(q, h.str(t.name)); h.setU32(q + 4, 3); h.setU32(q + 8, d); h.setU32(q + 12, 1); h.setU32(q + 20, 1); h.setU32(q + 24, tg);
  });
  R(0x10, tracks.length); R(0x14, tt);
  const clips = spec.clips ?? [];
  const ct = h.reserve(12 * clips.length);
  clips.forEach((c, i) => { h.setU32(ct + 12 * i, h.str(c.name)); h.setU32(ct + 12 * i + 4, c.start); h.setU32(ct + 12 * i + 8, c.end); });
  R(0x1c, clips.length); R(0x20, ct);

  h.align();
  const out = new Uint8Array(h.bytes);
  out.set([0x42, 0x52, 0x45, 0x53, 0xfe, 0xff], 0);
  const dv = new DataView(out.buffer);
  dv.setUint32(12, out.length, true); dv.setUint32(28, root, true);
  return out;
}
