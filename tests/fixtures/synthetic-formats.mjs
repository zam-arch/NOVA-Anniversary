// Builders for SYNTHETIC files in the layouts documented in docs/MAPS-MATERIALS.md.
// They contain no original data and let the decoders be tested without the IPA.

class Builder {
  constructor() { this.buf = new Uint8Array(1 << 16); this.view = new DataView(this.buf.buffer); this.size = 0; }
  alloc(n, align = 4) { this.size = Math.ceil(this.size / align) * align; const o = this.size; this.size += n; return o; }
  u8(o, v) { this.buf[o] = v; }
  u16(o, v) { this.view.setUint16(o, v, true); }
  u32(o, v) { this.view.setUint32(o, v >>> 0, true); }
  f32(o, v) { this.view.setFloat32(o, v, true); }
  str(s) { const b = new TextEncoder().encode(s); const o = this.alloc(4 + b.length + 1); this.u32(o, b.length); this.buf.set(b, o + 4); return o + 4; }
  u32list(values) { const o = this.alloc(4 * values.length); values.forEach((v, i) => this.u32(o + 4 * i, v)); return o; }
  bytes() { return this.buf.slice(0, this.size); }
}

// One image, one textured effect (+ optional lightmap in the ambient slot), one material,
// one rigid mesh (pos/normal/color/uv0/uv1) with a single triangle group, and a scene
// root -> PIVOT child that instances the mesh with a material binding.
export function buildBres({ rootTrs = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1], pivotTrs = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1], lightmap = true, opacity = false, flag7 = 0 } = {}) {
  const b = new Builder();
  const header = b.alloc(32);
  const root = b.alloc(0x74);
  const imgNames = ['albedo.tga', 'room_LightingMap.tga'];
  const images = b.alloc(20 * imgNames.length);
  imgNames.forEach((n, i) => b.u32(images + 20 * i, b.str(n)));
  // texture entries {local, texcoordName, 0, 0, 0, 1.0, 1.0}
  const texEntry = (local, channel) => { const o = b.alloc(28); b.u32(o, local); b.u32(o + 4, b.str(channel)); b.f32(o + 20, 1); b.f32(o + 24, 1); return o; };
  const texList = (entry) => { const o = b.alloc(8); b.u32(o, 1); b.u32(o + 4, entry); return o; };
  const color = (rgba) => { const o = b.alloc(4); rgba.forEach((v, i) => b.u8(o + i, v)); return o; };
  const fx = b.alloc(92);
  b.u32(fx, b.str('mat0-fx')); b.u32(fx + 4, b.str('mat0'));
  if (lightmap) { b.u32(fx + 8, 1); b.u32(fx + 12, texList(texEntry(1, 'CHANNEL2'))); } else b.u32(fx + 12, color([0x95, 0x95, 0x95, 0xff]));
  b.u32(fx + 16, 1); b.u32(fx + 20, texList(texEntry(0, 'CHANNEL1')));
  b.u32(fx + 28, color([0xe5, 0xe5, 0xe5, 0xff]));
  b.u32(fx + 36, color([0, 0, 0, 1]));
  b.u32(fx + 48, color([0, 0, 0, 0xff])); b.f32(fx + 52, 1);
  if (opacity) { b.u32(fx + 56, 1); b.u32(fx + 60, texList(texEntry(0, 'CHANNEL1'))); } else b.u32(fx + 60, color([255, 255, 255, 255]));
  b.f32(fx + 64, 1);
  const fxImages = lightmap ? [1, 0] : [0];
  b.u32(fx + 76, fxImages.length); b.u32(fx + 80, b.u32list(fxImages.map((_, i) => i)));
  b.u32(fx + 84, fxImages.length); b.u32(fx + 88, b.u32list(fxImages));
  // fix local indices: albedo is local index of image 0 within fxImages
  const albedoLocal = fxImages.indexOf(0), lmLocal = fxImages.indexOf(1);
  b.u32(b.view.getUint32(b.view.getUint32(fx + 20, true) + 4, true), albedoLocal);
  if (lightmap) b.u32(b.view.getUint32(b.view.getUint32(fx + 12, true) + 4, true), lmLocal);
  if (opacity) b.u32(b.view.getUint32(b.view.getUint32(fx + 60, true) + 4, true), albedoLocal);

  const mat = b.alloc(64);
  b.u32(mat, b.str('mat0')); b.u32(mat + 4, b.view.getUint32(mat, true)); b.u32(mat + 24, 0); b.u32(mat + 28, flag7);

  // Mesh: 3 vertices, stride 44: pos(0) normal(12) uv0(24) uv1(32) color(40)
  const stride = 44, verts = [[0, 0, 0], [100, 0, 0], [0, 100, 0]];
  const vdata = b.alloc(stride * 3);
  verts.forEach((p, i) => {
    const o = vdata + i * stride;
    p.forEach((v, k) => b.f32(o + 4 * k, v));
    [0, 0, 1].forEach((v, k) => b.f32(o + 12 + 4 * k, v));
    b.f32(o + 24, i * 0.5); b.f32(o + 28, 1 - i * 0.25);
    b.f32(o + 32, 0.1 * i); b.f32(o + 36, 0.2 * i);
    [10 * i, 20, 30, 255].forEach((v, k) => b.u8(o + 40 + k, v));
  });
  const offsets = [0, 12, 40, 24, 32], types = [6, 6, 1, 6, 6];
  const vdesc = b.alloc(32);
  b.u32(vdesc, stride); b.u32(vdesc + 4, 5); b.u32(vdesc + 8, b.u32list(offsets)); b.u32(vdesc + 12, 5);
  b.u32(vdesc + 16, b.u32list(types)); b.u32(vdesc + 20, 5); b.u32(vdesc + 24, b.u32list([0, 0, 0, 0, 0])); b.u32(vdesc + 28, vdata);
  const idx = b.alloc(6, 2); [0, 1, 2].forEach((v, i) => b.u16(idx + 2 * i, v));
  const group = b.alloc(60);
  b.u32(group + 4, b.str('mat0')); b.u32(group + 8, 1);
  [0x00, 0x01, 0xff, 0xff, 0x03, 0xff, 0xff, 0x04].forEach((v, i) => b.u8(group + 12 + i, v));
  b.u32(group + 24, 3); b.u32(group + 28, idx);
  const md = b.alloc(24);
  b.u32(md, 1); b.u32(md + 4, 3); b.u32(md + 8, vdesc); b.u32(md + 12, 1); b.u32(md + 16, group);
  const meshes = b.alloc(16);
  b.u32(meshes, b.str('Obj-mesh')); b.u32(meshes + 4, b.str('Obj')); b.u32(meshes + 8, 0); b.u32(meshes + 12, md);

  // Scene: root node -> PIVOT node with instance_geometry(#Obj-mesh) binding mat0 -> material 0
  const bind = b.alloc(20); b.u32(bind + 4, b.str('#mat0')); b.u32(bind + 8, 0);
  const geo = b.alloc(20); b.u32(geo + 4, b.str('#Obj-mesh')); b.u32(geo + 12, 1); b.u32(geo + 16, bind);
  const inst = b.alloc(8); b.u32(inst, 3); b.u32(inst + 4, geo);
  const node = (name, trs) => { const o = b.alloc(80); b.u32(o, b.str(name + '-node')); b.u32(o + 4, b.str(name)); trs.forEach((v, i) => b.f32(o + 12 + 4 * i, v)); return o; };
  const rootNode = node('Obj', rootTrs);
  const pivot = node('Obj_PIVOT', pivotTrs);
  b.u32(rootNode + 56, 1); b.u32(rootNode + 60, pivot);
  b.u32(pivot + 64, 1); b.u32(pivot + 68, inst);
  // child table must be contiguous NODE records: pivot is a single record, fine.
  const scene = b.alloc(16); b.u32(scene, b.str('synthetic.max')); b.u32(scene + 8, 1); b.u32(scene + 12, rootNode);

  b.u32(root + 0x34, imgNames.length); b.u32(root + 0x38, images);
  b.u32(root + 0x3c, 1); b.u32(root + 0x40, fx);
  b.u32(root + 0x44, 1); b.u32(root + 0x48, mat);
  b.u32(root + 0x4c, 1); b.u32(root + 0x50, meshes);
  b.u32(root + 0x70, scene);
  const out = b.bytes();
  out.set([0x42, 0x52, 0x45, 0x53, 0xfe, 0xff], header);
  const v = new DataView(out.buffer);
  v.setUint32(12, out.length, true); v.setUint32(28, root, true);
  return out;
}

