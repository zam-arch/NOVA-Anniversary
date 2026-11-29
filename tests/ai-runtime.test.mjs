import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, buildLVL, payload } from './ai-helpers.mjs';
const { F, R } = loadEngine();

const cmd = (name, attrs = []) => ({ name, id: 0, attrs: attrs.map(([type, n, value]) => ({ type, name: n, value })) });
const cff = threads => ({ threads: threads.map(([object, times]) => ({ type: object === -1 ? 1 : 0, kind: object === -1 ? 'basic' : 'object', object,
  times: times.map(([stamp, commands]) => ({ stamp, commands })) })) });

test('runtime: ejecuta bloques por marca de tiempo y en orden', () => {
  const log = [];
  const rt = new R.CFFRuntime({ handlers: { A: c => log.push(['A', c.stamp]), B: c => log.push(['B', c.stamp]) } });
  rt.start(1, cff([[-1, [[200, [cmd('B')]], [0, [cmd('A'), cmd('B')]]]]]));
  rt.step(0); assert.deepEqual(log, [['A', 0], ['B', 0]]);
  rt.step(150); assert.equal(log.length, 2);
  rt.step(50); assert.deepEqual(log.at(-1), ['B', 200]);
  assert.equal(rt.isRunning(1), false);
});

test('runtime: condición bloquea y congela el reloj del hilo (modo pause)', () => {
  let open = false; const log = [];
  const rt = new R.CFFRuntime({ handlers: { A: c => log.push(c.time) }, conditions: { IfAllEnemyDead: () => open } });
  rt.start(1, cff([[-1, [[0, [cmd('IfAllEnemyDead')]], [100, [cmd('A')]]]]]));
  rt.step(500); assert.equal(log.length, 0);
  open = true; rt.step(10); assert.equal(log.length, 0); // reloj del hilo en 10 tras reanudar
  rt.step(90); assert.equal(log.length, 1);
  assert.ok(rt.trace.some(t => t.op === 'wait') && rt.trace.some(t => t.op === 'resume'));
});

test('runtime: modo run mantiene el reloj durante la espera', () => {
  let open = false; const log = [];
  const rt = new R.CFFRuntime({ handlers: { A: () => log.push(1) }, conditions: { IfEnemyDead: () => open }, conditionMode: 'run' });
  rt.start(1, cff([[-1, [[0, [cmd('IfEnemyDead', [['int', 'IDEnemy', 4]])]], [100, [cmd('A')]]]]]));
  rt.step(500); open = true; rt.step(0); assert.equal(log.length, 1);
});

test('runtime: hilos paralelos, objeto del hilo, End y órdenes sin manejador', () => {
  const seen = [];
  const rt = new R.CFFRuntime({ handlers: { KillObject: c => seen.push(c.object) } });
  rt.start(9, cff([[42, [[0, [cmd('KillObject')]]]], [-1, [[0, [cmd('End'), cmd('KillObject')]]]], [-1, [[10, [cmd('Mystery')]]]]]));
  rt.step(20);
  assert.deepEqual(seen, [42]);
  assert.equal(rt.unhandled.get('Mystery'), 1);
  assert.equal(rt.unhandled.get('End'), 1);
  const strict = new R.CFFRuntime({ strict: true });
  strict.start(1, cff([[-1, [[0, [cmd('Mystery')]]]]]));
  assert.throws(() => strict.step(0), /Unhandled/);
});

test('runtime: argumentos tipados llegan al manejador', () => {
  let got;
  const rt = new R.CFFRuntime({ handlers: { FollowWayPoint: c => { got = c.args; } } });
  rt.start(1, cff([[5, [[0, [cmd('FollowWayPoint', [['int', '^ID^WayPoint', 12], ['float', 'Speed', 300]])]]]]]));
  rt.step(0);
  assert.deepEqual({ ...got }, { '^ID^WayPoint': 12, Speed: 300 });
});

test('grafo de nivel: disparador → evento → referencias y oleadas → enemigos', () => {
  const { bytes, offs } = buildLVL(['./cinematics/a_11.cff'], [
    { type: 64, id: 10, payload: payload({ 64: 11, 68: -1, 72: -1, 76: -1, 80: 1 }, 80) },
    { type: 66, id: 11, payload: payload({ 56: 1 }, 52) },
    { type: 1, id: 1, payload: payload({}, 48) },
    { type: 128, id: 20, payload: new Uint8Array(0) },
    { type: 129, id: 21, payload: payload({ 56: 20, 64: 22, 68: -1 }, 64) },
    { type: 32, id: 22, payload: payload({}, 48) },
    { type: 30, id: 23, payload: payload({ 68: 21, 108: -1, 128: -1 }, 132) },
    { type: 67, id: 24, payload: payload({ 52: -1, 56: 1 }, 56) },
  ]);
  const dv = new DataView(bytes.buffer); let i = 32 + dv.getUint32(28, true) + 28; i += 4 + dv.getUint16(i + 2, true);
  dv.setUint32(i + 52, offs['./cinematics/a_11.cff'], true);
  const lvl = F.readLVL(bytes);
  const ev = cff([[23, [[0, [cmd('FollowWayPoint', [['int', '^ID^WayPoint', 24]]), cmd('IfEnemyDead', [['int', 'IDEnemy', 99]])]]]]]);
  ev.threads[0].times[0].commands[0].attrs[0].type = 'int';
  const g = R.buildLevelGraph(lvl, new Map([['a_11.cff', ev]]), F);
  assert.deepEqual([...g.triggers[0].events], [11]);
  assert.equal(g.events[0].bound, true);
  assert.deepEqual([...g.events[0].refs.map(r => r.target)], ['grunt', 'waypoint', null]);
  assert.equal(g.waves[0].entries[0].spawnKind, 'portal');
  assert.deepEqual([...g.waves[0].entries[0].enemies.map(e => e.kind)], ['grunt']);
  assert.equal(g.linkStats['cff.IfEnemyDead.IDEnemy'].missing, 1);
});

test('Acciones de IA: parámetros CHANCE/PROBABILITY se asocian a clips por palabra clave', async () => {
  const { aiActions } = await import('../reverse-engineering/ai/recover-ai.mjs');
  const a = aiActions({ X_ROLL_CHANCE: 25, X_THROW_CRATE_PROBABILITY: 20, X_SPEED: 3, X_ODD_CHANCE: 1 },
    ['idle_to_roll_left', 'search_trow_crate_search', 'walk']);
  assert.equal(a.length, 3);
  assert.deepEqual(a[0].clips, ['idle_to_roll_left']);
  assert.equal(a[1].action, 'THROW_CRATE'); assert.deepEqual(a[1].clips, ['search_trow_crate_search']);
  assert.equal(a[2].action, null);
});
