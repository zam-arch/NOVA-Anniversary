// Stage: load the NAP pack through AssetStore (hash-verified) and sample every bound-able track with
// the real fiend82Key runtime at each clip's start/middle/end. Checks: finite output, unit quaternions,
// times inside clip ranges. Reports anomalies; does not certify visual correctness.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {AssetStore, nodeReader} from '../../../engine/nap/store.mjs';
import {loadLegacy} from '../../lib/legacy.mjs';

export async function smokeAnimations(store) {
  const {fn, plain} = loadLegacy(), key = fn('fiend82Key');
  const s = {animations: 0, samples: 0, nonFinite: 0, nonUnitQuat: 0, clipsOutsideTracks: 0, duplicateKeyTimes: 0, examples: []};
  for (const a of store.list('animation')) {
    s.animations++;
    for (const t of a.tracks) {
      if (t.kind === 'scalar') continue;
      const times = Array.from(store.read(t.times)), values = Array.from(store.read(t.values));
      for (let i = 1; i < times.length; i++) if (times[i] === times[i - 1]) { s.duplicateKeyTimes++; break; }
      const tr = {keys: t.keys, components: t.components, kind: t.kind, times, values};
      const last = times[times.length - 1];
      for (const c of a.clips) {
        if (c.end > last || c.start < times[0]) s.clipsOutsideTracks++;
        for (const time of [c.start, (c.start + c.end) / 2, c.end]) {
          const q = plain(key(tr, time)); s.samples++;
          if (!q.every(Number.isFinite)) { s.nonFinite++; if (s.examples.length < 10) s.examples.push({anim: a.id, track: t.name, time, issue: 'non-finite'}); }
          else if (t.kind === 'rotation' && Math.abs(Math.hypot(...q) - 1) > 1e-4) { s.nonUnitQuat++; if (s.examples.length < 10) s.examples.push({anim: a.id, track: t.name, time, issue: 'non-unit'}); }
        }
      }
    }
  }
  return s;
}

export default {
  id: 'runtime-smoke',
  needs: ['animations-nap'],
  async run(ctx) {
    const dir = path.join(ctx.out, 'animations-nap');
    const store = await AssetStore.open(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')), await nodeReader(dir));
    const s = await smokeAnimations(store);
    return {ok: s.nonFinite === 0 && s.nonUnitQuat === 0, summary: s};
  },
};
