// BRES (.bdae) decoder for STATIC map geometry, materials, effects and scene nodes.
// Skinned meshes, skeletons and animation tracks are out of scope here (BDAE thread);
// they are listed (mesh.kind !== 0) but not decoded.
//
// Layout facts verified against the local N.O.V.A. 1.0.6 data (see docs/MAPS-MATERIALS.md):
//   header  : "BRES\xfe\xff", u32 @12 = file length, u32 @28 = root offset
//   root    : +0x34/+0x38 images (20 B), +0x3c/+0x40 effects (92 B), +0x44/+0x48 materials (64 B),
//             +0x4c/+0x50 meshes (16 B), +0x70 scene
//   strings : NUL terminated, preceded by a u32 length (checked when present)
import { Reader, FormatError } from './reader.js';
import { trsMatrix, mul, IDENTITY } from './transform.js';

const IMAGE = 20, EFFECT = 92, MATERIAL = 64, MESH = 16, GROUP = 60, NODE = 80;

// Effect colour/texture slots: [typeWordIndex, pointerWordIndex]. type 0 = RGBA8 colour, 1 = texture list.
// Names follow the COLLADA common profile order the exporter appears to use; 'slot3' is not identified.
const SLOTS = { ambient: [2, 3], diffuse: [4, 5], specular: [6, 7], slot3: [8, 9], reflective: [11, 12], transparent: [14, 15] };

// Group input map (8 bytes at group+12): index of the vertex attribute feeding each semantic, 0xff = unused.
// Slot meaning established by correlation (position always 0, CHANNEL2/lightmap ⇔ slot 7).
export const INPUT_SLOTS = ['position', 'normal', 'input2', 'input3', 'uv0', 'input5', 'input6', 'uv1'];

export function isBres(bytes) {
  return bytes.length >= 32 && bytes[0] === 0x42 && bytes[1] === 0x52 && bytes[2] === 0x45 && bytes[3] === 0x53 && bytes[4] === 0xfe && bytes[5] === 0xff;
}

export function parseBres(bytes, { decodeVertices = true } = {}) {
  const r = new Reader(bytes);
  if (!isBres(r.bytes)) throw new FormatError('not a BRES file', 0);
  if (r.u32(12) !== r.length) throw new FormatError('BRES length mismatch', 12);
  const root = r.u32(28);
  r.check(root, 0x74);
  const str = (p) => (p ? r.cstring(p) : null);

  const images = r.table(r.u32(root + 0x34), r.u32(root + 0x38), IMAGE).map((o, index) => ({ index, name: str(r.u32(o)) }));

  const effects = r.table(r.u32(root + 0x3c), r.u32(root + 0x40), EFFECT).map((o, index) => decodeEffect(r, o, index, images.length));

  const materials = r.table(r.u32(root + 0x44), r.u32(root + 0x48), MATERIAL).map((o, index) => {
    const w = r.u32s(o, 16);
    const effect = w[6];
    if (effect >= effects.length) throw new FormatError(`material effect index ${effect}`, o);
    return {
      index, name: str(w[0]), effect,
      flag7: w[7], // 1 on 76 materials, almost all with additive textures: hypothesis "additive"; kept raw
      raw: w.slice(7),
    };
  });

  const meshes = r.table(r.u32(root + 0x4c), r.u32(root + 0x50), MESH).map((o, index) => {
    const id = str(r.u32(o)), name = str(r.u32(o + 4)), kind = r.u32(o + 8), data = r.u32(o + 12);
    const mesh = { index, id, name, kind };
    if (kind === 0) Object.assign(mesh, decodeRigidMesh(r, data, decodeVertices));
    return mesh;
  });

  const scene = decodeScene(r, r.u32(root + 0x70), meshes, materials);
  return { images, effects, materials, meshes, scene };
}

