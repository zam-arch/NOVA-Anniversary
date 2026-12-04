// Synthetic-fixture tests for the map/material/collision/texture decoders (no original data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBres, flattenStaticScene, resolveGroupMaterial } from '../engine/formats/bres-static.js';
import { parseLvl, normaliseRef } from '../engine/formats/lvl.js';
import { parseCol, encodeCol, TriangleGrid, pointTriangleDistance, triangleStats } from '../engine/formats/col.js';
import { decodePvrtc, decodeBtex, decodeTga, parseBtexHeader } from '../engine/formats/texture.js';
import { classifyMaterial } from '../engine/formats/material.js';
import { trsMatrix, mul, transformPoint } from '../engine/formats/transform.js';
import { collectInstances, buildBatches } from '../engine/formats/level-assembly.js';
import { toRenderSectors } from '../engine/formats/render-sectors.js';
import { buildBres, buildLvl, buildPvrtc4, wrapBtex } from './fixtures/synthetic-formats.mjs';

const close = (a, b, eps = 1e-4) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `${a} vs ${b}`));
const Q90Z = [0, 0, Math.SQRT1_2, Math.SQRT1_2];

test('trs: conjugate flag inverts the rotation', () => {
  const plain = trsMatrix([0, 0, 0, ...Q90Z, 1, 1, 1]), conj = trsMatrix([0, 0, 0, ...Q90Z, 1, 1, 1], { conjugate: true });
  close(transformPoint(plain, 1, 0, 0), [0, 1, 0]);
  close(transformPoint(conj, 1, 0, 0), [0, -1, 0]);
  close(transformPoint(mul(plain, conj), 3, 4, 5), [3, 4, 5]);
});

test('trs: scale then rotate then translate', () => {
  close(transformPoint(trsMatrix([10, 0, 0, 0, 0, 0, 1, 2, 3, 4]), 1, 1, 1), [12, 3, 4]);
  assert.throws(() => trsMatrix([0, 0, 0, 0, 0, 0, 0, 1, 1, 1]), /zero quaternion/);
});

test('bres: images, effect slots, lightmap and material', () => {
  const m = parseBres(buildBres());
  assert.deepEqual(m.images.map((i) => i.name), ['albedo.tga', 'room_LightingMap.tga']);
  const fx = m.effects[0];
  assert.equal(fx.slots.diffuse.kind, 'texture');
  assert.equal(m.images[fx.slots.diffuse.textures[0].image].name, 'albedo.tga');
  assert.equal(fx.slots.diffuse.textures[0].texcoord, 'CHANNEL1');
  assert.equal(m.images[fx.slots.ambient.textures[0].image].name, 'room_LightingMap.tga');
  assert.deepEqual(fx.slots.specular.rgba, [0xe5, 0xe5, 0xe5, 0xff]);
  // The first image of the effect list is the lightmap: using images[0] as albedo is wrong.
  assert.equal(m.images[fx.images[0]].name, 'room_LightingMap.tga');
  const c = classifyMaterial(m, 0);
  assert.equal(c.diffuse.image, 'albedo.tga');
  assert.equal(c.diffuse.uvSet, 'uv0');
  assert.equal(c.lightmap.image, 'room_LightingMap.tga');
  assert.equal(c.lightmap.uvSet, 'uv1');
  assert.equal(c.alphaMode, 'opaque');
});

test('bres: vertex semantics from the group input map', () => {
  const mesh = parseBres(buildBres()).meshes[0];
  assert.deepEqual(mesh.semantic, { position: 0, normal: 1, uv0: 3, uv1: 4, color: 2 });
  close(Array.from(mesh.vertices.uv0), [0, 1, 0.5, 0.75, 1, 0.5]);
  close(Array.from(mesh.vertices.uv1), [0, 0, 0.1, 0.2, 0.2, 0.4]);
  assert.deepEqual(Array.from(mesh.vertices.color.subarray(4, 8)), [10, 20, 30, 255]);
  assert.deepEqual(Array.from(mesh.groups[0].indices), [0, 1, 2]);
});

test('bres: scene instances resolve by URL and binding', () => {
  const m = parseBres(buildBres({ rootTrs: [5, 0, 0, 0, 0, 0, 1, 1, 1, 1], pivotTrs: [0, 0, 0, ...Q90Z, 1, 1, 1] }));
  const { draws, skipped } = flattenStaticScene(m, { conjugate: true });
  assert.equal(draws.length, 1); assert.equal(skipped.length, 0);
  close(transformPoint(draws[0].matrix, 100, 0, 0), [5, -100, 0]);
  assert.deepEqual(resolveGroupMaterial(m, m.meshes[0].groups[0], draws[0].bindings), { material: 0, via: 'binding' });
});

