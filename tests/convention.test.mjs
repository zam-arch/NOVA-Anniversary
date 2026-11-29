// PR #1 review, point 1: quaternion convention must survive the adapter.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AssetStore} from '../engine/nap/store.mjs';
import {PackWriter} from '../tools/lib/napwriter.mjs';
import {loadLegacy} from '../tools/lib/legacy.mjs';
import {trs} from '../tools/analysis/bind-probe.mjs';
import {chain, mul, I, SHA0} from './helpers/fixtures.mjs';

const s = Math.SQRT1_2;
const apply = (m, v) => [0, 1, 2].map(a => m[a * 4] * v[0] + m[a * 4 + 1] * v[1] + m[a * 4 + 2] * v[2] + m[a * 4 + 3]);

async function pack(convention) {
  // same geometry in both packs: the bdae-conjugate pack stores conjugated quaternions
  const conj = convention === 'bdae-conjugate', std = chain({conj: false}), inverseBind = std.inverseBind;
  const nodes = std.nodes.map(n => ({...n, transform: conj ? n.transform.map((v, i) => i >= 3 && i < 6 ? -v : v) : n.transform.slice()}));
  const w = new PackWriter({source: {sha256: SHA0}, generator: {tool: 'test'}});
  w.add({id: 'sk', kind: 'skeleton', status: 'verified', nodes, convention: {quaternion: convention}});
  w.add({id: 'skin', kind: 'skin', status: 'verified', skeleton: 'sk', positions: w.accessor('f32', [3, 0, 0, 2, 1, 0], 3), counts: w.accessor('u8', [1, 1]), joints: w.accessor('u16', [1, 1]), weights: w.accessor('f32', [1, 1]), boneNodes: [0, 1], inverseBind, bindShape: I});
  // 90° about Z on the arm, expressed in the pack's own convention
  const qz = [0, 0, s, s], q = conj ? [0, 0, -s, s] : qz;
  w.add({id: 'anim', kind: 'animation', status: 'verified', skeleton: 'sk', ticksPerSecond: 1000, tracks: [{name: 'arm-node-rotation', target: 'arm', kind: 'rotation', node: 1, keys: 1, components: 4, times: w.accessor('i32', [0]), values: w.accessor('f32', q, 4)}], clips: [{name: 'c', start: 0, end: 0}]});
  const {manifest, data} = w.build(); return {store: await AssetStore.open(manifest, async () => data), nodes, inverseBind};
}

for (const convention of ['standard', 'bdae-conjugate']) test(`${convention}: two bones, 90° rotation, vertices match independent math`, async () => {
  const {store, nodes, inverseBind} = await pack(convention), {fn, plain} = loadLegacy();
  const model = store.toCharacterModel('sk', ['skin']), {tracks} = store.toFiend82Tracks('anim');
  const posed = plain(fn('characterPose112')(model, tracks, 0, 0)).vertices;
  // expected: standard Hamilton rotation R(qz) applied with the standard-convention chain
  const std = chain({conj: false}).nodes, armLocal = [...std[1].transform.slice(0, 3), 0, 0, s, s, 1, 1, 1];
  const g1 = mul(trs(std[0].transform), trs(armLocal));
  const ib = chain({conj: false}).inverseBind[1];
  const expected = [[3, 0, 0], [2, 1, 0]].map(v => apply(mul(g1, ib), v));
  posed.forEach((v, i) => v.forEach((x, k) => assert.ok(Math.abs(x - expected[i][k]) < 1e-6, `${convention} vertex ${i}.${k}: ${x} vs ${expected[i][k]}`)));
  // rest pose reproduces bind in both conventions
  const f = store.toSkin56('skin', 'sk'), rest = plain(fn('skin56Pose')(f, plain(fn('skin56Globals')(f, f.rest))));
  rest.forEach((v, i) => v.forEach((x, k) => assert.ok(Math.abs(x - f.positions[i][k]) < 1e-9)));
});

test('skin must belong to the requested skeleton', async () => {
  const {store} = await pack('standard');
  assert.throws(() => store.toSkin56('skin', 'other'), /belongs to sk/);
});
test('unknown convention is rejected', async () => {
  const w = new PackWriter({source: {sha256: SHA0}, generator: {tool: 'test'}});
  w.add({id: 'sk', kind: 'skeleton', status: 'verified', nodes: chain().nodes, convention: {quaternion: 'euler'}});
  const {manifest, data} = w.build();
  await assert.rejects(AssetStore.open(manifest, async () => data), /convention\.quaternion/);
});
