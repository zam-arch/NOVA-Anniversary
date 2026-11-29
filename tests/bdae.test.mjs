// Pruebas sintéticas del lector BDAE y de la evaluación de poses (sin datos originales).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { BdaeFile, Rig, BdaeError, localMatrix, mul, sampleTrack, toFiend82Base64 } from '../engine/bdae/bdae.mjs';
import { buildBdae } from './helpers/bdae-writer.mjs';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const T = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
const close = (a, b, eps = 1e-5) => {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) <= eps, `índice ${i}: ${a[i]} != ${b[i]}`);
};
const s45 = Math.sin(Math.PI / 4);

// Cadena de 2 huesos: raíz en el origen, hijo a 10 unidades en X.
function chainSpec(extraTracks = []) {
  return {
    meshes: [{ name: 'arm-mesh', positions: [[0, 0, 0], [10, 0, 0], [20, 0, 0], [5, 1, 0]], indices: [0, 1, 3, 1, 2, 3] }],
    nodes: [
      { name: 'root-node', sid: 'Bone1', parent: -1, transform: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1] },
      { name: 'child-node', sid: 'Bone2', parent: 0, transform: [10, 0, 0, 0, 0, 0, 1, 1, 1, 1] },
      { name: 'arm-node', parent: -1, transform: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1], instances: [{ kind: 2, url: 'arm-mesh-skin' }] },
      { name: 'prop-node', parent: 1, transform: [0, 5, 0, 0, 0, 0, 1, 1, 1, 1], instances: [{ kind: 3, url: 'arm-mesh' }] },
    ],
    skins: [{
      name: 'arm-mesh-skin', source: 'arm-mesh', bindShape: I, boneSids: ['Bone1', 'Bone2'],
      inverseBind: [I, T(-10, 0, 0)], counts: [1, 2, 1, 1], joints: [0, 0, 1, 1, 0], weights: [1, 0.5, 0.5, 1, 1],
    }],
    tracks: extraTracks,
    clips: [{ name: 'clip_a', start: 0, end: 1000 }],
  };
}

test('lector: cabecera y límites', () => {
  const b = buildBdae(chainSpec());
  assert.doesNotThrow(() => new BdaeFile(b));
  const bad = b.slice(); bad[0] = 0;
  assert.throws(() => new BdaeFile(bad), BdaeError);
  assert.throws(() => new BdaeFile(b.slice(0, b.length - 4)), /longitud/);
});

test('lector: escena, instancias, piel, malla y clips', () => {
  const f = new BdaeFile(buildBdae(chainSpec()));
  const nodes = f.nodes();
  assert.deepEqual(nodes.map(n => [n.name, n.parent, n.sid]), [['root-node', -1, 'Bone1'], ['child-node', 0, 'Bone2'], ['prop-node', 1, null], ['arm-node', -1, null]]);
  assert.deepEqual(nodes[2].instances, [{ kind: 3, url: 'arm-mesh' }]);
  const skin = f.skins().get('arm-mesh-skin');
  assert.equal(skin.source, 'arm-mesh');
  assert.deepEqual(skin.counts, [1, 2, 1, 1]);
  assert.deepEqual(skin.weights, [1, 0.5, 0.5, 1, 1]);
  close(skin.inverseBind[1], T(-10, 0, 0)); // orden de columnas -> fila
  const mesh = f.meshes().get('arm-mesh');
  assert.equal(mesh.vertexCount, 4);
  assert.deepEqual(Array.from(mesh.groups[0].indices), [0, 1, 3, 1, 2, 3]);
  assert.deepEqual(f.clips(), [{ name: 'clip_a', start: 0, end: 1000 }]);
});

test('convención: cuaternión almacenado conjugado', () => {
  // Almacenado (0,0,-s,c) = giro real de +90° en Z: X -> Y.
  const m = localMatrix([0, 0, 0, 0, 0, -s45, s45, 1, 1, 1]);
  close([m[0] * 1 + m[3], m[4] * 1 + m[7], m[8] * 1 + m[11]], [0, 1, 0]);
});

test('pose en reposo reproduce la malla de bind', () => {
  const rig = new Rig(new BdaeFile(buildBdae(chainSpec())));
  const y = rig.deform(rig.skins.get('arm-mesh-skin'), rig.globals(rig.restPose()));
  close(Array.from(y), [0, 0, 0, 10, 0, 0, 20, 0, 0, 5, 1, 0]);
});