test('bres: corrupt input fails with FormatError', () => {
  const b = buildBres();
  assert.throws(() => parseBres(b.subarray(0, 100)), /length mismatch|out of bounds/);
  const bad = b.slice(); bad[0] = 0;
  assert.throws(() => parseBres(bad), /not a BRES/);
});

test('material: opacity texture without alpha is additive, with alpha is blend', () => {
  const m = parseBres(buildBres({ lightmap: false, opacity: true }));
  assert.equal(classifyMaterial(m, 0, () => ({ hasAlpha: true })).alphaMode, 'blend');
  assert.equal(classifyMaterial(m, 0, () => ({ hasAlpha: false })).alphaMode, 'additive');
  assert.equal(classifyMaterial(m, 0).lightmap, null);
});

test('lvl: records, transforms and string references', () => {
  const trs = [1, 2, 3, 0, 0, 0, 1, 1, 1, 1];
  const bytes = buildLvl([
    { type: 1, id: 7, length: 52, trs, refs: { 52: '.\\meshes_bin\\room.bdae' } },
    { type: 67, id: 8, length: 56, trs },
    { type: 7, id: 9, length: 104, trs, refs: { 76: '.\\meshes_bin\\door_mesh.bdae', 80: '.\\meshes_bin\\door_anim.bdae' } },
  ]);
  const lvl = parseLvl(bytes);
  assert.equal(lvl.records.length, 3);
  assert.equal(lvl.records[0].kind, 'sector');
  assert.equal(lvl.records[0].mesh, '.\\meshes_bin\\room.bdae');
  close(lvl.records[0].trs, trs);
  assert.equal(lvl.records[2].anim, '.\\meshes_bin\\door_anim.bdae');
  assert.deepEqual(normaliseRef(lvl.records[0].mesh), { pack: null, path: 'meshes_bin/room.bdae' });
  assert.deepEqual(normaliseRef('../location_x/meshes_bin/a.bdae'), { pack: 'location_x', path: 'meshes_bin/a.bdae' });
  const broken = bytes.slice(0, bytes.length - 1);
  assert.throws(() => parseLvl(broken), /body size/);
});

test('assembly: LVL record + scene -> world batches with material info', () => {
  const model = parseBres(buildBres());
  const lvl = parseLvl(buildLvl([{ type: 1, id: 1, length: 52, trs: [1000, 0, 0, ...Q90Z, 2, 2, 2], refs: { 52: '.\\meshes_bin\\room.bdae' } }]));
  const { instances, draws } = collectInstances(lvl, () => model, { levelConjugate: true, nodeConjugate: true });
  assert.equal(instances[0].status, 'ok');
  const [batch] = buildBatches(draws, { classify: classifyMaterial });
  close(Array.from(batch.positions.subarray(3, 6)), [1000, -200, 0]);
  assert.equal(batch.materialInfo.lightmap.image, 'room_LightingMap.tga');
  assert.equal(batch.indices.length, 3);
  assert.equal(batch.uv1.length, 6);
});

test('col: parse, stats, distance, raycast', () => {
  const tris = [0, 0, 0, 100, 0, 0, 0, 100, 0, /* wall */ 0, 0, 0, 0, 100, 0, 0, 0, 100];
  const col = parseCol(encodeCol(tris));
  assert.equal(col.triangleCount, 2);
  const s = triangleStats(col.positions);
  assert.equal(s.orientation.floor, 1); assert.equal(s.orientation.wall, 1);
  assert.equal(pointTriangleDistance(10, 10, 5, col.positions, 0), 5);
  assert.equal(pointTriangleDistance(200, 0, 0, col.positions, 0), 100);
  const g = new TriangleGrid(col.positions, 32);
  assert.equal(g.nearest(20, 20, 3, 10).triangle, 0);
  assert.equal(g.nearest(500, 500, 500, 10).triangle, -1);
  const hit = g.raycast([20, 20, 50], [0, 0, -1], 100);
  assert.equal(hit.triangle, 0); assert.ok(Math.abs(hit.t - 50) < 1e-6);
  assert.throws(() => parseCol(encodeCol(tris).subarray(0, 40)), /COL size/);
});

