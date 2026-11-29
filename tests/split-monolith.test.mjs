import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {splitHtml, rebuildHtml, coverage, listFunctions, findDataRanges} from '../tools/migration/split-monolith.mjs';

const big = JSON.stringify({maps: {a: Array.from({length: 4000}, (_, i) => ({i, s: 'x"y\\z}' + i}))}});
const uri = 'data:image/webp;base64,' + 'UklG'.repeat(2000);
const skin56 = readFileSync(new URL('../engine/skin56-runtime.js', import.meta.url), 'utf8');
const html = `<!doctype html><html><head><title>Synthetic 0.112</title><style>body{background:url("${uri}")}</style></head><body>
<script src="external.js"></script>
<script>const ASSETS=${big};
const label=\`tpl \${1+{a:1}.a} }\`, re=1;
${skin56}
function loop(){return ASSETS.maps.a.length}
el.style.setProperty('--scene','url("${uri}")');
</script><script>function extra(){ return "</div>" }</script></body></html>`;

test('split is lossless and leaves syntactically valid code', () => {
  const res = splitHtml(html);
  assert.equal(rebuildHtml(res), html);
  assert.equal(res.scripts.length, 3); // style + 2 inline scripts (external src skipped)
  assert.deepEqual(res.data.map(d => d.kind), ['data-uri', 'literal', 'data-uri']);
  assert.equal(res.data[1].name, 'ASSETS');
  for (const s of res.scripts.filter(s => s.type === 'script')) assert.equal(s.syntax, 'ok');
  assert.ok(res.scripts[1].code.length < 5000, 'data removed from code');
  assert.ok(res.scripts[1].functions.some(f => f.name === 'skin56Pose'));
});
test('refuses inputs that already contain markers', () => assert.throws(() => splitHtml('<script>@nap:literal-0@</script>'), /markers/));
test('small literals stay in code', () => assert.deepEqual(findDataRanges('const a={b:1};let c="x";'), []));
test('function listing handles strings with braces', () => {
  assert.deepEqual(listFunctions('function a(){return "}"}function b(x){return {x}}').map(f => f.name), ['a', 'b']);
});
test('coverage reports functions already migrated byte-identically', () => {
  const res = splitHtml(html), c = coverage(res.scripts, new URL('../engine', import.meta.url).pathname);
  for (const n of ['skin56Mul', 'skin56TRS', 'skin56Globals', 'skin56Pose']) assert.ok(c.rows.find(r => r.name === n).identical, n);
  assert.equal(c.rows.find(r => r.name === 'loop').repo, null);
});
test('data URIs in the HTML body are extracted from the skeleton', () => {
  const page = `<html><body><img src="${uri}"><div style='background:url(${uri})'></div><script>let a=1</script></body></html>`;
  const res = splitHtml(page);
  assert.equal(rebuildHtml(res), page);
  assert.ok(!res.skeleton.includes('base64,'), 'skeleton keeps no embedded data');
  assert.equal(res.data.filter(d => d.block === -1).length, 2);
});