function decodeEffect(r, o, index, imageCount) {
  const w = r.u32s(o, 23);
  const imageList = r.table(w[21], w[22], 4, 64).map((p) => r.u32(p));
  for (const i of imageList) if (i >= imageCount) throw new FormatError(`effect image index ${i}`, o);
  const samplerList = r.table(w[19], w[20], 4, 64).map((p) => r.u32(p));
  const slots = {};
  for (const [slot, [ti, pi]] of Object.entries(SLOTS)) {
    const type = w[ti], ptr = w[pi];
    if (type === 0) {
      slots[slot] = { kind: 'color', rgba: ptr ? Array.from(r.slice(ptr, 4)) : null };
    } else if (type === 1) {
      const count = r.u32(ptr), list = r.u32(ptr + 4);
      slots[slot] = {
        kind: 'texture',
        textures: r.table(count, list, 28, 16).map((t) => {
          const local = r.u32(t);
          if (local >= imageList.length) throw new FormatError(`texture slot index ${local}`, t);
          return { local, image: imageList[local], texcoord: r.u32(t + 4) ? r.cstring(r.u32(t + 4)) : null, params: r.f32s(t + 20, 2) };
        }),
      };
    } else throw new FormatError(`unknown effect slot type ${type}`, o + 4 * ti);
  }
  return {
    index, name: w[0] ? r.cstring(w[0]) : null, slots,
    shininess: r.f32(o + 40), reflectivity: r.f32(o + 52), transparency: r.f32(o + 64),
    word17: w[17], word18: w[18], samplers: samplerList, images: imageList,
  };
}

function decodeRigidMesh(r, d, decodeVertices) {
  const vertexCount = r.u32(d + 4), v = r.u32(d + 8);
  const stride = r.u32(v), attrCount = r.u32(v + 4);
  if (!vertexCount || attrCount < 1 || attrCount > 16 || stride < 12 || stride > 256) throw new FormatError('vertex descriptor', v);
  const offsets = r.table(attrCount, r.u32(v + 8), 4).map((p) => r.u32(p));
  const types = r.table(attrCount, r.u32(v + 16), 4).map((p) => r.u32(p));
  const flags = r.table(attrCount, r.u32(v + 24), 4).map((p) => r.u32(p));
  const dataOffset = r.u32(v + 28);
  r.check(dataOffset, vertexCount * stride);
  const sorted = [...offsets].sort((a, b) => a - b);
  const attributes = offsets.map((offset, i) => {
    const next = sorted.find((x) => x > offset);
    const bytes = (next === undefined ? stride : next) - offset;
    const type = types[i];
    if (type !== 1 && type !== 6) throw new FormatError(`attribute type ${type}`, v);
    const components = type === 6 ? bytes / 4 : bytes;
    if (!Number.isInteger(components) || components < 1 || components > 4) throw new FormatError('attribute width', v);
    return { index: i, offset, type: type === 6 ? 'f32' : 'u8', components, flag: flags[i] };
  });
  if (offsets[0] !== 0 || attributes[0].type !== 'f32' || attributes[0].components !== 3) throw new FormatError('position attribute', v);

  const groups = r.table(r.u32(d + 12), r.u32(d + 16), GROUP).map((g, index) => {
    const triangles = r.u32(g + 8), indexCount = r.u32(g + 24), ip = r.u32(g + 28);
    if (indexCount !== triangles * 3) throw new FormatError('group index count', g);
    const inputs = {};
    for (let k = 0; k < 8; k++) {
      const a = r.u8(g + 12 + k);
      if (a === 0xff) continue;
      if (a >= attrCount) throw new FormatError('group input index', g + 12 + k);
      inputs[INPUT_SLOTS[k]] = a;
    }
    r.check(ip, indexCount * 2);
    const indices = new Uint16Array(indexCount);
    let max = 0;
    for (let i = 0; i < indexCount; i++) { const x = r.view.getUint16(ip + 2 * i, true); indices[i] = x; if (x > max) max = x; }
    if (indexCount && max >= vertexCount) throw new FormatError('index out of range', ip);
    return { index, material: r.u32(g + 4) ? r.cstring(r.u32(g + 4)) : null, triangles, inputs, inputMapHex: Array.from(r.slice(g + 12, 8), (x) => x.toString(16).padStart(2, '0')).join(''), indices };
  });

  // Semantic assignment: from group input maps (must agree between groups) + the u8 attribute = colour.
  const semantic = {};
  for (const g of groups) for (const [k, a] of Object.entries(g.inputs)) {
    if (semantic[k] !== undefined && semantic[k] !== a) throw new FormatError(`groups disagree on ${k}`, d);
    semantic[k] = a;
  }
  const colorAttr = attributes.find((a) => a.type === 'u8' && a.components === 4);
  if (colorAttr) semantic.color = colorAttr.index;
  if (semantic.position === undefined) semantic.position = 0;

  const mesh = { vertexCount, stride, attributes, semantic, groups };
  if (decodeVertices) {
    mesh.vertices = {};
    for (const [name, ai] of Object.entries(semantic)) {
      const a = attributes[ai];
      const out = a.type === 'f32' ? new Float32Array(vertexCount * a.components) : new Uint8Array(vertexCount * a.components);
      for (let i = 0; i < vertexCount; i++) {
        const base = dataOffset + i * stride + a.offset;
        for (let c = 0; c < a.components; c++) {
          const val = a.type === 'f32' ? r.view.getFloat32(base + 4 * c, true) : r.bytes[base + c];
          if (a.type === 'f32' && !Number.isFinite(val)) throw new FormatError(`non-finite ${name}`, base);
          out[i * a.components + c] = val;
        }
      }
      mesh.vertices[name] = out;
    }
  }
  return mesh;
}

