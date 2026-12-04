// Adapter: assembled level draws -> per-LVL-record render sectors in the shared render-core
// contract (thread "motor gráfico móvil", engine/render/):
//   {id, kind, type, ref, aabb:[min,max],
//    mesh:{positions, normals, colors, uvs, uvs2, indices},
//    submeshes:[{start, count, material:{name, texture, lightmap, lightmapScale, blend, twoSided,
//                depthWrite, polygonOffset, vertexColor, alphaCutoff, status, evidence}}]}
// One sector per LVL record so the renderer can cull and stream by record. No game data inside.
import { buildBatches } from './level-assembly.js';

// classifyMaterial alphaMode -> render-core blend. blend is drawn sorted with depthWrite off;
// alphaTest is reserved for materials proven to be cutout (none yet: see docs/MAPS-MATERIALS.md).
const BLEND = { opaque: 'opaque', blend: 'blend', additive: 'additive', cutout: 'alphaTest' };

export function toRenderSectors(draws, { classify, lightmapScale = 1 } = {}) {
  const byRecord = new Map();
  for (const d of draws) {
    const k = `${d.instance.type}:${d.instance.id}`;
    if (!byRecord.has(k)) byRecord.set(k, []);
    byRecord.get(k).push(d);
  }
  const sectors = [];
  for (const [key, list] of byRecord) {
    const inst = list[0].instance;
    const batches = buildBatches(list, { classify });
    let vertices = 0, indices = 0;
    for (const b of batches) { vertices += b.positions.length / 3; indices += b.indices.length; }
    const mesh = {
      positions: new Float32Array(vertices * 3), normals: new Float32Array(vertices * 3), colors: new Uint8Array(vertices * 4).fill(255),
      uvs: new Float32Array(vertices * 2), uvs2: new Float32Array(vertices * 2), indices: new Uint32Array(indices),
    };
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const submeshes = [];
    let vo = 0, io = 0;
    for (const b of batches) {
      const n = b.positions.length / 3;
      mesh.positions.set(b.positions, vo * 3);
      if (b.normals) mesh.normals.set(b.normals, vo * 3);
      if (b.colors) mesh.colors.set(b.colors, vo * 4);
      if (b.uv0) mesh.uvs.set(b.uv0, vo * 2);
      if (b.uv1) mesh.uvs2.set(b.uv1, vo * 2);
      for (let i = 0; i < b.indices.length; i++) mesh.indices[io + i] = b.indices[i] + vo;
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
        const x = b.positions[3 * i + c];
        if (x < min[c]) min[c] = x; if (x > max[c]) max[c] = x;
      }
      submeshes.push({ start: io, count: b.indices.length, material: renderMaterial(b, lightmapScale) });
      vo += n; io += b.indices.length;
    }
    sectors.push({ id: key, kind: inst.kind, type: inst.type, ref: inst.ref, aabb: [min, max], mesh, submeshes });
  }
  return sectors;
}

function renderMaterial(batch, lightmapScale) {
  const info = batch.materialInfo;
  if (!info) return { name: null, texture: null, lightmap: null, blend: 'opaque', twoSided: false, depthWrite: true, polygonOffset: 0, vertexColor: !!batch.colors, status: 'pending', evidence: [`unresolved material ${batch.key}`] };
  const blend = BLEND[info.alphaMode] ?? 'opaque';
  return {
    name: info.name,
    texture: info.diffuse?.image ?? null,
    color: info.diffuse ? null : info.diffuseColor, // RGBA8 flat colour when there is no albedo texture
    lightmap: info.lightmap && info.lightmap.uvSet === 'uv1' ? info.lightmap.image : null,
    lightmapScale,
    blend,
    twoSided: blend !== 'opaque', // hypothesis: transparent cards are single quads seen from both sides
    depthWrite: blend === 'opaque' || blend === 'alphaTest',
    polygonOffset: 0,
    vertexColor: !!batch.colors,
    alphaCutoff: blend === 'alphaTest' ? 0.5 : undefined,
    status: info.evidence.some((e) => e.startsWith('hypothesis')) ? 'hypothesis' : 'verified',
    evidence: info.evidence,
  };
}
