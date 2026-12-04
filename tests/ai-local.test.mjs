// Pruebas contra la copia local autorizada del IPA. Se saltan si no existe.
// Ruta: local/originals/nova-ipad-1.0.6.ipa o variable NOVA_IPA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
const IPA = process.env.NOVA_IPA || new URL('../local/originals/nova-ipad-1.0.6.ipa', import.meta.url).pathname;
const skip = existsSync(IPA) ? false : 'IPA local no disponible (ver docs/LOCAL-SOURCE.md)';
let cache;
async function data() {
  if (!cache) { const m = await import('../reverse-engineering/ai/recover-ai.mjs'); cache = { m, r: m.recoverAll(IPA) }; cache.s = m.summarize(cache.r); }
  return cache;
}

test('IPA: SHA-256 coincide con docs/LOCAL-SOURCE.md', { skip }, async () => {
  const { s, m } = await data();
  assert.equal(s.ipa.sha256, m.EXPECTED_IPA_SHA256);
  assert.equal(s.ipa.packs, 19);
});

test('GL: 50 pares xml/bin (entities, location, armas) descifrados con una sola tabla', { skip }, async () => {
  const { s } = await data();
  assert.equal(s.glCipher.pairs, 50);
  assert.equal(s.glCipher.pairsWordExact, 50);
  assert.equal(s.glCipher.tableSha256, '78d44c3996bfc9b2dbf9783fbf06cb4eea67fff37f97556941e51f4b81018395');
});

test('GL: validación fuera de muestra, cada par pequeño se descifra con la tabla derivada sin él', { skip }, async () => {
  const { r } = await data();
  const { F } = await import('../reverse-engineering/ai/load-engine.mjs');
  const z = r.ipa.packs.get('entities');
  const pairs = z.names().filter(n => n.endsWith('.xml') && z.has(n.slice(0, -4) + '.bin'))
    .map(n => ({ name: n, plain: z.read(n), cipher: z.read(n.slice(0, -4) + '.bin') })).filter(p => p.plain.length === p.cipher.length);
  let checked = 0;
  for (const held of pairs.filter(p => p.name !== 'effects.xml')) {
    const t = F.deriveGLTable(pairs.filter(p => p !== held));
    const d = F.glDecrypt(held.cipher, t), n = held.plain.length - d.undecodedTail;
    assert.equal(Buffer.compare(Buffer.from(d.data.subarray(0, n)), held.plain.subarray(0, n)), 0, held.name);
    checked++;
  }
  assert.equal(checked, 32);
});

test('consts.bin: 354 parámetros en 17 listas, XML UTF-16 válido', { skip }, async () => {
  const { s, r } = await data();
  assert.equal(s.consts.bytes, 59188);
  assert.equal(s.consts.undecodedTail, 0);
  assert.equal(s.consts.params, 354);
  assert.equal(s.consts.lists, 17);
  assert.equal(s.consts.plainSha256, 'a1f234e41abc1fe8cf0ad7c0c3c0b37e28fed27278a07c0a922a696d94365eb4');
  for (const [l, pre] of [[1, 'FIEND'], [9, 'SENTINEL'], [10, 'SPIDERBOSS'], [13, 'RED'], [15, 'MARINE'], [16, 'GRUNT']]) assert.equal(r.consts.labels[l].prefix, pre);
  assert.ok(r.consts.params.every(p => typeof p.value === 'number'));
});

test('CFF: 967 archivos, 1.932 hilos, 4.206 órdenes (coincide con v0.105 en Python)', { skip }, async () => {
  const { s } = await data();
  assert.deepEqual(s.cff, { files: 967, errors: 0, threads: 1932, commands: 4206, uniqueCommands: 90 });
});

test('LVL: level_01 con 804 registros y las 3 referencias ausentes documentadas en v0.101', { skip }, async () => {
  const { r } = await data();
  const l = r.levels.find(x => x.level === 'level_01.lvl' && x.pack === 'location_01_ship');
  assert.equal(l.records, 804);
  const missing = l.graph.events.flatMap(e => e.refs.filter(x => !x.target && x.id !== -1 && x.id !== 0).map(x => x.id));
  assert.deepEqual([...new Set(missing)].sort(), [10243, 10415, 50484]);
  assert.equal(l.events, 50); assert.equal(l.eventsBound, 50);
  assert.equal(r.levels.filter(x => x.error).length, 2); // level_mp.lvl y untitled.lvl: formato distinto
});

