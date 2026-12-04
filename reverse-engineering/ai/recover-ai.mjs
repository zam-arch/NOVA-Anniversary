#!/usr/bin/env node
// Recuperación de IA, eventos, disparadores, oleadas y sonidos desde el IPA local.
// Uso: node reverse-engineering/ai/recover-ai.mjs [ipa] [--out dir]
// Escribe SOLO en local/ (ignorado por Git). summary.json no contiene datos
// originales (solo recuentos y hashes) y puede citarse en la documentación.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { Zip } from './zip.mjs';
import { missionTable } from './exe-tables.mjs';
import { missionFlow } from './missions.mjs';
import { F, R } from './load-engine.mjs';

export const EXPECTED_IPA_SHA256 = '8fa64d2169ba9e4f264c708872ddf30151ed14455be48f7937907a582a956772';
const sha = b => createHash('sha256').update(b).digest('hex');
const lower = s => s.toLowerCase();
const APP = 'Payload/NovaHD.app/';

// Familias de sonido por tipo de enemigo: hipótesis por nombre de archivo.
export const ENEMY_SFX = { fiend: 'sfx_fiend_', grunt: 'sfx_grunt_', imp: 'sfx_imp_', heavyDaemon: 'sfx_heavy_demon_',
  redDaemon: 'sfx_reddemon_', marine: 'sfx_infected_', finalBoss: 'sfx_finalboss_', sentinel: 'sfx_mono_turret_', spiderBoss: 'sfx_boss_' };
// Prefijos de nombre de parámetro en consts por tipo de enemigo (hipótesis por
// nombre; finalBoss = SENTINEL_BOSS por los cristales de mc_level_boss).
export const ENEMY_CONST_PREFIX = { fiend: ['FIEND_'], grunt: ['GRUNT_'], imp: ['IMP_'], heavyDaemon: ['HD_', 'HEAVYDAEMON_'],
  redDaemon: ['RED_'], marine: ['MARINE_', 'CORRUPTED_'], sentinel: ['SENTINEL_'], spiderBoss: ['SPIDERBOSS_'], finalBoss: ['SENTINEL_BOSS_'] };
const EXCLUDE = { sentinel: ['SENTINEL_BOSS_'] };
export function constListsFor(kind, consts) {
  const pre = ENEMY_CONST_PREFIX[kind] || [], ex = EXCLUDE[kind] || [];
  const up = n => n.toUpperCase();
  const hit = p => pre.some(x => up(p.name).startsWith(x)) && !ex.some(x => up(p.name).startsWith(x));
  // Una lista pertenece al tipo si al menos el 30 % de sus parámetros llevan su prefijo
  // (excluye listas mixtas, p. ej. la de proyectiles/armas).
  return Object.keys(consts.lists).map(Number).filter(l => {
    const ps = consts.params.filter(p => p.list === l);
    return ps.filter(hit).length / ps.length >= 0.3;
  }).sort((a, b) => a - b);
}

export function openIPA(path) {
  const buf = readFileSync(path);
  const ipa = new Zip(buf);
  const packs = new Map();
  for (const n of ipa.names()) if (n.startsWith(APP) && n.endsWith('.pack')) packs.set(basename(n, '.pack'), new Zip(ipa.read(n)));
  return { sha256: sha(buf), bytes: buf.length, packs, exe: ipa.read(APP + 'NovaHD') };
}

// Pares xml/bin cifrados de todos los paquetes (strings/ no está cifrado).
export function glPairs(packs) {
  const pairs = [];
  for (const [pack, z] of packs) {
    const names = new Set(z.names());
    for (const n of names) {
      if (!n.endsWith('.xml') || n.includes('strings/')) continue;
      const bin = n.slice(0, -4) + '.bin';
      if (!names.has(bin)) continue;
      const plain = z.read(n), cipher = z.read(bin);
      if (plain.length === cipher.length) pairs.push({ name: pack + '/' + n, plain, cipher });
    }
  }
  return pairs;
}

