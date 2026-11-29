// Assembles the static, visible geometry of a level: LVL records -> BDAE scenes -> world-space
// draw batches grouped by material. No game data inside; callers supply a loader.
import { flattenStaticScene, resolveGroupMaterial } from './bres-static.js';
import { trsMatrix, mul, normalMatrix, determinant3 } from './transform.js';
import { normaliseRef } from './lvl.js';

// Record types whose mesh is visible static scenery. Navmeshes (4), portals (32), pickups (35),
// spawn/respawn markers and characters are deliberately excluded (see docs/MAPS-MATERIALS.md).
export const STATIC_VISUAL_TYPES = [1, 2, 6, 8, 9, 29, 34, 36, 37, 38, 39, 40, 41, 42, 44, 45, 46, 47, 49, 51, 54, 71, 80, 132, 133, 134, 135, 7];
export const SECTOR_ONLY = [1];

// loadModel({pack, path}) -> parsed BRES model or null (missing). Must be cached by the caller.
// Defaults are the convention verified against the original collision (docs/MAPS-MATERIALS.md §1).
export function collectInstances(lvl, loadModel, { types = STATIC_VISUAL_TYPES, levelConjugate = true, nodeConjugate = true } = {}) {
  const want = new Set(types);
  const instances = [], draws = [];
  for (const rec of lvl.records) {
    if (!want.has(rec.type) || !rec.mesh) continue;
    const row = { id: rec.id, type: rec.type, kind: rec.kind, ref: rec.mesh, status: 'ok' };
    instances.push(row);
    if (!rec.trs) { row.status = 'no-transform'; continue; }
    const ref = normaliseRef(rec.mesh);
    const model = loadModel(ref);
    if (!model) { row.status = 'missing-model'; continue; }
    const world = trsMatrix(rec.trs, { conjugate: levelConjugate });
    const flat = flattenStaticScene(model, { conjugate: nodeConjugate });
    row.draws = flat.draws.length;
    row.skipped = flat.skipped.length;
    if (!flat.draws.length) row.status = 'no-static-geometry';
    for (const d of flat.draws) draws.push({ instance: row, model, mesh: d.mesh, matrix: mul(world, d.matrix), bindings: d.bindings });
  }
  return { instances, draws };
}

// Merges draws into batches keyed by (model, material). Positions/normals are world space.
// Groups whose classified material is `hidden` (collision proxies) are dropped unless keepHidden.
export function buildBatches(draws, { classify, keepHidden = false } = {}) {
  const batches = new Map();
  for (const d of draws) {
    const mesh = d.model.meshes[d.mesh];
    if (!keepHidden && COLLISION_MESH.test(mesh.name ?? '')) continue; // embedded collision proxy
    const v = mesh.vertices;
    const m = d.matrix, nm = v.normal ? normalMatrix(m) : null, flip = determinant3(m) < 0;
    for (const g of mesh.groups) {
      const res = resolveGroupMaterial(d.model, g, d.bindings);
      const key = res.material < 0 ? `unresolved:${g.material}` : `${modelKey(d.model)}#${res.material}`;
      let b = batches.get(key);
      if (!b) {
        b = { key, model: d.model, material: res.material, via: res.via, materialInfo: res.material >= 0 && classify ? classify(d.model, res.material) : null,
          positions: [], normals: [], colors: [], uv0: [], uv1: [], indices: [], hasNormal: !!v.normal, hasColor: !!v.color, hasUv0: !!v.uv0, hasUv1: !!v.uv1, sources: new Set() };
        batches.set(key, b);
      }
      if (b.materialInfo?.hidden && !keepHidden) continue;
      b.sources.add(d.instance.ref);
      const base = b.positions.length / 3, remap = new Map();
      const idx = g.indices;
      for (let t = 0; t < idx.length; t += 3) {
        const tri = flip ? [idx[t], idx[t + 2], idx[t + 1]] : [idx[t], idx[t + 1], idx[t + 2]]; // keep winding under mirroring
        for (const i of tri) {
          let o = remap.get(i);
          if (o === undefined) {
            o = base + remap.size; remap.set(i, o);
            const x = v.position[3 * i], y = v.position[3 * i + 1], z = v.position[3 * i + 2];
            b.positions.push(m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]);
            if (b.hasNormal) {
              const a = v.normal ? [v.normal[3 * i], v.normal[3 * i + 1], v.normal[3 * i + 2]] : [0, 0, 1];
              const n = nm ? [nm[0] * a[0] + nm[1] * a[1] + nm[2] * a[2], nm[3] * a[0] + nm[4] * a[1] + nm[5] * a[2], nm[6] * a[0] + nm[7] * a[1] + nm[8] * a[2]] : a;
              const l = Math.hypot(...n) || 1;
              b.normals.push(n[0] / l, n[1] / l, n[2] / l);
            }
            if (b.hasColor) for (let c = 0; c < 4; c++) b.colors.push(v.color ? v.color[4 * i + c] : 255);
            if (b.hasUv0) b.uv0.push(v.uv0 ? v.uv0[2 * i] : 0, v.uv0 ? v.uv0[2 * i + 1] : 0);
            if (b.hasUv1) b.uv1.push(v.uv1 ? v.uv1[2 * i] : 0, v.uv1 ? v.uv1[2 * i + 1] : 0);
          }
          b.indices.push(o);
        }
      }
    }
  }
  return [...batches.values()].filter((b) => b.indices.length).map((b) => ({
    ...b, sources: [...b.sources],
    positions: Float32Array.from(b.positions), normals: b.hasNormal ? Float32Array.from(b.normals) : null,
    colors: b.hasColor ? Uint8Array.from(b.colors) : null, uv0: b.hasUv0 ? Float32Array.from(b.uv0) : null,
    uv1: b.hasUv1 ? Float32Array.from(b.uv1) : null, indices: Uint32Array.from(b.indices),
  }));
}

export const COLLISION_MESH = /^(col|colision|collision)(_|\d|$)/i;

const keys = new WeakMap();
let next = 0;
function modelKey(model) { if (!keys.has(model)) keys.set(model, `m${next++}`); return keys.get(model); }

// World-space triangle soup (9 floats per triangle) of a set of draws: used for coverage metrics.
export function drawsToTriangles(draws) {
  const out = [];
  for (const d of draws) {
    const mesh = d.model.meshes[d.mesh], p = mesh.vertices.position, m = d.matrix;
    for (const g of mesh.groups) for (const i of g.indices) {
      const x = p[3 * i], y = p[3 * i + 1], z = p[3 * i + 2];
      out.push(m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]);
    }
  }
  return Float32Array.from(out);
}
