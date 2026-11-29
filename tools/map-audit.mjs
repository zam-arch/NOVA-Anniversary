#!/usr/bin/env node
// Audits every level of a LOCAL, user-supplied N.O.V.A. 1.0.6 IPA with the engine decoders:
// transform conventions, visual-vs-collision coverage (gaps), materials/lightmaps/alpha and texture decoding.
// Writes only statistics, names and hashes (no geometry, pixels or audio) to local/reports/.
//
//   node tools/map-audit.mjs [local/originals/nova-ipad-1.0.6.ipa] [--out local/reports/map-audit.json] [--levels a,b]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { PackSet } from './lib/zip.mjs';
import { parseBres } from '../engine/formats/bres-static.js';
import { parseLvl } from '../engine/formats/lvl.js';
import { parseCol, TriangleGrid, triangleStats } from '../engine/formats/col.js';
import { collectInstances, drawsToTriangles, buildBatches, STATIC_VISUAL_TYPES, SECTOR_ONLY } from '../engine/formats/level-assembly.js';
import { classifyMaterial } from '../engine/formats/material.js';
import { parseBtexHeader, decodeBtex, decodeTga } from '../engine/formats/texture.js';

export const CAMPAIGN_LEVELS = [
  'location_01_ship/level_01', 'location_01_ship/level_02',
  'location_03_monolitic/mc_level_01', 'location_03_monolitic/mc_level_02', 'location_03_monolitic/mc_level_03', 'location_03_monolitic/mc_level_boss',
  'location_04_robotic/RF_level_01', 'location_05_bunker/bk_level_01', 'location_05_bunker/bk_level_02',
  'location_06_jungle/jr_Level_01_part1', 'location_06_jungle/jr_Level_01_part2', 'location_06_jungle/jr_level_02', 'location_06_jungle/jr_tutorial_old',
];
export const EXPECTED_IPA_SHA256 = '8fa64d2169ba9e4f264c708872ddf30151ed14455be48f7937907a582a956772';

const HOLE_TOLERANCE = 64; // beyond this no visible surface exists near walkable collision: counted as a hole
const COVER_TOLERANCE = 16; // source units (~cm); collision is usually authored on/near the render surface
const sha = (b) => createHash('sha256').update(b).digest('hex');

export function openSource(ipaPath) {
  const bytes = readFileSync(ipaPath);
  return { packs: new PackSet(bytes), sha256: sha(bytes) };
}

export function makeLoaders(packs) {
  const models = new Map(), textures = new Map();
  const loadModel = (pack) => ({ pack: p, path }) => {
    const k = (p ?? pack) + '/' + path.toLowerCase();
    if (!models.has(k)) {
      const src = packs.has(p ?? pack, path) ? (p ?? pack) : null;
      let model = null;
      if (src) { try { model = parseBres(packs.read(src, path)); model.source = `${src}/${path}`; } catch (e) { model = null; models.set(k + ':error', e.message); } }
      models.set(k, model);
    }
    return models.get(k);
  };
  const texture = (pack, name) => {
    const file = 'textures_bin/' + name.replace(/\\/g, '/').split('/').pop();
    const key = pack + '/' + file.toLowerCase();
    if (!textures.has(key)) {
      const src = packs.find(file, pack);
      let info = { name, status: 'missing' };
      if (src) {
        const b = packs.read(src, file);
        info = { name, pack: src, sha256: sha(b), bytes: b.length };
        try {
          if (b[0] === 0x42 && b[1] === 0x54) { // BTEX
            const h = parseBtexHeader(b);
            Object.assign(info, { status: 'decoded', format: h.type, width: h.width, height: h.height, mips: h.mipCount, hasAlpha: h.hasAlpha });
            const d = decodeBtex(b, { alpha: 'data' });
            let lowAlpha = 0;
            for (let i = 3; i < d.rgba.length; i += 4) if (d.rgba[i] < 250) lowAlpha++;
            info.alphaDataFraction = +(lowAlpha / (d.width * d.height)).toFixed(4);
            info.rgbaSha256 = sha(d.rgba);
          } else {
            const t = decodeTga(b);
            let lowAlpha = 0;
            for (let i = 3; i < t.rgba.length; i += 4) if (t.rgba[i] < 250) lowAlpha++;
            Object.assign(info, { status: 'decoded', format: 'TGA', width: t.width, height: t.height, hasAlpha: t.alphaBits > 0, origin: t.origin, alphaDataFraction: +(lowAlpha / (t.width * t.height)).toFixed(4), rgbaSha256: sha(t.rgba) });
          }
        } catch (e) { info.status = 'error'; info.error = e.message; }
      }
      textures.set(key, info);
    }
    return textures.get(key);
  };
  return { loadModel, texture, models };
}

