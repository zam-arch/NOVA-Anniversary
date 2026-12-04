import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validatePack} from '../engine/nap/contract.mjs';
import {samplePack} from './helpers/fixtures.mjs';

const fresh = () => structuredClone(samplePack().build().manifest);
const errs = m => validatePack(m).errors.join('\n');

test('synthetic pack with every asset kind is valid', () => {
  const r = validatePack(fresh());
  assert.ok(r.ok, r.errors.join('\n'));
  assert.deepEqual(r.counts, {skeleton: 1, skin: 1, animation: 1, material: 1, texture: 1, mesh: 1, map: 1, audio: 1, event: 1, ai: 1});
});
test('header, buffers and statuses are enforced', () => {
  assert.match(errs({format: 'x'}), /format must be/);
  const m = fresh(); m.buffers[0].uri = '../escape.bin'; assert.match(errs(m), /relative, inside pack/);
  const n = fresh(); n.assets[0].status = 'certain'; assert.match(errs(n), /status must be/);
  const d = fresh(); d.assets.push({...d.assets[0]}); assert.match(errs(d), /duplicate id/);
});
test('skeleton must be topologically ordered', () => {
  const m = fresh(); m.assets[0].nodes[0].parent = 1; assert.match(errs(m), /parent must precede/);
  const q = fresh(); q.assets[0].nodes[1].transform = [0, 0, 0, 0, 0, 0, 0, 1, 1, 1]; assert.match(errs(q), /zero quaternion/);
});
test('skin counts, matrices and references', () => {
  const m = fresh(); m.assets[1].inverseBind.pop(); assert.match(errs(m), /inverseBind/);
  const c = fresh(); c.assets[1].counts.count = 2; assert.match(errs(c), /counts \(2\) must match vertices \(3\)/);
  const b = fresh(); b.assets[1].boneNodes = [0, 9]; assert.match(errs(b), /boneNodes beyond skeleton/);
  const w = fresh(); w.assets[1].weights.type = 'u8'; w.assets[1].weights.count = 4; assert.match(errs(w), /normalized:true/);
});
test('accessor bounds are checked against buffer size', () => {
  const m = fresh(); m.assets[1].positions.count = 1e6; assert.match(errs(m), /exceeds buffer/);
});
test('animation tracks: width, key counts, unbound target', () => {
  const m = fresh(); m.assets[2].tracks[0].components = 4; assert.match(errs(m), /translation needs 3/);
  const k = fresh(); k.assets[2].tracks[0].keys = 3; assert.match(errs(k), /keys 3 vs times 2/);
  const u = fresh(); delete u.assets[2].tracks[1].target; assert.match(errs(u), /target name/);
  const n = fresh(); n.assets[2].tracks[0].node = 7; assert.match(errs(n), /node beyond skeleton/);
});
test('mesh, material, map, event rules', () => {
  const m = fresh(); m.assets[5].groups[0].count = 6; assert.match(errs(m), /group range/);
  const c = fresh(); delete c.assets[3].alphaCutoff; assert.match(errs(c), /alphaCutoff/);
  const p = fresh(); p.assets[6].meshes = ['nope']; assert.match(errs(p), /mesh nope missing/);
  const e = fresh(); e.assets[8].actions = [{}]; assert.match(errs(e), /actions\[\]\.op/);
  const x = fresh(); x.assets[6].upAxis = 'x'; assert.match(errs(x), /upAxis/);
});
