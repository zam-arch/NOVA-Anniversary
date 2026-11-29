// PR #1 review, point 3: indices, cardinalities and values are validated before adapting.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validatePack} from '../engine/nap/contract.mjs';
import {AssetStore} from '../engine/nap/store.mjs';
import {PackWriter} from '../tools/lib/napwriter.mjs';
import {samplePack, chain, I, SHA0} from './helpers/fixtures.mjs';

const fresh = () => structuredClone(samplePack().build().manifest);
const errs = m => validatePack(m).errors.join('\n');

test('negative or non-integer track nodes are rejected', () => {
  for (const node of [-1, 1.5, '1']) { const m = fresh(); m.assets[2].tracks[0].node = node; assert.match(errs(m), /non-negative index/, String(node)); }
});
test('accessor components must be positive integers (inline and buffer)', () => {
  for (const c of [0, -3, 2.5]) {
    const m = fresh(); m.assets[1].positions.components = c; assert.match(errs(m), /components must be an integer/, `buffer ${c}`);
    const n = fresh(); n.assets[5].positions = {inline: [0, 0, 0], components: c}; assert.match(errs(n), /components must be an integer/, `inline ${c}`);
  }
});
test('inline accessors check type and integer values', () => {
  const m = fresh(); m.assets[1].joints = {inline: [0, 0, 1, 1]}; assert.match(errs(m), /must declare type/);
  const n = fresh(); n.assets[1].joints = {inline: [0, 0.5, 1, 1], type: 'u16'}; assert.match(errs(n), /must be integers/);
  const o = fresh(); o.assets[1].joints = {inline: [0, 0, 1, 1], type: 'f32'}; assert.match(errs(o), /not allowed/);
  const k = fresh(); k.assets[1].positions = {inline: [0, NaN, 0, 1, 1, 1, 2, 2, 2], components: 3}; assert.match(errs(k), /finite/);
});

async function skinPack(over) {
  const w = new PackWriter({source: {sha256: SHA0}, generator: {tool: 'test'}}), {nodes, inverseBind} = chain();
  w.add({id: 'sk', kind: 'skeleton', status: 'verified', nodes});
  const d = {positions: [1, 0, 0, 2, 0, 0], counts: [1, 1], joints: [0, 1], weights: [1, 1], ...over};
  w.add({id: 'skin', kind: 'skin', status: 'verified', skeleton: 'sk', positions: w.accessor('f32', d.positions, 3), counts: w.accessor('u32', d.counts), joints: w.accessor('i32', d.joints), weights: w.accessor('f32', d.weights), boneNodes: [0, 1], inverseBind, bindShape: I});
  const {manifest, data} = w.build(); return AssetStore.open(manifest, async () => data);
}
test('skin values: joints, counts, weights, positions', async () => {
  await skinPack({});
  await assert.rejects(skinPack({joints: [0, -1]}), /joint -1 outside/);
  await assert.rejects(skinPack({joints: [0, 2]}), /joint 2 outside/);
  await assert.rejects(skinPack({counts: [0, 2]}), /influence count/);
  await assert.rejects(skinPack({counts: [1, 2]}), /sum\(counts\)=3/);
  await assert.rejects(skinPack({weights: [1, 1.5]}), /outside \[0,1\]/);
  await assert.rejects(skinPack({weights: [1, -0.1]}), /outside \[0,1\]/);
  await assert.rejects(skinPack({weights: [1, NaN]}), /outside \[0,1\]/);
  await assert.rejects(skinPack({positions: [1, 0, 0, Infinity, 0, 0]}), /non-finite position/);
});
test('mesh indices beyond vertex count are rejected at open', async () => {
  const w = new PackWriter({source: {sha256: SHA0}, generator: {tool: 'test'}});
  w.add({id: 'm', kind: 'mesh', status: 'verified', positions: w.accessor('f32', [0, 0, 0, 1, 0, 0, 0, 1, 0], 3), indices: w.accessor('u16', [0, 1, 3]), groups: []});
  const {manifest, data} = w.build();
  await assert.rejects(AssetStore.open(manifest, async () => data), /index 3 >= vertices 3/);
});
