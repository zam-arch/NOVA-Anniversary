#!/usr/bin/env node
// Local conversion pipeline: authorised IPA → decoders → NAP packs → validation → runtime smoke.
// All output goes to local/ (git-ignored). Each stage records provenance (inputs, outputs, hashes).
//   node tools/pipeline/run.mjs --ipa local/originals/nova-ipad-1.0.6.ipa --out local/converted [--only a,b] [--python python3]
// Other research threads add stages in tools/pipeline/stages/ and register them in STAGES below.
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {assertLocalPath, REPO_ROOT} from '../lib/paths.mjs';
import ipaInventory from './stages/ipa-inventory.mjs';
import recover50 from './stages/recover50.mjs';
import animationsNap from './stages/animations-nap.mjs';
import runtimeSmoke from './stages/runtime-smoke.mjs';

export const EXPECTED_IPA_SHA256 = '8fa64d2169ba9e4f264c708872ddf30151ed14455be48f7937907a582a956772'; // docs/LOCAL-SOURCE.md
export const STAGES = [ipaInventory, recover50, animationsNap, runtimeSmoke];

const fileSha = p => createHash('sha256').update(readFileSync(p)).digest('hex');

export async function runPipeline({ipa, out, only = null, python = 'python3', allowOtherSource = false, log = console.log}) {
  out = assertLocalPath(out); mkdirSync(out, {recursive: true});
  const ipaSha = fileSha(ipa);
  if (ipaSha !== EXPECTED_IPA_SHA256 && !allowOtherSource) throw new Error(`IPA sha256 ${ipaSha} differs from the documented reference; pass --allow-other-source to continue`);
  let ipaBytes = null;
  const ctx = {ipa: path.resolve(ipa), ipaSha, out, python, repo: REPO_ROOT, results: {},
    get ipaBytes() { return ipaBytes ??= readFileSync(ipa); },
    dir: id => { const d = path.join(out, id); mkdirSync(d, {recursive: true}); return d; }, log};
  const selected = only ? STAGES.filter(s => only.includes(s.id)) : STAGES;
  for (const s of STAGES) {
    if (!selected.includes(s)) {
      const prev = path.join(out, s.id, 'stage.json');
      if (existsSync(prev)) ctx.results[s.id] = JSON.parse(readFileSync(prev, 'utf8')).result;
      continue;
    }
    for (const need of s.needs ?? []) if (!ctx.results[need]) throw new Error(`stage ${s.id} needs ${need} (run it first)`);
    const t0 = Date.now(); log(`▶ ${s.id}`);
    const result = await s.run(ctx);
    const record = {stage: s.id, source_sha256: ipaSha, ms: Date.now() - t0, result};
    writeFileSync(path.join(ctx.dir(s.id), 'stage.json'), JSON.stringify(record, null, 1));
    ctx.results[s.id] = result; log(`✓ ${s.id} (${record.ms} ms) ${JSON.stringify(result.summary ?? {})}`);
  }
  return ctx.results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const res = await runPipeline({ipa: opt('--ipa', 'local/originals/nova-ipad-1.0.6.ipa'), out: opt('--out', 'local/converted'), only: opt('--only', null)?.split(','), python: opt('--python', 'python3'), allowOtherSource: a.includes('--allow-other-source')});
  const failed = Object.entries(res).filter(([, r]) => r.ok === false);
  if (failed.length) { console.error('failed stages:', failed.map(([k]) => k).join(', ')); process.exit(1); }
}
