// Synthetic fixtures (own data) for the integration harness tests.
import {PackWriter} from '../../tools/lib/napwriter.mjs';
import {trs} from '../../tools/analysis/bind-probe.mjs';

export const SHA0 = '0'.repeat(64);
const inv = m => { // inverse of an affine row-major 4x4 (rotation+scale+translation)
  const a = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]], t = [m[3], m[7], m[11]];
  const det = a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const c = (i, j) => { const r = [0, 1, 2].filter(x => x !== i), s = [0, 1, 2].filter(x => x !== j); return ((i + j) % 2 ? -1 : 1) * (a[r[0]][s[0]] * a[r[1]][s[1]] - a[r[0]][s[1]] * a[r[1]][s[0]]); };
  const b = [0, 1, 2].map(i => [0, 1, 2].map(j => c(j, i) / det));
  const bt = [0, 1, 2].map(i => -(b[i][0] * t[0] + b[i][1] * t[1] + b[i][2] * t[2]));
  return [...b[0], bt[0], ...b[1], bt[1], ...b[2], bt[2], 0, 0, 0, 1];
};
export const mul = (a, b) => { const m = Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) m[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j]; return m; };
export const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Two-bone chain; inverseBind computed with the chosen quaternion convention. */
export function chain({conj = true} = {}) {
  const s = Math.SQRT1_2;
  const nodes = [
    {name: 'root', parent: -1, transform: [0, 0, 0, 0, 0, s, s, 1, 1, 1]},
    {name: 'arm', parent: 0, transform: [2, 0, 0, s, 0, 0, s, 1, 1, 1]},
  ];
  const g0 = trs(nodes[0].transform, {conj}), g1 = mul(g0, trs(nodes[1].transform, {conj}));
  return {nodes, inverseBind: [inv(g0), inv(g1)]};
}

export function samplePack() {
  const w = new PackWriter({source: {name: 'synthetic', sha256: SHA0}, generator: {tool: 'tests'}});
  const {nodes, inverseBind} = chain();
  w.add({id: 'sk', kind: 'skeleton', status: 'verified', nodes, convention: {quaternion: 'bdae-conjugate'}});
  w.add({id: 'skin', kind: 'skin', status: 'hypothesis', evidence: 'synthetic', skeleton: 'sk',
    positions: w.accessor('f32', [1, 0, 0, 2, 1, 0, 3, 0, 0], 3), counts: w.accessor('u8', [1, 2, 1]),
    joints: w.accessor('u16', [0, 0, 1, 1]), weights: w.accessor('f32', [1, 0.5, 0.5, 1]),
    boneNodes: [0, 1], inverseBind, bindShape: I});
  w.add({id: 'anim', kind: 'animation', status: 'hypothesis', evidence: 'synthetic', skeleton: 'sk', ticksPerSecond: 1000,
    tracks: [
      {name: 'arm-node-translation', target: 'arm', kind: 'translation', node: 1, keys: 2, components: 3, times: w.accessor('i32', [0, 100]), values: w.accessor('f32', [2, 0, 0, 4, 0, 0], 3)},
      {name: 'mat-node-offsetU', target: 'mat', kind: 'scalar', node: null, keys: 1, components: 1, times: w.accessor('i32', [0]), values: w.accessor('f32', [0.5])},
    ], clips: [{name: 'idle', start: 0, end: 100}]});
  w.add({id: 'mat', kind: 'material', status: 'pending', evidence: 'synthetic', blend: 'cutout', alphaCutoff: 0.5, doubleSided: false, textures: {base: 'tex'}});
  w.add({id: 'tex', kind: 'texture', status: 'pending', evidence: 'synthetic', width: 4, height: 4, format: 'rgba8', uri: 'tex.rgba'});
  w.add({id: 'mesh', kind: 'mesh', status: 'verified', positions: w.accessor('f32', [0, 0, 0, 1, 0, 0, 0, 1, 0], 3), indices: w.accessor('u16', [0, 1, 2]), groups: [{material: 'mat', start: 0, count: 3}]});
  w.add({id: 'map', kind: 'map', status: 'hypothesis', evidence: 'synthetic', meshes: ['mesh'], unitScale: 0.01, upAxis: 'z-up', collision: w.accessor('f32', [0, 0, 0, 1, 0, 0, 0, 1, 0], 9), spawns: [{p: [0, 0, 0]}]});
  w.add({id: 'snd', kind: 'audio', status: 'verified', uri: 'a.wav', sampleRate: 22050, channels: 1});
  w.add({id: 'ev', kind: 'event', status: 'pending', evidence: 'synthetic', trigger: {type: 'enter-zone', zone: 'z1'}, actions: [{op: 'open-door', door: 3}]});
  w.add({id: 'ai', kind: 'ai', status: 'pending', evidence: 'synthetic', archetype: 'grunt', states: [{name: 'idle'}, {name: 'attack'}]});
  return w;
}