test('pvrtc4: constant opaque blocks decode to the exact colour', () => {
  // colour A opaque red (5-bit 31,0,0 blue 4-bit 0), colour B opaque green; modulation 0 => all A
  const A = 0x8000 | (31 << 10), B = 0x8000 | (31 << 5);
  const data = buildPvrtc4(8, 8, { colourA: A, colourB: B, modulation: 0 });
  const px = decodePvrtc(data, 8, 8, 4);
  for (let i = 0; i < 64; i++) assert.deepEqual(Array.from(px.subarray(4 * i, 4 * i + 4)), [255, 0, 0, 255]);
  const allB = decodePvrtc(buildPvrtc4(8, 8, { colourA: A, colourB: B, modulation: 0xffffffff }), 8, 8, 4);
  assert.deepEqual(Array.from(allB.subarray(0, 4)), [0, 255, 0, 255]);
});

test('pvrtc4: punch-through modulation gives transparent pixels', () => {
  const A = 0x8000 | (31 << 10), B = 0x8000 | 31;
  const px = decodePvrtc(buildPvrtc4(8, 8, { colourA: A, colourB: B, modulation: 0xaaaaaaaa, punch: true }), 8, 8, 4);
  assert.equal(px[3], 0);
});

test('btex: header parsing and opaque/alpha policy', () => {
  const A = 0x8000 | (31 << 10);
  const data = buildPvrtc4(8, 8, { colourA: A, colourB: A, modulation: 0xaaaaaaaa, punch: true });
  const opaque = decodeBtex(wrapBtex(data, { width: 8, height: 8 }));
  assert.equal(opaque.rgba[3], 255); assert.equal(opaque.alphaSource, 'forced-opaque');
  const withAlpha = decodeBtex(wrapBtex(data, { width: 8, height: 8, alpha: true }));
  assert.equal(withAlpha.rgba[3], 0);
  assert.equal(parseBtexHeader(wrapBtex(data, { width: 8, height: 8 })).type, 'PVRTC4');
  assert.throws(() => parseBtexHeader(wrapBtex(data, { width: 8, height: 8 }).subarray(0, 70)), /data size/);
});

test('tga: bottom-left origin is flipped to top-down rows', () => {
  const w = 2, h = 2, out = new Uint8Array(18 + w * h * 4);
  out[2] = 2; out[12] = w; out[14] = h; out[16] = 32; out[17] = 8; // bottom-left origin, 8 alpha bits
  // stored rows: bottom row first. Bottom = red, top = blue (BGRA)
  out.set([0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 0, 128, 255, 0, 0, 128], 18);
  const t = decodeTga(out);
  assert.deepEqual(Array.from(t.rgba.subarray(0, 4)), [0, 0, 255, 128]);
  assert.deepEqual(Array.from(t.rgba.subarray(8, 12)), [255, 0, 0, 255]);
  assert.equal(t.origin, 'bottom-left');
});

test('render sectors: one sector per LVL record in the render-core contract', () => {
  const model = parseBres(buildBres());
  const lvl = parseLvl(buildLvl([
    { type: 1, id: 1, length: 52, trs: [1000, 0, 0, ...Q90Z, 2, 2, 2], refs: { 52: '.\\meshes_bin\\room.bdae' } },
    { type: 8, id: 2, length: 52, trs: [0, 0, 50, 0, 0, 0, 1, 1, 1, 1], refs: { 52: '.\\meshes_bin\\prop.bdae' } },
  ]));
  const { draws } = collectInstances(lvl, () => model);
  const sectors = toRenderSectors(draws, { classify: classifyMaterial });
  assert.equal(sectors.length, 2);
  const [s] = sectors;
  assert.equal(s.kind, 'sector');
  assert.equal(s.mesh.indices.length, 3);
  assert.equal(s.mesh.uvs2.length, 6);
  close(s.aabb[0], [1000, -200, 0]); close(s.aabb[1], [1200, 0, 0]);
  const m = s.submeshes[0].material;
  assert.deepEqual([s.submeshes[0].start, s.submeshes[0].count], [0, 3]);
  assert.equal(m.texture, 'albedo.tga'); assert.equal(m.lightmap, 'room_LightingMap.tga');
  assert.equal(m.blend, 'opaque'); assert.equal(m.depthWrite, true); assert.equal(m.vertexColor, true);
  assert.equal(sectors[1].aabb[0][2], 50);
});
