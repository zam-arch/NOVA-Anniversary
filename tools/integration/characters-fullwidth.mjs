#!/usr/bin/env node
// Integrates the BDAE thread's channel decoding into the v0.112 engine *data*, not its runtime:
// rebuilds every animation bank of characterData112 from the original .bdae files with all
// node-applicable channels (1-5, 9-13) expanded to full width, so the unchanged characterPose112 /
// fiend82Key runtime applies the 820-track fix. Channels the game itself ignores (6/7/8) stay skipped.
// Verification: for every clip (start/middle/end), joints from the real runtime must match
// Rig.poseAt (decoder reference: SLERP + linear angle, as the executable) within tolerance.
//   node tools/integration/characters-fullwidth.mjs --ipa local/originals/nova-ipad-1.0.6.ipa \
//        --split local/monolith/v0.112 --out local/integration/characters-fullwidth
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {openZip} from '../lib/zip.mjs';
import {assertLocalPath} from '../lib/paths.mjs';
import {loadLegacy} from '../lib/legacy.mjs';
import {BdaeFile, Rig, toFiend82Base64} from '../../engine/bdae/bdae.mjs';

export function bdaeIndex(ipaBytes) {
  const ipa = openZip(ipaBytes), files = new Map();
  for (const e of ipa.entries.filter(e => e.name.endsWith('.pack'))) {
    const pack = openZip(ipa.read(e.name));
    for (const f of pack.entries) if (f.name.toLowerCase().endsWith('.bdae')) files.set(path.basename(f.name, '.bdae'), () => pack.read(f.name));
  }
  return files;
}

/** Rebuild one bank. Throws if two tracks would drive the same node channel kind (full-width overwrite). */
export function rebuildBank(rig, animBytes) {
  const {bound, skipped} = rig.bind(new BdaeFile(animBytes).tracks());
  const seen = new Set();
  for (const b of bound) { const k = `${b.node}:${b.kind}`; if (seen.has(k)) throw new Error(`several ${b.kind} tracks on node ${b.node}: full-width expansion would overwrite axes`); seen.add(k); }
  return {bound, skipped, tracks: rig.toFullWidthTracks(bound).map(toFiend82Base64)};
}

/** Joint distance between the runtime (characterPose112 + fiend82Key, nlerp) and the decoder reference
 *  (Rig.poseAt: SLERP + linear angle, as the executable).
 *  - keyframes: every key time of the bank → must agree to numerical precision (data correctness).
 *  - clips: start/middle/end of every clip → residual = interpolation difference (nlerp vs SLERP), reported
 *    relative to the rig extent; it disappears when the runtime adopts SLERP (separate PR). */
export function compareBank(rig, model, bank, bound) {
  const {fn, plain} = loadLegacy(), prepared = plain(fn('fiend82Prepare')(bank)), pose = fn('characterPose112');
  const dist = t => {
    const run = plain(pose({nodes: model.nodes, skins: []}, prepared, t, 0)).joints;
    const ref = rig.globals(rig.poseAt(bound, t)).map(m => [m[3], m[7], m[11]]);
    let d = 0, node = null; run.forEach((j, i) => { const x = Math.hypot(j[0] - ref[i][0], j[1] - ref[i][1], j[2] - ref[i][2]); if (x > d) { d = x; node = model.nodes[i].name; } });
    return {d, node};
  };
  const keyTimes = [...new Set(bound.flatMap(x => Array.from(x.track.times)))].sort((a, b) => a - b);
  let keyMax = 0; for (const t of keyTimes) keyMax = Math.max(keyMax, dist(t).d);
  let clipMax = 0, worst = null, samples = 0;
  for (const c of bank.clips) for (const t of [c.start, Math.floor((c.start + c.end) / 2), c.end]) { const r = dist(t); samples++; if (r.d > clipMax) { clipMax = r.d; worst = {clip: c.name, t, node: r.node}; } }
  const rest = rig.globals(rig.restPose()).map(m => [m[3], m[7], m[11]]);
  const extent = Math.max(...[0, 1, 2].map(k => Math.max(...rest.map(p => p[k])) - Math.min(...rest.map(p => p[k]))));
  return {keyTimes: keyTimes.length, keyframeMaxDistance: keyMax, samples, clipMaxDistance: clipMax, clipMaxRelative: extent ? clipMax / extent : 0, rigExtent: extent, worst};
}

export function integrate(chars, bdae) {
  const out = structuredClone(chars), report = [];
  for (const m of out) {
    const rig = new Rig(new BdaeFile(bdae.get(m.model)()));
    if (rig.nodes.length !== m.nodes.length || rig.nodes.some((n, i) => n.name !== m.nodes[i].name)) throw new Error(`${m.model}: node order differs from v0.112 data`);
    for (const b of m.banks) {
      const {bound, skipped, tracks} = rebuildBank(rig, bdae.get(b.name)());
      const old = compareBank(rig, m, b, bound);
      const before = {tracks: b.tracks.length, skipped: b.skipped.length, keyframeMaxDistance: old.keyframeMaxDistance, relative: old.keyframeMaxDistance / old.rigExtent};
      b.tracks = tracks;
      b.skipped = skipped.map(s => ({name: s.name, reason: s.reason}));
      const cmp = compareBank(rig, m, b, bound);
      report.push({model: m.label, bank: b.name, before, after: {tracks: tracks.length, skipped: b.skipped.length, skippedReasons: [...new Set(b.skipped.map(s => s.reason))]}, ...cmp});
    }
  }
  return {chars: out, report};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const split = opt('--split', 'local/monolith/v0.112'), outDir = assertLocalPath(opt('--out', 'local/integration/characters-fullwidth'));
  const rep = JSON.parse(readFileSync(path.join(split, 'split.json'), 'utf8')), entry = rep.data.find(d => d.name === 'characterData112');
  const file = path.join(split, 'data', `data-${entry.id}.json`), raw = readFileSync(file, 'utf8');
  const {chars, report} = integrate(JSON.parse(raw), bdaeIndex(readFileSync(opt('--ipa', 'local/originals/nova-ipad-1.0.6.ipa'))));
  mkdirSync(outDir, {recursive: true});
  const json = JSON.stringify(chars), sha = s => createHash('sha256').update(s).digest('hex');
  writeFileSync(path.join(outDir, `data-${entry.id}.json`), json);
  const summary = {split_data_id: entry.id, original_sha256: sha(raw), new_sha256: sha(json), tolerance: {keyframe: 1e-3, clipRelative: 5e-3}, banks: report, ok: report.every(r => r.keyframeMaxDistance < 1e-3 && r.clipMaxRelative < 5e-3)};
  writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(summary, null, 1));
  for (const r of report) console.log(`${r.ok === false ? '✗' : '·'} ${r.model} / ${r.bank}: before: keyframes Δ ${r.before.keyframeMaxDistance.toFixed(1)} u (${(100 * r.before.relative).toFixed(1)} %) · tracks ${r.before.tracks}→${r.after.tracks}, skipped ${r.before.skipped}→${r.after.skipped} ${r.after.skippedReasons.join(',')}, keyframes Δ ${r.keyframeMaxDistance.toExponential(1)} u (${r.keyTimes} times), clips Δ ${r.clipMaxDistance.toFixed(3)} u = ${(100 * r.clipMaxRelative).toFixed(2)} % of ${r.rigExtent.toFixed(0)} u`);
  console.log(summary.ok ? 'OK' : 'FAILED tolerance'); process.exit(summary.ok ? 0 : 1);
}
