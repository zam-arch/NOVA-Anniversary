import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {AssetStore, nodeReader} from '../engine/nap/store.mjs';
import {loadLegacy} from '../tools/lib/legacy.mjs';
import {samplePack} from './helpers/fixtures.mjs';

const open = async () => { const {manifest, data} = samplePack().build(); return AssetStore.open(manifest, async () => data); };

test('opens a pack and verifies buffer hashes', async () => {
  const {manifest, data} = samplePack().build();
  const bad = data.slice(); bad[0] ^= 1;
  await assert.rejects(AssetStore.open(manifest, async () => bad), /sha256 mismatch/);
  await assert.rejects(AssetStore.open(manifest, async () => data.subarray(1)), /bytes, expected/);
  await assert.rejects(AssetStore.open({format: 'x'}, async () => data), /invalid pack/);
  const s = await open();
  assert.equal(s.list('animation').length, 1);
  assert.throws(() => s.get('sk', 'mesh'), /expected mesh/);
});
test('accessors decode typed data', async () => {
  const s = await open();
  assert.deepEqual(s.rows(s.get('skin').positions), [[1, 0, 0], [2, 1, 0], [3, 0, 0]]);
  assert.deepEqual(Array.from(s.read(s.get('skin').joints)), [0, 0, 1, 1]);
});
test('toSkin56 feeds the real skin56 runtime; rest pose reproduces bind', async () => {
  const s = await open(), f = s.toSkin56('skin'), {fn, plain} = loadLegacy();
  const posed = plain(fn('skin56Pose')(f, plain(fn('skin56Globals')(f, f.rest))));
  posed.flat().forEach((v, i) => assert.ok(Math.abs(v - f.positions.flat()[i]) < 1e-9, `vertex component ${i}`));
});
test('toFiend82Tracks feeds fiend82Key and skips scalar/unbound tracks', async () => {
  const s = await open(), {tracks, skipped, clips} = s.toFiend82Tracks('anim'), {fn, plain} = loadLegacy();
  assert.equal(tracks.length, 1); assert.deepEqual(skipped.map(x => x.reason), ['scalar track']);
  assert.deepEqual(plain(fn('fiend82Key')(tracks[0], 50)), [3, 0, 0]);
  assert.equal(clips[0].name, 'idle');
  const model = s.toCharacterModel('sk', ['skin']);
  const pose = plain(fn('characterPose112')(model, tracks, 100, 0));
  assert.equal(pose.joints.length, 2); assert.equal(pose.vertices.length, 3);
});
test('nodeReader refuses paths outside the pack', async () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'nap-'));
  try { const r = await nodeReader(d); await assert.rejects(r('../x'), /escapes pack/); } finally { rmSync(d, {recursive: true}); }
});
