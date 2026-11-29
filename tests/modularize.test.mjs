import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {segmentScript} from '../tools/migration/segment.mjs';
import {modularize, expandModules, findPureData, versionOf} from '../tools/migration/modularize.mjs';
import {splitHtml, rebuildHtml} from '../tools/migration/split-monolith.mjs';
import {assemble, loadData} from '../tools/build/assemble.mjs';
import {createHash} from 'node:crypto';

const big = JSON.stringify(Array.from({length: 300}, (_, i) => ({i, v: i * 1.25})));
const code = `const $=id=>id;function look(){return /}{/.test('x')}
let graphics35=1;function setGraphics35(i){graphics35=i}
const table35=${big};
function hordeMenu25(){return \`a\${1}b\`}
helper();function helper(){}
Object.assign(window,{data:${big}});
const sniper75={zoom:[8,16]};function sniperZoom75(){return sniper75.zoom}`;

test('segmentation is lossless and statement-aligned', () => {
  const segs = segmentScript(code);
  assert.equal(segs.map(s => code.slice(s.start, s.end)).join(''), code);
  assert.deepEqual(segs[1].names, ['look']);
});
test('version detection', () => {
  assert.equal(versionOf(['setGraphics35']), 35); assert.equal(versionOf(['call:Object.assign']), null);
  assert.equal(versionOf(['p2p']), null); assert.equal(versionOf(['campaignData112']), 112);
});
test('pure data literals are extracted, code with functions is not', () => {
  const r = findPureData(code, 1024);
  assert.equal(r.length, 2);
  assert.ok(r.every(x => /^[\[{]/.test(code.slice(x.start, x.end))));
});
test('modules group by patch version and expand back exactly', () => {
  const {modules, data} = modularize(code, {threshold: 1024});
  assert.equal(expandModules(modules, data), code);
  assert.deepEqual(modules.map(m => m.file), ['000-core.js', '001-v035-graphics.js', '002-v025-horde.js', '003-v075-sniper.js']);
  assert.ok(modules.every(m => m.source.length < 400), 'data moved out of modules');
});
test('split → modularize → assemble reproduces the HTML byte for byte; edits are detected', () => {
  const html = `<html><head><style>b{}</style></head><body><img src="data:image/png;base64,${'A'.repeat(200)}"><script>${code}</script></body></html>`;
  const d = mkdtempSync(path.join(os.tmpdir(), 'mod-'));
  try {
    const sp = path.join(d, 'split'), mods = path.join(d, 'mods'); mkdirSync(sp, {recursive: true});
    writeFileSync(path.join(d, 'in.html'), html);
    const tool = f => new URL(`../tools/${f}`, import.meta.url).pathname;
    execFileSync('node', [tool('migration/split-monolith.mjs'), 'split', path.join(d, 'in.html'), sp]);
    execFileSync('node', [tool('migration/modularize.mjs'), sp, mods, '--data-threshold', '1024']);
    const r = assemble(mods, loadData(sp));
    assert.equal(r.sha256, createHash('sha256').update(html).digest('hex'));
    assert.equal(r.sha256, r.reference);
    const f = path.join(mods, '001-v035-graphics.js'); writeFileSync(f, readFileSync(f, 'utf8') + '\n');
    assert.throws(() => assemble(mods, loadData(sp)), /module edited/);
    assert.notEqual(assemble(mods, loadData(sp), {check: false}).sha256, r.reference);
  } finally { rmSync(d, {recursive: true, force: true}); }
});
