import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scanText, scanFile, trackedFiles, FORBIDDEN_EXT} from '../tools/guard/publish-guard.mjs';
import {assertLocalPath, REPO_ROOT} from '../tools/lib/paths.mjs';
import path from 'node:path';

const rules = t => scanText(t).map(f => f.rule);
test('detects embedded data, private paths and secrets', () => {
  assert.ok(rules('x="' + 'A'.repeat(3000) + '"').includes('embedded-base64'));
  assert.ok(rules('url("data:image/webp;base64,' + 'Q'.repeat(300) + '")').includes('data-uri'));
  assert.ok(rules("p='/mnt/" + "data/work59/x'").includes('private-path'));
  assert.ok(rules('C:\\' + 'Users\\someone\\x').includes('private-path'));
  assert.ok(rules('const ' + 'ASSETS={"maps":1}').includes('monolith-assets'));
  assert.ok(rules('t=ghp_' + 'a'.repeat(36)).includes('secret'));
  assert.ok(rules(Array(500).fill('1.23456').join(',') + ',').includes('numeric-dump'));
  assert.deepEqual(rules('function ok(){return 1}'), []);
});
test('forbidden extensions', () => {
  for (const f of ['a.ipa', 'x.bdae', 'y.pack', 'z.wav', 'w.npz', 'k.keystore']) assert.match(f, FORBIDDEN_EXT);
  assert.doesNotMatch('tool.mjs', FORBIDDEN_EXT);
});
test('the repository itself passes the guard', () => {
  const findings = trackedFiles().flatMap(f => scanFile(f));
  assert.deepEqual(findings, []);
});
test('derived output is only allowed in ignored local dirs', () => {
  assert.throws(() => assertLocalPath(path.join(REPO_ROOT, 'engine', 'x')), /refusing/);
  assert.throws(() => assertLocalPath(REPO_ROOT), /refusing/);
  assert.ok(assertLocalPath(path.join(REPO_ROOT, 'local', 'converted')));
  assert.ok(assertLocalPath('/tmp/elsewhere'));
});
test('no source file is silently hidden by .gitignore', async () => {
  const {execFileSync} = await import('node:child_process');
  const hidden = execFileSync('git', ['-C', REPO_ROOT, 'ls-files', '--others', '--ignored', '--exclude-standard', 'engine', 'tools', 'tests', 'reverse-engineering', 'docs'], {encoding: 'utf8'}).split('\n').filter(f => f && !/__pycache__|\.pyc$/.test(f));
  assert.deepEqual(hidden, []);
});