// Ground truth for placement: each sector "<name>.bdae" usually has a "<name>_col.bdae" companion; the
// .col file is exactly those meshes placed by the LVL record. Returns the fraction of placed _col
// vertices lying on the .col surface (< 0.05 units) for one transform convention.
function collisionMatch(lvl, packs, pack, loadModel, grid, opts) {
  const recs = [];
  for (const r of lvl.records) {
    if (r.type !== 1 || !r.mesh) continue;
    const c = r.mesh.replace(/\.bdae$/i, '_col.bdae');
    if (packs.has(pack, c.replace(/\\/g, '/').replace(/^\.\//, ''))) recs.push({ ...r, mesh: c });
  }
  const { draws } = collectInstances({ records: recs }, loadModel, { types: SECTOR_ONLY, ...opts });
  const t = drawsToTriangles(draws);
  const n = t.length / 3, step = Math.max(1, Math.floor(n / 3000));
  let hit = 0, total = 0;
  for (let i = 0; i < n; i += step, total++) if (grid.nearest(t[3 * i], t[3 * i + 1], t[3 * i + 2], 1).distance < 0.05) hit++;
  return { companions: recs.length, sectors: lvl.records.filter((r) => r.type === 1).length, sampledVertices: total, exactFraction: total ? +(hit / total).toFixed(4) : null };
}

// Gap proxy: walkable collision (normal z > 0.7) whose centroid has no visual triangle within tolerance.
function floorCoverage(colPositions, visualTris) {
  const grid = new TriangleGrid(visualTris, 192);
  const n = colPositions.length / 9;
  let floors = 0, covered = 0, floorArea = 0, coveredArea = 0, near = 0;
  for (let t = 0; t < n; t++) {
    const p = colPositions.subarray(9 * t, 9 * t + 9);
    const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (!l || Math.abs(nz / l) < 0.7) continue;
    floors++; floorArea += l / 2;
    const hitDist = grid.nearest((p[0] + p[3] + p[6]) / 3, (p[1] + p[4] + p[7]) / 3, (p[2] + p[5] + p[8]) / 3, HOLE_TOLERANCE).distance;
    if (hitDist <= COVER_TOLERANCE) { covered++; coveredArea += l / 2; }
    if (hitDist <= HOLE_TOLERANCE) near++;
  }
  return { floorTriangles: floors, covered, fraction: +(covered / (floors || 1)).toFixed(4), areaFraction: +(coveredArea / (floorArea || 1)).toFixed(4), within64: +(near / (floors || 1)).toFixed(4), holes: floors - near };
}

export function auditLevel(packs, loaders, pack, levelName) {
  const lvlBytes = packs.read(pack, levelName + '.lvl');
  const lvl = parseLvl(lvlBytes);
  const colBytes = packs.read(pack, levelName + '.col');
  const col = parseCol(colBytes);
  const loadModel = loaders.loadModel(pack);
  const grid = new TriangleGrid(col.positions, 256);
  const row = { level: `${pack}/${levelName}`, campaign: CAMPAIGN_LEVELS.includes(`${pack}/${levelName}`), lvlSha256: sha(lvlBytes), colSha256: sha(colBytes), records: lvl.records.length, collision: triangleStats(col.positions) };

  // 1. Transform conventions, checked against the collision ground truth.
  const conv = {};
  for (const lc of [true, false]) for (const nc of [true, false]) conv[`level${lc ? 'Conj' : 'Plain'}_node${nc ? 'Conj' : 'Plain'}`] = collisionMatch(lvl, packs, pack, loadModel, grid, { levelConjugate: lc, nodeConjugate: nc });
  row.conventions = conv;
  const opts = { levelConjugate: true, nodeConjugate: true }; // verified convention (docs/MAPS-MATERIALS.md)

  // 2. Gaps: walkable collision without visible floor; v0.98 placement vs corrected vs all static types.
  const old = collectInstances(lvl, loadModel, { types: SECTOR_ONLY, levelConjugate: true, nodeConjugate: false });
  const sectors = collectInstances(lvl, loadModel, { types: SECTOR_ONLY, ...opts });
  const all = collectInstances(lvl, loadModel, { types: STATIC_VISUAL_TYPES, ...opts });
  row.coverage = {
    toleranceUnits: COVER_TOLERANCE,
    v098SectorsNodePlain: floorCoverage(col.positions, drawsToTriangles(old.draws)),
    sectorsCorrected: floorCoverage(col.positions, drawsToTriangles(sectors.draws)),
    allStaticCorrected: floorCoverage(col.positions, drawsToTriangles(all.draws)),
  };
  const byType = {};
  for (const i of all.instances) { const k = `${i.type}:${i.kind}`; byType[k] ??= { instances: 0, statuses: {} }; byType[k].instances++; byType[k].statuses[i.status] = (byType[k].statuses[i.status] ?? 0) + 1; }
  row.instancesByType = byType;
  row.missingModels = [...new Set(all.instances.filter((i) => i.status === 'missing-model').map((i) => i.ref))];
  // How many sector draws actually move between the two node conventions (nodes with rotation).
  let moved = 0;
  for (let k = 0; k < sectors.draws.length; k++) {
    const a = sectors.draws[k].matrix, b = old.draws[k].matrix;
    if (a.some((x, j) => Math.abs(x - b[j]) > 1e-3 * (1 + Math.abs(x)))) moved++;
  }
  row.sectorDraws = { total: sectors.draws.length, changedByNodeConvention: moved };

  // 3. Materials and textures of the assembled static scenery.
  const texInfo = (name) => { const t = loaders.texture(pack, name); return t.status === 'decoded' ? t : null; };
  const batches = buildBatches(all.draws, { classify: (m, i) => classifyMaterial(m, i, texInfo) });
  const mats = { batches: batches.length, triangles: 0, byAlphaMode: {}, lightmappedTriangles: 0, unresolvedGroups: 0, firstImageWasNotAlbedo: 0, firstImageWasNotAlbedoTriangles: 0, missingTextures: new Set(), uvSets: {} };
  for (const b of batches) {
    const tris = b.indices.length / 3;
    mats.triangles += tris;
    const info = b.materialInfo;
    if (!info) { mats.unresolvedGroups++; continue; }
    mats.byAlphaMode[info.alphaMode] = (mats.byAlphaMode[info.alphaMode] ?? 0) + tris;
    if (info.lightmap) mats.lightmappedTriangles += tris;
    const fx = b.model.effects[b.model.materials[b.material].effect];
    const first = fx.images.length ? b.model.images[fx.images[0]].name : null;
    if (info.diffuse && first && first !== info.diffuse.image) { mats.firstImageWasNotAlbedo++; mats.firstImageWasNotAlbedoTriangles += tris; }
    for (const t of [info.diffuse, info.lightmap, info.opacity]) if (t && loaders.texture(pack, t.image).status !== 'decoded') mats.missingTextures.add(t.image);
    const uv = `${info.diffuse?.uvSet ?? '-'}/${info.lightmap?.uvSet ?? '-'}`;
    mats.uvSets[uv] = (mats.uvSets[uv] ?? 0) + tris;
  }
  mats.missingTextures = [...mats.missingTextures].sort();
  row.materials = mats;
  return row;
}

async function main() {
  const args = process.argv.slice(2);
  const ipa = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--'))) ?? 'local/originals/nova-ipad-1.0.6.ipa';
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'local/reports/map-audit.json';
  const only = args.includes('--levels') ? args[args.indexOf('--levels') + 1].split(',') : null;
  const t0 = Date.now();
  const { packs, sha256 } = openSource(ipa);
  if (sha256 !== EXPECTED_IPA_SHA256) console.warn(`warning: IPA SHA-256 ${sha256} differs from the documented 1.0.6 copy`);
  const loaders = makeLoaders(packs);
  const levels = [];
  for (const pack of packs.packNames()) for (const f of packs.list(pack)) {
    if (!f.toLowerCase().endsWith('.lvl')) continue;
    const name = f.slice(0, -4);
    if (only && !only.some((o) => `${pack}/${name}`.includes(o))) continue;
    try { levels.push(auditLevel(packs, loaders, pack, name)); }
    catch (e) { levels.push({ level: `${pack}/${name}`, error: e.message }); }
    const l = levels.at(-1);
    console.log(l.level, l.error ?? `colMatch ${l.conventions.levelConj_nodeConj.exactFraction} (plain nodes ${l.conventions.levelConj_nodePlain.exactFraction}) holes ${l.coverage.v098SectorsNodePlain.holes} -> ${l.coverage.sectorsCorrected.holes} -> ${l.coverage.allStaticCorrected.holes} of ${l.coverage.allStaticCorrected.floorTriangles} lm ${l.materials.lightmappedTriangles} wrongFirst ${l.materials.firstImageWasNotAlbedoTriangles}`);
  }

  const texList = [];
  for (const [k, v] of loaders.models) if (k.endsWith(':error')) texList.push({ modelError: k, error: v });
  const report = { tool: 'tools/map-audit.mjs', ipaSha256: sha256, generatedMs: Date.now() - t0, levels, modelErrors: texList };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(report, null, 1));
  console.log('written', out, `${((Date.now() - t0) / 1000).toFixed(1)} s`);

}

if (import.meta.url === `file://${process.argv[1]}`) main();
