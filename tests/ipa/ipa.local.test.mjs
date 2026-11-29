// Runs only with the authorised local IPA (never in public CI):
//   NOVA_IPA=local/originals/nova-ipad-1.0.6.ipa npm run test:local
// Asserts the pipeline reproduces the counts recorded in docs/STATUS.md.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync} from 'node:fs';
import path from 'node:path';
import {REPO_ROOT} from '../../tools/lib/paths.mjs';
import {runPipeline} from '../../tools/pipeline/run.mjs';

const ipa = process.env.NOVA_IPA ?? path.join(REPO_ROOT, 'local/originals/nova-ipad-1.0.6.ipa');
const out = process.env.NOVA_OUT ?? path.join(REPO_ROOT, 'local', 'test-run');

test('pipeline on the authorised IPA', {skip: !existsSync(ipa) && 'local IPA not present'}, async () => {
  const r = await runPipeline({ipa, out, python: process.env.PYTHON ?? 'python3', log: () => {}});
  const inv = r['ipa-inventory'].summary;
  assert.equal(inv.packs, 19); assert.equal(inv.files, 3540);
  assert.equal(inv.byExt['.tga'], 523); assert.equal(inv.byExt['.wav'], 447); assert.equal(inv.byExt['.cff'], 967);
  assert.equal(r.recover50.summary.animation_files_verified, r.recover50.summary.animation_files_declared);
  assert.ok(r['animations-nap'].ok);
  assert.equal(r['runtime-smoke'].summary.nonFinite, 0);
  assert.equal(r['runtime-smoke'].summary.nonUnitQuat, 0);
});
