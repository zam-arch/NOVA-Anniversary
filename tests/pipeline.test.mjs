import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTrackName, trackKind, convertAnimations} from '../tools/pipeline/stages/animations-nap.mjs';
import {smokeAnimations} from '../tools/pipeline/stages/runtime-smoke.mjs';
import {AssetStore} from '../engine/nap/store.mjs';
import {classify} from '../tools/migration/inventory.mjs';
import {SHA0} from './helpers/fixtures.mjs';

const b64 = (T, a) => Buffer.from(new T(a).buffer).toString('base64');
const track = (name, components, times, values) => ({name, keys: times.length, components, first: times[0], last: times.at(-1), sha256: SHA0, times_i32_le: b64(Int32Array, times), values_f32_le: b64(Float32Array, values)});

test('track names map to channels and kinds', () => {
  assert.deepEqual(parseTrackName('Bip01_L_Hand-node-rotation'), {target: 'Bip01_L_Hand', channel: 'rotation'});
  assert.deepEqual(parseTrackName('weird'), {target: 'weird', channel: null});
  assert.equal(trackKind('rotation', 4), 'rotation'); assert.equal(trackKind('translation', 1), 'scalar');
  assert.equal(trackKind('scale', 3), 'scale'); assert.equal(trackKind('offsetU', 1), 'scalar');
});
test('recover50 JSON → NAP pack → AssetStore → fiend82 smoke', async () => {
  const s = Math.SQRT1_2, files = [{path: 'syn/a.bdae', sha256: SHA0, clips: [{name: 'idle', start: 0, end: 20}], tracks: [
    track('Bone-node-rotation', 4, [0, 10, 20], [0, 0, 0, 1, 0, 0, s, s, 0, 0, 1, 0]),
    track('Bone-node-translation', 3, [0, 20], [0, 0, 0, 1, 2, 3]),
    track('Mat-node-offsetU', 1, [0, 20], [0, 1])]}];
  const {writer, stats} = convertAnimations(files, {source: {sha256: SHA0}, generator: {tool: 'test'}});
  assert.deepEqual(stats, {files: 1, tracks: 3, scalar: 1, clips: 1});
  const {manifest, data} = writer.build(), store = await AssetStore.open(manifest, async () => data);
  const a = store.get('anim:syn/a.bdae', 'animation');
  assert.equal(a.status, 'hypothesis'); assert.equal(a.tracks[0].target, 'Bone');
  const r = await smokeAnimations(store);
  assert.equal(r.samples, 6); assert.equal(r.nonFinite, 0); assert.equal(r.nonUnitQuat, 0);
});
test('inventory classifier', () => {
  assert.equal(classify('base-v0.105/online/server.mjs'), 'online');
  assert.equal(classify('base-v0.105/qa97-browser.py'), 'qa-browser');
  assert.equal(classify('base-v0.105/qa97-scope.cjs'), 'qa');
  assert.equal(classify('updates/v0.112/integrate112.py'), 'build-patch');
  assert.equal(classify('base-v0.105/recover50.py'), 'recovery');
  assert.equal(classify('base-v0.105/scope97.js'), 'runtime');
  assert.equal(classify('base-v0.105/render58-menu.py'), 'qa-browser');
});
