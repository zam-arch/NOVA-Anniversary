import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scanText, scanRepo, FORBIDDEN_EXT} from '../tools/guard/publish-guard.mjs';
import {mkdtempSync, writeFileSync, mkdirSync, rmSync} from 'node:fs';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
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
  assert.deepEqual(scanRepo(REPO_ROOT), []);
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

function tempRepo() {
  const d = mkdtempSync(path.join(os.tmpdir(), 'guard-')), g = (...a) => execFileSync('git', ['-C', d, ...a], {stdio: 'pipe'});
  g('init', '-q'); g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 't');
  return {d, g, done: () => rmSync(d, {recursive: true, force: true})};
}
test('staged forbidden data is caught even if the working copy is replaced', () => {
  const {d, g, done} = tempRepo();
  try {
    writeFileSync(path.join(d, 'data.js'), 'x="' + 'A'.repeat(4000) + '"');
    g('add', 'data.js');
    writeFileSync(path.join(d, 'data.js'), 'export const ok = 1;\n');
    const f = scanRepo(d);
    assert.ok(f.some(x => x.source === 'index' && x.rule === 'embedded-base64'), JSON.stringify(f));
    assert.ok(!f.some(x => x.source === 'worktree'));
    assert.ok(scanRepo(d, {staged: true}).length === 1);
  } finally { done(); }
});
test('staged binary with a forbidden extension and changed allowlisted image are caught', () => {
  const {d, g, done} = tempRepo();
  try {
    mkdirSync(path.join(d, 'docs/images'), {recursive: true});
    writeFileSync(path.join(d, 'docs/images/menu-anniversary.jpg'), 'not the approved image');
    writeFileSync(path.join(d, 'x.bdae'), 'BRES');
    g('add', '.');
    const rules = scanRepo(d).map(f => f.rule);
    assert.ok(rules.includes('allowlisted-binary-changed')); assert.ok(rules.includes('forbidden-extension'));
  } finally { done(); }
});
test('.gitignore: private dirs anchored at root, source dirs with those names are not ignored', () => {
  const ignored = p => { try { execFileSync('git', ['-C', REPO_ROOT, 'check-ignore', '-q', '--no-index', p]); return true; } catch { return false; } };
  for (const p of ['local/originals/input.ipa', 'private/x.json', 'assets/a.png', 'originals/n.ipa', 'extracted/out.json', 'engine/foo.bdae']) assert.ok(ignored(p), `should ignore ${p}`);
  for (const p of ['engine/assets/loader.mjs', 'tests/local/x.test.mjs', 'tools/extracted/tool.mjs', 'engine/nap/store.mjs']) assert.ok(!ignored(p), `should NOT ignore ${p}`);
});