test('canal 5 (cuaternión) y skinning con pesos mezclados', () => {
  const tracks = [{ name: 'child-node-rotation', target: 'child-node', channel: 5, times: [0, 1000], values: [0, 0, 0, 1, 0, 0, -s45, s45] }];
  const rig = new Rig(new BdaeFile(buildBdae(chainSpec(tracks))));
  const { bound, skipped } = rig.bind(rig.file.tracks());
  assert.equal(skipped.length, 0);
  const y = rig.deform(rig.skins.get('arm-mesh-skin'), rig.globals(rig.poseAt(bound, 1000)));
  // vértice 2 (x=20, hueso 2) gira 90° alrededor del codo (10,0,0) -> (10,10,0)
  close(Array.from(y.subarray(6, 9)), [10, 10, 0]);
  // vértice 1 está en el codo: invariable
  close(Array.from(y.subarray(3, 6)), [10, 0, 0]);
});

test('canales escalares de traslación sustituyen un solo eje', () => {
  const tracks = [
    { name: 'child-node-translation', target: 'child-node', channel: 3, times: [0, 1000], values: [0, 4] },
    { name: 'root-node-translation', target: 'root-node', channel: 4, times: [0], values: [7] },
  ];
  const rig = new Rig(new BdaeFile(buildBdae(chainSpec(tracks))));
  const { bound } = rig.bind(rig.file.tracks());
  const local = rig.poseAt(bound, 500);
  close(local[rig.byName.get('child-node')[0]].slice(0, 3), [10, 2, 0]);
  close(local[0].slice(0, 3), [0, 0, 7]);
});

test('canal 9: ángulo alrededor del eje del cuaternión de reposo (también negativo)', () => {
  const spec = chainSpec([{ name: 'child-node-rotation', target: 'child-node', channel: 9, times: [0, 1000], values: [Math.PI / 2, Math.PI] }]);
  spec.nodes[1].transform = [10, 0, 0, 0, 0, -s45, s45, 1, 1, 1]; // eje de reposo -Z
  const rig = new Rig(new BdaeFile(buildBdae(spec)));
  const { bound } = rig.bind(rig.file.tracks());
  close(bound[0].axis, [0, 0, -1]);
  const q0 = rig.poseAt(bound, 0)[1].slice(3, 7);
  close(q0, [0, 0, -s45, s45]); // el primer valor reproduce el reposo
  const q1 = rig.poseAt(bound, 1000)[1].slice(3, 7);
  close(q1, [0, 0, -1, Math.cos(Math.PI / 2)]);
});

test('canal 9 con reposo identidad usa el eje +Y (CQuaternionAngle)', () => {
  const rig = new Rig(new BdaeFile(buildBdae(chainSpec([{ name: 'x', target: 'child-node', channel: 9, times: [0], values: [0.5] }]))));
  close(rig.bind(rig.file.tracks()).bound[0].axis, [0, 1, 0]);
});

test('pistas no aplicables se reportan, no se aplican en silencio', () => {
  const rig = new Rig(new BdaeFile(buildBdae(chainSpec([
    { name: 'ghost-node-rotation', target: 'ghost-node', channel: 5, times: [0], values: [0, 0, 0, 1] },
    { name: 'offsetU', target: 'x-fx', channel: 257, times: [0], values: [0] },
    { name: 'bad', target: 'child-node', channel: 1, times: [0], values: [1, 2] },
  ]))));
  const { bound, skipped } = rig.bind(rig.file.tracks());
  assert.equal(bound.length, 0);
  assert.deepEqual(skipped.map(s => s.reason), ['nodo ausente o ambiguo', 'nodo ausente o ambiguo', 'componentes no coinciden con el canal']);
});

test('interpolación: nlerp por el camino corto y límites del clip', () => {
  const tr = { channel: 5, components: 4, times: Int32Array.from([0, 100]), values: Float64Array.from([0, 0, 0, 1, 0, 0, 0, -1]) };
  close(sampleTrack(tr, 50), [0, 0, 0, 1]);
  const lin = { channel: 1, components: 3, times: Int32Array.from([0, 100]), values: Float64Array.from([0, 0, 0, 10, 20, 30]) };
  close(sampleTrack(lin, -5), [0, 0, 0]);
  close(sampleTrack(lin, 25), [2.5, 5, 7.5]);
  close(sampleTrack(lin, 500), [10, 20, 30]);
});

