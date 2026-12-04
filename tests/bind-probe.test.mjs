import {test} from 'node:test';
import assert from 'node:assert/strict';
import {probeBind, restPoseDrift, trs} from '../tools/analysis/bind-probe.mjs';
import {loadLegacy} from '../tools/lib/legacy.mjs';
import {chain, I} from './helpers/fixtures.mjs';

const skin = conj => { const {nodes, inverseBind} = chain({conj}); return {parents: nodes.map(n => n.parent), rest: nodes.map(n => n.transform), boneNodes: [0, 1], inverseBind, bindShape: I, positions: [[1, 2, 3]], counts: [1], joints: [1], weights: [1]}; };

test('independent trs(conj) equals runtime skin56TRS', () => {
  const {fn, plain} = loadLegacy(), t = [1, 2, 3, 0.1, 0.7, 0.2, 0.67, 1, 2, 3];
  plain(fn('skin56TRS')(t)).forEach((v, i) => assert.ok(Math.abs(v - trs(t, {conj: true})[i]) < 1e-12));
});
test('probe identifies the convention used to author inverseBind', () => {
  const a = probeBind(skin(true)), b = probeBind(skin(false));
  assert.equal(a[0].convention, 'runtime-skin56'); assert.ok(a[0].maxDeviation < 1e-9);
  assert.equal(b[0].convention, 'standard-quat'); assert.ok(b[0].maxDeviation < 1e-9);
  assert.ok(a.find(r => r.convention === 'standard-quat').maxDeviation > 0.5);
});
test('rest pose drift through the runtime is zero for consistent data and large otherwise', () => {
  assert.ok(restPoseDrift(skin(true)).maxVertexDrift < 1e-9);
  assert.ok(restPoseDrift(skin(false)).maxVertexDrift > 0.5);
});
