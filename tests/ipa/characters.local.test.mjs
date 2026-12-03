// Local only (authorised IPA + local split of the v0.112 HTML).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {REPO_ROOT} from '../../tools/lib/paths.mjs';
import {integrate, bdaeIndex} from '../../tools/integration/characters-fullwidth.mjs';

const ipa = path.join(REPO_ROOT, 'local/originals/nova-ipad-1.0.6.ipa'), split = path.join(REPO_ROOT, 'local/monolith/v0.112');
test('character banks rebuilt with all channels match the decoder reference', {skip: !(existsSync(ipa) && existsSync(split)) && 'local data not present'}, () => {
  const rep = JSON.parse(readFileSync(path.join(split, 'split.json'), 'utf8')), id = rep.data.find(d => d.name === 'characterData112').id;
  const {report} = integrate(JSON.parse(readFileSync(path.join(split, 'data', `data-${id}.json`), 'utf8')), bdaeIndex(readFileSync(ipa)));
  assert.equal(report.length, 7);
  for (const r of report) {
    assert.ok(r.keyframeMaxDistance < 1e-3, `${r.bank} keyframes ${r.keyframeMaxDistance}`);
    assert.ok(r.clipMaxRelative < 5e-3, `${r.bank} interpolation residual`);
    assert.ok(r.after.skippedReasons.every(x => /canal 8/.test(x)), `${r.bank} only game-ignored channels skipped`);
  }
  assert.ok(report.filter(r => r.before.keyframeMaxDistance > 100).length >= 5, 'v0.112 data was deformed');
});