// LVL with a string table and the given records [{type, id, trs?, refs:{offset: string}, length}]
export function buildLvl(records) {
  const strings = ['', 'dummy.xml'];
  const strIndex = (s) => { let k = 0; for (const x of strings) { if (x === s) return k; k += new TextEncoder().encode(x).length + 1; } strings.push(s); return strIndex(s); };
  for (const r of records) for (const s of Object.values(r.refs ?? {})) strIndex(s);
  const table = new TextEncoder().encode(strings.map((s) => s + '\0').join(''));
  const bodyParts = records.map((r) => {
    const rec = new Uint8Array(4 + r.length), dv = new DataView(rec.buffer);
    dv.setUint16(0, r.type, true); dv.setUint16(2, r.length, true); dv.setUint32(4, r.id, true);
    if (r.trs) { r.trs.forEach((x, i) => dv.setFloat32(8 + 4 * i, x, true)); rec.set([1, 0xcc, 0xcc, 0xcc], 48); }
    for (const [off, s] of Object.entries(r.refs ?? {})) dv.setUint32(+off, strIndex(s), true);
    return rec;
  });
  const bodyLen = bodyParts.reduce((a, x) => a + x.length, 0) + 2;
  const out = new Uint8Array(32 + table.length + 28 + bodyLen), dv = new DataView(out.buffer);
  dv.setUint16(0, 90, true); dv.setUint16(2, records.length, true); dv.setUint32(4, records.filter((r) => r.type === 1).length, true); dv.setUint32(28, table.length, true);
  out.set(table, 32);
  const sub = 32 + table.length;
  dv.setUint32(sub + 12, 1, true); dv.setUint32(sub + 24, bodyLen, true);
  let o = sub + 28;
  for (const p of bodyParts) { out.set(p, o); o += p.length; }
  return out;
}

// PVRTC1 4bpp: all blocks with the same colour words and modulation.
export function buildPvrtc4(w, h, { colourA, colourB, modulation = 0, punch = false }) {
  const nbx = Math.max(2, w / 4), nby = Math.max(2, h / 4), out = new Uint8Array(nbx * nby * 8), dv = new DataView(out.buffer);
  for (let i = 0; i < nbx * nby; i++) { dv.setUint32(8 * i, modulation, true); dv.setUint32(8 * i + 4, ((colourB << 16) | (colourA & 0xfffe) | (punch ? 1 : 0)) >>> 0, true); }
  return out;
}

export function wrapBtex(data, { width, height, type = 0x19, bpp = 4, alpha = false, mips = 0 }) {
  const out = new Uint8Array(60 + data.length), dv = new DataView(out.buffer);
  out.set(new TextEncoder().encode('BTEXpvr\0'), 0);
  const words = [52, height, width, mips, type | (alpha ? 0x8000 : 0), data.length, bpp, 0, 0, 0, alpha ? 1 : 0, 0x21525650, 1];
  words.forEach((x, i) => dv.setUint32(8 + 4 * i, x, true));
  out.set(data, 60);
  return out;
}
