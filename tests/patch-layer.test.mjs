import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {listFunctions} from '../tools/migration/split-monolith.mjs';
import {applyPatches} from '../tools/build/assemble.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('runtime-globals patch re-declares exactly the functions hidden inside setupUI38', () => {
  const ui = read('engine/legacy/090-v038-ui.js'), body = ui.slice(ui.indexOf('function setupUI38(){') + 21);
  for (const f of ['engine/skin56-runtime.js', 'engine/fiend82.js']) for (const fn of listFunctions(read(f))) {
    const at = body.indexOf(`function ${fn.name}(`);
    assert.ok(at >= 0, `${fn.name} is declared inside setupUI38 in v0.112`);
    assert.equal(listFunctions(body.slice(at))[0].sha256, fn.sha256, `${fn.name} identical to the v0.112 definition`);
  }
  // and the character module really uses them
  for (const n of ['fiend82Prepare', 'fiend82Key', 'skin56Pose', 'skin56TRS', 'skin56Mul']) assert.match(read('engine/legacy/117-v112-characters.js'), new RegExp(`\\b${n}\\b`));
});
test('v0.113 patch layer targets the v0.112 base and names existing modules', () => {
  const layer = JSON.parse(read('engine/patches/v0.113/manifest.json')), man = JSON.parse(read('engine/legacy/manifest.json'));
  assert.equal(layer.baseReference, man.source_sha256);
  for (const p of layer.patches) {
    assert.ok(p.reason && p.evidence, `${p.id} documented`);
    if (p.kind === 'insert-modules') assert.ok(man.blocks.find(b => b.modules).modules.includes(p.after));
    if (p.kind === 'data-override') assert.ok(man.splitData.some(d => d.name === p.splitData));
  }
});
test('applyPatches inserts modules and overrides data; fails loudly when output is missing', () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'patch-'));
  try {
    mkdirSync(path.join(d, 'engine'), {recursive: true}); writeFileSync(path.join(d, 'engine/x.js'), 'function x(){}');
    const man = {source_sha256: 'abc', blocks: [{index: 0, modules: ['a.js', 'b.js']}], splitData: [{id: 3, name: 'D'}]};
    const layerFile = path.join(d, 'layer.json');
    writeFileSync(layerFile, JSON.stringify({baseReference: 'abc', version: 't', patches: [{id: 'i', kind: 'insert-modules', after: 'a.js', files: ['engine/x.js']}, {id: 'o', kind: 'data-override', splitData: 'D', output: 'out-{id}.json', generator: 'gen'}]}));
    const data = {split: new Map([[3, 'old']]), mod: new Map()};
    assert.throws(() => applyPatches(structuredClone(man), layerFile, data, d), /missing out-3\.json — run: gen/);
    writeFileSync(path.join(d, 'out-3.json'), 'new');
    const m2 = structuredClone(man), r = applyPatches(m2, layerFile, data, d);
    assert.deepEqual(m2.blocks[0].modules, ['a.js', 'engine/x.js', 'b.js']);
    assert.equal(data.split.get(3), 'new'); assert.deepEqual(r.applied, ['i', 'o']);
  } finally { rmSync(d, {recursive: true, force: true}); }
});