test('LVL: campos de enlace con resolución completa', { skip }, async () => {
  const { r } = await data();
  const agg = {};
  for (const l of r.levels) for (const [k, v] of Object.entries(l.linkStats || {})) { const a = (agg[k] ||= { resolved: 0, missing: 0, targets: {} }); a.resolved += v.resolved; a.missing += v.missing; for (const [t, n] of Object.entries(v.targets)) a.targets[t] = (a.targets[t] || 0) + n; }
  for (const k of ['trigger.event0', 'trigger.event1', 'trigger.event2', 'trigger.event3']) { assert.equal(agg[k].missing, 0); assert.deepEqual(Object.keys(agg[k].targets), ['event']); }
  assert.equal(agg['waypoint.next'].missing, 0);
  assert.deepEqual(Object.keys(agg['waypoint.next'].targets), ['waypoint']);
  assert.equal(agg['waveEntry.spawnObject'].missing, 0);
  assert.ok(agg['waveEntry.manager'].targets.waveManager >= 364);
  assert.equal(agg['cff.ActivateWaveManager.^ID^WaveManager'].targets.waveManager, 10);
});

test('Sonido: todos los $SfxID y sonidos ambientales existen en los paquetes', { skip }, async () => {
  const { s, r } = await data();
  assert.equal(s.sounds.wav, 447);
  assert.equal(s.sounds.sfxRefs.resolved, s.sounds.sfxRefs.total);
  assert.equal(s.sounds.ambientRefs.resolved, s.sounds.ambientRefs.total);
  assert.equal(s.sounds.voiceRefs.resolved, 183);
  assert.equal(r.profiles.fiend.sounds.length, 7);
});

test('Runtime: con predicados verdaderos, los 967 CFF terminan sin agotar el presupuesto', { skip }, async () => {
  const { r } = await data();
  const { R } = await import('../reverse-engineering/ai/load-engine.mjs');
  let finished = 0, executed = 0;
  for (const [name, c] of r.cff) {
    const conditions = Object.fromEntries(R.CONDITIONS.map(k => [k, () => true]));
    const rt = new R.CFFRuntime({ conditions });
    rt.start(name, c);
    for (let k = 0; k < 2000 && rt.isRunning(name); k++) rt.step(100);
    if (!rt.isRunning(name)) finished++;
    executed += rt.trace.filter(t => t.op === 'exec').length;
  }
  assert.equal(finished, 967);
  assert.ok(executed > 3000);
});

test('Perfiles IA: cada tipo de enemigo con instancias tiene listas de consts y sonidos propios', { skip }, async () => {
  const { r } = await data();
  const p = r.profiles;
  assert.deepEqual([...p.grunt.constLists], [16]);
  assert.deepEqual([...p.fiend.constLists], [1]);
  assert.deepEqual([...p.imp.constLists], [14]);
  assert.deepEqual([...p.sentinel.constLists], [9]);
  assert.deepEqual([...p.finalBoss.constLists], [19]);
  for (const k of ['fiend', 'grunt', 'imp', 'heavyDaemon', 'redDaemon', 'marine', 'sentinel', 'finalBoss', 'spiderBoss']) {
    assert.ok(p[k].instances > 0, k); assert.ok(p[k].constLists.length > 0, k); assert.ok(p[k].sounds.length > 0, k);
  }
});

test('NAP: assets event/ai cumplen el contrato mínimo del hilo 5', { skip }, async () => {
  const { r } = await data();
  const { eventAssets, aiAssets } = await import('../reverse-engineering/ai/to-nap.mjs');
  const ev = eventAssets(r), ai = aiAssets(r);
  assert.equal(ev.length, 519);
  assert.equal(ev.filter(e => e.status === 'hypothesis').length, 518);
  assert.equal(ev.reduce((a, e) => a + e.actions.length, 0), 2051); // órdenes de los CFF enlazados desde LVL
  for (const a of ev) { assert.equal(typeof a.trigger.type, 'string'); assert.ok(a.actions.every(x => typeof x.op === 'string')); assert.ok(a.evidence); }
  assert.equal(ai.length, 9);
  for (const a of ai) { assert.equal(typeof a.archetype, 'string'); assert.ok(a.states.every(s => typeof s.name === 'string')); }
  assert.ok(ai.find(a => a.archetype === 'grunt').states.some(s => s.name === 'idle_enemy_seen_aim'));
  assert.ok(ai.find(a => a.archetype === 'grunt').sfx.detect.length > 0);
});