test('piezas rígidas siguen al nodo instanciado', () => {
  const rig = new Rig(new BdaeFile(buildBdae(chainSpec())));
  const parts = rig.rigidInstances(rig.globals(rig.restPose()));
  assert.equal(parts.length, 1);
  assert.equal(parts[0].node, 'prop-node');
  close(Array.from(parts[0].positions.subarray(0, 3)), [10, 5, 0]);
});

test('adaptador: pistas expandidas reproducen la pose en el runtime v0.112', () => {
  const tracks = [
    { name: 'child-node-rotation', target: 'child-node', channel: 9, times: [0, 1000], values: [0, Math.PI / 2] },
    { name: 'child-node-translation', target: 'child-node', channel: 3, times: [0, 1000], values: [0, 4] },
  ];
  const rig = new Rig(new BdaeFile(buildBdae(chainSpec(tracks))));
  const { bound } = rig.bind(rig.file.tracks());
  const full = rig.toFullWidthTracks(bound).map(toFiend82Base64);
  const ctx = vm.createContext({ atob, btoa, Uint8Array, DataView });
  for (const f of ['skin56-runtime.js', 'fiend82.js', 'character-pose112.js']) vm.runInContext(readFileSync(new URL('../engine/' + f, import.meta.url), 'utf8'), ctx);
  ctx.model = { nodes: rig.nodes.map(n => ({ parent: n.parent, transform: n.transform })), skins: [rig.toSkin56('arm-mesh-skin')] };
  ctx.bank = { tracks: full };
  for (const t of [0, 1000]) {
    const legacy = vm.runInContext(`characterPose112(model, fiend82Prepare(bank), ${t}, 0).vertices`, ctx).flat();
    const ours = Array.from(rig.deform(rig.skins.get('arm-mesh-skin'), rig.globals(rig.poseAt(bound, t))));
    close(legacy, ours, 1e-4);
  }
});

test('multiplicación de matrices coherente con skin56Mul', () => {
  close(Array.from(mul(T(1, 2, 3), T(4, 5, 6))), T(5, 7, 9));
});

test('implementación Python y JS coinciden sobre el mismo archivo sintético', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  if (spawnSync('python3', ['-c', 'import numpy'], { encoding: 'utf8' }).status !== 0) { t.skip('python3 + numpy no disponibles'); return; }
  const tracks = [
    { name: 'a', target: 'child-node', channel: 9, times: [0, 1000], values: [0.3, 2.5] },
    { name: 'b', target: 'child-node', channel: 3, times: [0, 1000], values: [0, 4] },
    { name: 'c', target: 'root-node', channel: 5, times: [0, 1000], values: [0, 0, 0, 1, 0.5, 0.1, -0.3, 0.8] },
    { name: 'd', target: 'root-node', channel: 10, times: [0, 1000], values: [1, 1, 1, 2, 1, 1] },
  ];
  const spec = chainSpec(tracks);
  spec.nodes[1].transform = [10, 0, 0, 0.2, 0, -0.3, 0.93, 1, 1, 1];
  spec.skins[0].weights = [1, 0.3, 0.6, 1, 1]; // suma 0.9: el juego normaliza
  const dir = mkdtempSync(join(tmpdir(), 'bdae-'));
  const file = join(dir, 'synthetic.bdae');
  const buf = buildBdae(spec); writeFileSync(file, buf);
  const times = [0, 250, 640, 1000];
  const r = spawnSync('python3', ['-I', new URL('../reverse-engineering/bdae/pose_cli.py', import.meta.url).pathname, file, file, 'arm-mesh-skin', ...times.map(String)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const py = JSON.parse(r.stdout);
  const rig = new Rig(new BdaeFile(buf)), { bound } = rig.bind(rig.file.tracks());
  times.forEach((tm, i) => close(Array.from(rig.deform(rig.skins.get('arm-mesh-skin'), rig.globals(rig.poseAt(bound, tm)))), py.poses[i], 1e-6));
});
