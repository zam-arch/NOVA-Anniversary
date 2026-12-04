// Stage: run the existing BDAE buffer decoder (reverse-engineering/recover50.py) in isolated mode.
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import path from 'node:path';

export default {
  id: 'recover50',
  needs: [],
  async run(ctx) {
    const out = ctx.dir('recover50'), script = path.join(ctx.repo, 'reverse-engineering', 'recover50.py');
    const r = spawnSync(ctx.python, ['-I', script, ctx.ipa, '--out', out], {encoding: 'utf8', maxBuffer: 64 << 20});
    if (r.status !== 0) return {ok: false, error: (r.stderr || r.error?.message || '').slice(-2000)};
    const inv = JSON.parse(readFileSync(path.join(out, 'recovery50-inventory.json'), 'utf8'));
    if (inv.source_sha256 !== ctx.ipaSha) return {ok: false, error: 'recover50 reported a different source hash'};
    return {ok: true, summary: inv.summary, files: ['recovery50-inventory.json', 'recovery50-animations.json.gz', 'recovery50-auxiliary.json.gz']};
  },
};