export function recoverGL(packs) {
  const pairs = glPairs(packs);
  pairs.sort((a, b) => a.name.localeCompare(b.name));
  const table = F.deriveGLTable(pairs);
  const check = pairs.map(p => {
    const { data, undecodedTail } = F.glDecrypt(p.cipher, table), n = p.plain.length - undecodedTail;
    return { name: p.name, bytes: p.plain.length, words: n / 4, wordExact: Buffer.compare(Buffer.from(data.subarray(0, n)), p.plain.subarray(0, n)) === 0, undecodedTail };
  });
  const tableSha = sha(Buffer.concat([Buffer.from(table.key.buffer), Buffer.from(table.rot)]));
  return { pairs: pairs.length, samples: table.samples, table, tableSha, check };
}

// Resuelve una ruta de recurso de LVL (relativa a su paquete) a "paquete/entrada".
export function resolveRef(packs, pack, ref) {
  let q = ref.replace(/\\/g, '/'), k = pack;
  const m = /^(?:\.\.\/)+data\/game\/([^/]+)\/(.*)$/.exec(q);
  if (m) { k = m[1]; q = m[2]; }
  else if (q.startsWith('../')) { const a = q.split('/'); k = a[1]; q = a.slice(2).join('/'); }
  else q = q.replace(/^\.\//, '');
  // Sin ruta explícita se prueba también entities (p. ej. effects.xml). Hipótesis: no verificada en el ejecutable.
  for (const kk of q.includes('/') || k === 'entities' ? [k] : [k, 'entities']) {
    const z = packs.get(kk);
    const hit = z?.names().find(n => n.toLowerCase() === q.toLowerCase());
    if (hit) return kk + '/' + hit;
  }
  return null;
}

// Dependencias de un nivel: todas las cadenas de recurso de sus registros + CFF + sonidos.
export function levelDependencies(packs, pack, lvl, graph, sounds) {
  const deps = { particle: new Set(), mesh: new Set(), animation: new Set(), cff: new Set(), xml: new Set(), sound: new Set(), voice: new Set(), missing: new Set() };
  for (const r of lvl.records) if (r.particle) deps.particle.add(r.particle);
  for (const r of lvl.records) for (const key of ['mesh', 'animation', 'file', 'puzzle', 'sound', 'effect']) {
    if (!r[key]) continue;
    if (key === 'sound') { const f = sounds.get(r[key].split('/').pop().toLowerCase()); (f ? deps.sound.add(f) : deps.missing.add(r[key])); continue; }
    const res = resolveRef(packs, pack, r[key]);
    if (!res) { deps.missing.add(pack + ':' + r[key]); continue; }
    const kind = res.endsWith('.cff') ? 'cff' : res.endsWith('.xml') ? 'xml' : key === 'animation' || /anim/i.test(res) ? 'animation' : 'mesh';
    deps[kind].add(res);
  }
  return deps;
}

// Nombres de clip de un banco BDAE (tabla de clips en raíz+28/+32, paso 12).
export function bdaeClipNames(b) {
  if (b.toString('latin1', 0, 4) !== 'BRES' || b.readUInt32LE(12) !== b.length) throw Error('BDAE header');
  const r = b.readUInt32LE(28), n = b.readUInt32LE(r + 28), off = b.readUInt32LE(r + 32);
  if (off + 12 * n > b.length) throw Error('BDAE clip table bounds');
  return Array.from({ length: n }, (_, i) => { const p = b.readUInt32LE(off + 12 * i); const e = b.indexOf(0, p); if (e < 0 || e - p > 256) throw Error('clip name'); return b.toString('latin1', p, e); });
}

// Acciones de IA: parámetros *_CHANCE/_PROBABILITY de las listas del enemigo y los
// clips cuyo nombre contiene la palabra clave de la acción (interpretación por nombre).
const ACTION_WORDS = { ROLL: ['roll'], STRAFE: ['strafe', 'step'], GRENADE: ['grenade'], MACHINE_GUN: ['machinegun'], JUMP: ['jump', 'jetpack'],
  SUMMON: ['summon'], THROW_CRATE: ['trow_crate', 'throw_crate'], MELEE: ['melee'], RANGED: ['ranged'], CHANGE_POS: [], CHANGE_POSITION: [], AVOID: [], ATTACK: ['attack'] };
export function aiActions(params, clips) {
  const out = [];
  for (const [name, value] of Object.entries(params)) {
    if (!/(CHANCE|PROBABILITY)$/.test(name)) continue;
    const key = Object.keys(ACTION_WORDS).filter(k => name.includes(k)).sort((a, b) => b.length - a.length)[0] || null;
    const words = key ? ACTION_WORDS[key] : [];
    out.push({ param: name, value, action: key, clips: clips.filter(c => words.some(w => c.toLowerCase().includes(w))) });
  }
  return out;
}

export function recoverAll(ipaPath) {
  const ipa = openIPA(ipaPath);
  const entities = ipa.packs.get('entities');
  const gl = recoverGL(ipa.packs);
  const constsBin = entities.read('consts.bin');
  const constsDec = F.glDecrypt(constsBin, gl.table);
  const consts = F.parseConsts(constsDec.data);

  // CFF de todos los paquetes.
  const cff = new Map(), cffErrors = [], vocab = {};
  let threads = 0, commands = 0;
  for (const [pack, z] of ipa.packs) for (const n of z.names()) {
    if (!lower(n).endsWith('.cff')) continue;
    try {
      const c = F.parseCFF(z.read(n)); cff.set(pack + '/' + n, c); threads += c.threads.length;
      for (const t of c.threads) for (const b of t.times) for (const k of b.commands) {
        commands++;
        const v = (vocab[k.name] ||= { id: k.id, count: 0, ids: [], signatures: {} });
        v.count++; if (!v.ids.includes(k.id)) v.ids.push(k.id);
        const sig = k.attrs.map(a => a.type + ':' + a.name).join(' ');
        v.signatures[sig] = (v.signatures[sig] || 0) + 1;
      }
    } catch (e) { cffErrors.push({ file: pack + '/' + n, error: String(e.message) }); }
  }

  // Inventario de sonidos.
  const sounds = new Map();
  for (const pack of ['sounds', 'streams', 'voices']) for (const n of ipa.packs.get(pack)?.names() || []) if (lower(n).endsWith('.wav')) sounds.set(lower(basename(n)), pack + '/' + n);
  const sfxRefs = {}, voiceRefs = {};
  for (const c of cff.values()) for (const t of c.threads) for (const b of t.times) for (const k of b.commands) for (const a of k.attrs) {
    if (a.name === '$SfxID' && a.value) sfxRefs[a.value] = sounds.get(lower(a.value)) || null;
    if (/^\$MAIN_STRINGID/.test(a.name) && a.value) voiceRefs[a.value] = sounds.get(lower(a.value.replace(/^STR_/, '')) + '.wav') || null;
  }

  // Niveles.
  const levels = [], ambient = {}, enemyCounts = {}, enemyAnims = {};
  for (const [pack, z] of ipa.packs) for (const n of z.names()) {
    if (!lower(n).endsWith('.lvl')) continue;
    const raw = z.read(n), row = { pack, level: n, sha256: sha(raw) };
    try {
      const lvl = F.readLVL(raw);
      const byFile = new Map();
      for (const [k, c] of cff) if (k.startsWith(pack + '/')) byFile.set(lower(basename(k)), c);
      const g = R.buildLevelGraph(lvl, byFile, F);
      const kinds = {};
      for (const r of lvl.records) {
        kinds[r.kind] = (kinds[r.kind] || 0) + 1;
        if (F.ENEMY_TYPES.includes(r.type)) { enemyCounts[r.kind] = (enemyCounts[r.kind] || 0) + 1; if (r.animation) (enemyAnims[r.kind] ||= new Set()).add(r.animation.split('/').pop()); }
        if (r.kind === 'ambientSound' && r.sound) ambient[r.sound] = sounds.get(lower(r.sound.split('/').pop())) || null;
      }
      const deps = levelDependencies(ipa.packs, pack, lvl, g, sounds);
      for (const e of g.events) { const c = e.bound ? cff.get([...cff.keys()].find(k => k.toLowerCase() === (pack + '/cinematics/' + e.file.split('/').pop()).toLowerCase())) : null; if (!c) continue; for (const t of c.threads) for (const b of t.times) for (const k of b.commands) for (const a of k.attrs) { if (a.name === '$SfxID' && a.value) { const f = sounds.get(lower(a.value)); f ? deps.sound.add(f) : deps.missing.add(a.value); } if (/^\$MAIN_STRINGID/.test(a.name) && a.value) { const f = sounds.get(lower(a.value.replace(/^STR_/, '')) + '.wav'); if (f) deps.voice.add(f); } } }
      row.dependencies = Object.fromEntries(Object.entries(deps).map(([k, v]) => [k, [...v].sort()]));
      Object.assign(row, { records: lvl.records.length, kinds, events: g.events.length, eventsBound: g.events.filter(e => e.bound).length,
        cffThreads: g.events.reduce((a, e) => a + e.threads, 0), triggers: g.triggers.length,
        triggersWithEvents: g.triggers.filter(t => t.events.length).length, waveManagers: g.waves.length,
        waveEntries: g.waves.reduce((a, w) => a + w.entries.length, 0),
        waveEnemies: g.waves.reduce((a, w) => a + w.entries.reduce((b, e) => b + e.enemies.length, 0), 0),
        refs: g.events.reduce((a, e) => { for (const r of e.refs) a[r.target ? 'resolved' : r.id === -1 || r.id === 0 ? 'sentinel' : 'missing']++; return a; }, { resolved: 0, sentinel: 0, missing: 0 }),
        linkStats: g.linkStats, graph: g });
    } catch (e) { row.error = String(e.message); }
    levels.push(row);
  }
  levels.sort((a, b) => (a.pack + a.level).localeCompare(b.pack + b.level));

  // Campaña (location_*.xml) y nombres en inglés; armas (*_config.xml).
  const strings = F.parseStringTable(ipa.packs.get('strings').read('MAIN_map.bin'), ipa.packs.get('strings').read('MAIN_EN.off'), ipa.packs.get('strings').read('MAIN_EN.bin'));
  // Orden de misiones según la tabla del ejecutable; nombre STR_FPS_LEVEL_NN (índice ≥ 1).
  const mt = missionTable(ipa.exe), campaign = [];
  mt.levels.forEach((file, index) => {
    const lvl = levels.find(l => lower(l.level) === lower(file));
    const key = index ? 'STR_FPS_LEVEL_' + String(index).padStart(2, '0') : null;
    campaign.push({ index, mission: index || null, tutorial: index === 0, levelFile: file, pack: lvl?.pack ?? null,
      loadingSprite: mt.loadingSprites?.[index] ?? null, nameKey: key, name: key ? strings[key] ?? null : null,
      lvlParsed: !!lvl && !lvl.error, events: lvl?.events ?? 0, waveEnemies: lvl?.waveEnemies ?? 0,
      dependencies: lvl?.dependencies ? Object.fromEntries(Object.entries(lvl.dependencies).map(([k, v]) => [k, v.length])) : null });
  });
  const locationXml = [];
  for (const [pack, z] of ipa.packs) if (pack.startsWith('location_') && z.has(pack + '.xml')) {
    const blocks = F.parseAttributeBlocks(z.read(pack + '.xml'));
    locationXml.push({ pack, levels: blocks.filter(b => b.tag === 'level').map(b => b.values.levelFile), repairs: blocks.repairs });
  }
  const weapons = {};
  for (const [pack, z] of ipa.packs) {
    if (!pack.startsWith('weapon_') || !z.has(pack + '_config.xml')) continue;
    weapons[pack.replace(/^weapon_/, '')] = F.parseAttributeBlocks(z.read(pack + '_config.xml'))[0].values;
  }

  // Perfiles de IA por tipo de enemigo.
  const profiles = {};
  for (const kind of Object.keys(ENEMY_SFX)) {
    const lists = constListsFor(kind, consts);
    profiles[kind] = { instances: enemyCounts[kind] || 0, constLists: lists,
      params: lists.reduce((a, l) => a + Object.keys(consts.lists[l]).length, 0),
      sounds: [...sounds.keys()].filter(s => s.startsWith(ENEMY_SFX[kind])).sort(),
      animationBanks: [...(enemyAnims[kind] || [])].sort() };
    const clips = new Set();
    for (const bank of profiles[kind].animationBanks) {
      const hit = [...ipa.packs].flatMap(([pk, z]) => z.names().filter(n => lower(n.split('/').pop()) === lower(bank)).map(n => z.read(n)))[0];
      if (hit) for (const c of bdaeClipNames(hit)) clips.add(c);
    }
    profiles[kind].clips = [...clips].sort();
    const merged = Object.assign({}, ...lists.map(l => consts.lists[l]));
    profiles[kind].actions = aiActions(merged, profiles[kind].clips);
  }
  return { ipa, gl, strings, campaign, missionTable: mt, locationXml, weapons, constsBin, constsDec, consts, cff, cffErrors, vocab, threads, commands, sounds, sfxRefs, voiceRefs, ambient, levels, profiles };
}

export function summarize(r) {
  const cnt = o => { const v = Object.values(o); return { total: v.length, resolved: v.filter(Boolean).length }; };
  return {
    ipa: { sha256: r.ipa.sha256, bytes: r.ipa.bytes, expected: r.ipa.sha256 === EXPECTED_IPA_SHA256, packs: r.ipa.packs.size },
    glCipher: { pairs: r.gl.pairs, wordSamples: r.gl.samples, slots: F.GL_SLOTS, tableSha256: r.gl.tableSha,
      pairsWordExact: r.gl.check.filter(c => c.wordExact).length, pairsWithUndecodedTail: r.gl.check.filter(c => c.undecodedTail).length },
    consts: { binSha256: sha(r.constsBin), bytes: r.constsBin.length, undecodedTail: r.constsDec.undecodedTail,
      plainSha256: sha(Buffer.from(r.constsDec.data)), params: r.consts.params.length, lists: Object.keys(r.consts.lists).length,
      labels: Object.fromEntries(Object.entries(r.consts.labels).map(([k, v]) => [k, { prefix: v.prefix, params: v.params, share: +v.share.toFixed(3) }])) },
    strings: { en: Object.keys(r.strings).length },
    campaign: { exeTableVmaddr: '0x' + r.missionTable.vmaddr.toString(16), entries: r.campaign.length, missions: r.campaign.filter(c => c.mission).length, lvlParsed: r.campaign.filter(c => c.lvlParsed).length, named: r.campaign.filter(c => c.name).length, loadingSprites: r.campaign.filter(c => c.loadingSprite).length, doubledTable: !!r.missionTable.doubledTable },
    weapons: Object.fromEntries(Object.entries(r.weapons).map(([k, v]) => [k, Object.keys(v).length])),
    cff: { files: r.cff.size, errors: r.cffErrors.length, threads: r.threads, commands: r.commands, uniqueCommands: Object.keys(r.vocab).length },
    sounds: { wav: r.sounds.size, sfxRefs: cnt(r.sfxRefs), voiceRefs: cnt(r.voiceRefs), ambientRefs: cnt(r.ambient) },
    levels: r.levels.map(l => l.error ? { level: l.pack + '/' + l.level, error: l.error } : {
      level: l.pack + '/' + l.level, records: l.records, events: l.events, eventsBound: l.eventsBound, cffThreads: l.cffThreads,
      triggers: l.triggers, triggersWithEvents: l.triggersWithEvents, waveManagers: l.waveManagers, waveEntries: l.waveEntries,
      waveEnemies: l.waveEnemies, refs: l.refs, dependencies: Object.fromEntries(Object.entries(l.dependencies).map(([k, v]) => [k, v.length])) }),
    enemies: Object.fromEntries(Object.entries(r.profiles).map(([k, p]) => [k, { instances: p.instances, constLists: p.constLists, params: p.params, sounds: p.sounds.length, animationBanks: p.animationBanks.length, clips: p.clips.length, actions: p.actions.length, actionsWithClips: p.actions.filter(a => a.clips.length).length }])),
  };
}

function mergeLinkStats(levels) {
  const out = {};
  for (const l of levels) for (const [k, s] of Object.entries(l.linkStats || {})) {
    const o = (out[k] ||= { resolved: 0, sentinel: 0, missing: 0, targets: {} });
    o.resolved += s.resolved; o.sentinel += s.sentinel; o.missing += s.missing;
    for (const [t, n] of Object.entries(s.targets)) o.targets[t] = (o.targets[t] || 0) + n;
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), oi = args.indexOf('--out');
  const out = oi >= 0 ? args[oi + 1] : 'local/extracted/ai';
  const ipaPath = args.find((a, i) => !a.startsWith('--') && i !== oi + 1) || 'local/originals/nova-ipad-1.0.6.ipa';
  const r = recoverAll(ipaPath);
  mkdirSync(out, { recursive: true });
  const summary = summarize(r);
  summary.linkStats = mergeLinkStats(r.levels);
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  // Archivos con contenido original: solo en local/.
  writeFileSync(join(out, 'consts.xml'), Buffer.from(r.constsDec.data));
  writeFileSync(join(out, 'consts.json'), JSON.stringify(r.consts, null, 1));
  writeFileSync(join(out, 'cff-vocabulary.json'), JSON.stringify(r.vocab, null, 1));
  writeFileSync(join(out, 'ai-profiles.json'), JSON.stringify({ profiles: r.profiles, constsByList: r.consts.lists }, null, 1));
  const flow = missionFlow(r);
  summary.missionFlow = flow.map(f => ({ index: f.index, level: f.level, next: f.next, endLevelMatchesNext: f.endLevelMatchesNext, endLevelEmptyOnly: f.endLevelEmptyOnly, saves: f.saves.length, objectives: f.objectives.length, objectivesResolved: f.objectives.filter(o => o.resolved).length, messages: f.messages, sideQuests: f.sideQuests.length, music: f.music.length, waveActivations: f.waveActivations, enemies: f.enemies }));
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  writeFileSync(join(out, 'mission-flow.json'), JSON.stringify(flow, null, 1));
  writeFileSync(join(out, 'campaign.json'), JSON.stringify(r.campaign, null, 1));
  writeFileSync(join(out, 'weapons.json'), JSON.stringify(r.weapons, null, 1));
  writeFileSync(join(out, 'sounds.json'), JSON.stringify({ sfxRefs: r.sfxRefs, voiceRefs: r.voiceRefs, ambient: r.ambient }, null, 1));
  writeFileSync(join(out, 'levels.json'), JSON.stringify(r.levels.map(({ graph, ...l }) => ({ ...l, graph })), null, 0));
  console.log(JSON.stringify({ ...summary, levels: summary.levels.length, linkStats: Object.keys(summary.linkStats).length }, null, 1));
}
