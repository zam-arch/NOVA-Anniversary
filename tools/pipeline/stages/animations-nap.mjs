// Stage: convert recover50 animation buffers into a NAP v1 pack.
// Facts kept: raw key times (i32) and values (f32), byte-exact. Hypotheses marked as such:
// track kind from the "<node>-node-<channel>" name, ticks per second (=1000, times look like ms),
// node binding left null until a skeleton decoder (BDAE thread) provides indices.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import path from 'node:path';
import {PackWriter} from '../../lib/napwriter.mjs';

/** "Bip01_Head-node-rotation" → {target:'Bip01_Head', channel:'rotation'} */
export function parseTrackName(name) {
  const m = name.match(/^(.*)-node-([A-Za-z]+\d*)$/);
  return m ? {target: m[1], channel: m[2]} : {target: name, channel: null};
}

export function trackKind(channel, components) {
  if (channel === 'rotation' && components === 4) return 'rotation';
  if (channel === 'translation' && components === 3) return 'translation';
  if (channel === 'scale' && components === 3) return 'scale';
  return 'scalar'; // per-axis channels, UV offsets, morph weights: not applied by the runtime yet
}

export function convertAnimations(files, {source, generator}) {
  const w = new PackWriter({source, generator}), stats = {files: 0, tracks: 0, scalar: 0, clips: 0};
  for (const f of files) {
    const tracks = f.tracks.map(t => {
      const {target, channel} = parseTrackName(t.name), kind = trackKind(channel, t.components);
      const times = Buffer.from(t.times_i32_le, 'base64'), values = Buffer.from(t.values_f32_le, 'base64');
      if (kind === 'scalar') stats.scalar++;
      return {name: t.name, target, channel, kind, node: null, keys: t.keys, components: t.components,
        times: w.raw(times, 'i32', 1, t.keys), values: w.raw(values, 'f32', t.components, t.keys), sha256: t.sha256};
    });
    stats.files++; stats.tracks += tracks.length; stats.clips += f.clips.length;
    w.add({id: `anim:${f.path}`, kind: 'animation', status: 'hypothesis', skeleton: null, ticksPerSecond: 1000,
      evidence: 'buffers verified by recover50 (lengths, finite, monotonic time); kind from track name; ticksPerSecond=1000 confirmed in executable (CTimelineController); nodes unbound',
      source: {path: f.path, sha256: f.sha256}, tracks, clips: f.clips});
  }
  return {writer: w, stats};
}

export default {
  id: 'animations-nap',
  needs: ['recover50'],
  async run(ctx) {
    const src = path.join(ctx.out, 'recover50', 'recovery50-animations.json.gz');
    const files = JSON.parse(gunzipSync(readFileSync(src)).toString('utf8'));
    const {writer, stats} = convertAnimations(files, {source: {name: path.basename(ctx.ipa), sha256: ctx.ipaSha}, generator: {tool: 'tools/pipeline/stages/animations-nap.mjs', from: 'recover50'}});
    const {report} = writer.write(ctx.dir('animations-nap'));
    return {ok: report.ok, summary: {...stats, warnings: report.warnings.length}, pack: 'animations-nap/manifest.json'};
  },
};