// Semilla publicada por el hilo 4 (análisis estático de NovaHD). Contraste independiente:
// la tabla empírica (derivada solo de pares xml/bin) debe coincidir con la del generador.
const GL_SEED = 0x2f297182;
test('GL: la tabla empírica coincide con el generador LCG del ejecutable y las colas se descifran', { skip }, async () => {
  const { r } = await data();
  const { F } = await import('../reverse-engineering/ai/load-engine.mjs');
  const t = F.glTableFromSeed(GL_SEED);
  assert.deepEqual([...t.key], [...r.gl.table.key]);
  assert.deepEqual([...t.rot], [...r.gl.table.rot]);
  const z = r.ipa.packs.get('entities');
  let tails = 0;
  for (const n of z.names().filter(n => n.endsWith('.xml') && z.has(n.slice(0, -4) + '.bin'))) {
    const p = z.read(n), d = F.glDecrypt(z.read(n.slice(0, -4) + '.bin'), t);
    assert.equal(d.undecodedTail, 0); assert.equal(Buffer.compare(Buffer.from(d.data), p), 0, n);
    if (p.length % 4) tails++;
  }
  assert.equal(tails, 18);
});

test('Campaña: orden de misiones de la tabla del ejecutable, nombres y pantallas de carga', { skip }, async () => {
  const { r, s } = await data();
  assert.deepEqual(r.campaign.map(c => c.levelFile), ['jr_tutorial_old.lvl', 'level_01.lvl', 'level_02.lvl', 'jr_Level_01_part1.lvl', 'jr_Level_01_part2.lvl',
    'bk_level_01.lvl', 'bk_level_02.lvl', 'jr_level_02.lvl', 'RF_level_01.lvl', 'mc_level_01.lvl', 'mc_level_02.lvl', 'mc_level_03.lvl', 'mc_level_boss.lvl']);
  assert.equal(s.campaign.missions, 12); assert.equal(s.campaign.named, 12); assert.equal(s.campaign.lvlParsed, 13);
  assert.equal(s.campaign.loadingSprites, 13); assert.equal(s.campaign.doubledTable, true);
  // Contraste: las "Part 2" del texto original caen en los niveles *_part2 / *_02 / boss.
  for (const i of [4, 6, 12]) assert.match(r.campaign[i].name, /Part 2$/);
  assert.equal(r.campaign[1].name.length > 0, true);
});

test('Dependencias: todos los recursos referenciados por los niveles existen salvo 4 ausentes del IPA', { skip }, async () => {
  const { r } = await data();
  const missing = r.levels.flatMap(l => l.dependencies?.missing ?? []).sort();
  assert.deepEqual(missing, ['location_01_ship:./meshes_bin/mp_ship_01_AI.bdae', 'location_01_ship:./meshes_bin/sh_l1_corridor_runway_AI.bdae',
    'location_01_ship:./meshes_bin/sh_l1_elevator_AI.bdae', 'location_05_bunker:./cinematics/bk_level_01_40542_cinematic.cff']);
  const camp = r.campaign.reduce((a, c) => a + c.dependencies.cff, 0);
  assert.equal(camp, 516);
});

test('Cifrado GL en todos los paquetes y configuraciones de armas', { skip }, async () => {
  const { s } = await data();
  assert.equal(s.glCipher.pairs, 50); assert.equal(s.glCipher.pairsWordExact, 50);
  assert.deepEqual(Object.keys(s.weapons).sort(), ['assault_rifle', 'drone_launcher', 'handgun', 'plasmagun', 'rocket_launcher', 'shotgun', 'sniper_rifle']);
});

test('Progresión: EndLevel de los CFF coincide con el orden del ejecutable', { skip }, async () => {
  const { r } = await data();
  const { missionFlow } = await import('../reverse-engineering/ai/missions.mjs');
  const f = missionFlow(r);
  assert.equal(f.filter(x => x.endLevelMatchesNext).length, 10);
  assert.deepEqual(f.filter(x => x.endLevelEmptyOnly).map(x => x.index), [3, 11, 12]); // EndLevel con lista vacía
  const obj = f.flatMap(x => x.objectives);
  assert.equal(obj.length, 80); assert.equal(obj.filter(o => o.resolved).length, 80);
  assert.equal(f.reduce((a, x) => a + x.saves.length, 0), 18); // órdenes Save en CFF de campaña
  assert.deepEqual(Object.keys(f[12].enemies), ['finalBoss']);
});

test('IA: estados = clips originales de cada banco; acciones del grunt con clips', { skip }, async () => {
  const { r } = await data();
  const p = r.profiles;
  assert.equal(p.grunt.clips.length, 32); assert.equal(p.fiend.clips.length, 28); assert.equal(p.marine.clips.length, 75);
  const roll = p.grunt.actions.find(a => a.param === 'GRUNT_ROLL_CHANCE');
  assert.equal(roll.clips.length, 2);
  assert.ok(p.imp.actions.find(a => a.action === 'SUMMON').clips.length >= 1);
});
