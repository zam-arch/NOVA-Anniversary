// Contrast tests against the LOCAL, user-supplied 1.0.6 IPA. Skipped when it is absent
// (public CI). Only counts and agreement ratios are asserted; no original data is stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { parseBres } from '../engine/formats/bres-static.js';
import { parseLvl } from '../engine/formats/lvl.js';
import { parseCol, TriangleGrid } from '../engine/formats/col.js';
import { parseBtexHeader, decodeBtex, decodeTga } from '../engine/formats/texture.js';
import { collectInstances, drawsToTriangles } from '../engine/formats/level-assembly.js';
import { openSource, makeLoaders, CAMPAIGN_LEVELS, EXPECTED_IPA_SHA256 } from '../tools/map-audit.mjs';

const IPA = process.env.NOVA_IPA ?? new URL('../local/originals/nova-ipad-1.0.6.ipa', import.meta.url).pathname;
const skip = existsSync(IPA) ? false : 'local IPA not present (see docs/LOCAL-SOURCE.md)';
let src;
const source = () => (src ??= openSource(IPA));

test('original: IPA is the documented 1.0.6 copy', { skip }, () => {
  assert.equal(source().sha256, EXPECTED_IPA_SHA256);
});

test('original: every BDAE parses with the static decoder', { skip }, () => {
  const { packs } = source();
  let n = 0;
  for (const p of packs.packNames()) for (const f of packs.list(p)) if (f.toLowerCase().endsWith('.bdae')) { parseBres(packs.read(p, f)); n++; }
  assert.equal(n, 1271);
});

test('original: 19 LVL files walk to the 2-byte terminator; 21 COL sizes exact', { skip }, () => {
  const { packs } = source();
  let lvl = 0, col = 0;
  const unsupported = [];
  for (const p of packs.packNames()) for (const f of packs.list(p)) {
    if (f.endsWith('.lvl')) { try { parseLvl(packs.read(p, f)); lvl++; } catch { unsupported.push(f); } }
    if (f.endsWith('.col')) { parseCol(packs.read(p, f)); col++; }
  }
  assert.equal(lvl, 19);
  assert.deepEqual(unsupported.sort(), ['level_mp.lvl', 'untitled.lvl']);
  assert.equal(col, 21);
});

test('original: every texture in textures_bin decodes', { skip }, () => {
  const { packs } = source();
  const formats = {};
  for (const p of packs.packNames()) for (const f of packs.list(p)) {
    if (!f.toLowerCase().startsWith('textures_bin/')) continue;
    const b = packs.read(p, f);
    if (b[0] === 0x42) { const h = parseBtexHeader(b); formats[h.type] = (formats[h.type] ?? 0) + 1; if (h.width <= 64) decodeBtex(b); }
    else { decodeTga(b); formats.TGA = (formats.TGA ?? 0) + 1; }
  }
  assert.ok(formats.PVRTC2 > 0 && formats.PVRTC4 > 0, JSON.stringify(formats));
});

// Ground truth: .col == sector "_col.bdae" companions placed by the LVL record.
function colMatch(packs, loaders, level, opts) {
  const [pack, name] = level.split('/');
  const lvl = parseLvl(packs.read(pack, name + '.lvl'));
  const grid = new TriangleGrid(parseCol(packs.read(pack, name + '.col')).positions, 256);
  const recs = lvl.records.filter((r) => r.type === 1).map((r) => ({ ...r, mesh: r.mesh.replace(/\.bdae$/i, '_col.bdae') }))
    .filter((r) => packs.has(pack, r.mesh.replace(/\\/g, '/').replace(/^\.\//, '')));
  const t = drawsToTriangles(collectInstances({ records: recs }, loaders.loadModel(pack), { types: [1], ...opts }).draws);
  let hit = 0, total = 0;
  for (let i = 0; i < t.length / 3; i += 7, total++) if (grid.nearest(t[3 * i], t[3 * i + 1], t[3 * i + 2], 1).distance < 0.05) hit++;
  return hit / total;
}

test('original: transform convention (conjugated level + node quaternions) reproduces the collision', { skip }, () => {
  const { packs } = source();
  const loaders = makeLoaders(packs);
  const good = { levelConjugate: true, nodeConjugate: true };
  for (const level of ['location_01_ship/level_01', 'location_01_ship/level_02', 'location_05_bunker/bk_level_02', 'location_01_ship/ship_mp1', 'location_04_robotic/RF_level_01'])
    assert.ok(colMatch(packs, loaders, level, good) > 0.98, level);
  // The alternatives measurably fail where rotations exist.
  assert.ok(colMatch(packs, loaders, 'location_01_ship/level_01', { levelConjugate: false, nodeConjugate: true }) < 0.5);
  assert.ok(colMatch(packs, loaders, 'location_01_ship/ship_mp1', { levelConjugate: true, nodeConjugate: false }) < 0.7);
  assert.equal(CAMPAIGN_LEVELS.length, 13);
});