function decodeScene(r, sc, meshes, materials) {
  if (!sc) return { name: null, roots: [] };
  const byId = new Map(meshes.map((m) => [m.id, m]));
  const matByName = new Map(materials.map((m) => [m.name, m]));
  const seen = new Set();
  const node = (o, depth) => {
    if (depth > 64 || seen.has(o)) throw new FormatError('node cycle/depth', o);
    seen.add(o);
    r.check(o, NODE);
    const w = r.u32s(o, 20);
    const n = { id: w[0] ? r.cstring(w[0]) : null, name: w[1] ? r.cstring(w[1]) : null, trs: r.f32s(o + 12, 10), instances: [], children: [] };
    for (const x of r.table(w[16], w[17], 8, 256)) {
      const type = r.u32(x), p = r.u32(x + 4);
      const inst = { type };
      if (type === 3) { // instance_geometry
        const url = r.cstring(r.u32(p + 4)).replace(/^#/, '');
        inst.url = url;
        inst.mesh = byId.has(url) ? byId.get(url).index : -1;
        inst.bindings = r.table(r.u32(p + 12), r.u32(p + 16), 20, 256).map((b) => {
          const target = r.u32(b + 4) ? r.cstring(r.u32(b + 4)).replace(/^#/, '') : null;
          const material = r.u32(b + 8);
          // Animation banks carry bindings but no material table: kept as -1, not an error.
          return { symbol: r.u32(b) ? r.cstring(r.u32(b)) : target, target, material: material < materials.length ? material : -1 };
        });
      }
      n.instances.push(inst);
    }
    for (const c of r.table(w[14], w[15], NODE, 4096)) n.children.push(node(c, depth + 1));
    return n;
  };
  const roots = r.table(r.u32(sc + 8), r.u32(sc + 12), NODE, 4096).map((o) => node(o, 0));
  return { name: r.u32(sc) ? r.cstring(r.u32(sc)) : null, roots, materialByName: matByName };
}

// Walks the scene and returns one entry per rigid geometry instance with its world matrix.
// Unresolved URLs and non-geometry instances are reported, never guessed.
export function flattenStaticScene(model, { conjugate = false } = {}) {
  const draws = [], skipped = [];
  const visit = (n, parent) => {
    const m = mul(parent, trsMatrix(n.trs, { conjugate }));
    for (const inst of n.instances) {
      if (inst.type !== 3) { skipped.push({ node: n.name, reason: `instance type ${inst.type}` }); continue; }
      const mesh = model.meshes[inst.mesh];
      if (!mesh) { skipped.push({ node: n.name, reason: `unresolved ${inst.url}` }); continue; }
      if (mesh.kind !== 0) { skipped.push({ node: n.name, reason: `mesh kind ${mesh.kind}` }); continue; }
      draws.push({ node: n.name, mesh: mesh.index, matrix: m, bindings: inst.bindings });
    }
    for (const c of n.children) visit(c, m);
  };
  for (const root of model.scene.roots) visit(root, IDENTITY);
  return { draws, skipped };
}

// Material for a group of a given instance: explicit binding first, then by name.
export function resolveGroupMaterial(model, group, bindings = []) {
  const b = bindings.find((x) => x.symbol === group.material || x.target === group.material);
  if (b) return { material: b.material, via: 'binding' };
  const m = model.materials.find((x) => x.name === group.material);
  if (m) return { material: m.index, via: 'name' };
  // Exporter truncation: groups reference "ColorMaterial" while the binding/material is
  // "ColorMaterial_<hex>". Accept a unique prefix match only.
  const pref = bindings.filter((x) => x.symbol?.startsWith(group.material + '_'));
  if (pref.length === 1) return { material: pref[0].material, via: 'binding-prefix' };
  return { material: -1, via: 'unresolved' };
}
